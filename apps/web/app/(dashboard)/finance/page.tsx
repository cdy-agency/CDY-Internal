'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { subMonths, format } from 'date-fns';
import { useFinanceSummary } from '@/hooks/useFinanceSummary';
import { usePermissions } from '@/context/PermissionContext';
import { formatCurrency } from '@/lib/utils';
import { PermissionGate } from '@/components/PermissionGate';
import { Button } from '@/components/ui/button';
import { DirectIncomeDrawer } from '@/components/finance/directIncome/DirectIncomeDrawer';
import { PeriodDashboard } from '@/components/finance/dashboard/PeriodDashboard';
import {
  useFinanceOverview,
  usePerformance,
  INCOME_CATEGORIES,
  INCOME_CATEGORY_LABELS,
  type FinanceOverview,
  type Granularity,
  type IncomeCategory,
  type PerformanceData,
} from '@/hooks/useAccounting';
import {
  MetricHero,
  SectionCard,
  DonutChart,
  LineChart,
  GaugeChart,
  QualityBadge,
  DataTable,
} from '@/components/dashboard';

function collectionQuality(rate: number): { label: string; variant: 'green' | 'blue' | 'amber' | 'red' } {
  if (rate >= 80) return { label: 'GREAT', variant: 'green' };
  if (rate >= 60) return { label: 'GOOD', variant: 'blue' };
  if (rate >= 40) return { label: 'NEEDS ATTENTION', variant: 'amber' };
  return { label: 'POOR', variant: 'red' };
}

function serviceColor(service: string): string {
  const colors: Record<string, string> = {
    software_dev:         '#60A5FA',
    branding:             '#A78BFA',
    social_media:         '#F472B6',
    influencer_marketing: '#FBBF24',
    sales_services:       '#4ADE80',
    general:              '#94A3B8',
    retainer:             '#C41E3A',
    historical_import:    '#64748B',
  };
  return colors[service] ?? '#94A3B8';
}

function paymentMethodColor(method: string): string {
  const colors: Record<string, string> = {
    BANK_TRANSFER: '#60A5FA',
    MOBILE_MONEY:  '#FBBF24',
    MTN_MOMO:      '#FBBF24',
    AIRTEL_MONEY:  '#F87171',
    CARD:          '#A78BFA',
    CASH:          '#4ADE80',
    OTHER:         '#94A3B8',
  };
  return colors[method] ?? '#94A3B8';
}

export default function FinanceDashboard(): JSX.Element {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [directIncomeOpen, setDirectIncomeOpen] = useState(false);
  const { data, isLoading, isError, refetch } = useFinanceSummary({
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });
  const { canRead, canWrite } = usePermissions();

  const months = Array.from({ length: 6 }, (_, i) =>
    format(subMonths(new Date(), 5 - i), 'MMM'),
  );

  const hasDateRange = !!(dateFrom && dateTo);
  const displayIncome = hasDateRange ? (data?.rangeIncome ?? 0) : (data?.totalIncome ?? 0);
  const displayExpenses = hasDateRange ? (data?.rangeExpenses ?? 0) : (data?.totalExpenses ?? 0);
  const displayBalance = hasDateRange ? (data?.rangeBalance ?? 0) : (data?.difference ?? 0);
  const displayAssetPurchases = hasDateRange ? (data?.rangeAssetPurchases ?? 0) : (data?.assetPurchasesMTD ?? 0);
  const periodLabel = hasDateRange ? 'Selected period' : 'MTD';

  const collectionRate = data?.collectionRate ?? 0;
  const { label: collLabel, variant: collVariant } = collectionQuality(collectionRate);

  const pendingActions = [
    {
      icon: '⏳',
      label: `${data?.commissionsPending ?? 0} commissions to review`,
      href: '/finance/commissions',
      warn: (data?.commissionsPending ?? 0) > 0,
      show: canRead('finance.commissions'),
    },
    {
      icon: '⏳',
      label: `${data?.pendingLeaveRequests ?? 0} leave requests pending`,
      href: '/hr/leave',
      warn: (data?.pendingLeaveRequests ?? 0) > 0,
      show: true,
    },
    {
      icon: '🔴',
      label: `${data?.blockedProjects ?? 0} projects over budget`,
      href: '/finance/budget',
      warn: (data?.blockedProjects ?? 0) > 0,
      show: true,
    },
    {
      icon: '⚠️',
      label: `${data?.pendingReconciliations ?? 0} reconciliations incomplete`,
      href: '/finance/reconciliation',
      warn: (data?.pendingReconciliations ?? 0) > 0,
      show: canWrite('finance.reconciliation'),
    },
  ].filter((a) => a.show);

  return (
    <div className="space-y-6 p-6">
      {isError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
          <p className="text-sm text-[var(--cdy-danger)]">
            Failed to load finance summary.
          </p>
          <button
            onClick={() => void refetch()}
            className="text-sm text-cdy-muted underline hover:text-cdy-white"
          >
            Retry
          </button>
        </div>
      )}

      {data?.meta.excludeOldDataEnabled && data.meta.excludeOldDataCutoff && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-4 py-2 text-sm text-amber-200">
          Excluding data before{' '}
          {format(new Date(data.meta.excludeOldDataCutoff), 'MMM d, yyyy')} (pre-migration data
          filter — toggle it from the CEO dashboard).
        </div>
      )}

      {/* Finance dashboard — seven period views, from the ledger */}
      <PeriodDashboard />

      <div className="border-t border-cdy-navy-border pt-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-cdy-muted">More detail</h2>
      </div>

      {/* Date range filter + Record Income */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="whitespace-nowrap text-xs text-cdy-muted">From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-lg border border-cdy-navy-border bg-cdy-navy px-3 py-1.5 text-sm text-cdy-white focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="whitespace-nowrap text-xs text-cdy-muted">To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-lg border border-cdy-navy-border bg-cdy-navy px-3 py-1.5 text-sm text-cdy-white focus:border-blue-500 focus:outline-none"
            />
          </div>
          {(dateFrom || dateTo) && (
            <button
              onClick={() => { setDateFrom(''); setDateTo(''); }}
              className="text-xs text-cdy-muted underline hover:text-cdy-white"
            >
              Clear
            </button>
          )}
        </div>
        <PermissionGate feature="finance.payments" action="write">
          <Button size="sm" onClick={() => setDirectIncomeOpen(true)}>
            <Plus className="h-4 w-4" />
            Record Income
          </Button>
        </PermissionGate>
      </div>

      {/* Financial position — ledger-based key figures */}
      <FinancialPositionSection dateFrom={dateFrom} dateTo={dateTo} />

      {/* Revenue / Income / Expenses graph */}
      <PerformanceSection />

      {/* Row 1 — Hero metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SectionCard>
          <MetricHero
            value={formatCurrency(data?.totalInvoiced ?? 0)}
            label="Total revenue MTD"
            trend={data?.revenueTrend}
            trendLabel="vs last month"
            isLoading={isLoading}
            size="md"
          />
        </SectionCard>
        <SectionCard>
          <MetricHero
            value={formatCurrency(data?.totalCollected ?? 0)}
            label="Cash collected MTD"
            trend={data?.collectionTrend}
            trendLabel="vs last month"
            isLoading={isLoading}
            size="md"
          />
        </SectionCard>
        <SectionCard>
          <MetricHero
            value={formatCurrency(data?.outstanding ?? 0)}
            label="Outstanding AR"
            trend={data?.outstandingTrend}
            trendLabel="vs last month"
            isLoading={isLoading}
            size="md"
          />
        </SectionCard>
        <SectionCard>
          <MetricHero
            value={formatCurrency(data?.overdue ?? 0)}
            label="Overdue amount"
            badge={(data?.overdueCount ?? 0) > 0 ? 'NEEDS ATTENTION' : 'GREAT'}
            badgeVariant={(data?.overdueCount ?? 0) > 0 ? 'amber' : 'green'}
            isLoading={isLoading}
            size="md"
          />
        </SectionCard>
      </div>

      {/* Row 1b — Total Income / Expenses / Balance */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SectionCard>
          <p className="text-xs font-medium uppercase tracking-wide text-blue-400">
            Cash in — {periodLabel}
          </p>
          <p className="mt-2 text-2xl font-bold text-cdy-white">
            {isLoading ? '—' : formatCurrency(displayIncome)}
          </p>
          <p className="mt-1 text-xs text-cdy-muted">Money received: invoice payments + direct income</p>
        </SectionCard>
        <SectionCard>
          <p className="text-xs font-medium uppercase tracking-wide text-red-400">
            Total Expenses — {periodLabel}
          </p>
          <p className="mt-2 text-2xl font-bold text-cdy-white">
            {isLoading ? '—' : formatCurrency(displayExpenses)}
          </p>
          <p className="mt-1 text-xs text-cdy-muted">All expense categories</p>
        </SectionCard>
        <SectionCard>
          <p className="text-xs font-medium uppercase tracking-wide text-violet-400">
            Balance — {periodLabel}
          </p>
          <p className={`mt-2 text-2xl font-bold ${displayBalance >= 0 ? 'text-cdy-white' : 'text-orange-400'}`}>
            {isLoading ? '—' : formatCurrency(displayBalance)}
          </p>
          <p className="mt-1 text-xs text-cdy-muted">
            Cash in − Expenses
            {displayAssetPurchases > 0 ? ` − Equipment bought (${formatCurrency(displayAssetPurchases)})` : ''}
          </p>
        </SectionCard>
      </div>

      {/* Row 2 — Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SectionCard title="Revenue trend — 6 months" className="lg:col-span-2">
          <LineChart
            labels={months}
            series={[
              {
                label: 'Revenue',
                color: '#C41E3A',
                data: data?.monthlyRevenue ?? Array(6).fill(0),
              },
              {
                label: 'Collected',
                color: '#4ADE80',
                data: data?.monthlyCollected ?? Array(6).fill(0),
              },
            ]}
            height={160}
          />
        </SectionCard>

        <SectionCard title="Invoices by status">
          <DonutChart
            segments={[
              { label: 'Paid', value: data?.paidCount ?? 0, color: '#4ADE80' },
              { label: 'Sent', value: data?.totalSentInvoices ?? 0, color: '#60A5FA' },
              { label: 'Overdue', value: data?.overdueCount ?? 0, color: '#F87171' },
              { label: 'Partial', value: data?.partialCount ?? 0, color: '#FBBF24' },
            ]}
            size={120}
            thickness={22}
          />
        </SectionCard>
      </div>

      {/* Row 3 — Collection rate + Expenses */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="Collection rate">
          <div className="flex items-center gap-6">
            <GaugeChart value={collectionRate} label="collected vs invoiced" />
            <div className="space-y-2">
              <QualityBadge label={collLabel} variant={collVariant} />
              <p className="text-sm text-cdy-muted">
                {formatCurrency(data?.totalCollected ?? 0)} collected
                <br />
                of {formatCurrency(data?.totalInvoiced ?? 0)} invoiced
              </p>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title="Expenses MTD by category"
          action={
            <span className="text-xs text-cdy-muted">
              {formatCurrency(data?.totalExpenses ?? 0)} total
            </span>
          }
        >
          <div className="space-y-2.5">
            {(data?.expensesByCategory ?? []).map((cat) => (
              <div key={cat.category} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="capitalize text-cdy-muted">
                    {cat.category.toLowerCase()}
                  </span>
                  <span className="font-mono text-cdy-white">
                    {formatCurrency(cat.amount)}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-cdy-navy">
                  <div
                    className="h-full rounded-full bg-cdy-red transition-all"
                    style={{
                      width: `${((cat.amount / (data?.totalExpenses ?? 1)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
            {(data?.expensesByCategory ?? []).length === 0 && !isLoading && (
              <p className="text-sm text-cdy-muted">No expenses this month.</p>
            )}
          </div>
        </SectionCard>
      </div>

      {/* Row 4 — Income by service + Expense by category + Payment method breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Income by service bar chart */}
        <SectionCard
          title="Income by service — this month"
          action={
            <span className="text-xs text-cdy-muted">
              {data?.charts?.totals?.income
                ? formatCurrency(data.charts.totals.income)
                : ''}
            </span>
          }
        >
          <div className="space-y-3">
            {(data?.charts?.incomeByService ?? []).map((item) => (
              <div key={item.service}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-cdy-muted">{item.label}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-cdy-dim">
                      {item.count} invoice{item.count !== 1 ? 's' : ''}
                    </span>
                    <span className="font-mono font-medium text-cdy-white">
                      {formatCurrency(item.amount)}
                    </span>
                    <span className="w-10 text-right text-cdy-dim">{item.percentage}%</span>
                  </div>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-cdy-navy">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${item.percentage}%`,
                      backgroundColor: serviceColor(item.service),
                    }}
                  />
                </div>
              </div>
            ))}
            {(data?.charts?.incomeByService ?? []).length === 0 && !isLoading && (
              <p className="py-4 text-center text-sm text-cdy-muted">
                No income recorded this month
              </p>
            )}
          </div>
        </SectionCard>

        {/* Expense by category bar chart */}
        <SectionCard
          title="Expenses by category — this month"
          action={
            <span className="text-xs text-cdy-muted">
              {data?.charts?.totals?.expenses
                ? formatCurrency(data.charts.totals.expenses)
                : ''}
            </span>
          }
        >
          <div className="space-y-3">
            {(data?.charts?.expenseByCategory ?? []).map((item) => (
              <div key={item.category}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="capitalize text-cdy-muted">
                    {item.category.toLowerCase()}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-cdy-white">
                      {formatCurrency(item.amount)}
                    </span>
                    <span className="w-10 text-right text-cdy-dim">{item.percentage}%</span>
                  </div>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-cdy-navy">
                  <div
                    className="h-full rounded-full bg-cdy-red transition-all"
                    style={{ width: `${item.percentage}%` }}
                  />
                </div>
              </div>
            ))}
            {(data?.charts?.expenseByCategory ?? []).length === 0 && !isLoading && (
              <p className="py-4 text-center text-sm text-cdy-muted">
                No expenses this month
              </p>
            )}
          </div>
        </SectionCard>

        {/* Payment method — income vs expenses vs net */}
        <SectionCard title="Payment methods — income vs expenses">
          {/* Header row */}
          <div className="overflow-x-auto">
            <div className="mb-1 grid min-w-[420px] grid-cols-4 gap-2 border-b border-cdy-navy-border pb-2">
              {(['Method', 'Income', 'Expenses', 'Net'] as const).map((h, i) => (
                <span
                  key={h}
                  className={`text-xs uppercase tracking-wide text-cdy-dim ${i > 0 ? 'text-right' : ''}`}
                >
                  {h}
                </span>
              ))}
            </div>
            {(data?.charts?.paymentMethodSummary ?? []).map((item) => (
              <div
                key={item.method}
                className="grid min-w-[420px] grid-cols-4 gap-2 border-b border-cdy-navy-border/50 py-3 last:border-0"
              >
                <div className="flex items-center gap-2">
                  <div
                    className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate text-sm text-cdy-muted">{item.label}</span>
                </div>
                <div className="text-right">
                  {item.income.amount > 0 ? (
                    <>
                      <span className="font-mono text-sm text-green-400">
                        +{formatCurrency(item.income.amount)}
                      </span>
                      {item.income.count > 0 && (
                        <span className="block text-xs text-cdy-dim">{item.income.count}×</span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-cdy-dim">—</span>
                  )}
                </div>
                <div className="text-right">
                  {item.expenses.amount > 0 ? (
                    <>
                      <span className="font-mono text-sm text-red-400">
                        −{formatCurrency(item.expenses.amount)}
                      </span>
                      {item.expenses.count > 0 && (
                        <span className="block text-xs text-cdy-dim">{item.expenses.count}×</span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-cdy-dim">—</span>
                  )}
                </div>
                <div className="text-right">
                  <span
                    className={`font-mono text-sm font-semibold ${
                      item.net > 0
                        ? 'text-cdy-white'
                        : item.net < 0
                          ? 'text-red-400'
                          : 'text-cdy-dim'
                    }`}
                  >
                    {item.net > 0 ? '+' : ''}{formatCurrency(item.net)}
                  </span>
                </div>
              </div>
            ))}
          </div>
          {(data?.charts?.paymentMethodSummary ?? []).length === 0 && !isLoading && (
            <p className="py-6 text-center text-sm text-cdy-muted">
              No payment activity this month
            </p>
          )}
        </SectionCard>
      </div>

      {/* Row 5 — MRR + Pending actions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="Recurring revenue">
          <div className="space-y-3">
            <MetricHero
              value={formatCurrency(data?.totalMRR ?? 0)}
              label="Monthly recurring revenue"
              size="md"
              isLoading={isLoading}
            />
            <div className="grid grid-cols-1 gap-3 border-t border-cdy-navy-border pt-3 sm:grid-cols-3">
              <div>
                <p className="text-xs text-cdy-dim">ARR</p>
                <p className="font-mono text-sm font-semibold text-cdy-white">
                  {formatCurrency((data?.totalMRR ?? 0) * 12)}
                </p>
              </div>
              <div>
                <p className="text-xs text-cdy-dim">Active retainers</p>
                <p className="font-mono text-sm font-semibold text-cdy-white">
                  {data?.activeRetainers ?? 0}
                </p>
              </div>
              <div>
                <p className="text-xs text-cdy-dim">Up for renewal</p>
                <p
                  className={`font-mono text-sm font-semibold ${
                    (data?.retainersUpForRenewal ?? 0) > 0
                      ? 'text-amber-400'
                      : 'text-cdy-white'
                  }`}
                >
                  {data?.retainersUpForRenewal ?? 0}
                </p>
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Pending actions">
          <div className="space-y-1">
            {pendingActions.map((item, i) => (
              <Link
                key={i}
                href={item.href}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-cdy-navy ${
                  item.warn ? 'text-cdy-white' : 'text-cdy-muted'
                }`}
              >
                <span>{item.icon}</span>
                <span>{item.label}</span>
                <span className="ml-auto text-cdy-dim">→</span>
              </Link>
            ))}
          </div>
        </SectionCard>
      </div>

      {/* Row 6 — Ventures summary (CEO + Finance Manager only) */}
      {canRead('ventures.manage') && data?.ventures && (
        <SectionCard
          title="Ventures — MTD"
          action={
            <Link href="/finance/ventures" className="text-xs text-cdy-red hover:underline">
              View all →
            </Link>
          }
        >
          <div className="flex flex-wrap gap-6 text-sm">
            <div>
              <p className="text-xs text-cdy-muted">Active Ventures</p>
              <p className="mt-1 text-xl font-semibold text-cdy-white">{data.ventures.count}</p>
            </div>
            <div>
              <p className="text-xs text-cdy-muted">Income MTD</p>
              <p className="mt-1 text-xl font-semibold text-green-400">
                {formatCurrency(data.ventures.totalIncomeMTD)}
              </p>
            </div>
            <div>
              <p className="text-xs text-cdy-muted">Expenses MTD</p>
              <p className="mt-1 text-xl font-semibold text-cdy-white">
                {formatCurrency(data.ventures.totalExpensesMTD)}
              </p>
            </div>
            <div>
              <p className="text-xs text-cdy-muted">Net MTD</p>
              <p
                className={`mt-1 text-xl font-semibold ${
                  data.ventures.totalIncomeMTD - data.ventures.totalExpensesMTD >= 0
                    ? 'text-green-400'
                    : 'text-red-400'
                }`}
              >
                {formatCurrency(data.ventures.totalIncomeMTD - data.ventures.totalExpensesMTD)}
              </p>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Row 7 — Reserve Fund (Finance Manager + CEO only) */}
      <PermissionGate feature="finance.reserve" action="read">
        <SectionCard>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-medium uppercase tracking-wide text-cdy-dim">
              Reserve Fund
            </p>
            <Link href="/finance/reserve" className="text-xs text-cdy-red hover:underline">
              Manage →
            </Link>
          </div>
          <MetricHero
            value={`${data?.reserve?.currency ?? 'RWF'} ${Number(data?.reserve?.balance ?? 0).toLocaleString()}`}
            label="Current balance"
            size="md"
            isLoading={isLoading}
          />
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-cdy-navy-border pt-3">
            <div>
              <p className="text-xs text-cdy-dim">In this month</p>
              <p className="font-mono text-sm text-green-400">
                + {Number(data?.reserve?.depositsThisMonth ?? 0).toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-cdy-dim">Out this month</p>
              <p className="font-mono text-sm text-red-400">
                − {Number(data?.reserve?.withdrawalsThisMonth ?? 0).toLocaleString()}
              </p>
            </div>
          </div>
        </SectionCard>
      </PermissionGate>

      {/* Row 7b — Recent Due Bills + Monthly Comparison */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title="Bills due soon"
          action={
            <Link href="/finance/bills" className="text-xs text-cdy-red hover:underline">
              View all →
            </Link>
          }
        >
          {(data?.recentDueBills ?? []).length === 0 ? (
            <p className="py-4 text-center text-sm text-cdy-muted">No bills due in the next 7 days</p>
          ) : (
            <div className="space-y-2">
              {(data?.recentDueBills ?? []).map((bill) => (
                <div
                  key={bill.id}
                  className="flex items-center justify-between rounded-lg border border-cdy-navy-border/50 px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-medium text-cdy-white">{bill.vendorName}</p>
                    <p className={`text-xs ${bill.daysUntilDue <= 0 ? 'text-red-400' : bill.daysUntilDue <= 2 ? 'text-amber-400' : 'text-cdy-muted'}`}>
                      {bill.daysUntilDue <= 0
                        ? `${Math.abs(bill.daysUntilDue)} days overdue`
                        : bill.daysUntilDue === 0
                          ? 'Due today'
                          : `Due in ${bill.daysUntilDue} day${bill.daysUntilDue === 1 ? '' : 's'}`}
                    </p>
                  </div>
                  <span className="font-mono text-sm text-cdy-white">
                    {formatCurrency(bill.amount, bill.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Income vs Expenses — 6 months">
          <div className="space-y-0 overflow-x-auto">
            <div className="grid min-w-[420px] grid-cols-4 gap-2 border-b border-cdy-navy-border pb-2 text-xs uppercase tracking-wide text-cdy-dim">
              <span>Month</span>
              <span className="text-right">Income</span>
              <span className="text-right">Expenses</span>
              <span className="text-right">Net</span>
            </div>
            {(data?.monthlyComparison ?? []).length === 0 ? (
              <p className="py-4 text-center text-sm text-cdy-muted">No data available</p>
            ) : (
              (data?.monthlyComparison ?? []).map((row) => (
                <div
                  key={row.month}
                  className="grid min-w-[420px] grid-cols-4 gap-2 border-b border-cdy-navy-border/40 py-2 text-sm last:border-0"
                >
                  <span className="font-medium text-cdy-muted">{row.month}</span>
                  <span className="text-right font-mono text-green-400">
                    {formatCurrency(row.income)}
                  </span>
                  <span className="text-right font-mono text-red-400">
                    {formatCurrency(row.expenses)}
                  </span>
                  <span className={`text-right font-mono font-semibold ${row.net >= 0 ? 'text-cdy-white' : 'text-orange-400'}`}>
                    {row.net >= 0 ? '+' : ''}{formatCurrency(row.net)}
                  </span>
                </div>
              ))
            )}
          </div>
        </SectionCard>
      </div>

      {/* Row 8 — Recent income + Recent expenses */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="Recent income">
          <DataTable
            columns={['Description', 'Client', 'Method', 'Amount']}
            rows={(data?.recentIncomeTransactions ?? []).map((t) => [
              t.description,
              t.clientName,
              t.method.replace(/_/g, ' '),
              formatCurrency(t.amount),
            ])}
          />
        </SectionCard>

        <SectionCard title="Recent expenses">
          <DataTable
            columns={['Vendor', 'Category', 'Method', 'Amount']}
            rows={(data?.recentExpenseTransactions ?? []).map((e) => [
              e.vendorName,
              e.category.replace(/_/g, ' '),
              e.paymentMethod ? e.paymentMethod.replace(/_/g, ' ') : '—',
              formatCurrency(e.amount),
            ])}
          />
        </SectionCard>
      </div>

      {/* Row 9 — Recent invoices + Top clients */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title="Recent invoices"
          action={
            <Link href="/finance/invoices" className="text-xs text-cdy-red hover:underline">
              View all →
            </Link>
          }
        >
          <DataTable
            columns={['Invoice', 'Client', 'Amount', 'Status']}
            rows={(data?.recentInvoices ?? []).map((inv) => [
              inv.invoiceNumber,
              inv.clientName,
              formatCurrency(Number(inv.total)),
              inv.status,
            ])}
          />
        </SectionCard>

        <SectionCard
          title="Top clients by revenue"
          action={
            <Link href="/crm/clients" className="text-xs text-cdy-red hover:underline">
              View all →
            </Link>
          }
        >
          <DataTable
            columns={['Client', 'Invoiced', 'Collected', 'Outstanding']}
            rows={(data?.topClients ?? []).map((c) => [
              c.companyName,
              formatCurrency(Number(c.totalInvoiced)),
              formatCurrency(Number(c.totalCollected)),
              formatCurrency(Number(c.outstanding)),
            ])}
          />
        </SectionCard>
      </div>

      <DirectIncomeDrawer
        open={directIncomeOpen}
        onClose={() => setDirectIncomeOpen(false)}
      />
    </div>
  );
}

// ─── Financial position (GET /accounting/overview) ──────────────────

type NumericOverviewKey = {
  [K in keyof FinanceOverview]: FinanceOverview[K] extends number ? K : never;
}[keyof FinanceOverview];

interface PositionFigure {
  key: NumericOverviewKey;
  label: string;
  hint: string;
  tone?: 'signed' | 'obligation';
}

const POSITION_GROUPS: { title: string; figures: PositionFigure[] }[] = [
  {
    title: 'Performance — period',
    figures: [
      { key: 'totalBusinessRevenue', label: 'Total Business Revenue', hint: 'Earned revenue, excl. VAT, loans & capital' },
      { key: 'totalBadDebts', label: 'Bad debts written off', hint: 'Invoices that will not be paid; taken off revenue' },
      { key: 'totalOperatingExpenses', label: 'Running costs', hint: 'Payroll, opex, depreciation' },
      { key: 'netProfit', label: 'Net income (profit)', hint: 'Revenue − bad debts + other income − running costs', tone: 'signed' },
      { key: 'totalCashInflows', label: 'Cash in', hint: 'All money received, incl. loans & capital — not income' },
    ],
  },
  {
    title: 'Cash',
    figures: [
      { key: 'totalCashAndBank', label: 'Total Cash & Bank', hint: 'Cash on hand, banks & reserves' },
      { key: 'totalReservedMoney', label: 'Total Reserved Money', hint: 'Held in reserve accounts' },
      { key: 'availableOperatingCash', label: 'Available Operating Cash', hint: 'Cash & bank − reserved money', tone: 'signed' },
      { key: 'totalOutstandingInvoices', label: 'Total Outstanding Invoices', hint: 'Accounts receivable (incl. VAT)' },
    ],
  },
  {
    title: 'Balance sheet & obligations — as of period end',
    figures: [
      { key: 'totalAssets', label: 'Total Assets', hint: 'All asset accounts' },
      { key: 'totalLiabilities', label: 'Total Liabilities', hint: 'All liability accounts' },
      { key: 'totalVatPayable', label: 'Total VAT Payable', hint: 'Output VAT − recoverable input VAT', tone: 'obligation' },
      { key: 'totalStaffAdvances', label: 'Total Staff Advances', hint: 'Salary advances not yet recovered' },
      { key: 'totalMonthlyPayroll', label: 'Total Monthly Payroll', hint: 'Average gross payroll per month' },
    ],
  },
];

function FinancialPositionSection({
  dateFrom,
  dateTo,
}: {
  dateFrom: string;
  dateTo: string;
}): JSX.Element {
  const hasRange = !!(dateFrom && dateTo);
  const { data, isLoading, isError, refetch } = useFinanceOverview(
    hasRange ? { from: dateFrom, to: dateTo } : {},
  );

  return (
    <SectionCard
      title="Financial position"
      action={
        <span className="text-xs text-cdy-muted">
          {data
            ? `${format(new Date(data.period.from), 'MMM d, yyyy')} – ${format(new Date(data.period.to), 'MMM d, yyyy')} · balances as of ${format(new Date(data.asOf), 'MMM d, yyyy')}`
            : hasRange
              ? 'Selected period'
              : 'Month to date'}
        </span>
      }
    >
      {isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
          <p className="text-sm text-[var(--cdy-danger)]">Failed to load financial position.</p>
          <button
            onClick={() => void refetch()}
            className="text-sm text-cdy-muted underline hover:text-cdy-white"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {POSITION_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="mb-2 text-xs uppercase tracking-wide text-cdy-dim">{group.title}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
                {group.figures.map((f) => {
                  const value = data ? data[f.key] : 0;
                  const color =
                    f.tone === 'signed'
                      ? value >= 0
                        ? 'text-green-400'
                        : 'text-orange-400'
                      : f.tone === 'obligation' && value > 0
                        ? 'text-amber-400'
                        : 'text-cdy-white';
                  return (
                    <div
                      key={f.key}
                      className="rounded-lg border border-cdy-navy-border/60 bg-cdy-navy px-4 py-3"
                    >
                      <p className="text-xs text-cdy-muted">{f.label}</p>
                      <p className={`mt-1 font-mono text-lg font-semibold ${color}`}>
                        {isLoading ? '—' : formatCurrency(value)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-cdy-dim">{f.hint}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {data && data.unpaidSalaries > 0 && (
            <p className="text-xs text-amber-300">
              {formatCurrency(data.unpaidSalaries)} of processed salaries is not yet paid.
            </p>
          )}
        </div>
      )}
    </SectionCard>
  );
}

// ─── Revenue / Income / Expenses graph (GET /accounting/performance) ─

const PERF_SERIES = [
  { key: 'revenue', label: 'Revenue', color: '#60A5FA', description: 'Earned business revenue (excl. VAT, loans, capital)' },
  { key: 'income', label: 'Cash in', color: '#4ADE80', description: 'Cash actually received, incl. loans' },
  { key: 'expenses', label: 'Running costs', color: '#F87171', description: 'Payroll, opex, depreciation (excl. bad debts)' },
] as const;

function compactMoney(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}K`;
  return `${sign}${abs.toFixed(0)}`;
}

function PerformanceBars({ data }: { data: PerformanceData }): JSX.Element {
  const [hovered, setHovered] = useState<number | null>(null);
  const series = data.series;
  const width = 800;
  const height = 260;
  const pad = { top: 16, right: 12, bottom: 36, left: 56 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  const values = series.flatMap((s) => [s.revenue, s.income, s.expenses]);
  const maxVal = Math.max(...values, 1);
  const minVal = Math.min(...values, 0);
  const range = maxVal - minVal || 1;
  const y = (v: number): number => pad.top + chartH - ((v - minVal) / range) * chartH;
  const groupW = chartW / Math.max(series.length, 1);
  const barW = Math.max(2, Math.min(18, (groupW * 0.75) / 3));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => minVal + range * t);
  const labelEvery = Math.max(1, Math.ceil(series.length / 12));
  const hov = hovered !== null ? series[hovered] : undefined;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full"
        role="img"
        aria-label="Revenue, cash in and running costs chart"
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y(t)}
              y2={y(t)}
              stroke="#1e3a5f"
              strokeWidth={0.6}
              strokeDasharray="4,4"
            />
            <text x={pad.left - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="#64748B">
              {compactMoney(t)}
            </text>
          </g>
        ))}
        {series.map((s, i) => {
          const gx = pad.left + i * groupW + (groupW - barW * 3) / 2;
          return (
            <g key={s.period} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)}>
              <rect
                x={pad.left + i * groupW}
                y={pad.top}
                width={groupW}
                height={chartH}
                fill={hovered === i ? 'rgba(30,58,95,0.35)' : 'transparent'}
              />
              {PERF_SERIES.map((ps, j) => {
                const v = s[ps.key];
                const top = Math.min(y(v), y(0));
                const h = Math.max(Math.abs(y(v) - y(0)), v !== 0 ? 1 : 0);
                return (
                  <rect
                    key={ps.key}
                    x={gx + j * barW}
                    y={top}
                    width={Math.max(1, barW - 1)}
                    height={h}
                    rx={1.5}
                    fill={ps.color}
                  />
                );
              })}
              {i % labelEvery === 0 && (
                <text
                  x={pad.left + i * groupW + groupW / 2}
                  y={height - 14}
                  textAnchor="middle"
                  fontSize={10}
                  fill="#94A3B8"
                >
                  {s.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hov && (
        <div className="pointer-events-none absolute right-2 top-2 rounded-md border border-cdy-navy-border bg-cdy-navy-light px-3 py-2 text-xs shadow-lg">
          <p className="mb-1 font-medium text-cdy-white">{hov.label}</p>
          {PERF_SERIES.map((ps) => (
            <p key={ps.key} className="flex items-center gap-2 text-cdy-muted">
              <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: ps.color }} />
              {ps.label}: <span className="font-mono text-cdy-white">{formatCurrency(hov[ps.key])}</span>
            </p>
          ))}
          {(hov.badDebts ?? 0) !== 0 && (
            <p className="text-cdy-muted">
              Bad debts: <span className="font-mono text-cdy-white">{formatCurrency(hov.badDebts ?? 0)}</span>
            </p>
          )}
          <p className="mt-1 text-cdy-muted">
            Net income (profit):{' '}
            <span className={`font-mono ${hov.netProfit >= 0 ? 'text-green-400' : 'text-orange-400'}`}>
              {formatCurrency(hov.netProfit)}
            </span>
          </p>
        </div>
      )}
    </div>
  );
}

const GRANULARITY_OPTIONS: { value: Granularity; label: string }[] = [
  { value: 'month', label: 'Monthly' },
  { value: 'quarter', label: 'Quarterly' },
  { value: 'year', label: 'Yearly' },
];

/** Explains why running costs can exceed cash paid out: depreciation never leaves an account. */
function nonCashNote(depreciation: number): string {
  return depreciation > 0.005 ? `of which not paid in cash: depreciation ${formatCurrency(depreciation)}` : '';
}

function PerformanceSection(): JSX.Element {
  const [granularity, setGranularity] = useState<Granularity>('month');
  const [categories, setCategories] = useState<IncomeCategory[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const { data, isLoading, isError, refetch } = usePerformance({
    granularity,
    incomeCategories: categories,
  });

  function toggleCategory(c: IncomeCategory): void {
    setCategories((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  }

  const hasData =
    !!data && data.series.some((s) => s.revenue !== 0 || s.income !== 0 || s.expenses !== 0);
  const sources = data?.bySource.filter((s) => s.income !== 0 || s.revenue !== 0) ?? [];

  return (
    <SectionCard
      title="Revenue, cash in & running costs"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setFilterOpen((o) => !o)}
              className="rounded-md border border-cdy-navy-border px-3 py-1 text-xs text-cdy-muted hover:text-cdy-white"
              aria-expanded={filterOpen}
            >
              Income source: {categories.length === 0 ? 'All' : `${categories.length} selected`} ▾
            </button>
            {filterOpen && (
              <div className="absolute right-0 z-20 mt-1 w-64 rounded-md border border-cdy-navy-border bg-cdy-navy-light p-2 shadow-xl">
                {INCOME_CATEGORIES.map((c) => (
                  <label
                    key={c}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs text-cdy-white hover:bg-cdy-navy"
                  >
                    <input
                      type="checkbox"
                      checked={categories.includes(c)}
                      onChange={() => toggleCategory(c)}
                    />
                    {INCOME_CATEGORY_LABELS[c]}
                  </label>
                ))}
                <div className="mt-1 flex justify-between border-t border-cdy-navy-border px-2 pt-2">
                  <button
                    type="button"
                    className="text-xs text-cdy-muted underline hover:text-cdy-white"
                    onClick={() => setCategories([])}
                  >
                    All sources
                  </button>
                  <button
                    type="button"
                    className="text-xs text-cdy-red hover:underline"
                    onClick={() => setFilterOpen(false)}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="flex overflow-hidden rounded-md border border-cdy-navy-border">
            {GRANULARITY_OPTIONS.map((g) => (
              <button
                key={g.value}
                type="button"
                onClick={() => setGranularity(g.value)}
                className={`px-3 py-1 text-xs ${
                  granularity === g.value
                    ? 'bg-cdy-red-light text-cdy-red'
                    : 'text-cdy-muted hover:text-cdy-white'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap gap-4">
        {PERF_SERIES.map((ps) => (
          <div key={ps.key} className="flex items-center gap-2 text-xs">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: ps.color }} />
            <span className="font-medium text-cdy-white">{ps.label}</span>
            <span className="text-cdy-dim">— {ps.description}</span>
          </div>
        ))}
      </div>
      {categories.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => toggleCategory(c)}
              className="rounded-full border border-cdy-red/40 bg-cdy-red-light px-2 py-0.5 text-[11px] text-cdy-red"
            >
              {INCOME_CATEGORY_LABELS[c]} ×
            </button>
          ))}
          <span className="text-[11px] text-cdy-dim">
            Source filter applies to revenue & cash in; bad debts and running costs are always the total.
          </span>
        </div>
      )}
      {isLoading ? (
        <div className="h-[260px] animate-pulse rounded-lg bg-cdy-navy" />
      ) : isError ? (
        <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
          <p className="text-sm text-[var(--cdy-danger)]">Failed to load performance data.</p>
          <button
            onClick={() => void refetch()}
            className="text-sm text-cdy-muted underline hover:text-cdy-white"
          >
            Retry
          </button>
        </div>
      ) : !data || !hasData ? (
        <p className="py-10 text-center text-sm text-cdy-muted">
          No revenue, cash in or costs recorded for this range.
        </p>
      ) : (
        <>
          <PerformanceBars data={data} />
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-cdy-navy-border pt-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { label: 'Revenue', value: data.totals.revenue, cls: 'text-blue-400', note: 'Services billed, excl. VAT' },
              {
                label: 'Bad debts',
                value: data.totals.badDebts ?? 0,
                cls: 'text-orange-300',
                note: 'Invoices written off; taken off revenue',
              },
              {
                label: 'Running costs',
                value: data.totals.expenses,
                cls: 'text-red-400',
                note: nonCashNote(data.totals.depreciation ?? 0) || 'Payroll, suppliers, rent, office…',
              },
              {
                label: 'Net income (profit)',
                value: data.totals.netProfit,
                cls: data.totals.netProfit >= 0 ? 'text-cdy-white' : 'text-orange-400',
                note: 'Revenue − bad debts − running costs',
              },
              {
                label: 'Cash in',
                value: data.totals.income,
                cls: 'text-green-400',
                note: 'Money received, incl. loans — not income',
              },
            ].map((t) => (
              <div key={t.label}>
                <p className="text-xs text-cdy-dim">{t.label} — range total</p>
                <p className={`font-mono text-sm font-semibold ${t.cls}`}>{formatCurrency(t.value)}</p>
                {'note' in t && t.note && <p className="mt-0.5 text-[11px] text-cdy-dim">{t.note}</p>}
              </div>
            ))}
          </div>
          {sources.length > 0 && (
            <div className="mt-4 overflow-x-auto border-t border-cdy-navy-border pt-3">
              <p className="mb-2 text-xs uppercase tracking-wide text-cdy-dim">
                By income source (whole range)
              </p>
              <table className="w-full min-w-[420px] text-xs">
                <thead>
                  <tr className="text-left text-cdy-dim">
                    <th className="pb-1 font-medium">Source</th>
                    <th className="pb-1 text-right font-medium">Revenue</th>
                    <th className="pb-1 text-right font-medium">Cash in</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((s) => (
                    <tr key={s.category} className="border-t border-cdy-navy-border/40">
                      <td className="py-1.5 text-cdy-muted">{INCOME_CATEGORY_LABELS[s.category] ?? s.label}</td>
                      <td className="py-1.5 text-right font-mono text-cdy-white">
                        {formatCurrency(s.revenue)}
                      </td>
                      <td className="py-1.5 text-right font-mono text-cdy-white">
                        {formatCurrency(s.income)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </SectionCard>
  );
}
