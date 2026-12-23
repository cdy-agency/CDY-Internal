'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format, startOfYear } from 'date-fns';
import { Download, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  useVatPortal,
  useVatTransactions,
  useVatPayments,
  downloadVatCsv,
  type VatExportKind,
  type VatTransaction,
} from '@/hooks/useAccounting';
import { buildPlPresets } from '@/lib/reportDates';
import { formatCurrency, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { FeatureReadGate } from '@/components/FeatureReadGate';
import { PermissionGate } from '@/components/PermissionGate';

const presets = [
  ...buildPlPresets().filter((p) => p.id !== 'custom'),
  {
    id: 'this-year',
    label: 'This Year',
    from: format(startOfYear(new Date()), 'yyyy-MM-dd'),
    to: format(new Date(), 'yyyy-MM-dd'),
  },
];

const EXPORTS: { kind: VatExportKind; label: string }[] = [
  { kind: 'summary', label: 'Summary' },
  { kind: 'transactions', label: 'All records' },
  { kind: 'output', label: 'Output VAT' },
  { kind: 'input', label: 'Input VAT' },
  { kind: 'payments', label: 'Payments' },
];

const SOURCE_LABEL: Record<VatTransaction['source'], string> = {
  INVOICE: 'Invoice',
  CREDIT_NOTE: 'Credit note',
  DIRECT_INCOME: 'Direct income',
  EXPENSE: 'Expense',
  BILL: 'Bill',
};

const STATUS_CLASS: Record<VatTransaction['status'], string> = {
  PAID: 'bg-green-500/15 text-green-400',
  PENDING: 'bg-amber-500/15 text-amber-300',
  UNPAID: 'bg-cdy-red/15 text-cdy-red',
};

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

export default function VatPortalPage(): JSX.Element {
  const [activePreset, setActivePreset] = useState('this-quarter');
  const initial = presets.find((p) => p.id === 'this-quarter') ?? presets[0];
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [granularity, setGranularity] = useState<'month' | 'quarter'>('month');
  const [direction, setDirection] = useState<'ALL' | 'OUTPUT' | 'INPUT'>('ALL');
  const [exporting, setExporting] = useState<VatExportKind | null>(null);

  const portal = useVatPortal({ from, to, granularity });
  const txs = useVatTransactions({ from, to });
  const payments = useVatPayments({ from, to });

  const records = useMemo(
    () => (txs.data ?? []).filter((t) => direction === 'ALL' || t.direction === direction),
    [txs.data, direction],
  );

  async function handleExport(kind: VatExportKind): Promise<void> {
    setExporting(kind);
    try {
      await downloadVatCsv(kind, { from, to, granularity });
    } catch {
      toast.error('Failed to export CSV');
    } finally {
      setExporting(null);
    }
  }

  const s = portal.data?.summary;

  const cards = s
    ? [
        { label: 'Total taxable sales', value: s.totalTaxableSales, hint: 'Excl. VAT' },
        { label: 'Output VAT charged', value: s.outputVatCharged, hint: 'On invoices issued' },
        {
          label: 'Output VAT collected',
          value: s.outputVatCollected,
          hint: `${formatCurrency(s.outputVatUncollected)} not yet collected`,
        },
        {
          label: 'Input VAT (eligible)',
          value: s.eligibleInputVat,
          hint: s.ineligibleInputVat ? `${formatCurrency(s.ineligibleInputVat)} ineligible` : 'Recoverable',
        },
        { label: 'Net VAT payable', value: s.netVatPayable, hint: 'Output − eligible input', strong: true },
        { label: 'VAT paid', value: s.vatPaid, hint: 'Remitted in period' },
        {
          label: 'Outstanding VAT',
          value: s.outstandingVatObligations,
          hint: `Ledger balance today · period balance ${formatCurrency(s.balanceForPeriod)}`,
          strong: true,
        },
      ]
    : [];

  return (
    <FeatureReadGate feature="finance.tax" featureName="VAT Tax Portal">
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-cdy-white">VAT Tax Portal</h1>
            <p className="mt-1 text-sm text-cdy-muted">
              Output VAT on sales, recoverable input VAT on purchases, and what is owed to RRA
              {portal.data ? ` (standard rate ${portal.data.standardRate}%)` : ''}.
            </p>
          </div>
          <PermissionGate feature="finance.tax" action="write">
            <Button asChild variant="outline">
              <Link href="/finance/reports/tax">Record VAT payment</Link>
            </Button>
          </PermissionGate>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
          <div className="flex flex-wrap items-center gap-2">
            {presets.map((preset) => (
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
          <div className="flex overflow-hidden rounded-md border border-cdy-navy-border">
            {(['month', 'quarter'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={cn(
                  'px-3 py-1.5 text-xs',
                  granularity === g ? 'bg-cdy-red-light text-cdy-red' : 'text-cdy-muted hover:text-cdy-white',
                )}
              >
                {g === 'month' ? 'Monthly' : 'Quarterly'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-cdy-muted">Export CSV:</span>
          {EXPORTS.map((e) => (
            <Button
              key={e.kind}
              variant="outline"
              size="sm"
              disabled={exporting !== null}
              onClick={() => void handleExport(e.kind)}
            >
              {exporting === e.kind ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
              {e.label}
            </Button>
          ))}
        </div>

        {/* Summary */}
        {portal.isLoading && <InvoiceTableSkeleton />}
        {portal.isError && <ErrorBox message="Failed to load VAT summary." onRetry={() => void portal.refetch()} />}
        {s && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((c) => (
              <div
                key={c.label}
                className={cn(
                  'rounded-lg border bg-cdy-navy-light p-4',
                  c.strong ? 'border-cdy-red/40' : 'border-cdy-navy-border',
                )}
              >
                <p className="text-xs text-cdy-muted">{c.label}</p>
                <p
                  className={cn(
                    'mt-1 font-mono text-xl font-semibold',
                    c.strong && c.value > 0 ? 'text-cdy-red' : 'text-cdy-white',
                  )}
                >
                  {formatCurrency(c.value)}
                </p>
                <p className="mt-1 text-[11px] text-cdy-dim">{c.hint}</p>
              </div>
            ))}
          </div>
        )}

        {/* Period breakdown */}
        {portal.data && (
          <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light">
            <h2 className="border-b border-cdy-navy-border px-4 py-3 text-sm font-semibold text-cdy-white">
              {granularity === 'month' ? 'Monthly' : 'Quarterly'} breakdown
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="bg-cdy-navy text-left text-xs uppercase text-cdy-muted">
                  <tr>
                    <th className="px-4 py-2">Period</th>
                    <th className="px-4 py-2 text-right">Taxable sales</th>
                    <th className="px-4 py-2 text-right">Output charged</th>
                    <th className="px-4 py-2 text-right">Output collected</th>
                    <th className="px-4 py-2 text-right">Input (eligible)</th>
                    <th className="px-4 py-2 text-right">Net payable</th>
                    <th className="px-4 py-2 text-right">Paid</th>
                    <th className="px-4 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {portal.data.breakdown.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-cdy-muted">
                        No periods in range.
                      </td>
                    </tr>
                  )}
                  {portal.data.breakdown.map((b) => (
                    <tr key={b.period} className="border-t border-cdy-navy-border/40">
                      <td className="px-4 py-2 text-cdy-white">{b.label}</td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-white">{formatCurrency(b.totalTaxableSales)}</td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-white">{formatCurrency(b.outputVatCharged)}</td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-muted">{formatCurrency(b.outputVatCollected)}</td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-muted">{formatCurrency(b.eligibleInputVat)}</td>
                      <td className="px-4 py-2 text-right font-mono font-medium text-cdy-white">{formatCurrency(b.netVatPayable)}</td>
                      <td className="px-4 py-2 text-right font-mono text-green-400">{formatCurrency(b.vatPaid)}</td>
                      <td
                        className={cn(
                          'px-4 py-2 text-right font-mono font-medium',
                          b.balanceForPeriod > 0 ? 'text-cdy-red' : 'text-cdy-white',
                        )}
                      >
                        {formatCurrency(b.balanceForPeriod)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* VAT records */}
        <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cdy-navy-border px-4 py-3">
            <h2 className="text-sm font-semibold text-cdy-white">VAT records</h2>
            <div className="flex overflow-hidden rounded-md border border-cdy-navy-border">
              {([
                ['ALL', 'All'],
                ['OUTPUT', 'Output (sales)'],
                ['INPUT', 'Input (purchases)'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDirection(key)}
                  className={cn(
                    'px-3 py-1 text-xs',
                    direction === key ? 'bg-cdy-red-light text-cdy-red' : 'text-cdy-muted hover:text-cdy-white',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {txs.isLoading && (
            <div className="p-4">
              <InvoiceTableSkeleton />
            </div>
          )}
          {txs.isError && (
            <div className="p-4">
              <ErrorBox message="Failed to load VAT records." onRetry={() => void txs.refetch()} />
            </div>
          )}
          {txs.data && records.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-cdy-muted">No VAT records in this period.</p>
          )}
          {records.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-sm">
                <thead className="bg-cdy-navy text-left text-xs uppercase text-cdy-muted">
                  <tr>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2">Client / supplier</th>
                    <th className="px-4 py-2">Invoice #</th>
                    <th className="px-4 py-2">Date</th>
                    <th className="px-4 py-2 text-right">Taxable</th>
                    <th className="px-4 py-2 text-right">Rate</th>
                    <th className="px-4 py-2 text-right">VAT</th>
                    <th className="px-4 py-2 text-right">Total</th>
                    <th className="px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((t) => (
                    <tr key={`${t.source}-${t.sourceId}`} className="border-t border-cdy-navy-border/40">
                      <td className="px-4 py-2">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[11px] font-medium',
                            t.direction === 'OUTPUT' ? 'bg-blue-500/15 text-blue-300' : 'bg-violet-500/15 text-violet-300',
                          )}
                        >
                          {t.direction === 'OUTPUT' ? 'Output' : 'Input'}
                        </span>
                        <span className="ml-2 text-[11px] text-cdy-dim">{SOURCE_LABEL[t.source]}</span>
                      </td>
                      <td className="px-4 py-2 text-cdy-white">{t.party}</td>
                      <td className="px-4 py-2 font-mono text-xs text-cdy-muted">
                        {t.source === 'INVOICE' ? (
                          <Link href={`/finance/invoices/${t.sourceId}`} className="text-cdy-red hover:underline">
                            {t.invoiceNumber ?? '—'}
                          </Link>
                        ) : (
                          t.invoiceNumber ?? '—'
                        )}
                      </td>
                      <td className="px-4 py-2 text-cdy-muted">{format(new Date(t.date), 'MMM d, yyyy')}</td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-white">{formatCurrency(t.taxableAmount)}</td>
                      <td className="px-4 py-2 text-right text-cdy-muted">{t.vatRate}%</td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-white">
                        {formatCurrency(t.vatAmount)}
                        {t.direction === 'OUTPUT' && t.vatCollected !== undefined && t.vatCollected !== t.vatAmount && (
                          <span className="block text-[11px] text-cdy-dim">
                            collected {formatCurrency(t.vatCollected)}
                          </span>
                        )}
                        {t.direction === 'INPUT' && t.recoverable === false && (
                          <span className="block text-[11px] text-amber-300">not recoverable</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-white">{formatCurrency(t.totalAmount)}</td>
                      <td className="px-4 py-2">
                        <span className={cn('rounded-full px-2 py-0.5 text-[11px]', STATUS_CLASS[t.status])}>
                          {t.status.toLowerCase()}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Payment history */}
        <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light">
          <h2 className="border-b border-cdy-navy-border px-4 py-3 text-sm font-semibold text-cdy-white">
            VAT payment history
          </h2>
          {payments.isLoading && (
            <div className="p-4">
              <InvoiceTableSkeleton />
            </div>
          )}
          {payments.isError && (
            <div className="p-4">
              <ErrorBox message="Failed to load VAT payments." onRetry={() => void payments.refetch()} />
            </div>
          )}
          {payments.data && payments.data.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-cdy-muted">No VAT payments recorded in this period.</p>
          )}
          {payments.data && payments.data.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-cdy-navy text-left text-xs uppercase text-cdy-muted">
                  <tr>
                    <th className="px-4 py-2">Paid on</th>
                    <th className="px-4 py-2">Authority</th>
                    <th className="px-4 py-2">Period covered</th>
                    <th className="px-4 py-2">Reference</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.data.map((p) => (
                    <tr key={p.id} className="border-t border-cdy-navy-border/40">
                      <td className="px-4 py-2 text-cdy-white">{format(new Date(p.paidAt), 'MMM d, yyyy')}</td>
                      <td className="px-4 py-2 text-cdy-muted">{p.authorityName}</td>
                      <td className="px-4 py-2 text-cdy-muted">
                        {format(new Date(p.periodFrom), 'MMM d, yyyy')} – {format(new Date(p.periodTo), 'MMM d, yyyy')}
                      </td>
                      <td className="px-4 py-2 text-cdy-muted">{p.reference ?? '—'}</td>
                      <td className="px-4 py-2 text-right font-mono text-green-400">
                        {formatCurrency(p.amount, p.currency || 'RWF')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </FeatureReadGate>
  );
}
