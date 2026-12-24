import { Injectable } from '@nestjs/common';
import { AssetCategory, IncomeCategory, LedgerAccountType, PayrollStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  ACCUM_DEPRECIATION_ACCOUNT,
  ALL_CASH_SUBTYPES,
  FIXED_ASSET_ACCOUNT,
  OPERATING_CASH_SUBTYPES,
  SUBTYPE,
} from './chart-of-accounts';
import { INCOME_CATEGORY_LABELS } from './income-category.util';
import { AccountBalance, Granularity, LedgerQueryService } from './ledger-query.service';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function endOfDay(d: Date): Date {
  const x = new Date(d);
  x.setUTCHours(23, 59, 59, 999);
  return x;
}
export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}

export interface Line {
  code: string;
  label: string;
  amount: number;
}

const toLines = (accounts: AccountBalance[]): Line[] =>
  accounts
    .filter((a) => Math.abs(a.balance) >= 0.005)
    .map((a) => ({ code: a.code, label: a.name, amount: a.balance }));

const total = (lines: Line[]) => r2(lines.reduce((s, l) => s + l.amount, 0));

@Injectable()
export class AccountingReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerQueryService,
  ) {}

  // ─── Balance Sheet ────────────────────────────────────────────

  async balanceSheet(asOfInput?: string) {
    await this.ledger.ensureSynced();
    const asOf = endOfDay(asOfInput ? new Date(asOfInput) : new Date());
    const fyStart = new Date(Date.UTC(asOf.getUTCFullYear(), 0, 1));
    const [all, priorYears] = await Promise.all([
      this.ledger.accountBalances(asOf),
      this.ledger.accountBalances(new Date(fyStart.getTime() - 1)),
    ]);
    const of = (...subtypes: string[]) => all.filter((a) => subtypes.includes(a.subtype));

    // Fixed assets at net book value, grouped per category (cost − accumulated depreciation).
    const fixedCost = of(SUBTYPE.FIXED_ASSET);
    const accDep = of(SUBTYPE.ACCUM_DEPRECIATION);
    const depCodeFor = new Map(
      Object.keys(FIXED_ASSET_ACCOUNT).map((cat) => [
        FIXED_ASSET_ACCOUNT[cat as AssetCategory],
        ACCUM_DEPRECIATION_ACCOUNT[cat as AssetCategory],
      ]),
    );
    const fixedAssets = fixedCost
      .map((c) => {
        const dep = accDep.find((d) => d.code === depCodeFor.get(c.code));
        const accumulated = dep ? -dep.balance : 0;
        return {
          code: c.code,
          label: c.name,
          cost: c.balance,
          accumulatedDepreciation: r2(accumulated),
          amount: r2(c.balance - accumulated),
        };
      })
      .filter((f) => Math.abs(f.cost) >= 0.005 || Math.abs(f.accumulatedDepreciation) >= 0.005);

    const currentAssets = {
      cashOnHand: toLines(of(SUBTYPE.CASH)),
      bankBalances: toLines(of(SUBTYPE.BANK)),
      reserveAccounts: toLines(of(SUBTYPE.RESERVE)),
      accountsReceivable: toLines(of(SUBTYPE.RECEIVABLE)),
      staffAdvances: toLines(of(SUBTYPE.EMPLOYEE_ADVANCE)),
      vatRecoverable: toLines(of(SUBTYPE.VAT_RECEIVABLE)),
    };
    const otherAssets = toLines(of(SUBTYPE.OTHER_ASSET));
    const totalAssets = this.ledger.sumBy(all, (a) => a.type === LedgerAccountType.ASSET);

    const liabilities = {
      bankLoans: toLines(of(SUBTYPE.LOAN)),
      supplierPayables: toLines(of(SUBTYPE.PAYABLE)),
      salariesPayable: toLines(of(SUBTYPE.SALARIES_PAYABLE)),
      payrollDeductions: toLines(of(SUBTYPE.PAYROLL_LIABILITY)),
      vatPayable: toLines(of(SUBTYPE.VAT_PAYABLE)),
      otherLiabilities: toLines(of(SUBTYPE.OTHER_LIABILITY)),
    };
    const totalLiabilities = this.ledger.sumBy(all, (a) => a.type === LedgerAccountType.LIABILITY);

    const retainedEarnings = this.ledger.netProfit(priorYears);
    const currentYearProfit = r2(this.ledger.netProfit(all) - retainedEarnings);
    const capital = this.ledger.sumBy(all, (a) => a.subtype === SUBTYPE.CAPITAL);
    const opening = this.ledger.sumBy(all, (a) => a.subtype === SUBTYPE.OPENING_EQUITY);
    const totalEquity = r2(capital + opening + retainedEarnings + currentYearProfit);

    const difference = r2(totalAssets - (totalLiabilities + totalEquity));
    const operatingCash = this.ledger.sumBy(all, (a) => OPERATING_CASH_SUBTYPES.includes(a.subtype));

    return {
      asOf: asOf.toISOString(),
      assets: {
        current: currentAssets,
        fixedAssets,
        otherAssets,
        totals: {
          cashAndBank: this.ledger.sumBy(all, (a) => ALL_CASH_SUBTYPES.includes(a.subtype)),
          reserved: this.ledger.sumBy(all, (a) => a.subtype === SUBTYPE.RESERVE),
          operatingCash,
          fixedAssetsNbv: r2(fixedAssets.reduce((s, f) => s + f.amount, 0)),
        },
        totalAssets,
      },
      liabilities: { ...liabilities, totalLiabilities },
      equity: {
        ownersCapital: capital,
        openingBalances: opening,
        retainedEarnings,
        currentYearProfit,
        accumulatedProfits: r2(retainedEarnings + currentYearProfit),
        totalEquity,
      },
      totalLiabilitiesAndEquity: r2(totalLiabilities + totalEquity),
      balanced: Math.abs(difference) < 0.01,
      difference,
      warnings: operatingCash < 0
        ? [
            'Operating cash is negative: the system only knows money recorded in it. ' +
              'Set opening balances on your company accounts (Finance → Settings → Accounts) ' +
              'or post an opening-balance journal.',
          ]
        : [],
    };
  }

  // ─── Profit & Loss ────────────────────────────────────────────

  async profitAndLoss(fromInput?: string, toInput?: string) {
    await this.ledger.ensureSynced();
    const now = new Date();
    const from = startOfDay(fromInput ? new Date(fromInput) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    const to = endOfDay(toInput ? new Date(toInput) : now);
    const span = to.getTime() - from.getTime();
    const prevTo = new Date(from.getTime() - 1);
    const prevFrom = new Date(prevTo.getTime() - span);

    const build = async (f: Date, t: Date) => {
      const b = await this.ledger.accountBalances(t, f);
      const revenue = toLines(b.filter((a) => a.subtype === SUBTYPE.REVENUE));
      const otherIncome = toLines(b.filter((a) => a.subtype === SUBTYPE.OTHER_INCOME));
      const payroll = toLines(b.filter((a) => a.subtype === SUBTYPE.PAYROLL_EXPENSE));
      const operating = toLines(b.filter((a) => a.subtype === SUBTYPE.OPEX));
      const depreciation = toLines(b.filter((a) => a.subtype === SUBTYPE.DEPRECIATION));
      const badDebts = toLines(b.filter((a) => a.subtype === SUBTYPE.BAD_DEBT));
      const totalRevenue = total(revenue);
      // Bad debts are their own line between revenue and running costs.
      const totalBadDebts = total(badDebts);
      const revenueAfterBadDebts = r2(totalRevenue - totalBadDebts);
      const totalExpenses = r2(total(payroll) + total(operating) + total(depreciation));
      const operatingProfit = r2(revenueAfterBadDebts - totalExpenses);
      const netProfit = r2(operatingProfit + total(otherIncome));
      return {
        revenue: { lines: revenue, total: totalRevenue },
        badDebts: { lines: badDebts, total: totalBadDebts },
        revenueAfterBadDebts,
        expenses: {
          payroll: { lines: payroll, total: total(payroll) },
          operating: { lines: operating, total: total(operating) },
          depreciation: { lines: depreciation, total: total(depreciation) },
          total: totalExpenses,
        },
        operatingProfit,
        otherIncome: { lines: otherIncome, total: total(otherIncome) },
        netProfit,
        netMargin: totalRevenue ? r2((netProfit / totalRevenue) * 100) : 0,
      };
    };

    const [current, previous] = await Promise.all([build(from, to), build(prevFrom, prevTo)]);
    return {
      period: { from: from.toISOString(), to: to.toISOString() },
      previousPeriod: { from: prevFrom.toISOString(), to: prevTo.toISOString() },
      ...current,
      comparison: {
        revenue: previous.revenue.total,
        badDebts: previous.badDebts.total,
        expenses: previous.expenses.total,
        netProfit: previous.netProfit,
      },
      notes: [
        'Revenue excludes VAT, loans and capital contributions.',
        'Bad debts (invoices written off) are shown on their own line, before running costs.',
        'No income tax is recorded in the books, so net profit is before income tax.',
        'Asset purchases are capitalised and expensed through depreciation.',
        'Internal transfers to and from reserves are excluded.',
      ],
    };
  }

  // ─── Cash Flow Statement (direct method) ─────────────────────

  async cashFlowStatement(fromInput?: string, toInput?: string) {
    await this.ledger.ensureSynced();
    const now = new Date();
    const from = startOfDay(fromInput ? new Date(fromInput) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    const to = endOfDay(toInput ? new Date(toInput) : now);
    const [openingBalances, closingBalances, movements] = await Promise.all([
      this.ledger.accountBalances(new Date(from.getTime() - 1)),
      this.ledger.accountBalances(to),
      this.ledger.cashMovements(from, to),
    ]);

    const opCash = (b: AccountBalance[]) => this.ledger.sumBy(b, (a) => OPERATING_CASH_SUBTYPES.includes(a.subtype));
    const reserves = (b: AccountBalance[]) => this.ledger.sumBy(b, (a) => a.subtype === SUBTYPE.RESERVE);

    const sections: Record<string, { inflows: Line[]; outflows: Line[]; net: number }> = {};
    const sectionFor = (cls: string) => {
      const key = ['OPERATING', 'INVESTING', 'FINANCING'].includes(cls) ? cls : 'OTHER';
      sections[key] ??= { inflows: [], outflows: [], net: 0 };
      return sections[key];
    };
    for (const k of ['OPERATING', 'INVESTING', 'FINANCING', 'OTHER']) sectionFor(k);

    const byLabel = new Map<string, { cls: string; label: string; net: number }>();
    let allocated = 0;
    let released = 0;
    for (const m of movements) {
      if (m.subtype === SUBTYPE.RESERVE) {
        allocated += m.debit;
        released += m.credit;
        continue;
      }
      if (m.cashFlowClass === 'INTERNAL') continue; // shown in the reserve section
      const label =
        m.cashFlowLabel ??
        (m.cashFlowClass === 'OPENING' ? 'Opening balances recorded' : 'Other cash movements');
      const key = `${m.cashFlowClass}|${label}`;
      const row = byLabel.get(key) ?? { cls: m.cashFlowClass, label, net: 0 };
      row.net += m.debit - m.credit;
      byLabel.set(key, row);
    }
    for (const row of byLabel.values()) {
      const net = r2(row.net);
      if (Math.abs(net) < 0.005) continue;
      const s = sectionFor(row.cls);
      (net > 0 ? s.inflows : s.outflows).push({ code: row.cls, label: row.label, amount: net });
      s.net = r2(s.net + net);
    }

    const openingOperating = opCash(openingBalances);
    const closingOperating = opCash(closingBalances);
    const netReserveMovement = r2(allocated - released);
    const totalInflows = r2(
      Object.values(sections).reduce((s, x) => s + x.inflows.reduce((a, l) => a + l.amount, 0), 0),
    );
    const totalOutflows = r2(
      Object.values(sections).reduce((s, x) => s + x.outflows.reduce((a, l) => a + l.amount, 0), 0),
    );

    return {
      period: { from: from.toISOString(), to: to.toISOString() },
      openingCash: {
        operating: openingOperating,
        reserves: reserves(openingBalances),
        total: r2(openingOperating + reserves(openingBalances)),
      },
      operating: sections.OPERATING,
      investing: sections.INVESTING,
      financing: sections.FINANCING,
      other: sections.OTHER,
      totalInflows,
      totalOutflows,
      netChangeBeforeReserves: r2(totalInflows + totalOutflows),
      reserveMovements: {
        allocatedToReserves: r2(allocated),
        releasedFromReserves: r2(released),
        netMovedToReserves: netReserveMovement,
      },
      closingCash: {
        operating: closingOperating,
        reserves: reserves(closingBalances),
        total: r2(closingOperating + reserves(closingBalances)),
      },
      reconciles:
        Math.abs(r2(openingOperating + totalInflows + totalOutflows - netReserveMovement) - closingOperating) < 0.01,
    };
  }

  // ─── Revenue / Income / Expenses graph ───────────────────────

  async performance(params: {
    from?: string;
    to?: string;
    granularity?: Granularity;
    incomeCategories?: IncomeCategory[];
  }) {
    await this.ledger.ensureSynced();
    const granularity = params.granularity ?? 'month';
    const now = new Date();
    const to = endOfDay(params.to ? new Date(params.to) : now);
    const defaultFrom =
      granularity === 'year'
        ? new Date(Date.UTC(to.getUTCFullYear() - 4, 0, 1))
        : granularity === 'quarter'
          ? new Date(Date.UTC(to.getUTCFullYear() - 1, 0, 1))
          : new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 11, 1));
    const from = startOfDay(params.from ? new Date(params.from) : defaultFrom);

    const rows = await this.ledger.periodRows(from, to, granularity);
    const buckets = this.periodBuckets(from, to, granularity);
    const series = buckets.map((b) => {
      const inBucket = rows.filter((r) => r.period.getTime() === b.start.getTime());
      return { period: b.key, label: b.label, start: b.start.toISOString(), ...this.ledger.totalsFromRows(inBucket, params.incomeCategories) };
    });

    // Breakdown of the whole range by income source (for the filter chips).
    const bySource = Object.values(IncomeCategory).map((c) => {
      const t = this.ledger.totalsFromRows(rows, [c]);
      return { category: c, label: INCOME_CATEGORY_LABELS[c], revenue: t.revenue, income: t.income };
    });

    return {
      granularity,
      from: from.toISOString(),
      to: to.toISOString(),
      incomeCategories: params.incomeCategories ?? [],
      series,
      totals: this.ledger.totalsFromRows(rows, params.incomeCategories),
      bySource,
    };
  }

  periodBuckets(from: Date, to: Date, granularity: Granularity) {
    const out: Array<{ key: string; label: string; start: Date }> = [];
    const months = granularity === 'year' ? 12 : granularity === 'quarter' ? 3 : 1;
    let y = from.getUTCFullYear();
    let m = from.getUTCMonth();
    if (granularity === 'quarter') m = Math.floor(m / 3) * 3;
    if (granularity === 'year') m = 0;
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    while (Date.UTC(y, m, 1) <= to.getTime()) {
      const start = new Date(Date.UTC(y, m, 1));
      const key =
        granularity === 'year'
          ? `${y}`
          : granularity === 'quarter'
            ? `${y}-Q${m / 3 + 1}`
            : `${y}-${String(m + 1).padStart(2, '0')}`;
      const label =
        granularity === 'year' ? `${y}` : granularity === 'quarter' ? `Q${m / 3 + 1} ${y}` : `${monthNames[m]} ${y}`;
      out.push({ key, label, start });
      m += months;
      while (m > 11) {
        m -= 12;
        y += 1;
      }
    }
    return out;
  }

  // ─── Finance overview (Finance dashboard + CEO dashboard) ────

  async financeOverview(fromInput?: string, toInput?: string) {
    await this.ledger.ensureSynced();
    const now = new Date();
    const from = startOfDay(fromInput ? new Date(fromInput) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    const to = endOfDay(toInput ? new Date(toInput) : now);
    const asOf = to.getTime() > now.getTime() ? now : to;

    const [balances, periodRows, payroll] = await Promise.all([
      this.ledger.accountBalances(asOf),
      this.ledger.periodRows(from, to, 'month'),
      this.payrollFigures(from, to),
    ]);
    const period = this.ledger.totalsFromRows(periodRows);
    const sum = (pred: (a: AccountBalance) => boolean) => this.ledger.sumBy(balances, pred);
    const cashAndBank = sum((a) => ALL_CASH_SUBTYPES.includes(a.subtype));
    const reserved = sum((a) => a.subtype === SUBTYPE.RESERVE);
    const vatPayable = r2(
      sum((a) => a.subtype === SUBTYPE.VAT_PAYABLE) - sum((a) => a.subtype === SUBTYPE.VAT_RECEIVABLE),
    );

    return {
      period: { from: from.toISOString(), to: to.toISOString() },
      asOf: asOf.toISOString(),
      totalBusinessRevenue: period.revenue,
      totalCashInflows: period.income,
      totalBadDebts: period.badDebts,
      totalOperatingExpenses: period.expenses,
      netProfit: period.netProfit,
      totalCashAndBank: cashAndBank,
      totalReservedMoney: reserved,
      availableOperatingCash: r2(cashAndBank - reserved),
      totalOutstandingInvoices: sum((a) => a.subtype === SUBTYPE.RECEIVABLE),
      totalAssets: sum((a) => a.type === LedgerAccountType.ASSET),
      totalLiabilities: sum((a) => a.type === LedgerAccountType.LIABILITY),
      totalVatPayable: vatPayable,
      totalStaffAdvances: sum((a) => a.subtype === SUBTYPE.EMPLOYEE_ADVANCE),
      unpaidSalaries: sum((a) => a.subtype === SUBTYPE.SALARIES_PAYABLE),
      totalMonthlyPayroll: payroll.monthlyPayroll,
      payroll,
    };
  }

  /** Payroll figures for a period, straight from payroll runs. */
  async payrollFigures(from: Date, to: Date) {
    const fromKey = `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, '0')}`;
    const toKey = `${to.getUTCFullYear()}-${String(to.getUTCMonth() + 1).padStart(2, '0')}`;
    const [runs, activeSalaries, advancesPaid] = await Promise.all([
      this.prisma.payrollRun.findMany({
        where: { deletedAt: null, month: { gte: fromKey, lte: toKey } },
        select: {
          month: true,
          status: true,
          lineItems: {
            select: {
              grossPay: true,
              taxDeduction: true,
              otherDeductions: true,
              advanceRecovery: true,
              netPay: true,
              paymentStatus: true,
            },
          },
        },
      }),
      this.prisma.employee.aggregate({
        where: { status: 'ACTIVE', deletedAt: null },
        _sum: { baseSalary: true },
      }),
      this.prisma.salaryAdvance.aggregate({
        where: {
          deletedAt: null,
          status: { in: ['PAID', 'PARTIALLY_RECOVERED', 'RECOVERED'] },
          paymentDate: { gte: from, lte: to },
        },
        _sum: { amount: true },
      }),
    ]);
    const processed = runs.filter((r) => r.status !== PayrollStatus.DRAFT);
    const items = processed.flatMap((r) => r.lineItems);
    const gross = r2(items.reduce((s, i) => s + Number(i.grossPay), 0));
    const deductions = r2(
      items.reduce((s, i) => s + Number(i.taxDeduction) + Number(i.otherDeductions) + Number(i.advanceRecovery), 0),
    );
    const net = r2(items.reduce((s, i) => s + Number(i.netPay), 0));
    const paid = r2(items.filter((i) => i.paymentStatus === 'PAID').reduce((s, i) => s + Number(i.netPay), 0));
    const months = new Set(processed.map((r) => r.month)).size || 1;
    return {
      monthlyPayroll: processed.length ? r2(gross / months) : r2(Number(activeSalaries._sum.baseSalary ?? 0)),
      totalGrossPayroll: gross,
      totalDeductions: deductions,
      netPayrollPayable: net,
      netPayrollPaid: paid,
      netPayrollUnpaid: r2(net - paid),
      advancesPaid: r2(Number(advancesPaid._sum.amount ?? 0)),
      runs: runs.length,
      paymentStatus: !items.length ? 'NO_RUNS' : paid >= net - 0.01 ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'UNPAID',
    };
  }

  async trialBalance(asOfInput?: string) {
    await this.ledger.ensureSynced();
    const asOf = endOfDay(asOfInput ? new Date(asOfInput) : new Date());
    const balances = await this.ledger.accountBalances(asOf);
    const rows = balances
      .filter((b) => b.debit || b.credit)
      .map((b) => {
        const net = r2(b.debit - b.credit);
        return { code: b.code, name: b.name, type: b.type, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
      });
    const totalDebit = r2(rows.reduce((s, r) => s + r.debit, 0));
    const totalCredit = r2(rows.reduce((s, r) => s + r.credit, 0));
    return { asOf: asOf.toISOString(), rows, totalDebit, totalCredit, balanced: Math.abs(totalDebit - totalCredit) < 0.01 };
  }
}
