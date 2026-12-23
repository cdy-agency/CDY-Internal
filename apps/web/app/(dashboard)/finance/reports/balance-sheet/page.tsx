'use client';

import { useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { AlertTriangle, CheckCircle2, Printer } from 'lucide-react';
import { useLedgerBalanceSheet, type LedgerLine } from '@/hooks/useAccounting';
import { formatCurrency, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { FeatureReadGate } from '@/components/FeatureReadGate';

function Row({
  label,
  amount,
  indent = 1,
  muted = false,
  bold = false,
  href,
}: {
  label: string;
  amount: number;
  indent?: 0 | 1 | 2;
  muted?: boolean;
  bold?: boolean;
  href?: string;
}): JSX.Element {
  const pad = indent === 0 ? '' : indent === 1 ? 'pl-4' : 'pl-8';
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 py-1 text-sm',
        bold && 'font-semibold',
      )}
    >
      {href ? (
        <Link href={href} className={cn(pad, 'text-cdy-muted hover:text-cdy-red')}>
          {label}
        </Link>
      ) : (
        <span className={cn(pad, muted ? 'text-cdy-dim' : bold ? 'text-cdy-white' : 'text-cdy-muted')}>
          {label}
        </span>
      )}
      <span
        className={cn(
          'font-mono',
          muted ? 'text-cdy-dim' : 'text-cdy-white',
          amount < 0 && !muted && 'text-orange-400',
        )}
      >
        {formatCurrency(amount)}
      </span>
    </div>
  );
}

function LineGroup({
  title,
  lines,
  emptyLabel,
  href,
}: {
  title: string;
  lines: LedgerLine[];
  emptyLabel?: string;
  href?: string;
}): JSX.Element | null {
  const total = lines.reduce((s, l) => s + l.amount, 0);
  if (lines.length === 0) {
    if (!emptyLabel) return null;
    return <Row label={`${title} — ${emptyLabel}`} amount={0} muted />;
  }
  if (lines.length === 1) {
    return <Row label={lines[0].label === title ? title : `${title}: ${lines[0].label}`} amount={lines[0].amount} href={href} />;
  }
  return (
    <div>
      <Row label={title} amount={total} href={href} />
      {lines.map((l) => (
        <Row key={l.code} label={l.label} amount={l.amount} indent={2} muted />
      ))}
    </div>
  );
}

function Subtotal({ label, amount }: { label: string; amount: number }): JSX.Element {
  return (
    <div className="mt-1 flex justify-between border-t border-cdy-navy-border/60 pt-2 text-sm font-medium">
      <span className="text-cdy-white">{label}</span>
      <span className="font-mono text-cdy-white">{formatCurrency(amount)}</span>
    </div>
  );
}

function SectionTitle({ children }: { children: string }): JSX.Element {
  return (
    <h3 className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wider text-cdy-dim first:mt-0">
      {children}
    </h3>
  );
}

export default function BalanceSheetPage(): JSX.Element {
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const { data, isLoading, isError, refetch } = useLedgerBalanceSheet(date || undefined);

  const cur = data?.assets.current;
  const sumLines = (lines: LedgerLine[]): number => lines.reduce((s, l) => s + l.amount, 0);
  const totalCurrent = cur
    ? sumLines(cur.cashOnHand) +
      sumLines(cur.bankBalances) +
      sumLines(cur.reserveAccounts) +
      sumLines(cur.accountsReceivable) +
      sumLines(cur.staffAdvances) +
      sumLines(cur.vatRecoverable)
    : 0;
  const fixedCost = data ? data.assets.fixedAssets.reduce((s, f) => s + f.cost, 0) : 0;
  const fixedDep = data
    ? data.assets.fixedAssets.reduce((s, f) => s + f.accumulatedDepreciation, 0)
    : 0;

  return (
    <FeatureReadGate feature="finance.reports" featureName="Financial Reports">
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-cdy-muted">
              <Link href="/finance/reports" className="hover:text-cdy-white">
                Reports
              </Link>{' '}
              / Balance Sheet
            </p>
            <h1 className="text-2xl font-semibold text-cdy-white">Balance Sheet</h1>
            <p className="mt-1 text-xs text-cdy-muted">
              Generated automatically from the general ledger.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm text-cdy-muted" htmlFor="bs-asof">
              As of
            </label>
            <Input
              id="bs-asof"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-44"
            />
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print
            </Button>
          </div>
        </div>

        {isLoading && <InvoiceTableSkeleton />}
        {isError && (
          <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
            <p className="text-sm text-[var(--cdy-danger)]">Failed to load balance sheet.</p>
            <button
              onClick={() => void refetch()}
              className="text-sm text-cdy-muted underline hover:text-cdy-white"
            >
              Retry
            </button>
          </div>
        )}

        {data && cur && (
          <>
            {/* Balance check */}
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3',
                data.balanced
                  ? 'border-green-500/30 bg-green-950/20'
                  : 'border-[var(--cdy-danger)]/40 bg-[var(--cdy-danger)]/10',
              )}
            >
              <div className="flex items-center gap-2 text-sm">
                {data.balanced ? (
                  <CheckCircle2 className="h-4 w-4 text-green-400" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-[var(--cdy-danger)]" />
                )}
                <span className={data.balanced ? 'text-green-300' : 'text-[var(--cdy-danger)]'}>
                  {data.balanced
                    ? 'Balanced: Assets = Liabilities + Equity'
                    : `Out of balance by ${formatCurrency(data.difference)}`}
                </span>
              </div>
              <p className="font-mono text-xs text-cdy-muted">
                {formatCurrency(data.assets.totalAssets)} = {formatCurrency(data.liabilities.totalLiabilities)} +{' '}
                {formatCurrency(data.equity.totalEquity)}
              </p>
            </div>

            {data.warnings.length > 0 && (
              <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-4 py-3">
                {data.warnings.map((w) => (
                  <p key={w} className="flex items-start gap-2 text-sm text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    {w}
                  </p>
                ))}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'Cash & bank (incl. reserves)', value: data.assets.totals.cashAndBank },
                { label: 'Reserved money', value: data.assets.totals.reserved },
                { label: 'Operating cash', value: data.assets.totals.operatingCash },
                { label: 'Fixed assets (NBV)', value: data.assets.totals.fixedAssetsNbv },
              ].map((c) => (
                <div
                  key={c.label}
                  className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4"
                >
                  <p className="text-xs text-cdy-muted">{c.label}</p>
                  <p
                    className={cn(
                      'mt-1 font-mono text-lg font-semibold',
                      c.value < 0 ? 'text-orange-400' : 'text-cdy-white',
                    )}
                  >
                    {formatCurrency(c.value)}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              {/* ASSETS */}
              <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4 sm:p-6">
                <h2 className="mb-3 text-sm font-semibold tracking-wider text-cdy-red">ASSETS</h2>

                <SectionTitle>Current assets</SectionTitle>
                <LineGroup title="Cash on hand" lines={cur.cashOnHand} emptyLabel="none recorded" />
                {cur.bankBalances.length === 0 ? (
                  <Row label="Bank accounts — none recorded" amount={0} muted />
                ) : (
                  cur.bankBalances.map((l) => <Row key={l.code} label={l.label} amount={l.amount} />)
                )}
                {cur.reserveAccounts.map((l) => (
                  <Row key={l.code} label={l.label} amount={l.amount} />
                ))}
                <LineGroup
                  title="Accounts receivable"
                  lines={cur.accountsReceivable}
                  emptyLabel="none"
                  href="/finance/reports/ageing"
                />
                <LineGroup title="Staff advances" lines={cur.staffAdvances} emptyLabel="none" />
                <LineGroup title="Input VAT recoverable" lines={cur.vatRecoverable} emptyLabel="none" />
                <Subtotal label="Total current assets" amount={totalCurrent} />

                <SectionTitle>Fixed assets (net book value)</SectionTitle>
                {data.assets.fixedAssets.length === 0 ? (
                  <Row label="No fixed assets registered" amount={0} muted />
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[420px] text-sm">
                        <thead>
                          <tr className="text-left text-xs text-cdy-dim">
                            <th className="py-1 pl-4 font-medium">Category</th>
                            <th className="py-1 text-right font-medium">Cost</th>
                            <th className="py-1 text-right font-medium">Acc. depreciation</th>
                            <th className="py-1 text-right font-medium">NBV</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.assets.fixedAssets.map((f) => (
                            <tr key={f.code}>
                              <td className="py-1 pl-4 text-cdy-muted">
                                <Link href="/finance/assets" className="hover:text-cdy-red">
                                  {f.label}
                                </Link>
                              </td>
                              <td className="py-1 text-right font-mono text-cdy-white">
                                {formatCurrency(f.cost)}
                              </td>
                              <td className="py-1 text-right font-mono text-cdy-muted">
                                ({formatCurrency(f.accumulatedDepreciation)})
                              </td>
                              <td className="py-1 text-right font-mono text-cdy-white">
                                {formatCurrency(f.amount)}
                              </td>
                            </tr>
                          ))}
                          {data.assets.fixedAssets.length > 1 && (
                            <tr className="border-t border-cdy-navy-border/60 text-xs">
                              <td className="py-1 pl-4 text-cdy-dim">All categories</td>
                              <td className="py-1 text-right font-mono text-cdy-dim">
                                {formatCurrency(fixedCost)}
                              </td>
                              <td className="py-1 text-right font-mono text-cdy-dim">
                                ({formatCurrency(fixedDep)})
                              </td>
                              <td className="py-1 text-right font-mono text-cdy-dim">
                                {formatCurrency(data.assets.totals.fixedAssetsNbv)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                <Subtotal label="Total fixed assets" amount={data.assets.totals.fixedAssetsNbv} />

                {data.assets.otherAssets.length > 0 && (
                  <>
                    <SectionTitle>Other assets</SectionTitle>
                    {data.assets.otherAssets.map((l) => (
                      <Row key={l.code} label={l.label} amount={l.amount} />
                    ))}
                  </>
                )}

                <div className="mt-4 flex justify-between border-t-2 border-cdy-navy-border pt-3 font-semibold">
                  <span className="text-cdy-white">TOTAL ASSETS</span>
                  <span className="font-mono text-cdy-white">
                    {formatCurrency(data.assets.totalAssets)}
                  </span>
                </div>
              </div>

              {/* LIABILITIES + EQUITY */}
              <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4 sm:p-6">
                <h2 className="mb-3 text-sm font-semibold tracking-wider text-cdy-red">LIABILITIES</h2>
                <LineGroup title="Bank loans" lines={data.liabilities.bankLoans} emptyLabel="none" />
                <LineGroup
                  title="Supplier payables"
                  lines={data.liabilities.supplierPayables}
                  emptyLabel="none"
                  href="/finance/bills"
                />
                <LineGroup title="Salaries payable" lines={data.liabilities.salariesPayable} emptyLabel="none" />
                <LineGroup
                  title="Payroll deductions (PAYE, RSSB…)"
                  lines={data.liabilities.payrollDeductions}
                  emptyLabel="none"
                />
                <LineGroup
                  title="VAT payable"
                  lines={data.liabilities.vatPayable}
                  emptyLabel="none"
                  href="/finance/vat"
                />
                <LineGroup title="Other liabilities" lines={data.liabilities.otherLiabilities} />
                <div className="mt-2 flex justify-between border-t-2 border-cdy-navy-border pt-3 font-semibold">
                  <span className="text-cdy-white">TOTAL LIABILITIES</span>
                  <span className="font-mono text-cdy-white">
                    {formatCurrency(data.liabilities.totalLiabilities)}
                  </span>
                </div>

                <h2 className="mb-3 mt-8 text-sm font-semibold tracking-wider text-cdy-red">EQUITY</h2>
                <Row label="Owner's capital" amount={data.equity.ownersCapital} />
                <Row label="Opening balances" amount={data.equity.openingBalances} />
                <Row label="Retained earnings (prior years)" amount={data.equity.retainedEarnings} />
                <Row label="Current year profit" amount={data.equity.currentYearProfit} />
                <Row label="Accumulated profits" amount={data.equity.accumulatedProfits} muted />
                <div className="mt-2 flex justify-between border-t-2 border-cdy-navy-border pt-3 font-semibold">
                  <span className="text-cdy-white">TOTAL EQUITY</span>
                  <span
                    className={cn(
                      'font-mono',
                      data.equity.totalEquity < 0 ? 'text-orange-400' : 'text-cdy-white',
                    )}
                  >
                    {formatCurrency(data.equity.totalEquity)}
                  </span>
                </div>

                <div className="mt-6 flex justify-between rounded-md bg-cdy-navy px-3 py-3 font-semibold">
                  <span className="text-cdy-white">LIABILITIES + EQUITY</span>
                  <span className="font-mono text-cdy-white">
                    {formatCurrency(data.totalLiabilitiesAndEquity)}
                  </span>
                </div>
              </div>
            </div>

            <p className="text-xs text-cdy-dim">
              As of {format(new Date(data.asOf), 'MMMM d, yyyy')}. Reserve accounts are part of cash
              & bank but are not available operating cash. Fixed assets are shown at cost less
              accumulated depreciation.
            </p>
          </>
        )}
      </div>
    </FeatureReadGate>
  );
}
