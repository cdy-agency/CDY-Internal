'use client';

import { Fragment, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { Printer } from 'lucide-react';
import { useLedgerProfitAndLoss, type LineGroup } from '@/hooks/useAccounting';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { EmptyReport } from '@/components/finance/reports/EmptyReport';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { buildPlPresets } from '@/lib/reportDates';
import { formatCurrency, cn } from '@/lib/utils';
import { FeatureReadGate } from '@/components/FeatureReadGate';

const presets = buildPlPresets();

function changePct(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Number((((current - previous) / Math.abs(previous)) * 100).toFixed(1));
}

function Change({
  current,
  previous,
  higherIsBetter = true,
}: {
  current: number;
  previous: number;
  higherIsBetter?: boolean;
}): JSX.Element {
  const pct = changePct(current, previous);
  if (pct === null) return <span className="text-cdy-muted">new</span>;
  if (pct === 0) return <span className="text-cdy-muted">0%</span>;
  const good = higherIsBetter ? pct > 0 : pct < 0;
  return (
    <span className={good ? 'text-[var(--cdy-success)]' : 'text-[var(--cdy-danger)]'}>
      {pct > 0 ? '↑' : '↓'} {Math.abs(pct)}%
    </span>
  );
}

interface TableRow {
  label: string;
  current: number;
  previous?: number;
  kind: 'line' | 'subtotal' | 'total' | 'highlight';
  higherIsBetter?: boolean;
}

function groupRows(title: string, group: LineGroup, showWhenEmpty = false): TableRow[] {
  if (group.lines.length === 0 && !showWhenEmpty) return [];
  return [
    ...group.lines.map<TableRow>((l) => ({ label: l.label, current: l.amount, kind: 'line' })),
    { label: title, current: group.total, kind: 'subtotal' },
  ];
}

export default function ProfitAndLossPage(): JSX.Element {
  const [activePreset, setActivePreset] = useState(presets[0].id);
  const [from, setFrom] = useState(presets[0].from);
  const [to, setTo] = useState(presets[0].to);
  const { data, isLoading, isError, refetch } = useLedgerProfitAndLoss({ from, to });

  const sections: { title: string; rows: TableRow[] }[] = data
    ? [
        {
          title: 'Revenue (by income category)',
          rows: [
            ...data.revenue.lines.map<TableRow>((l) => ({
              label: l.label,
              current: l.amount,
              kind: 'line',
            })),
            {
              label: 'TOTAL REVENUE',
              current: data.revenue.total,
              previous: data.comparison.revenue,
              kind: 'total',
            },
          ],
        },
        {
          title: 'Bad debts (invoices written off)',
          rows: [
            ...data.badDebts.lines.map<TableRow>((l) => ({ label: l.label, current: -l.amount, kind: 'line' })),
            {
              label: 'Less: bad debts',
              current: -data.badDebts.total,
              previous: data.comparison.badDebts !== undefined ? -data.comparison.badDebts : undefined,
              kind: 'subtotal',
            },
            { label: 'REVENUE AFTER BAD DEBTS', current: data.revenueAfterBadDebts, kind: 'total' },
          ],
        },
        {
          title: 'Running costs',
          rows: [
            ...groupRows('Payroll & staff costs', data.expenses.payroll),
            ...groupRows('Operating expenses', data.expenses.operating),
            ...groupRows('Depreciation', data.expenses.depreciation),
            {
              label: 'TOTAL RUNNING COSTS',
              current: data.expenses.total,
              previous: data.comparison.expenses,
              kind: 'total',
              higherIsBetter: false,
            },
            { label: 'OPERATING PROFIT', current: data.operatingProfit, kind: 'highlight' },
          ],
        },
        {
          title: 'Other income',
          rows: [
            ...data.otherIncome.lines.map<TableRow>((l) => ({
              label: l.label,
              current: l.amount,
              kind: 'line',
            })),
            { label: 'Total other income', current: data.otherIncome.total, kind: 'subtotal' },
            {
              label: 'NET INCOME (NET PROFIT)',
              current: data.netProfit,
              previous: data.comparison.netProfit,
              kind: 'highlight',
            },
          ],
        },
      ]
    : [];

  const isEmpty =
    !!data &&
    data.revenue.total === 0 &&
    data.expenses.total === 0 &&
    data.badDebts.total === 0 &&
    data.otherIncome.total === 0 &&
    data.comparison.revenue === 0 &&
    data.comparison.expenses === 0;

  return (
    <FeatureReadGate feature="finance.reports" featureName="Financial Reports">
      <div className="space-y-4">
        <nav className="text-sm text-cdy-muted">
          <Link href="/finance" className="hover:text-cdy-white">Finance</Link>
          <span className="mx-2">/</span>
          <Link href="/finance/reports" className="hover:text-cdy-white">Reports</Link>
          <span className="mx-2">/</span>
          <span className="text-cdy-white">Profit & Loss</span>
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
          <div className="flex flex-wrap items-center gap-2">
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
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print
          </Button>
        </div>

        {isLoading && <InvoiceTableSkeleton />}
        {isError && (
          <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
            <p className="text-sm text-[var(--cdy-danger)]">Failed to load report</p>
            <button
              onClick={() => void refetch()}
              className="text-sm text-cdy-muted underline hover:text-cdy-white"
            >
              Retry
            </button>
          </div>
        )}
        {!isLoading && isEmpty && <EmptyReport />}

        {data && !isEmpty && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'Revenue', value: data.revenue.total, prev: data.comparison.revenue, better: true },
                {
                  label: 'Bad debts',
                  value: data.badDebts.total,
                  prev: data.comparison.badDebts ?? 0,
                  better: false,
                },
                { label: 'Running costs', value: data.expenses.total, prev: data.comparison.expenses, better: false },
                { label: 'Net income (profit)', value: data.netProfit, prev: data.comparison.netProfit, better: true },
              ].map((c) => (
                <div key={c.label} className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
                  <p className="text-xs text-cdy-muted">{c.label}</p>
                  <p
                    className={cn(
                      'mt-1 font-mono text-xl font-semibold',
                      c.value < 0 ? 'text-orange-400' : 'text-cdy-white',
                    )}
                  >
                    {formatCurrency(c.value)}
                  </p>
                  <p className="mt-1 text-xs text-cdy-muted">
                    Prev: {formatCurrency(c.prev)} ·{' '}
                    <Change current={c.value} previous={c.prev} higherIsBetter={c.better} />
                  </p>
                </div>
              ))}
              <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
                <p className="text-xs text-cdy-muted">Net margin</p>
                <p className="mt-1 font-mono text-xl font-semibold text-cdy-white">
                  {data.netMargin.toFixed(1)}%
                </p>
                <p className="mt-1 text-xs text-cdy-muted">Net profit ÷ revenue</p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-cdy-navy-border">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-cdy-navy-border bg-cdy-navy-light text-left text-cdy-muted">
                    <th className="px-4 py-3 font-medium" />
                    <th className="px-4 py-3 text-right font-medium">
                      {format(new Date(data.period.from), 'MMM d')} –{' '}
                      {format(new Date(data.period.to), 'MMM d, yyyy')}
                    </th>
                    <th className="px-4 py-3 text-right font-medium">
                      Previous ({format(new Date(data.previousPeriod.from), 'MMM d')} –{' '}
                      {format(new Date(data.previousPeriod.to), 'MMM d, yyyy')})
                    </th>
                    <th className="px-4 py-3 text-right font-medium">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {sections.map((section) => (
                    <Fragment key={section.title}>
                      <tr>
                        <td
                          colSpan={4}
                          className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-cdy-muted"
                        >
                          {section.title}
                        </td>
                      </tr>
                      {section.rows.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-8 py-2 text-xs text-cdy-dim">
                            None in this period
                          </td>
                        </tr>
                      )}
                      {section.rows.map((row, i) => (
                        <tr
                          key={`${section.title}-${row.label}-${i}`}
                          className={cn(
                            'border-b border-cdy-navy-border/50',
                            row.kind === 'total' && 'bg-cdy-navy font-medium',
                            row.kind === 'highlight' &&
                              'border-l-2 border-l-cdy-red bg-cdy-navy-border/30 font-semibold',
                          )}
                        >
                          <td
                            className={cn(
                              'px-4 py-2.5 text-cdy-white',
                              row.kind === 'line' && 'pl-10 text-cdy-muted',
                              row.kind === 'subtotal' && 'pl-6',
                            )}
                          >
                            {row.label}
                          </td>
                          <td
                            className={cn(
                              'px-4 py-2.5 text-right font-mono text-cdy-white',
                              row.kind === 'line' && 'text-cdy-muted',
                              row.kind === 'highlight' &&
                                (row.current >= 0
                                  ? 'text-[var(--cdy-success)]'
                                  : 'text-[var(--cdy-danger)]'),
                            )}
                          >
                            {formatCurrency(row.current)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-cdy-muted">
                            {row.previous !== undefined ? formatCurrency(row.previous) : ''}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {row.previous !== undefined && (
                              <Change
                                current={row.current}
                                previous={row.previous}
                                higherIsBetter={row.higherIsBetter ?? true}
                              />
                            )}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            {data.notes.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-xs text-cdy-dim">
                {data.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </FeatureReadGate>
  );
}
