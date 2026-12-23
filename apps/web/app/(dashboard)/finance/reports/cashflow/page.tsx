'use client';

import { useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import {
  useCashFlowStatement,
  useLedgerCashFlowForecast,
  type CashFlowSection,
  type LedgerCashFlowForecast,
} from '@/hooks/useAccounting';
import { useCashFlowReport, deleteCashFlowAdjustment } from '@/hooks/useReports';
import { buildPlPresets } from '@/lib/reportDates';
import { formatCurrency, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { FeatureReadGate } from '@/components/FeatureReadGate';
import { PermissionGate } from '@/components/PermissionGate';

const presets = buildPlPresets();

const ADJUSTMENT_CATEGORIES: { value: string; label: string; direction: 'IN' | 'OUT' }[] = [
  { value: 'CLIENT_INVOICES', label: 'Outstanding client invoices', direction: 'IN' },
  { value: 'RETAINERS', label: 'Upcoming retainer payments', direction: 'IN' },
  { value: 'PROJECT', label: 'Expected project payments', direction: 'IN' },
  { value: 'CONFIRMED_INCOME', label: 'Other confirmed income', direction: 'IN' },
  { value: 'OTHER_IN', label: 'Other expected inflows', direction: 'IN' },
  { value: 'SALARIES', label: 'Salaries', direction: 'OUT' },
  { value: 'RENT', label: 'Rent', direction: 'OUT' },
  { value: 'UTILITIES', label: 'Utilities', direction: 'OUT' },
  { value: 'SUPPLIER', label: 'Supplier payments', direction: 'OUT' },
  { value: 'LOAN_REPAYMENT', label: 'Loan repayments', direction: 'OUT' },
  { value: 'VAT', label: 'VAT payments', direction: 'OUT' },
  { value: 'OTHER', label: 'Other scheduled expenses', direction: 'OUT' },
];

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }): JSX.Element {
  return (
    <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
      <p className="text-sm text-[var(--cdy-danger)]">{message}</p>
      <button onClick={onRetry} className="text-sm text-cdy-muted underline hover:text-cdy-white">
        Retry
      </button>
    </div>
  );
}

function Money({ value, className }: { value: number; className?: string }): JSX.Element {
  return (
    <span className={cn('font-mono', value < 0 ? 'text-orange-400' : 'text-cdy-white', className)}>
      {formatCurrency(value)}
    </span>
  );
}

// ─── Cash Flow Statement tab ───────────────────────────────────────

function StatementSection({ title, section }: { title: string; section: CashFlowSection }): JSX.Element {
  const empty = section.inflows.length === 0 && section.outflows.length === 0;
  return (
    <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-cdy-red">{title}</h3>
      {empty ? (
        <p className="text-sm text-cdy-dim">No movements in this period.</p>
      ) : (
        <div className="space-y-1 text-sm">
          {section.inflows.map((l) => (
            <div key={`in-${l.label}`} className="flex justify-between gap-3">
              <span className="pl-2 text-cdy-muted">{l.label}</span>
              <span className="font-mono text-green-400">+{formatCurrency(l.amount)}</span>
            </div>
          ))}
          {section.outflows.map((l) => (
            <div key={`out-${l.label}`} className="flex justify-between gap-3">
              <span className="pl-2 text-cdy-muted">{l.label}</span>
              <span className="font-mono text-red-400">−{formatCurrency(Math.abs(l.amount))}</span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 flex justify-between border-t border-cdy-navy-border/60 pt-2 text-sm font-medium">
        <span className="text-cdy-white">Net cash from {title.toLowerCase()}</span>
        <Money value={section.net} />
      </div>
    </div>
  );
}

function StatementTab(): JSX.Element {
  const [activePreset, setActivePreset] = useState(presets[0].id);
  const [from, setFrom] = useState(presets[0].from);
  const [to, setTo] = useState(presets[0].to);
  const { data, isLoading, isError, refetch } = useCashFlowStatement({ from, to });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
        {presets
          .filter((p) => p.id !== 'custom')
          .map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setActivePreset(preset.id);
                setFrom(preset.from);
                setTo(preset.to);
              }}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                activePreset === preset.id
                  ? 'border-cdy-red bg-cdy-red-light text-cdy-red'
                  : 'border-cdy-navy-border text-cdy-muted hover:text-cdy-white',
              )}
            >
              {preset.label}
            </button>
          ))}
        <Input
          type="date"
          className="w-40"
          value={from}
          onChange={(e) => {
            setActivePreset('custom');
            setFrom(e.target.value);
          }}
        />
        <span className="text-cdy-muted">—</span>
        <Input
          type="date"
          className="w-40"
          value={to}
          onChange={(e) => {
            setActivePreset('custom');
            setTo(e.target.value);
          }}
        />
      </div>

      {isLoading && <InvoiceTableSkeleton />}
      {isError && <ErrorBox message="Failed to load cash flow statement." onRetry={() => void refetch()} />}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
              <p className="text-xs text-cdy-muted">Opening operating cash</p>
              <p className="mt-1 text-lg font-semibold"><Money value={data.openingCash.operating} /></p>
              <p className="mt-1 text-xs text-cdy-dim">Reserves: {formatCurrency(data.openingCash.reserves)}</p>
            </div>
            <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
              <p className="text-xs text-cdy-muted">Total inflows</p>
              <p className="mt-1 font-mono text-lg font-semibold text-green-400">
                {formatCurrency(data.totalInflows)}
              </p>
            </div>
            <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
              <p className="text-xs text-cdy-muted">Total outflows</p>
              <p className="mt-1 font-mono text-lg font-semibold text-red-400">
                {formatCurrency(Math.abs(data.totalOutflows))}
              </p>
            </div>
            <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
              <p className="text-xs text-cdy-muted">Closing operating cash</p>
              <p className="mt-1 text-lg font-semibold"><Money value={data.closingCash.operating} /></p>
              <p className="mt-1 text-xs text-cdy-dim">Reserves: {formatCurrency(data.closingCash.reserves)}</p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <StatementSection title="Operating activities" section={data.operating} />
            <StatementSection title="Investing activities" section={data.investing} />
            <StatementSection title="Financing activities" section={data.financing} />
            <StatementSection title="Other" section={data.other} />
          </div>

          <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-cdy-red">
              Reserve movements (internal transfers — not income or expense)
            </h3>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-cdy-muted">Allocated to reserves</span>
                <span className="font-mono text-cdy-white">{formatCurrency(data.reserveMovements.allocatedToReserves)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-cdy-muted">Released from reserves</span>
                <span className="font-mono text-cdy-white">{formatCurrency(data.reserveMovements.releasedFromReserves)}</span>
              </div>
              <div className="flex justify-between border-t border-cdy-navy-border/60 pt-2 font-medium">
                <span className="text-cdy-white">Net moved to reserves</span>
                <Money value={data.reserveMovements.netMovedToReserves} />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy p-4 text-sm">
            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-cdy-muted">Opening operating cash</span>
                <Money value={data.openingCash.operating} />
              </div>
              <div className="flex justify-between">
                <span className="text-cdy-muted">+ Net change before reserves</span>
                <Money value={data.netChangeBeforeReserves} />
              </div>
              <div className="flex justify-between">
                <span className="text-cdy-muted">− Net moved to reserves</span>
                <Money value={-data.reserveMovements.netMovedToReserves} />
              </div>
              <div className="flex justify-between border-t border-cdy-navy-border pt-2 font-semibold">
                <span className="text-cdy-white">Closing operating cash</span>
                <Money value={data.closingCash.operating} />
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-cdy-dim">Closing total incl. reserves</span>
                <span className="font-mono text-cdy-dim">{formatCurrency(data.closingCash.total)}</span>
              </div>
            </div>
            <p
              className={cn(
                'mt-3 flex items-center gap-2 text-xs',
                data.reconciles ? 'text-green-400' : 'text-amber-300',
              )}
            >
              {data.reconciles ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              {data.reconciles
                ? 'Statement reconciles to the ledger cash balances.'
                : 'Statement does not reconcile to the ledger cash balances — check for unsynced or unclassified movements.'}
            </p>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Cash Flow Forecast tab ────────────────────────────────────────

function ForecastSummary({ data, days }: { data: LedgerCashFlowForecast; days: number }): JSX.Element {
  const horizon = data.horizons.find((h) => h.days === days) ?? data.horizons[data.horizons.length - 1];
  const inflowCats = data.byCategory.filter((c) => c.direction === 'IN');
  const outflowCats = data.byCategory.filter((c) => c.direction === 'OUT');
  const closing = horizon?.closing ?? data.openingBalance.operating;

  return (
    <div className="space-y-4">
      {data.shortfall && (
        <div className="rounded-lg border border-cdy-red/40 bg-cdy-red-light p-4">
          <p className="flex items-center gap-2 font-medium text-cdy-red">
            <AlertTriangle className="h-4 w-4" />
            Projected cash shortfall within the next {days} days
          </p>
          <p className="mt-1 text-sm text-cdy-white">
            Lowest projected operating balance: {formatCurrency(data.lowestProjectedOperatingBalance)}
          </p>
          <Button asChild variant="outline" className="mt-3" size="sm">
            <Link href="/finance/reports/ageing">Review Ageing Report</Link>
          </Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Statement-style forecast */}
        <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4 lg:col-span-2">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-cdy-red">
            Next {days} days — operating cash
          </h3>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between font-medium">
              <span className="text-cdy-white">Opening balance (operating cash)</span>
              <Money value={data.openingBalance.operating} />
            </div>

            <p className="pt-3 text-xs uppercase tracking-wide text-cdy-dim">Expected inflows</p>
            {inflowCats.length === 0 ? (
              <p className="pl-3 text-xs text-cdy-dim">None expected</p>
            ) : (
              inflowCats.map((c) => (
                <div key={c.category} className="flex justify-between">
                  <span className="pl-3 text-cdy-muted">{c.label}</span>
                  <span className="font-mono text-green-400">+{formatCurrency(c.amount)}</span>
                </div>
              ))
            )}
            <div className="flex justify-between border-t border-cdy-navy-border/50 pt-1">
              <span className="pl-3 text-cdy-white">Total inflows</span>
              <span className="font-mono text-green-400">+{formatCurrency(horizon?.inflows ?? 0)}</span>
            </div>

            <p className="pt-3 text-xs uppercase tracking-wide text-cdy-dim">Expected outflows</p>
            {outflowCats.length === 0 ? (
              <p className="pl-3 text-xs text-cdy-dim">None expected</p>
            ) : (
              outflowCats.map((c) => (
                <div key={c.category} className="flex justify-between">
                  <span className="pl-3 text-cdy-muted">{c.label}</span>
                  <span className="font-mono text-red-400">−{formatCurrency(c.amount)}</span>
                </div>
              ))
            )}
            <div className="flex justify-between border-t border-cdy-navy-border/50 pt-1">
              <span className="pl-3 text-cdy-white">Total outflows</span>
              <span className="font-mono text-red-400">−{formatCurrency(horizon?.outflows ?? 0)}</span>
            </div>

            <div
              className={cn(
                'mt-3 flex justify-between rounded-md px-3 py-2 font-semibold',
                closing < 0 ? 'bg-cdy-red-light' : 'bg-cdy-navy',
              )}
            >
              <span className="text-cdy-white">Projected closing balance (day {days})</span>
              <Money value={closing} />
            </div>
          </div>
        </div>

        {/* Reserves shown separately */}
        <div className="space-y-4">
          <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-cdy-red">
              Reserves (not included)
            </h3>
            {data.reserves.length === 0 ? (
              <p className="text-sm text-cdy-dim">No reserve balances.</p>
            ) : (
              <div className="space-y-1 text-sm">
                {data.reserves.map((r) => (
                  <div key={r.name} className="flex justify-between">
                    <span className="text-cdy-muted">{r.name}</span>
                    <span className="font-mono text-cdy-white">{formatCurrency(r.balance)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-cdy-navy-border/60 pt-1 font-medium">
                  <span className="text-cdy-white">Total reserved</span>
                  <span className="font-mono text-cdy-white">{formatCurrency(data.openingBalance.reserves)}</span>
                </div>
              </div>
            )}
            <p className="mt-3 text-xs text-cdy-dim">{data.note}</p>
          </div>

          <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-cdy-muted">Horizons</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-cdy-dim">
                  <th className="pb-1 font-medium">Days</th>
                  <th className="pb-1 text-right font-medium">In</th>
                  <th className="pb-1 text-right font-medium">Out</th>
                  <th className="pb-1 text-right font-medium">Closing</th>
                </tr>
              </thead>
              <tbody>
                {data.horizons.map((h) => (
                  <tr key={h.days} className="border-t border-cdy-navy-border/40">
                    <td className="py-1 text-cdy-muted">{h.days}</td>
                    <td className="py-1 text-right font-mono text-green-400">{formatCurrency(h.inflows)}</td>
                    <td className="py-1 text-right font-mono text-red-400">{formatCurrency(h.outflows)}</td>
                    <td className={cn('py-1 text-right font-mono', h.closing < 0 ? 'text-cdy-red' : 'text-cdy-white')}>
                      {formatCurrency(h.closing)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Weekly projection */}
      <div className="overflow-x-auto rounded-lg border border-cdy-navy-border">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-cdy-navy text-xs uppercase text-cdy-muted">
            <tr>
              <th className="px-4 py-3">Week</th>
              <th className="px-4 py-3 text-right">Inflows</th>
              <th className="px-4 py-3 text-right">Outflows</th>
              <th className="px-4 py-3 text-right">Closing (operating)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cdy-navy-border bg-cdy-navy-light">
            {data.weeks.map((w) => (
              <tr key={w.start} className={w.closing < 0 ? 'border-l-2 border-l-cdy-red' : ''}>
                <td className="px-4 py-2 text-cdy-white">
                  {format(new Date(w.start), 'MMM d')} – {format(new Date(w.end), 'MMM d')}
                </td>
                <td className="px-4 py-2 text-right font-mono text-green-400">{formatCurrency(w.inflows)}</td>
                <td className="px-4 py-2 text-right font-mono text-red-400">{formatCurrency(w.outflows)}</td>
                <td className={cn('px-4 py-2 text-right font-mono', w.closing < 0 ? 'text-cdy-red' : 'text-cdy-white')}>
                  {formatCurrency(w.closing)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Itemised */}
      <details className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
        <summary className="cursor-pointer text-sm font-medium text-cdy-white">
          Itemised expected movements ({data.items.length})
        </summary>
        {data.items.length === 0 ? (
          <p className="mt-3 text-sm text-cdy-dim">Nothing scheduled.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="text-left text-cdy-dim">
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 font-medium">Description</th>
                  <th className="pb-2 font-medium">Category</th>
                  <th className="pb-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item, i) => (
                  <tr key={`${item.date}-${item.label}-${i}`} className="border-t border-cdy-navy-border/40">
                    <td className="py-1.5 text-cdy-muted">
                      {format(new Date(item.date), 'MMM d, yyyy')}
                      {item.overdue && <span className="ml-1 text-amber-400">(overdue)</span>}
                    </td>
                    <td className="py-1.5 text-cdy-white">{item.label}</td>
                    <td className="py-1.5 text-cdy-muted">
                      {data.byCategory.find((c) => c.category === item.category)?.label ?? item.category}
                    </td>
                    <td
                      className={cn(
                        'py-1.5 text-right font-mono',
                        item.direction === 'IN' ? 'text-green-400' : 'text-red-400',
                      )}
                    >
                      {item.direction === 'IN' ? '+' : '−'}
                      {formatCurrency(item.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </div>
  );
}

function AdjustmentsPanel(): JSX.Element {
  const queryClient = useQueryClient();
  const { data } = useCashFlowReport({ weeks: 13 });
  const adjustments = data?.adjustments ?? [];
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('OTHER');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [recurrence, setRecurrence] = useState<'NONE' | 'MONTHLY'>('NONE');
  const [endDate, setEndDate] = useState('');

  const direction = ADJUSTMENT_CATEGORIES.find((c) => c.value === category)?.direction ?? 'OUT';

  async function refresh(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['reports', 'cashflow'] }),
      queryClient.invalidateQueries({ queryKey: ['accounting', 'cash-flow-forecast'] }),
    ]);
  }

  async function add(): Promise<void> {
    if (!label.trim() || !(Number(amount) > 0)) {
      toast.error('Label and a positive amount are required');
      return;
    }
    setSaving(true);
    try {
      await api.post('/reports/cashflow/adjustments', {
        label: label.trim(),
        amount: Number(amount),
        direction,
        date,
        category,
        recurrence,
        endDate: recurrence === 'MONTHLY' && endDate ? endDate : undefined,
      });
      toast.success('Adjustment added');
      setOpen(false);
      setLabel('');
      setAmount('');
      setEndDate('');
      await refresh();
    } catch {
      /* interceptor */
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string): Promise<void> {
    try {
      await deleteCashFlowAdjustment(id);
      toast.success('Adjustment deleted');
      await refresh();
    } catch {
      /* interceptor */
    }
  }

  return (
    <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-medium text-cdy-white">Scheduled items (manual adjustments)</h2>
          <p className="text-xs text-cdy-muted">Rent, loan repayments and other known movements not captured elsewhere.</p>
        </div>
        <Button size="sm" onClick={() => setOpen(!open)}>
          + Add item
        </Button>
      </div>
      {open && (
        <div className="mb-4 grid gap-3 rounded-md border border-cdy-navy-border bg-cdy-navy p-4 md:grid-cols-3 lg:grid-cols-6">
          <Input placeholder="Label" value={label} onChange={(e) => setLabel(e.target.value)} />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-10 rounded-md border border-cdy-navy-border bg-cdy-navy-light px-3 text-sm text-cdy-white"
          >
            {ADJUSTMENT_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.direction === 'IN' ? 'IN · ' : 'OUT · '}
                {c.label}
              </option>
            ))}
          </select>
          <Input type="number" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <select
            value={recurrence}
            onChange={(e) => setRecurrence(e.target.value === 'MONTHLY' ? 'MONTHLY' : 'NONE')}
            className="h-10 rounded-md border border-cdy-navy-border bg-cdy-navy-light px-3 text-sm text-cdy-white"
          >
            <option value="NONE">One-off</option>
            <option value="MONTHLY">Monthly</option>
          </select>
          {recurrence === 'MONTHLY' ? (
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              title="End date (optional)"
            />
          ) : (
            <span />
          )}
          <Button onClick={() => void add()} disabled={saving} className="lg:col-span-6 lg:justify-self-end">
            {saving ? 'Saving…' : 'Add'}
          </Button>
        </div>
      )}
      {adjustments.length === 0 ? (
        <p className="text-sm text-cdy-muted">No manual adjustments.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-xs text-cdy-muted">
                <th className="pb-2">Label</th>
                <th className="pb-2">Direction</th>
                <th className="pb-2 text-right">Amount</th>
                <th className="pb-2">Date</th>
                <th className="pb-2" />
              </tr>
            </thead>
            <tbody>
              {adjustments.map((adj) => (
                <tr key={adj.id} className="border-t border-cdy-navy-border">
                  <td className="py-2 text-cdy-white">{adj.label}</td>
                  <td className="py-2 text-cdy-muted">{adj.direction}</td>
                  <td className="py-2 text-right font-mono text-cdy-white">{formatCurrency(adj.amount)}</td>
                  <td className="py-2 text-cdy-muted">{format(new Date(adj.date), 'MMM d, yyyy')}</td>
                  <td className="py-2 text-right">
                    <Button variant="ghost" size="sm" onClick={() => void remove(adj.id)}>
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ForecastTab(): JSX.Element {
  const [days, setDays] = useState<30 | 60 | 90>(90);
  const { data, isLoading, isError, refetch } = useLedgerCashFlowForecast(days);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
        <span className="text-sm text-cdy-muted">Horizon</span>
        <div className="flex overflow-hidden rounded-md border border-cdy-navy-border">
          {([30, 60, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={cn(
                'px-4 py-1.5 text-sm',
                days === d ? 'bg-cdy-red-light text-cdy-red' : 'text-cdy-muted hover:text-cdy-white',
              )}
            >
              {d} days
            </button>
          ))}
        </div>
        {data && (
          <span className="text-xs text-cdy-dim">As of {format(new Date(data.asOf), 'MMM d, yyyy')}</span>
        )}
      </div>

      {isLoading && <InvoiceTableSkeleton />}
      {isError && <ErrorBox message="Failed to load cash flow forecast." onRetry={() => void refetch()} />}
      {data && <ForecastSummary data={data} days={days} />}

      <PermissionGate feature="finance.reports" action="write">
        <AdjustmentsPanel />
      </PermissionGate>
    </div>
  );
}

export default function CashFlowPage(): JSX.Element {
  const [tab, setTab] = useState<'statement' | 'forecast'>('statement');

  return (
    <FeatureReadGate feature="finance.reports" featureName="Financial Reports">
      <div className="space-y-6">
        <div>
          <p className="text-sm text-cdy-muted">
            <Link href="/finance/reports" className="hover:text-cdy-white">
              Reports
            </Link>{' '}
            / Cash Flow
          </p>
          <h1 className="text-2xl font-semibold text-cdy-white">Cash Flow</h1>
        </div>

        <div className="flex gap-1 border-b border-cdy-navy-border">
          {([
            ['statement', 'Cash Flow Statement'],
            ['forecast', 'Cash Flow Forecast'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                '-mb-px border-b-2 px-4 py-2 text-sm transition-colors',
                tab === key
                  ? 'border-cdy-red text-cdy-white'
                  : 'border-transparent text-cdy-muted hover:text-cdy-white',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'statement' ? <StatementTab /> : <ForecastTab />}
      </div>
    </FeatureReadGate>
  );
}
