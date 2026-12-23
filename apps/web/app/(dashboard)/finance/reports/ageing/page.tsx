'use client';

import { useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import {
  useInvoiceAgeing,
  type AgeingBucket,
  type AgeingInvoiceRow,
  type InvoiceAgeing,
} from '@/hooks/useAccounting';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import { downloadReportPdf } from '@/lib/reportPdf';
import api from '@/lib/api';
import { FeatureReadGate } from '@/components/FeatureReadGate';
import { PermissionGate } from '@/components/PermissionGate';

const BUCKET_CONFIG: {
  key: keyof InvoiceAgeing['buckets'];
  fallbackLabel: string;
  borderClass: string;
  textClass: string;
}[] = [
  { key: 'current', fallbackLabel: 'Not Yet Due', borderClass: 'border-cdy-navy-border', textClass: 'text-cdy-muted' },
  { key: 'days1_30', fallbackLabel: '1–30 Days Overdue', borderClass: 'border-yellow-500/30', textClass: 'text-yellow-400' },
  { key: 'days31_60', fallbackLabel: '31–60 Days Overdue', borderClass: 'border-orange-500/30', textClass: 'text-orange-400' },
  { key: 'days61_90', fallbackLabel: '61–90 Days Overdue', borderClass: 'border-red-500/30', textClass: 'text-red-400' },
  { key: 'days90plus', fallbackLabel: '90+ Days Overdue', borderClass: 'border-cdy-red/50', textClass: 'text-cdy-red' },
];

function fmtDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : format(d, 'MMM d, yyyy');
}

function ReminderButton({ invoiceId }: { invoiceId: string }): JSX.Element {
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function send(): Promise<void> {
    setLoading(true);
    try {
      await api.post(`/invoices/${invoiceId}/send-reminder`, {});
      toast.success('Reminder sent to client');
      setSent(true);
      setTimeout(() => setSent(false), 3000);
      await queryClient.invalidateQueries({ queryKey: ['reports', 'ageing'] });
    } catch {
      /* interceptor */
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return <span className="text-xs text-[var(--cdy-success)]">Sent ✓</span>;
  }

  return (
    <PermissionGate feature="finance.invoices" action="write">
      <Button variant="outline" size="sm" onClick={() => void send()} disabled={loading}>
        {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Remind'}
      </Button>
    </PermissionGate>
  );
}

function BucketCard({
  label,
  borderClass,
  textClass,
  bucket,
  rows,
}: {
  label: string;
  borderClass: string;
  textClass: string;
  bucket: AgeingBucket;
  rows: AgeingInvoiceRow[];
}): JSX.Element {
  const [open, setOpen] = useState(rows.length > 0);
  const total = rows.reduce((s, r) => s + (r.outstanding ?? r.remaining), 0);
  const filtered = rows.length !== bucket.invoices.length;

  return (
    <div className={`rounded-lg border ${borderClass} bg-cdy-navy-light`}>
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-3 text-left"
        onClick={() => setOpen(!open)}
      >
        <div className="flex items-center gap-2">
          {open ? (
            <ChevronDown className="h-4 w-4 text-cdy-muted" />
          ) : (
            <ChevronRight className="h-4 w-4 text-cdy-muted" />
          )}
          <span className={`font-medium ${textClass}`}>{label}</span>
        </div>
        <span className="text-sm text-cdy-white">
          {rows.length} invoice{rows.length === 1 ? '' : 's'} — {formatCurrency(filtered ? total : bucket.total)}
        </span>
      </button>
      {open && rows.length > 0 && (
        <div className="border-t border-cdy-navy-border/50 px-4 pb-4">
          <div className="overflow-x-auto">
            <table className="mt-2 w-full min-w-[900px] text-sm">
              <thead>
                <tr className="text-left text-xs text-cdy-muted">
                  <th className="pb-2 font-medium">Client</th>
                  <th className="pb-2 font-medium">Invoice #</th>
                  <th className="pb-2 font-medium">Invoice date</th>
                  <th className="pb-2 font-medium">Due date</th>
                  <th className="pb-2 text-right font-medium">Original (incl. VAT)</th>
                  <th className="pb-2 text-right font-medium">Paid</th>
                  <th className="pb-2 text-right font-medium">Outstanding</th>
                  <th className="pb-2 text-right font-medium">Days overdue</th>
                  <th className="pb-2 text-right font-medium" />
                </tr>
              </thead>
              <tbody>
                {rows.map((inv) => (
                  <tr key={inv.id} className="border-t border-cdy-navy-border/30">
                    <td className="py-2 text-cdy-white">{inv.clientName}</td>
                    <td className="py-2 font-mono text-cdy-red">
                      <Link href={`/finance/invoices/${inv.id}`}>{inv.invoiceNumber}</Link>
                    </td>
                    <td className="py-2 text-cdy-muted">{fmtDate(inv.invoiceDate)}</td>
                    <td className="py-2 text-cdy-muted">{fmtDate(inv.dueDate)}</td>
                    <td className="py-2 text-right font-mono text-cdy-white">
                      {formatCurrency(inv.originalAmount ?? inv.total, inv.currency || 'RWF')}
                      {inv.vatAmount > 0 && (
                        <span className="block text-[11px] text-cdy-dim">
                          VAT {formatCurrency(inv.vatAmount, inv.currency || 'RWF')}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right font-mono text-cdy-muted">
                      {formatCurrency(inv.amountPaid ?? 0, inv.currency || 'RWF')}
                    </td>
                    <td className="py-2 text-right font-mono font-medium text-cdy-white">
                      {formatCurrency(inv.outstanding ?? inv.remaining, inv.currency || 'RWF')}
                    </td>
                    <td className={`py-2 text-right ${inv.daysOverdue > 0 ? textClass : 'text-cdy-muted'}`}>
                      {inv.daysOverdue > 0 ? inv.daysOverdue : '—'}
                    </td>
                    <td className="py-2 text-right">
                      {inv.daysOverdue > 0 && <ReminderButton invoiceId={inv.id} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function InvoiceAgeingPage(): JSX.Element {
  const [search, setSearch] = useState('');
  const [pdfLoading, setPdfLoading] = useState(false);
  const { data, isLoading, isError, refetch } = useInvoiceAgeing();

  const term = search.trim().toLowerCase();
  const filterRows = (rows: AgeingInvoiceRow[]): AgeingInvoiceRow[] =>
    term
      ? rows.filter(
          (r) =>
            r.clientName.toLowerCase().includes(term) ||
            r.invoiceNumber.toLowerCase().includes(term),
        )
      : rows;

  const visibleTotal = data
    ? BUCKET_CONFIG.reduce(
        (s, cfg) =>
          s + filterRows(data.buckets[cfg.key].invoices).reduce((a, r) => a + (r.outstanding ?? r.remaining), 0),
        0,
      )
    : 0;

  async function handleDownload(): Promise<void> {
    setPdfLoading(true);
    try {
      await downloadReportPdf(
        '/reports/ageing/pdf',
        `CDY-Ageing-Report-${format(new Date(), 'yyyy-MM-dd')}.pdf`,
        {},
      );
    } catch {
      toast.error('Failed to download PDF');
    } finally {
      setPdfLoading(false);
    }
  }

  return (
    <FeatureReadGate feature="finance.reports" featureName="Financial Reports">
      <div className="space-y-6">
        <nav className="text-sm text-cdy-muted">
          <Link href="/finance" className="hover:text-cdy-white">Finance</Link>
          <span className="mx-2">/</span>
          <Link href="/finance/reports" className="hover:text-cdy-white">Reports</Link>
          <span className="mx-2">/</span>
          <span className="text-cdy-white">Invoice Ageing</span>
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-cdy-white">Invoice Ageing</h1>
            <p className="text-sm text-cdy-muted">
              As of {fmtDate(data?.asOf ?? new Date().toISOString())} · amounts include VAT
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              placeholder="Search client or invoice #…"
              className="w-full sm:w-56"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button onClick={() => void handleDownload()} disabled={pdfLoading}>
              {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Download PDF'}
            </Button>
          </div>
        </div>

        {data && (
          <>
            <p className="text-3xl font-bold text-cdy-white">
              {formatCurrency(term ? visibleTotal : data.totalOutstanding)}{' '}
              <span className="text-base font-normal text-cdy-muted">
                outstanding{term ? ' (filtered)' : ''}
              </span>
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {BUCKET_CONFIG.map((cfg) => {
                const b = data.buckets[cfg.key];
                return (
                  <div key={cfg.key} className={`rounded-lg border ${cfg.borderClass} bg-cdy-navy-light p-3`}>
                    <p className={`text-xs ${cfg.textClass}`}>{b.label || cfg.fallbackLabel}</p>
                    <p className="mt-1 font-mono text-sm font-semibold text-cdy-white">{formatCurrency(b.total)}</p>
                    <p className="text-[11px] text-cdy-dim">
                      {b.count} invoice{b.count === 1 ? '' : 's'}
                    </p>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {isLoading && <InvoiceTableSkeleton />}
        {isError && (
          <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
            <p className="text-sm text-[var(--cdy-danger)]">Failed to load ageing report</p>
            <button onClick={() => void refetch()} className="text-sm text-cdy-muted underline hover:text-cdy-white">
              Retry
            </button>
          </div>
        )}
        {data && data.totalOutstanding === 0 && (
          <p className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-6 text-center text-sm text-cdy-muted">
            No outstanding invoices. 🎉
          </p>
        )}
        {data && data.totalOutstanding !== 0 && (
          <div className="space-y-3">
            {BUCKET_CONFIG.map((cfg) => (
              <BucketCard
                key={cfg.key}
                label={data.buckets[cfg.key].label || cfg.fallbackLabel}
                borderClass={cfg.borderClass}
                textClass={cfg.textClass}
                bucket={data.buckets[cfg.key]}
                rows={filterRows(data.buckets[cfg.key].invoices)}
              />
            ))}
          </div>
        )}
      </div>
    </FeatureReadGate>
  );
}
