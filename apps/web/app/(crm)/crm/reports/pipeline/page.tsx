'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format, subMonths } from 'date-fns';
import { Info } from 'lucide-react';
import { LineChart, SectionCard } from '@/components/dashboard';
import { useSalesAgents } from '@/hooks/useCrm';
import {
  usePipelineMonthlyReport,
  type PipelineGranularity,
} from '@/hooks/useCrmPipelineReport';
import { cn, formatCurrency } from '@/lib/utils';
import { PipelineStage } from '@cdy/shared';

const STAGE_OPTIONS: Array<{ value: PipelineStage; label: string }> = [
  { value: PipelineStage.NEW, label: 'New' },
  { value: PipelineStage.CONTACTED, label: 'Contacted' },
  { value: PipelineStage.PROPOSAL_SENT, label: 'Proposal sent' },
  { value: PipelineStage.NEGOTIATION, label: 'Negotiation' },
  { value: PipelineStage.CLOSED_WON, label: 'Closed won' },
  { value: PipelineStage.CLOSED_LOST, label: 'Closed lost' },
];

const GRANULARITIES: Array<{ value: PipelineGranularity; label: string }> = [
  { value: 'month', label: 'Monthly' },
  { value: 'quarter', label: 'Quarterly' },
  { value: 'year', label: 'Yearly' },
];

const MONTH_RE = /^\d{4}-\d{2}$/;

function monthKey(d: Date): string {
  return format(d, 'yyyy-MM');
}

function buildRangePresets(): Array<{ id: string; label: string; from: string; to: string }> {
  const now = new Date();
  const y = now.getFullYear();
  return [
    { id: 'last-12', label: 'Last 12 months', from: monthKey(subMonths(now, 11)), to: monthKey(now) },
    { id: 'last-6', label: 'Last 6 months', from: monthKey(subMonths(now, 5)), to: monthKey(now) },
    { id: 'ytd', label: 'This year', from: `${y}-01`, to: monthKey(now) },
    { id: 'last-year', label: 'Last year', from: `${y - 1}-01`, to: `${y - 1}-12` },
  ];
}

/** "Jan 2026" → "Jan '26" so 12 labels fit under the chart. */
function shortLabel(label: string): string {
  return label.replace(/ (\d{2})(\d{2})$/, " '$2");
}

export default function PipelineReportPage(): JSX.Element {
  const presets = useMemo(() => buildRangePresets(), []);
  const [presetId, setPresetId] = useState(presets[0].id);
  const [from, setFrom] = useState(presets[0].from);
  const [to, setTo] = useState(presets[0].to);
  const [granularity, setGranularity] = useState<PipelineGranularity>('month');
  const [salespersonId, setSalespersonId] = useState('');
  const [stage, setStage] = useState('');

  const rangeValid = MONTH_RE.test(from) && MONTH_RE.test(to) && from <= to;

  const { data: agents } = useSalesAgents();
  const { data: report, isLoading, isError, error, refetch } = usePipelineMonthlyReport({
    from: rangeValid ? from : undefined,
    to: rangeValid ? to : undefined,
    granularity,
    salespersonId: salespersonId || undefined,
    stage: stage || undefined,
  });

  const periods = report?.periods ?? [];
  const totalPipeline = periods.reduce((s, p) => s + p.pipelineValue, 0);
  const latest = periods[periods.length - 1];
  const hasData = periods.some(
    (p) => p.opportunities > 0 || p.won > 0 || p.lost > 0 || p.pipelineValue > 0,
  );

  const errorMessage =
    (error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message ??
    'Could not load the pipeline report.';

  return (
    <div className="space-y-6">
      <nav className="text-sm text-cdy-muted">
        <Link href="/crm" className="hover:text-cdy-white">CRM</Link>
        <span className="mx-2">/</span>
        <Link href="/crm/reports" className="hover:text-cdy-white">Reports</Link>
        <span className="mx-2">/</span>
        <span className="text-cdy-white">Pipeline History</span>
      </nav>

      <div>
        <h1 className="text-2xl font-semibold text-cdy-white">Pipeline History</h1>
        <p className="mt-1 text-sm text-cdy-muted">
          Pipeline value per period — it starts from zero every month.
        </p>
      </div>

      {/* Filters */}
      <div className="space-y-3 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPresetId(p.id);
                setFrom(p.from);
                setTo(p.to);
              }}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm',
                presetId === p.id
                  ? 'bg-cdy-red text-white'
                  : 'border border-cdy-navy-border text-cdy-muted hover:text-cdy-white',
              )}
            >
              {p.label}
            </button>
          ))}
          <span className="mx-1 hidden h-6 w-px bg-cdy-navy-border sm:block" />
          <div className="flex items-center gap-1 rounded-md border border-cdy-navy-border p-0.5">
            {GRANULARITIES.map((g) => (
              <button
                key={g.value}
                type="button"
                onClick={() => setGranularity(g.value)}
                className={cn(
                  'rounded px-3 py-1 text-sm',
                  granularity === g.value ? 'bg-cdy-navy text-cdy-white' : 'text-cdy-muted hover:text-cdy-white',
                )}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-cdy-muted">
            From
            <input
              type="month"
              value={from}
              onChange={(e) => {
                setPresetId('custom');
                setFrom(e.target.value);
              }}
              className="mt-1 block h-10 rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white"
            />
          </label>
          <label className="text-xs text-cdy-muted">
            To
            <input
              type="month"
              value={to}
              onChange={(e) => {
                setPresetId('custom');
                setTo(e.target.value);
              }}
              className="mt-1 block h-10 rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white"
            />
          </label>
          <label className="text-xs text-cdy-muted">
            Salesperson
            <select
              value={salespersonId}
              onChange={(e) => setSalespersonId(e.target.value)}
              className="mt-1 block h-10 rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white"
            >
              <option value="">All salespeople</option>
              {(agents ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {`${a.firstName} ${a.lastName}`.trim() || a.email}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-cdy-muted">
            Stage
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              className="mt-1 block h-10 rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white"
            >
              <option value="">All stages</option>
              {STAGE_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!rangeValid && (
          <p className="text-xs text-amber-400">
            Choose a valid month range (From must be on or before To).
          </p>
        )}
      </div>

      {report?.note && (
        <div className="flex gap-3 rounded-lg border border-blue-500/30 bg-blue-500/10 p-4 text-sm text-cdy-muted">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
          <p>{report.note}</p>
        </div>
      )}

      {isLoading && (
        <div className="space-y-4">
          <div className="h-24 animate-pulse rounded-lg bg-cdy-navy-light" />
          <div className="h-64 animate-pulse rounded-lg bg-cdy-navy-light" />
        </div>
      )}

      {isError && !isLoading && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-center text-sm text-red-400">
          {errorMessage}{' '}
          <button type="button" className="underline" onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      )}

      {report && !isLoading && (
        <>
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-6 sm:grid-cols-2 lg:grid-cols-5">
            {[
              [
                latest ? `Pipeline value — ${latest.label}` : 'Pipeline value',
                formatCurrency(latest?.pipelineValue ?? 0),
              ],
              ['Pipeline created in range', formatCurrency(totalPipeline)],
              ['Opportunities', String(report.totals.opportunities)],
              ['Won value', formatCurrency(report.totals.wonValue)],
              [
                'Conversion rate',
                `${report.totals.conversionRate}% (${report.totals.won}W / ${report.totals.lost}L)`,
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <p className="text-xs text-cdy-muted">{label}</p>
                <p className="mt-1 text-xl font-semibold text-cdy-white">{value}</p>
              </div>
            ))}
          </div>

          <SectionCard title="Pipeline value per period">
            {!hasData ? (
              <p className="py-10 text-center text-sm text-cdy-muted">
                No opportunities in this range.
              </p>
            ) : (
              <LineChart
                height={220}
                labels={periods.map((p) => shortLabel(p.label))}
                series={[
                  { label: 'Pipeline value', color: '#60a5fa', data: periods.map((p) => p.pipelineValue) },
                  { label: 'Won value', color: '#34d399', data: periods.map((p) => p.wonValue) },
                ]}
              />
            )}
          </SectionCard>

          <div className="overflow-x-auto rounded-lg border border-cdy-navy-border bg-cdy-navy-light">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-cdy-navy-border text-left text-cdy-muted">
                  <th className="px-4 py-3 font-medium">Period</th>
                  <th className="px-4 py-3 text-right font-medium">Pipeline value</th>
                  <th className="px-4 py-3 text-right font-medium">Opportunities</th>
                  <th className="px-4 py-3 text-right font-medium">Active</th>
                  <th className="px-4 py-3 text-right font-medium">Won</th>
                  <th className="px-4 py-3 text-right font-medium">Lost</th>
                  <th className="px-4 py-3 text-right font-medium">Won value</th>
                  <th className="px-4 py-3 text-right font-medium">Conversion</th>
                </tr>
              </thead>
              <tbody>
                {periods.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-cdy-muted">
                      No periods in this range.
                    </td>
                  </tr>
                )}
                {[...periods].reverse().map((p) => (
                  <tr key={p.period} className="border-b border-cdy-navy-border/50">
                    <td className="px-4 py-3 text-cdy-white">{p.label}</td>
                    <td className="px-4 py-3 text-right font-medium text-cdy-white">
                      {formatCurrency(p.pipelineValue)}
                    </td>
                    <td className="px-4 py-3 text-right text-cdy-white">{p.opportunities}</td>
                    <td className="px-4 py-3 text-right text-cdy-muted">{p.activeOpportunities}</td>
                    <td className="px-4 py-3 text-right text-green-400">{p.won}</td>
                    <td className="px-4 py-3 text-right text-red-400">{p.lost}</td>
                    <td className="px-4 py-3 text-right text-cdy-white">{formatCurrency(p.wonValue)}</td>
                    <td className="px-4 py-3 text-right text-cdy-white">
                      {p.won + p.lost > 0 ? `${p.conversionRate}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              {periods.length > 1 && (
                <tfoot>
                  <tr className="border-t border-cdy-navy-border font-medium">
                    <td className="px-4 py-3 text-cdy-white">Total</td>
                    <td className="px-4 py-3 text-right text-cdy-muted" title="Each period starts from zero; this is the sum of per-period values.">
                      {formatCurrency(totalPipeline)}
                    </td>
                    <td className="px-4 py-3 text-right text-cdy-white">{report.totals.opportunities}</td>
                    <td className="px-4 py-3 text-right text-cdy-muted">—</td>
                    <td className="px-4 py-3 text-right text-green-400">{report.totals.won}</td>
                    <td className="px-4 py-3 text-right text-red-400">{report.totals.lost}</td>
                    <td className="px-4 py-3 text-right text-cdy-white">
                      {formatCurrency(report.totals.wonValue)}
                    </td>
                    <td className="px-4 py-3 text-right text-cdy-white">
                      {report.totals.won + report.totals.lost > 0 ? `${report.totals.conversionRate}%` : '—'}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {latest && latest.bySalesperson.length > 0 && !salespersonId && (
            <SectionCard title={`By salesperson — ${latest.label}`}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="border-b border-cdy-navy-border text-left text-cdy-muted">
                      <th className="px-3 py-2 font-medium">Salesperson</th>
                      <th className="px-3 py-2 text-right font-medium">Pipeline value</th>
                      <th className="px-3 py-2 text-right font-medium">Opportunities</th>
                      <th className="px-3 py-2 text-right font-medium">Won</th>
                      <th className="px-3 py-2 text-right font-medium">Won value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {latest.bySalesperson.map((s) => (
                      <tr key={s.salespersonId ?? 'none'} className="border-b border-cdy-navy-border/50">
                        <td className="px-3 py-2 text-cdy-white">{s.name}</td>
                        <td className="px-3 py-2 text-right text-cdy-white">{formatCurrency(s.pipelineValue)}</td>
                        <td className="px-3 py-2 text-right text-cdy-muted">{s.opportunities}</td>
                        <td className="px-3 py-2 text-right text-cdy-muted">{s.won}</td>
                        <td className="px-3 py-2 text-right text-cdy-white">{formatCurrency(s.wonValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
