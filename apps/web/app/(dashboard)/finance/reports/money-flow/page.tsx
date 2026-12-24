'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Download, Search, X } from 'lucide-react';
import {
  useMoneyFlows,
  type MoneyFlowDirection,
  type MoneyFlowRow,
} from '@/hooks/useAccounting';
import { buildPlPresets } from '@/lib/reportDates';
import { formatCurrency, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { FeatureReadGate } from '@/components/FeatureReadGate';

/** First day the ledger counts (pre-migration data is excluded before it). */
const SYSTEM_START = '2026-06-22';
const PAGE_SIZE = 200;

const presets = [
  ...buildPlPresets().filter((p) => p.id !== 'custom'),
  { id: 'all', label: 'Since 22 Jun 2026', from: SYSTEM_START, to: format(new Date(), 'yyyy-MM-dd') },
];

interface CardDef {
  group: MoneyFlowRow['group'];
  label: string;
  hint: string;
}

const CARDS: Record<MoneyFlowDirection, CardDef[]> = {
  out: [
    { group: 'costs', label: 'Running costs', hint: 'Suppliers, salaries, rent, staff, interest' },
    { group: 'loans', label: 'Loans, refunds & advances', hint: 'Loan repayments, client refunds, salary advances' },
    { group: 'savings', label: 'Savings & assets', hint: 'Moved to reserve, equipment bought' },
  ],
  in: [
    { group: 'business', label: 'From clients & business', hint: 'Client payments, other business receipts' },
    { group: 'loans', label: 'Loans & capital', hint: 'Loans received, owner capital' },
    { group: 'reserve', label: 'From reserve & asset sales', hint: 'Taken back from savings, assets sold' },
  ],
};

const RECORD_LINKS: Record<string, string> = {
  EXPENSE: '/finance/expenses',
  BILL_PAYMENT: '/finance/bills',
  PAYMENT: '/finance/payments',
  DIRECT_INCOME: '/finance/payments',
  PAYROLL_PAYMENT: '/finance/payroll',
  SALARY_ADVANCE: '/finance/payroll/advances',
  ADVANCE_REPAYMENT: '/finance/payroll/advances',
  RESERVE_TRANSFER: '/finance/reserve',
  TAX_PAYMENT: '/finance/vat',
};

const RECORD_LABELS: Record<string, string> = {
  EXPENSE: 'Expense',
  BILL_PAYMENT: 'Bill',
  PAYMENT: 'Payment',
  DIRECT_INCOME: 'Income',
  PAYROLL_PAYMENT: 'Payroll',
  SALARY_ADVANCE: 'Advance',
  ADVANCE_REPAYMENT: 'Advance',
  RESERVE_TRANSFER: 'Reserve',
  TAX_PAYMENT: 'Tax',
};

function recordLink(sourceType: string): { href: string; label: string } {
  if (sourceType.startsWith('ASSET')) return { href: '/finance/assets', label: 'Asset' };
  return {
    href: RECORD_LINKS[sourceType] ?? '/finance/reports/journal',
    label: RECORD_LABELS[sourceType] ?? 'Journal',
  };
}

function toCsv(rows: MoneyFlowRow[], direction: MoneyFlowDirection): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['Date', direction === 'out' ? 'Paid to' : 'Received from', 'Details', 'Category', 'Type', 'Account', 'Amount (RWF)'];
  const lines = rows.map((r) =>
    [format(new Date(r.date), 'yyyy-MM-dd'), r.party, r.note, r.category, r.type, r.accountName, r.amount].map(esc).join(','),
  );
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return [header.join(','), ...lines, ['', '', '', '', '', 'TOTAL', total].map(esc).join(',')].join('\r\n');
}

function download(content: string, filename: string): void {
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function FlowTab({
  direction,
  rows,
  from,
  to,
}: {
  direction: MoneyFlowDirection;
  rows: MoneyFlowRow[];
  from: string;
  to: string;
}): JSX.Element {
  const [account, setAccount] = useState('all');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'date' | 'amount'>('date');
  const [shown, setShown] = useState(PAGE_SIZE);

  const mine = useMemo(() => rows.filter((r) => r.direction === direction), [rows, direction]);
  const accounts = useMemo(
    () => Array.from(new Map(mine.map((r) => [r.accountCode, r.accountName])).entries()).sort((a, b) => a[1].localeCompare(b[1])),
    [mine],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = mine.filter(
      (r) =>
        (account === 'all' || r.accountCode === account) &&
        (category === 'all' || r.category === category) &&
        (!q || `${r.party} ${r.note} ${r.category} ${r.type}`.toLowerCase().includes(q)),
    );
    return sort === 'amount' ? [...list].sort((a, b) => b.amount - a.amount) : list;
  }, [mine, account, category, search, sort]);

  const total = filtered.reduce((s, r) => s + r.amount, 0);
  const groupTotal = (g: MoneyFlowRow['group']) => filtered.filter((r) => r.group === g).reduce((s, r) => s + r.amount, 0);
  const otherTotal = groupTotal('other');
  const unrecorded = filtered.filter((r) => !r.accountRecorded);
  const unrecordedTotal = unrecorded.reduce((s, r) => s + r.amount, 0);

  // "Where it went" is based on the account/search filters but ignores the
  // category filter, so the bars stay visible while one of them is selected.
  const byCategory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const m = new Map<string, number>();
    for (const r of mine) {
      if (account !== 'all' && r.accountCode !== account) continue;
      if (q && !`${r.party} ${r.note} ${r.category} ${r.type}`.toLowerCase().includes(q)) continue;
      m.set(r.category, (m.get(r.category) ?? 0) + r.amount);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [mine, account, search]);
  const maxCat = byCategory[0]?.[1] ?? 1;

  const out = direction === 'out';
  const amountCls = out ? 'text-red-400' : 'text-green-400';
  const filtersOn = account !== 'all' || category !== 'all' || search.trim() !== '';

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={account}
          onChange={(e) => { setAccount(e.target.value); setShown(PAGE_SIZE); }}
          className="h-9 rounded-md border border-cdy-navy-border bg-cdy-navy px-2 text-sm text-cdy-white"
          aria-label="Account"
        >
          <option value="all">All accounts</option>
          {accounts.map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => { setCategory(e.target.value); setShown(PAGE_SIZE); }}
          className="h-9 rounded-md border border-cdy-navy-border bg-cdy-navy px-2 text-sm text-cdy-white"
          aria-label="Category"
        >
          <option value="all">All categories</option>
          {byCategory.map(([c]) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-cdy-dim" />
          <Input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setShown(PAGE_SIZE); }}
            placeholder={out ? 'Search paid to, details…' : 'Search received from, details…'}
            className="w-64 pl-8"
          />
        </div>
        {filtersOn && (
          <button
            type="button"
            onClick={() => { setAccount('all'); setCategory('all'); setSearch(''); }}
            className="flex items-center gap-1 text-xs text-cdy-muted hover:text-cdy-white"
          >
            <X className="h-3 w-3" /> Clear filters
          </button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={!filtered.length}
          onClick={() => download(toCsv(filtered, direction), `CDY-money-${direction}-${from}-to-${to}.csv`)}
        >
          <Download className="mr-1 h-4 w-4" /> Export to Excel
        </Button>
      </div>

      {/* Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
          <p className="text-xs text-cdy-muted">{out ? 'Total paid out' : 'Total received'}</p>
          <p className={cn('mt-1 font-mono text-lg font-semibold', amountCls)}>{formatCurrency(total)}</p>
          <p className="mt-1 text-xs text-cdy-dim">
            {filtered.length} {out ? 'payments' : 'receipts'}
            {otherTotal > 0 && ` · other ${formatCurrency(otherTotal)}`}
          </p>
        </div>
        {CARDS[direction].map((c) => (
          <div key={c.group} className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
            <p className="text-xs text-cdy-muted">{c.label}</p>
            <p className="mt-1 font-mono text-lg font-semibold text-cdy-white">{formatCurrency(groupTotal(c.group))}</p>
            <p className="mt-1 text-xs text-cdy-dim">{c.hint}</p>
          </div>
        ))}
      </div>

      {unrecordedTotal > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {formatCurrency(unrecordedTotal)} in {unrecorded.length} {out ? 'payments' : 'receipts'} has no company
            account recorded, so it can&apos;t be matched to a bank or mobile-money statement. Choose the account when
            recording {out ? 'expenses and bills' : 'payments and income'}.
          </p>
        </div>
      )}

      {/* Where it went / came from */}
      {byCategory.length > 0 && (
        <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-cdy-red">
            {out ? 'Where it went' : 'Where it came from'}
          </h3>
          <div className="space-y-1.5">
            {byCategory.map(([c, amt]) => (
              <button
                key={c}
                type="button"
                onClick={() => { setCategory(category === c ? 'all' : c); setShown(PAGE_SIZE); }}
                className={cn(
                  'grid w-full grid-cols-[minmax(120px,220px)_1fr_auto] items-center gap-3 rounded px-1 py-0.5 text-left text-sm hover:bg-cdy-navy',
                  category === c && 'bg-cdy-navy',
                  category !== 'all' && category !== c && 'opacity-50',
                )}
              >
                <span className="truncate text-cdy-muted">{c}</span>
                <span className="h-2.5 rounded-full bg-cdy-navy">
                  <span
                    className={cn('block h-2.5 rounded-full', out ? 'bg-red-400/70' : 'bg-green-400/70')}
                    style={{ width: `${Math.max(2, (amt / maxCat) * 100)}%` }}
                  />
                </span>
                <span className="font-mono text-cdy-white">{formatCurrency(amt)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-cdy-navy-border">
        <table className="w-full text-sm">
          <thead className="bg-cdy-navy-light text-left text-xs uppercase tracking-wide text-cdy-dim">
            <tr>
              <th className="px-3 py-2">
                <button type="button" onClick={() => setSort('date')} className={cn(sort === 'date' && 'text-cdy-white')}>
                  Date {sort === 'date' && '↓'}
                </button>
              </th>
              <th className="px-3 py-2">{out ? 'Paid to' : 'Received from'}</th>
              <th className="px-3 py-2">Category</th>
              <th className="px-3 py-2">{out ? 'From account' : 'Into account'}</th>
              <th className="px-3 py-2 text-right">
                <button type="button" onClick={() => setSort('amount')} className={cn(sort === 'amount' && 'text-cdy-white')}>
                  Amount {sort === 'amount' && '↓'}
                </button>
              </th>
              <th className="px-3 py-2">Record</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-cdy-muted">
                  {out ? 'No money paid out' : 'No money received'} in this period{filtersOn ? ' with these filters' : ''}.
                </td>
              </tr>
            ) : (
              filtered.slice(0, shown).map((r) => {
                const link = recordLink(r.sourceType);
                return (
                  <tr key={r.id} className="border-t border-cdy-navy-border/60 hover:bg-cdy-navy-light/50">
                    <td className="whitespace-nowrap px-3 py-2 text-cdy-muted">{format(new Date(r.date), 'dd MMM yyyy')}</td>
                    <td className="px-3 py-2">
                      <p className="text-cdy-white">{r.party}</p>
                      {r.note && <p className="text-xs text-cdy-dim">{r.note}</p>}
                    </td>
                    <td className="px-3 py-2">
                      <p className="text-cdy-muted">{r.category}</p>
                      <p className="text-xs text-cdy-dim">{r.type}</p>
                    </td>
                    <td className="px-3 py-2">
                      {r.accountRecorded ? (
                        <span className="text-cdy-muted">{r.accountName}</span>
                      ) : (
                        <span className="flex items-center gap-1 text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5" /> Not recorded
                        </span>
                      )}
                    </td>
                    <td className={cn('whitespace-nowrap px-3 py-2 text-right font-mono', amountCls)}>
                      {formatCurrency(r.amount)}
                    </td>
                    <td className="px-3 py-2">
                      <Link href={link.href} className="whitespace-nowrap text-xs text-cdy-muted underline-offset-2 hover:text-cdy-white hover:underline">
                        {link.label} →
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {filtered.length > 0 && (
            <tfoot>
              <tr className="border-t border-cdy-navy-border bg-cdy-navy-light font-semibold">
                <td colSpan={4} className="px-3 py-2 text-cdy-white">
                  Total{filtersOn ? ' (filtered)' : ''} · {filtered.length} {out ? 'payments' : 'receipts'}
                </td>
                <td className={cn('whitespace-nowrap px-3 py-2 text-right font-mono', amountCls)}>{formatCurrency(total)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {filtered.length > shown && (
        <div className="text-center">
          <Button variant="ghost" size="sm" onClick={() => setShown((s) => s + PAGE_SIZE)}>
            Show more ({filtered.length - shown} left)
          </Button>
        </div>
      )}
    </div>
  );
}

export default function MoneyFlowPage(): JSX.Element {
  const [tab, setTab] = useState<MoneyFlowDirection>('out');
  const [activePreset, setActivePreset] = useState(presets[0].id);
  const [from, setFrom] = useState(presets[0].from);
  const [to, setTo] = useState(presets[0].to);
  const { data, isLoading, isError, refetch } = useMoneyFlows({ from, to });

  return (
    <FeatureReadGate feature="finance.reports" featureName="Financial Reports">
      <div className="space-y-6">
        <div>
          <p className="text-sm text-cdy-muted">
            <Link href="/finance/reports" className="hover:text-cdy-white">Reports</Link> / Money In &amp; Out
          </p>
          <h1 className="text-2xl font-semibold text-cdy-white">Money In &amp; Out</h1>
          <p className="mt-1 text-sm text-cdy-muted">
            Every payment into and out of company cash, bank and mobile-money accounts, each counted once, whichever
            module recorded it. Money moved to the reserve is shown as savings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => { setActivePreset(p.id); setFrom(p.from); setTo(p.to); }}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                activePreset === p.id
                  ? 'border-cdy-red bg-cdy-red-light text-cdy-red'
                  : 'border-cdy-navy-border text-cdy-muted hover:text-cdy-white',
              )}
            >
              {p.label}
            </button>
          ))}
          <Input type="date" className="w-40" value={from} onChange={(e) => { setActivePreset('custom'); setFrom(e.target.value); }} />
          <span className="text-cdy-muted">—</span>
          <Input type="date" className="w-40" value={to} onChange={(e) => { setActivePreset('custom'); setTo(e.target.value); }} />
          {data && (
            <span className="ml-auto text-sm text-cdy-muted">
              In <span className="font-mono text-green-400">{formatCurrency(data.totals.in)}</span>
              {' · '}Out <span className="font-mono text-red-400">{formatCurrency(data.totals.out)}</span>
              {' · '}Net{' '}
              <span className={cn('font-mono', data.totals.net < 0 ? 'text-orange-400' : 'text-cdy-white')}>
                {formatCurrency(data.totals.net)}
              </span>
            </span>
          )}
        </div>
        {from < SYSTEM_START && (
          <p className="text-xs text-cdy-dim">Movements before 22 Jun 2026 are not in the books, so they are not listed.</p>
        )}

        <div className="flex gap-1 border-b border-cdy-navy-border">
          {([
            ['out', 'Money out', ArrowUpRight],
            ['in', 'Money in', ArrowDownLeft],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                '-mb-px flex items-center gap-1.5 border-b-2 px-4 py-2 text-sm transition-colors',
                tab === key ? 'border-cdy-red text-cdy-white' : 'border-transparent text-cdy-muted hover:text-cdy-white',
              )}
            >
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>

        {isLoading && <InvoiceTableSkeleton />}
        {isError && (
          <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
            <p className="text-sm text-[var(--cdy-danger)]">Failed to load money in &amp; out.</p>
            <button onClick={() => void refetch()} className="text-sm text-cdy-muted underline hover:text-cdy-white">
              Retry
            </button>
          </div>
        )}
        {data && <FlowTab key={`${tab}-${from}-${to}`} direction={tab} rows={data.rows} from={from} to={to} />}
      </div>
    </FeatureReadGate>
  );
}
