'use client';

import { useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { useQuery } from '@tanstack/react-query';
import { BarChart, LineChart, SectionCard } from '@/components/dashboard';
import { Skeleton } from '@/components/ui/skeleton';
import api from '@/lib/api';
import { cn, formatCurrency } from '@/lib/utils';
import type { ApiResponse } from '@cdy/shared';

// ─── Types (mirror apps/api/src/ceo/ceo-overview.service.ts) ────────────────

export type CeoOverviewPeriod =
  | 'current_month'
  | 'previous_month'
  | 'current_quarter'
  | 'previous_quarter'
  | 'current_year'
  | 'custom';

interface CeoFinanceOverview {
  period: { from: string; to: string };
  asOf: string;
  totalBusinessRevenue: number;
  totalCashInflows: number;
  totalBadDebts?: number;
  totalOperatingExpenses: number;
  netProfit: number;
  totalCashAndBank: number;
  totalReservedMoney: number;
  availableOperatingCash: number;
  totalOutstandingInvoices: number;
  totalAssets: number;
  totalLiabilities: number;
  totalVatPayable: number;
  totalStaffAdvances: number;
  unpaidSalaries: number;
  totalMonthlyPayroll: number;
  payroll: {
    monthlyPayroll: number;
    totalGrossPayroll: number;
    totalDeductions: number;
    netPayrollPayable: number;
    netPayrollPaid: number;
    netPayrollUnpaid: number;
    advancesPaid: number;
    runs: number;
    paymentStatus: string;
  };
}

interface CeoSalesOverview {
  currentMonthPipelineValue: number;
  currentMonthOpportunities: number;
  periodPipelineValue: number;
  activeOpportunities: number;
  newLeads: number;
  newClients: number;
  opportunitiesCreated: number;
  dealsWon: number;
  dealsLost: number;
  closedDealValue: number;
  conversionRate: number;
}

interface CeoOverview {
  period: { key: CeoOverviewPeriod; from: string; to: string; asOf: string };
  finance: CeoFinanceOverview;
  sales: CeoSalesOverview;
  graphs: {
    performance: Array<{
      period: string;
      label: string;
      start: string;
      revenue: number;
      income: number;
      expenses: number;
      netProfit: number;
    }>;
    pipeline: Array<{
      period: string;
      label: string;
      pipelineValue: number;
      wonValue: number;
      opportunities: number;
      won: number;
      lost: number;
    }>;
    clientAcquisition: Array<{ period: string; label: string; newClients: number }>;
    payroll: Array<{
      period: string;
      label: string;
      gross: number;
      net: number;
      advanceRecoveries: number;
      employees: number;
    }>;
  };
  generatedAt: string;
}

const PERIODS: Array<{ value: CeoOverviewPeriod; label: string }> = [
  { value: 'current_month', label: 'Current month' },
  { value: 'previous_month', label: 'Previous month' },
  { value: 'current_quarter', label: 'Current quarter' },
  { value: 'previous_quarter', label: 'Previous quarter' },
  { value: 'current_year', label: 'Current year' },
  { value: 'custom', label: 'Custom range' },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function useCeoOverview(period: CeoOverviewPeriod, from: string, to: string) {
  const customReady = DATE_RE.test(from) && DATE_RE.test(to) && from <= to;
  return useQuery({
    queryKey: ['ceo', 'overview', period, period === 'custom' ? from : '', period === 'custom' ? to : ''],
    queryFn: async (): Promise<CeoOverview> => {
      const params = new URLSearchParams({ period });
      if (period === 'custom') {
        params.set('from', from);
        params.set('to', to);
      }
      const res = await api.get<ApiResponse<CeoOverview>>(`/ceo/overview?${params.toString()}`);
      return res.data.data;
    },
    enabled: period !== 'custom' || customReady,
    staleTime: 60_000,
  });
}

/** "Jan 2026" → "Jan '26" so 12 labels fit under the charts. */
function shortLabel(label: string): string {
  return label.replace(/ (\d{2})(\d{2})$/, " '$2");
}

function fmtRange(fromIso: string, toIso: string): string {
  const f = new Date(fromIso);
  const t = new Date(toIso);
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return '';
  return `${format(f, 'd MMM yyyy')} – ${format(t, 'd MMM yyyy')}`;
}

function StatCard({
  label,
  value,
  sub,
  tone,
  href,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'positive' | 'negative' | 'warning';
  href?: string;
}): JSX.Element {
  const body = (
    <div
      className={cn(
        'h-full rounded-lg border border-cdy-navy-border bg-cdy-navy p-3',
        href && 'transition-colors hover:border-cdy-muted',
      )}
    >
      <p className="text-xs text-cdy-muted">{label}</p>
      <p
        className={cn(
          'mt-1 truncate font-mono text-lg font-semibold',
          tone === 'positive' && 'text-green-400',
          tone === 'negative' && 'text-red-400',
          tone === 'warning' && 'text-amber-400',
          !tone && 'text-cdy-white',
        )}
        title={value}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 text-xs text-cdy-dim">{sub}</p>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

function GridSkeleton({ count }: { count: number }): JSX.Element {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
      {[...Array(count)].map((_, i) => (
        <div key={i} className="rounded-lg border border-cdy-navy-border bg-cdy-navy p-3">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="mt-2 h-6 w-24" />
        </div>
      ))}
    </div>
  );
}

function EmptyChart(): JSX.Element {
  return <p className="py-10 text-center text-sm text-cdy-muted">No data for this period.</p>;
}

// ─── Section ────────────────────────────────────────────────────────────────

export function CeoOverviewSection(): JSX.Element {
  const [period, setPeriod] = useState<CeoOverviewPeriod>('current_month');
  const today = format(new Date(), 'yyyy-MM-dd');
  const [from, setFrom] = useState(format(new Date(new Date().getFullYear(), 0, 1), 'yyyy-MM-dd'));
  const [to, setTo] = useState(today);

  const { data, isLoading, isFetching, isError, refetch } = useCeoOverview(period, from, to);
  const customInvalid = period === 'custom' && !(DATE_RE.test(from) && DATE_RE.test(to) && from <= to);

  const f = data?.finance;
  const s = data?.sales;
  const g = data?.graphs;

  const financeCards = f
    ? [
        { label: 'Total revenue', value: formatCurrency(f.totalBusinessRevenue), sub: 'excl. VAT, loans, capital' },
        { label: 'Bad debts', value: formatCurrency(f.totalBadDebts ?? 0), sub: 'invoices written off' },
        { label: 'Running costs', value: formatCurrency(f.totalOperatingExpenses), sub: 'payroll, opex, depreciation' },
        {
          label: 'Net income (profit)',
          sub: 'revenue − bad debts − running costs',
          value: formatCurrency(f.netProfit),
          tone: f.netProfit >= 0 ? ('positive' as const) : ('negative' as const),
        },
        { label: 'Cash in', value: formatCurrency(f.totalCashInflows), sub: 'money received, incl. loans' },
        { label: 'Total cash & bank', value: formatCurrency(f.totalCashAndBank), href: '/finance' },
        { label: 'Reserved money', value: formatCurrency(f.totalReservedMoney), href: '/finance/reserve' },
        {
          label: 'Available operating cash',
          value: formatCurrency(f.availableOperatingCash),
          tone: f.availableOperatingCash < 0 ? ('negative' as const) : undefined,
          sub: 'cash & bank − reserves',
        },
        { label: 'Outstanding invoices', value: formatCurrency(f.totalOutstandingInvoices), href: '/finance/ar' },
        { label: 'Total assets', value: formatCurrency(f.totalAssets) },
        { label: 'Total liabilities', value: formatCurrency(f.totalLiabilities) },
        { label: 'VAT payable', value: formatCurrency(f.totalVatPayable) },
        {
          label: 'Staff advances',
          value: formatCurrency(f.totalStaffAdvances),
          sub: 'receivable',
          href: '/finance/payroll/advances',
        },
        { label: 'Monthly payroll', value: formatCurrency(f.totalMonthlyPayroll), href: '/finance/payroll' },
        {
          label: 'Unpaid salaries',
          value: formatCurrency(f.unpaidSalaries),
          tone: f.unpaidSalaries > 0 ? ('warning' as const) : undefined,
        },
      ]
    : [];

  const salesCards = s
    ? [
        {
          label: 'Pipeline value — this month',
          value: formatCurrency(s.currentMonthPipelineValue),
          sub: `${s.currentMonthOpportunities} opportunities created`,
          href: '/crm/reports/pipeline',
        },
        { label: 'Active opportunities', value: String(s.activeOpportunities), sub: 'all open leads' },
        { label: 'New leads', value: String(s.newLeads) },
        { label: 'New clients', value: String(s.newClients) },
        { label: 'Deals won', value: String(s.dealsWon), tone: 'positive' as const },
        { label: 'Deals lost', value: String(s.dealsLost), tone: s.dealsLost > 0 ? ('negative' as const) : undefined },
        { label: 'Conversion rate', value: `${s.conversionRate}%`, sub: 'won ÷ (won + lost)' },
        { label: 'Closed deal value', value: formatCurrency(s.closedDealValue), sub: 'won in period' },
      ]
    : [];

  return (
    <SectionCard
      title="📊 Integrated overview"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as CeoOverviewPeriod)}
            aria-label="Overview period"
            className="rounded-lg border border-cdy-navy-border bg-cdy-navy px-3 py-1.5 text-sm text-cdy-white focus:border-blue-500 focus:outline-none"
          >
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          {period === 'custom' && (
            <>
              <input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => setFrom(e.target.value)}
                aria-label="From"
                className="rounded-lg border border-cdy-navy-border bg-cdy-navy px-3 py-1.5 text-sm text-cdy-white focus:border-blue-500 focus:outline-none"
              />
              <span className="text-xs text-cdy-muted">to</span>
              <input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => setTo(e.target.value)}
                aria-label="To"
                className="rounded-lg border border-cdy-navy-border bg-cdy-navy px-3 py-1.5 text-sm text-cdy-white focus:border-blue-500 focus:outline-none"
              />
            </>
          )}
          {isFetching && !isLoading && <span className="text-xs text-cdy-muted">Updating…</span>}
        </div>
      }
    >
      {data && (
        <p className="-mt-2 mb-4 text-xs text-cdy-muted">
          {fmtRange(data.period.from, data.period.to)} · figures from the finance ledger, payroll and CRM.
          Balances (cash, assets, liabilities, advances) are as of {format(new Date(data.period.asOf), 'd MMM yyyy')}.
        </p>
      )}

      {customInvalid ? (
        <p className="py-6 text-center text-sm text-amber-400">
          Choose a valid custom range (From must be on or before To).
        </p>
      ) : isError ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-center text-sm text-red-400">
          Could not load the overview.{' '}
          <button type="button" className="underline" onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Finance */}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-cdy-muted">Finance</p>
            {isLoading || !f ? (
              <GridSkeleton count={14} />
            ) : (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
                {financeCards.map((c) => (
                  <StatCard key={c.label} {...c} />
                ))}
              </div>
            )}
          </div>

          {/* Sales / CRM */}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-cdy-muted">Sales & CRM</p>
            {isLoading || !s ? (
              <GridSkeleton count={8} />
            ) : (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {salesCards.map((c) => (
                  <StatCard key={c.label} {...c} />
                ))}
              </div>
            )}
          </div>

          {/* Graphs */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-cdy-white">
                Revenue, cash in & running costs
              </p>
              {isLoading || !g ? (
                <Skeleton className="h-[180px] w-full" />
              ) : g.performance.length === 0 ? (
                <EmptyChart />
              ) : (
                <LineChart
                  height={180}
                  labels={g.performance.map((p) => shortLabel(p.label))}
                  series={[
                    { label: 'Revenue', color: '#60a5fa', data: g.performance.map((p) => p.revenue) },
                    { label: 'Cash in', color: '#34d399', data: g.performance.map((p) => p.income) },
                    { label: 'Running costs', color: '#f87171', data: g.performance.map((p) => p.expenses) },
                  ]}
                />
              )}
            </div>

            <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-cdy-white">
                Pipeline value per month
              </p>
              {isLoading || !g ? (
                <Skeleton className="h-[180px] w-full" />
              ) : g.pipeline.length === 0 ? (
                <EmptyChart />
              ) : (
                <LineChart
                  height={180}
                  labels={g.pipeline.map((p) => shortLabel(p.label))}
                  series={[
                    { label: 'Pipeline value', color: '#a78bfa', data: g.pipeline.map((p) => p.pipelineValue) },
                    { label: 'Won value', color: '#34d399', data: g.pipeline.map((p) => p.wonValue) },
                  ]}
                />
              )}
            </div>

            <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-cdy-white">
                Client acquisition
              </p>
              {isLoading || !g ? (
                <Skeleton className="h-[180px] w-full" />
              ) : g.clientAcquisition.every((c) => c.newClients === 0) ? (
                <EmptyChart />
              ) : (
                <BarChart
                  items={g.clientAcquisition.map((c) => ({
                    label: c.label,
                    value: c.newClients,
                    color: '#60a5fa',
                  }))}
                  formatValue={(v) => `${v} new`}
                />
              )}
            </div>

            <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-cdy-white">
                Payroll per month
              </p>
              {isLoading || !g ? (
                <Skeleton className="h-[180px] w-full" />
              ) : g.payroll.every((p) => p.gross === 0 && p.net === 0) ? (
                <EmptyChart />
              ) : (
                <LineChart
                  height={180}
                  labels={g.payroll.map((p) => shortLabel(p.label))}
                  series={[
                    { label: 'Gross', color: '#fbbf24', data: g.payroll.map((p) => p.gross) },
                    { label: 'Net', color: '#60a5fa', data: g.payroll.map((p) => p.net) },
                    {
                      label: 'Advance recoveries',
                      color: '#f472b6',
                      data: g.payroll.map((p) => p.advanceRecoveries),
                    },
                  ]}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}
