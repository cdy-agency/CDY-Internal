import { Injectable } from '@nestjs/common';
import { IncomeCategory, LedgerAccountType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SUBTYPE } from './chart-of-accounts';
import { INFLOW_SOURCE_TYPES } from './ledger-projection';
import { LedgerSyncService } from './ledger-sync.service';

export interface AccountBalance {
  id: string;
  code: string;
  name: string;
  type: LedgerAccountType;
  subtype: string;
  debit: number;
  credit: number;
  /** Natural-sign balance: debit-normal for assets/expenses, credit-normal otherwise. */
  balance: number;
}

export type Granularity = 'month' | 'quarter' | 'year';

export interface PeriodRow {
  period: Date;
  type: LedgerAccountType;
  subtype: string;
  incomeCategory: IncomeCategory | null;
  sourceType: string;
  debit: number;
  credit: number;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const isDebitNormal = (t: LedgerAccountType) =>
  t === LedgerAccountType.ASSET || t === LedgerAccountType.EXPENSE;

/**
 * Low-level read access to the central ledger. Every read first calls
 * `ensureSynced()` so figures always include the latest recorded, edited
 * or reversed transactions.
 */
@Injectable()
export class LedgerQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: LedgerSyncService,
  ) {}

  ensureSynced() {
    return this.sync.ensureSynced();
  }

  /**
   * Sum of every account's lines with entry date in [from, to]. `from`
   * omitted = since inception (i.e. a balance as of `to`).
   */
  async accountBalances(to: Date, from?: Date): Promise<AccountBalance[]> {
    const [accounts, sums] = await Promise.all([
      this.prisma.ledgerAccount.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.$queryRaw<Array<{ accountId: string; debit: Prisma.Decimal; credit: Prisma.Decimal }>>`
        SELECT l."accountId", SUM(l.debit) AS debit, SUM(l.credit) AS credit
        FROM "JournalLine" l
        JOIN "JournalEntry" e ON e.id = l."entryId"
        WHERE e.date <= ${to}
          ${from ? Prisma.sql`AND e.date >= ${from}` : Prisma.empty}
        GROUP BY l."accountId"
      `,
    ]);
    const byId = new Map(sums.map((s) => [s.accountId, s]));
    return accounts.map((a) => {
      const s = byId.get(a.id);
      const debit = r2(Number(s?.debit ?? 0));
      const credit = r2(Number(s?.credit ?? 0));
      return {
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        subtype: a.subtype,
        debit,
        credit,
        balance: r2(isDebitNormal(a.type) ? debit - credit : credit - debit),
      };
    });
  }

  sumBy(balances: AccountBalance[], pred: (a: AccountBalance) => boolean): number {
    return r2(balances.filter(pred).reduce((s, a) => s + a.balance, 0));
  }

  /** Revenue − expenses for the period (all P&L accounts). */
  netProfit(balances: AccountBalance[]): number {
    const revenue = this.sumBy(balances, (a) => a.type === LedgerAccountType.REVENUE);
    const expenses = this.sumBy(balances, (a) => a.type === LedgerAccountType.EXPENSE);
    return r2(revenue - expenses);
  }

  /** Aggregated lines per period bucket for the performance graph. */
  async periodRows(from: Date, to: Date, granularity: Granularity): Promise<PeriodRow[]> {
    // Whitelisted literal — never interpolate caller input into SQL.
    const safe: Granularity = (['month', 'quarter', 'year'] as const).includes(granularity) ? granularity : 'month';
    const unit = Prisma.raw(`'${safe}'`);
    const rows = await this.prisma.$queryRaw<
      Array<{
        period: Date;
        type: LedgerAccountType;
        subtype: string;
        incomeCategory: IncomeCategory | null;
        sourceType: string;
        debit: Prisma.Decimal;
        credit: Prisma.Decimal;
      }>
    >`
      SELECT date_trunc(${unit}, e.date) AS period, a.type, a.subtype,
             l."incomeCategory", e."sourceType",
             SUM(l.debit) AS debit, SUM(l.credit) AS credit
      FROM "JournalLine" l
      JOIN "JournalEntry" e ON e.id = l."entryId"
      JOIN "LedgerAccount" a ON a.id = l."accountId"
      WHERE e.date >= ${from} AND e.date <= ${to}
        AND (a.type IN ('REVENUE', 'EXPENSE') OR a.subtype IN ('CASH', 'BANK'))
      GROUP BY 1, 2, 3, 4, 5
    `;
    return rows.map((r) => ({ ...r, debit: Number(r.debit), credit: Number(r.credit) }));
  }

  /**
   * Revenue / income / expense totals from aggregated rows.
   * - revenue: earned business revenue (REVENUE subtype, excludes VAT,
   *   loans, capital and other non-operating inflows)
   * - income: all money received into operating cash (revenue receipts,
   *   loans, capital, other inflows); internal reserve transfers excluded
   * - expenses: running costs (payroll, opex, depreciation); asset purchases
   *   are capitalised, so excluded. Bad debts are NOT in expenses: they are
   *   their own line, taken off revenue before profit.
   * - badDebts: invoices written off in the period
   * - depreciation: the part of expenses that never left a cash account
   * - netProfit: revenue − bad debts + other income − expenses
   */
  totalsFromRows(rows: PeriodRow[], categories?: IncomeCategory[]) {
    const catOk = (c: IncomeCategory | null) => !categories?.length || (c !== null && categories.includes(c));
    let revenue = 0;
    let otherIncome = 0;
    let income = 0;
    let expenses = 0;
    let badDebts = 0;
    let depreciation = 0;
    for (const r of rows) {
      if (r.subtype === SUBTYPE.REVENUE && catOk(r.incomeCategory)) revenue += r.credit - r.debit;
      if (r.subtype === SUBTYPE.OTHER_INCOME) otherIncome += r.credit - r.debit;
      if (r.subtype === SUBTYPE.BAD_DEBT) badDebts += r.debit - r.credit;
      else if (r.type === LedgerAccountType.EXPENSE) expenses += r.debit - r.credit;
      if (r.subtype === SUBTYPE.DEPRECIATION) depreciation += r.debit - r.credit;
      if (
        (r.subtype === SUBTYPE.CASH || r.subtype === SUBTYPE.BANK) &&
        INFLOW_SOURCE_TYPES.includes(r.sourceType) &&
        catOk(r.incomeCategory)
      ) {
        income += r.debit - r.credit;
      }
    }
    return {
      revenue: r2(revenue),
      income: r2(income),
      expenses: r2(expenses),
      badDebts: r2(badDebts),
      depreciation: r2(depreciation),
      netProfit: r2(revenue - badDebts + otherIncome - expenses),
    };
  }

  /** Cash-account movements per entry class/label for the cash-flow statement. */
  async cashMovements(from: Date, to: Date) {
    const rows = await this.prisma.$queryRaw<
      Array<{
        cashFlowClass: string;
        cashFlowLabel: string | null;
        subtype: string;
        accountName: string;
        debit: Prisma.Decimal;
        credit: Prisma.Decimal;
      }>
    >`
      SELECT e."cashFlowClass", e."cashFlowLabel", a.subtype, a.name AS "accountName",
             SUM(l.debit) AS debit, SUM(l.credit) AS credit
      FROM "JournalLine" l
      JOIN "JournalEntry" e ON e.id = l."entryId"
      JOIN "LedgerAccount" a ON a.id = l."accountId"
      WHERE e.date >= ${from} AND e.date <= ${to}
        AND a.subtype IN ('CASH', 'BANK', 'RESERVE')
      GROUP BY 1, 2, 3, 4
    `;
    return rows.map((r) => ({ ...r, debit: Number(r.debit), credit: Number(r.credit) }));
  }

  /** Paginated journal (audit trail) including reversals. */
  async journal(params: {
    from?: Date;
    to?: Date;
    sourceType?: string;
    accountId?: string;
    search?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.JournalEntryWhereInput = {
      ...(params.from || params.to
        ? { date: { ...(params.from ? { gte: params.from } : {}), ...(params.to ? { lte: params.to } : {}) } }
        : {}),
      ...(params.sourceType ? { sourceType: params.sourceType } : {}),
      ...(params.accountId ? { lines: { some: { accountId: params.accountId } } } : {}),
      ...(params.search ? { description: { contains: params.search, mode: 'insensitive' } } : {}),
    };
    const [total, entries] = await Promise.all([
      this.prisma.journalEntry.count({ where }),
      this.prisma.journalEntry.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: { lines: { include: { account: { select: { code: true, name: true } } } } },
      }),
    ]);
    return {
      total,
      page: params.page,
      limit: params.limit,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
      data: entries.map((e) => ({
        id: e.id,
        date: e.date.toISOString(),
        description: e.description,
        sourceType: e.sourceType,
        sourceId: e.sourceId,
        version: e.version,
        kind: e.kind,
        superseded: !!e.supersededAt,
        supersededAt: e.supersededAt?.toISOString() ?? null,
        cashFlowClass: e.cashFlowClass,
        postedAt: e.createdAt.toISOString(),
        lines: e.lines.map((l) => ({
          accountCode: l.account.code,
          accountName: l.account.name,
          debit: Number(l.debit),
          credit: Number(l.credit),
          memo: l.memo,
        })),
      })),
    };
  }
}
