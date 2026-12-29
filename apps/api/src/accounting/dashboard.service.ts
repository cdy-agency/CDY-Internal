import { Injectable } from '@nestjs/common';
import { LedgerAccountType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { openBillBalances } from '../bills/bill-balances';
import { ACC, ALL_CASH_SUBTYPES, SUBTYPE } from './chart-of-accounts';
import { Granularity, LedgerQueryService } from './ledger-query.service';
import { MoneyFlowRow, MoneyFlowsService } from './money-flows.service';

export const DASHBOARD_VIEWS = [
  'this_month',
  'this_quarter',
  'this_year',
  'monthly',
  'quarterly',
  'annually',
  'overall',
] as const;
export type DashboardView = (typeof DASHBOARD_VIEWS)[number];

/** Profit and cash figures for one period. */
export interface DashboardFigures {
  revenue: number;
  badDebts: number;
  /** Running costs: payroll, opex, depreciation (bad debts excluded). */
  costs: number;
  /** Net income: revenue − bad debts + other income − running costs. */
  profit: number;
  /** Profit as % of revenue; null when there is no revenue. */
  margin: number | null;
  cashIn: number;
  /** Cash in from clients and other business receipts (no loans, no reserve). */
  cashFromBusiness: number;
  loansIn: number;
  fromReserve: number;
  cashOut: number;
  /** Running costs actually paid in cash. */
  costsPaid: number;
  netCash: number;
  /** Money out whose bank / cash account was not recorded. */
  unrecordedOut: number;
}

export interface DashboardPeriod extends DashboardFigures {
  key: string;
  label: string;
  from: string;
  to: string;
  /** True when the period is cut short by the books' start or by today. */
  partial: boolean;
}

export interface Amount {
  label: string;
  amount: number;
}

/** One company money account (bank, mobile money, cash, reserve) and its balance in the books. */
export interface DashboardAccount {
  code: string;
  name: string;
  kind: 'operating' | 'reserve';
  /** The catch-all for payments recorded without saying which account. */
  unassigned: boolean;
  balance: number;
}

export interface DashboardAlert {
  title: string;
  text: string;
  href?: string;
}

export interface FinanceDashboard {
  view: DashboardView;
  layout: 'single' | 'series' | 'overall';
  title: string;
  subtitle: string;
  /** Unit of one trend / table row: month, quarter or year. */
  unit: Granularity;
  booksStart: string;
  from: string;
  to: string;
  current: DashboardFigures;
  previous: DashboardFigures | null;
  previousLabel: string | null;
  /** Rows for the trend chart and, in series layouts, the table. */
  periods: DashboardPeriod[];
  balances: {
    cashNow: number;
    reserve: number;
    receivables: number;
    overdueCount: number;
    overdueAmount: number;
    payables: number;
    /** Supplier instalments (equipment etc. bought on credit). */
    instalments: {
      /** Still owed on purchases paid in instalments. */
      owed: number;
      /** Unpaid instalments due in the next 30 days. */
      dueSoonCount: number;
      dueSoonAmount: number;
      /** Instalments whose due date has passed. */
      overdueCount: number;
      overdueAmount: number;
    };
    loans: number;
    /** Every money account with activity, operating ones first. */
    accounts: DashboardAccount[];
  };
  costsByCategory: Amount[];
  revenueByClient: Amount[];
  revenueByType: Amount[];
  moneyIn: Amount[];
  moneyOut: Amount[];
  alerts: DashboardAlert[];
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (n: number) => `RWF ${Math.round(n).toLocaleString('en-US')}`;
const pct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(0)}%`;

/** Start of the month / quarter / year containing `d` (UTC). */
function periodStart(d: Date, unit: Granularity): Date {
  const y = d.getUTCFullYear();
  if (unit === 'year') return new Date(Date.UTC(y, 0, 1));
  const m = d.getUTCMonth();
  return new Date(Date.UTC(y, unit === 'quarter' ? m - (m % 3) : m, 1));
}

function addPeriods(d: Date, unit: Granularity, n: number): Date {
  const months = unit === 'year' ? 12 * n : unit === 'quarter' ? 3 * n : n;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
}

function periodKey(d: Date, unit: Granularity): string {
  const s = periodStart(d, unit);
  return s.toISOString().slice(0, 10);
}

function periodLabel(start: Date, unit: Granularity, withYear = false): string {
  const y = start.getUTCFullYear();
  if (unit === 'year') return String(y);
  if (unit === 'quarter') return `Q${Math.floor(start.getUTCMonth() / 3) + 1}${withYear ? ` ${y}` : ''}`;
  return `${MONTHS[start.getUTCMonth()]}${withYear ? ` ${y}` : ''}`;
}

const dayLabel = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/**
 * The finance dashboard in seven period views. Every figure comes from the
 * central ledger: profit figures from revenue / expense accounts, cash
 * figures from Money In & Out (the cash side of the ledger), so the
 * dashboard, the P&L and Money In & Out always agree.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerQueryService,
    private readonly moneyFlows: MoneyFlowsService,
  ) {}

  async get(view: DashboardView, nowInput = new Date()): Promise<FinanceDashboard> {
    await this.ledger.ensureSynced();
    const now = nowInput;
    const booksStart = await this.booksStart(now);

    const single = view === 'this_month' || view === 'this_quarter' || view === 'this_year';
    const unit: Granularity =
      view === 'this_month' || view === 'monthly' || view === 'overall' || view === 'this_year'
        ? 'month'
        : view === 'this_quarter' || view === 'quarterly'
          ? 'quarter'
          : 'year';
    // The period the cards describe.
    const span: Granularity = view === 'this_month' ? 'month' : view === 'this_quarter' ? 'quarter' : 'year';

    let from: Date;
    let prevFrom: Date | null = null;
    let prevTo: Date | null = null;
    let trendFrom: Date;
    if (single) {
      const start = periodStart(now, span);
      from = start < booksStart ? booksStart : start;
      const ps = addPeriods(start, span, -1);
      if (start > booksStart) {
        prevFrom = ps < booksStart ? booksStart : ps;
        prevTo = new Date(start.getTime() - 1);
      }
      // Trend: the last 6 periods of the card's size (months within the year).
      trendFrom = view === 'this_year' ? from : addPeriods(start, unit, -5);
      if (trendFrom < booksStart) trendFrom = booksStart;
    } else {
      from = booksStart;
      trendFrom = booksStart;
    }
    const to = now;

    const [rows, flows, prevRows, prevFlows] = await Promise.all([
      this.ledger.periodRows(trendFrom < from ? trendFrom : from, to, unit),
      this.moneyFlows.list(this.ymd(trendFrom < from ? trendFrom : from), this.ymd(to)),
      prevFrom && prevTo ? this.ledger.periodRows(prevFrom, prevTo, unit) : Promise.resolve(null),
      prevFrom && prevTo ? this.moneyFlows.list(this.ymd(prevFrom), this.ymd(prevTo)) : Promise.resolve(null),
    ]);

    // Periods for the chart / table.
    const periods: DashboardPeriod[] = [];
    const lastStart = periodStart(now, unit);
    for (let s = periodStart(trendFrom, unit); s <= lastStart; s = addPeriods(s, unit, 1)) {
      const pFrom = s < trendFrom ? trendFrom : s;
      const end = new Date(addPeriods(s, unit, 1).getTime() - 1);
      const pTo = end > now ? now : end;
      const key = periodKey(s, unit);
      const figures = this.figures(
        rows.filter((r) => periodKey(r.period, unit) === key),
        flows.rows.filter((f) => periodKey(new Date(f.date), unit) === key),
      );
      periods.push({
        key,
        label: periodLabel(s, unit, unit !== 'month' || view === 'overall' || view === 'monthly'),
        from: pFrom.toISOString(),
        to: pTo.toISOString(),
        partial: pFrom > s || pTo < end,
        ...figures,
      });
    }

    const inRange = (d: Date) => d >= from && d <= to;
    // Rows come in period buckets; a bucket belongs to the range when it starts in it
    // (the range always starts on a bucket boundary or on the books' start).
    const firstBucket = periodStart(from, unit);
    const current = this.figures(
      rows.filter((r) => r.period >= firstBucket),
      flows.rows.filter((f) => inRange(new Date(f.date))),
    );
    const previous = prevRows && prevFlows ? this.figures(prevRows, prevFlows.rows) : null;

    const [balances, costsByCategory, revenueByClient, revenueByType] = await Promise.all([
      this.balances(now, booksStart),
      this.costsByCategory(from, to),
      this.revenueByClient(from, to),
      this.revenueByType(from, to),
    ]);
    const currentFlows = flows.rows.filter((f) => inRange(new Date(f.date)));

    const titles: Record<DashboardView, string> = {
      this_month: `This month · ${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}`,
      this_quarter: `This quarter · ${periodLabel(periodStart(now, 'quarter'), 'quarter', true)}`,
      this_year: `This year · ${now.getUTCFullYear()}`,
      monthly: 'Monthly',
      quarterly: 'Quarterly',
      annually: 'Annually',
      overall: 'Overall',
    };
    const previousLabel = prevFrom ? periodLabel(periodStart(prevFrom, span), span, span !== 'month') : null;
    const subtitle = single
      ? `${dayLabel(from)} – ${dayLabel(to)} · ${previousLabel ? `compared with ${previousLabel}` : 'nothing to compare with: the books start on ' + dayLabel(booksStart)}`
      : `Since the books start on ${dayLabel(booksStart)} · up to ${dayLabel(to)}`;

    return {
      view,
      layout: single ? 'single' : view === 'overall' ? 'overall' : 'series',
      title: titles[view],
      subtitle,
      unit,
      booksStart: booksStart.toISOString(),
      from: from.toISOString(),
      to: to.toISOString(),
      current,
      previous,
      previousLabel,
      periods,
      balances,
      costsByCategory,
      revenueByClient,
      revenueByType,
      moneyIn: this.groupTotals(currentFlows, 'in'),
      moneyOut: this.groupTotals(currentFlows, 'out'),
      alerts: this.alerts(current, previous, previousLabel, balances, revenueByClient),
    };
  }

  /** The first day the books cover: the data cutoff, else the first entry. */
  private async booksStart(now: Date): Promise<Date> {
    const settings = await this.prisma.financeSetting.findMany({
      where: { key: { in: ['exclude_old_data_enabled', 'exclude_old_data_cutoff'] } },
    });
    const get = (k: string) => settings.find((s) => s.key === k)?.value;
    if (get('exclude_old_data_enabled') === 'true') {
      const d = new Date(String(get('exclude_old_data_cutoff') ?? ''));
      if (!Number.isNaN(d.getTime())) return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    }
    const first = await this.prisma.journalEntry.findFirst({ orderBy: { date: 'asc' }, select: { date: true } });
    const d = first?.date ?? now;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }

  private figures(rows: Parameters<LedgerQueryService['totalsFromRows']>[0], flows: MoneyFlowRow[]): DashboardFigures {
    const t = this.ledger.totalsFromRows(rows);
    const sum = (pred: (f: MoneyFlowRow) => boolean) => r2(flows.filter(pred).reduce((s, f) => s + f.amount, 0));
    const cashIn = sum((f) => f.direction === 'in');
    const cashOut = sum((f) => f.direction === 'out');
    const badDebts = t.badDebts ?? 0;
    return {
      revenue: t.revenue,
      badDebts,
      costs: t.expenses,
      profit: t.netProfit,
      margin: t.revenue ? r2((t.netProfit / t.revenue) * 100) : null,
      cashIn,
      cashFromBusiness: sum((f) => f.direction === 'in' && (f.group === 'business' || f.group === 'other')),
      loansIn: sum((f) => f.direction === 'in' && f.group === 'loans'),
      fromReserve: sum((f) => f.direction === 'in' && f.group === 'reserve'),
      cashOut,
      costsPaid: sum((f) => f.direction === 'out' && f.group === 'costs'),
      netCash: r2(cashIn - cashOut),
      unrecordedOut: sum((f) => f.direction === 'out' && !f.accountRecorded),
    };
  }

  private groupTotals(flows: MoneyFlowRow[], direction: 'in' | 'out'): Amount[] {
    const labels: Record<string, string> =
      direction === 'in'
        ? {
            business: 'From clients & business',
            loans: 'Loans & owner capital',
            reserve: 'Taken back from reserve / assets sold',
            other: 'Other receipts',
          }
        : {
            costs: 'Running costs paid',
            loans: 'Loan repayments, refunds & salary advances',
            savings: 'Put into reserve / equipment bought',
            other: 'Other payments',
          };
    return Object.entries(labels)
      .map(([group, label]) => ({
        label,
        amount: r2(flows.filter((f) => f.direction === direction && f.group === group).reduce((s, f) => s + f.amount, 0)),
      }))
      .filter((a) => a.amount !== 0);
  }

  private async balances(now: Date, booksStart: Date) {
    const b = await this.ledger.accountBalances(now);
    const sum = (pred: (a: { subtype: string; type: LedgerAccountType }) => boolean) => this.ledger.sumBy(b, pred);
    const cashAndBank = sum((a) => ALL_CASH_SUBTYPES.includes(a.subtype));
    const reserve = sum((a) => a.subtype === SUBTYPE.RESERVE);
    const [overdue] = await this.prisma.$queryRaw<Array<{ count: bigint; amount: Prisma.Decimal | null }>>`
      SELECT count(*) AS count, SUM(i.total - COALESCE(p.paid, 0)) AS amount
      FROM "Invoice" i
      LEFT JOIN (
        SELECT "invoiceId", SUM(amount) AS paid FROM "Payment" WHERE "deletedAt" IS NULL GROUP BY "invoiceId"
      ) p ON p."invoiceId" = i.id
      WHERE i."deletedAt" IS NULL
        AND i.status IN ('SENT', 'OVERDUE', 'PARTIALLY_PAID')
        AND i."dueDate" < ${new Date(now.getTime() - 30 * DAY)}
        AND COALESCE(i."sentAt", i."createdAt") >= ${booksStart}
        AND i.total - COALESCE(p.paid, 0) > 0.005
    `;
    const accounts: DashboardAccount[] = b
      .filter((a) => ALL_CASH_SUBTYPES.includes(a.subtype) && (a.debit !== 0 || a.credit !== 0))
      .map((a) => ({
        code: a.code,
        name: a.name,
        kind: a.subtype === SUBTYPE.RESERVE ? ('reserve' as const) : ('operating' as const),
        unassigned: a.code === ACC.BANK_UNASSIGNED,
        balance: a.balance,
      }))
      .sort((x, y) => (x.kind === y.kind ? Number(x.unassigned) - Number(y.unassigned) || y.balance - x.balance : x.kind === 'operating' ? -1 : 1));
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const in30 = new Date(today.getTime() + 31 * DAY);
    const lines = (await openBillBalances(this.prisma)).flatMap((bill) =>
      bill.due.filter((d) => d.instalmentNumber !== null).map((d) => ({ ...d, bill })),
    );
    const soon = lines.filter((l) => l.dueDate >= today && l.dueDate < in30);
    const late = lines.filter((l) => l.dueDate < today);
    const total = (xs: typeof lines) => r2(xs.reduce((s, l) => s + l.amount, 0));
    return {
      accounts,
      cashNow: r2(cashAndBank - reserve),
      reserve,
      receivables: sum((a) => a.subtype === SUBTYPE.RECEIVABLE),
      overdueCount: Number(overdue?.count ?? 0),
      overdueAmount: r2(Number(overdue?.amount ?? 0)),
      payables: sum((a) => a.subtype === SUBTYPE.PAYABLE),
      instalments: {
        owed: total(lines),
        dueSoonCount: soon.length,
        dueSoonAmount: total(soon),
        overdueCount: late.length,
        overdueAmount: total(late),
      },
      loans: sum((a) => a.subtype === SUBTYPE.LOAN),
    };
  }

  private async costsByCategory(from: Date, to: Date): Promise<Amount[]> {
    const rows = await this.prisma.$queryRaw<Array<{ label: string; amount: Prisma.Decimal }>>`
      SELECT a.name AS label, SUM(l.debit - l.credit) AS amount
      FROM "JournalLine" l
      JOIN "JournalEntry" e ON e.id = l."entryId"
      JOIN "LedgerAccount" a ON a.id = l."accountId"
      WHERE e.date >= ${from} AND e.date <= ${to}
        AND a.type = 'EXPENSE' AND a.subtype <> ${SUBTYPE.BAD_DEBT}
      GROUP BY a.name
      HAVING ABS(SUM(l.debit - l.credit)) > 0.005
      ORDER BY 2 DESC
    `;
    return rows.map((r) => ({ label: r.label.replace(/\s*\(non-payroll\)\s*/i, ' ').trim(), amount: r2(Number(r.amount)) }));
  }

  private async revenueByClient(from: Date, to: Date): Promise<Amount[]> {
    const rows = await this.prisma.$queryRaw<Array<{ label: string | null; amount: Prisma.Decimal }>>`
      SELECT COALESCE(NULLIF(c."companyName", ''), c."contactName") AS label, SUM(l.credit - l.debit) AS amount
      FROM "JournalLine" l
      JOIN "JournalEntry" e ON e.id = l."entryId"
      JOIN "LedgerAccount" a ON a.id = l."accountId"
      LEFT JOIN "Client" c ON c.id = l."clientId"
      WHERE e.date >= ${from} AND e.date <= ${to} AND a.subtype = ${SUBTYPE.REVENUE}
      GROUP BY 1
      HAVING ABS(SUM(l.credit - l.debit)) > 0.005
      ORDER BY 2 DESC
    `;
    return rows.map((r) => ({ label: r.label ?? 'No client recorded', amount: r2(Number(r.amount)) }));
  }

  private async revenueByType(from: Date, to: Date): Promise<Amount[]> {
    const rows = await this.prisma.$queryRaw<Array<{ label: string; amount: Prisma.Decimal }>>`
      SELECT a.name AS label, SUM(l.credit - l.debit) AS amount
      FROM "JournalLine" l
      JOIN "JournalEntry" e ON e.id = l."entryId"
      JOIN "LedgerAccount" a ON a.id = l."accountId"
      WHERE e.date >= ${from} AND e.date <= ${to} AND a.subtype = ${SUBTYPE.REVENUE}
      GROUP BY a.name
      HAVING ABS(SUM(l.credit - l.debit)) > 0.005
      ORDER BY 2 DESC
    `;
    return rows.map((r) => ({ label: r.label, amount: r2(Number(r.amount)) }));
  }

  private alerts(
    cur: DashboardFigures,
    prev: DashboardFigures | null,
    prevLabel: string | null,
    bal: FinanceDashboard['balances'],
    clients: Amount[],
  ): DashboardAlert[] {
    const out: DashboardAlert[] = [];
    if (prev && prev.costs > 0 && prev.revenue > 0) {
      const c = (cur.costs / prev.costs - 1) * 100;
      const r = (cur.revenue / prev.revenue - 1) * 100;
      if (c > r + 10)
        out.push({
          title: `Running costs ${pct(c)} vs ${prevLabel}, revenue ${pct(r)}.`,
          text: 'Costs are growing faster than revenue.',
          href: '/finance/reports/pl',
        });
    }
    if (cur.profit < 0 && cur.loansIn > 0)
      out.push({
        title: `${fmt(cur.loansIn)} of cash in came from loans.`,
        text: 'The business made a loss in this period; borrowing kept cash going.',
        href: '/finance/reports/money-flow',
      });
    if (cur.unrecordedOut > 0)
      out.push({
        title: `${fmt(cur.unrecordedOut)} of money out has no bank or cash account recorded.`,
        text: 'Cash per account cannot be trusted until it is filled in.',
        href: '/finance/reports/money-flow',
      });
    if (bal.overdueCount > 0)
      out.push({
        title: `${bal.overdueCount} invoice${bal.overdueCount === 1 ? ' is' : 's are'} over 30 days late (${fmt(bal.overdueAmount)}).`,
        text: 'Follow up with the client or write it off.',
        href: '/finance/invoices',
      });
    if (bal.instalments.overdueCount > 0)
      out.push({
        title: `${bal.instalments.overdueCount} supplier instalment${bal.instalments.overdueCount === 1 ? ' is' : 's are'} overdue (${fmt(bal.instalments.overdueAmount)}).`,
        text: 'Pay them, or record the payment if it was already made.',
        href: '/finance/bills',
      });
    if (bal.instalments.dueSoonCount > 0)
      out.push({
        title: `${bal.instalments.dueSoonCount} supplier instalment${bal.instalments.dueSoonCount === 1 ? '' : 's'} due in the next 30 days (${fmt(bal.instalments.dueSoonAmount)}).`,
        text: 'Keep this much cash available.',
        href: '/finance/bills',
      });
    if (cur.badDebts > 0)
      out.push({
        title: `${fmt(cur.badDebts)} of invoices written off as bad debts.`,
        text: 'Check why, and whether a credit note was meant instead.',
        href: '/finance/reports/pl',
      });
    const noClient = clients.find((c) => c.label === 'No client recorded');
    if (noClient && noClient.amount > 0)
      out.push({
        title: `${fmt(noClient.amount)} of revenue has no client.`,
        text: 'Link it to a client so client reports add up.',
      });
    if (bal.cashNow < 0)
      out.push({
        title: 'Cash now is negative.',
        text: 'Enter the opening balances of the company accounts (Finance → Settings → Accounts).',
        href: '/finance/settings',
      });
    return out;
  }

  private ymd(d: Date): string {
    return d.toISOString().slice(0, 10);
  }
}
