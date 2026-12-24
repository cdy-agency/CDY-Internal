import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ACC, OPERATING_CASH_SUBTYPES, SUBTYPE } from './chart-of-accounts';
import { LedgerSyncService } from './ledger-sync.service';

export type FlowDirection = 'out' | 'in';
/** Summary buckets shown as cards on the Money in / out page. */
export type OutGroup = 'costs' | 'loans' | 'savings' | 'other';
export type InGroup = 'business' | 'loans' | 'reserve' | 'other';

export interface MoneyFlowRow {
  id: string;
  date: string;
  direction: FlowDirection;
  party: string;
  note: string;
  category: string;
  group: OutGroup | InGroup;
  type: string;
  accountCode: string;
  accountName: string;
  accountRecorded: boolean;
  amount: number;
  sourceType: string;
  sourceId: string;
}

interface CashLineRow {
  entryId: string;
  date: Date;
  description: string;
  sourceType: string;
  sourceId: string;
  cashFlowClass: string;
  cashFlowLabel: string | null;
  code: string;
  name: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
}

interface CounterLineRow {
  entryId: string;
  code: string;
  name: string;
  subtype: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Every movement of company money in or out of operating cash (cash on hand,
 * bank and mobile-money accounts), one row per payment, read from the live
 * ledger. Because it reads the ledger's cash side, each payment appears once
 * whichever module recorded it (expense, bill, payroll, advance, reserve,
 * tax, loan…), and the reserve is treated as savings rather than spending.
 */
@Injectable()
export class MoneyFlowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: LedgerSyncService,
  ) {}

  async list(fromInput?: string, toInput?: string) {
    await this.sync.ensureSynced();
    const now = new Date();
    const from = fromInput
      ? new Date(`${fromInput.slice(0, 10)}T00:00:00.000Z`)
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const to = toInput ? new Date(`${toInput.slice(0, 10)}T23:59:59.999Z`) : now;

    const cashLines = await this.prisma.$queryRaw<CashLineRow[]>`
      SELECT e.id AS "entryId", e.date, e.description, e."sourceType", e."sourceId",
             e."cashFlowClass", e."cashFlowLabel", a.code, a.name,
             SUM(l.debit) AS debit, SUM(l.credit) AS credit
      FROM "JournalEntry" e
      JOIN "JournalLine" l ON l."entryId" = e.id
      JOIN "LedgerAccount" a ON a.id = l."accountId"
      WHERE e.kind = 'POSTING' AND e."supersededAt" IS NULL
        AND e.date >= ${from} AND e.date <= ${to}
        AND a.subtype IN (${Prisma.join(OPERATING_CASH_SUBTYPES)})
      GROUP BY e.id, a.code, a.name
    `;
    if (!cashLines.length) return this.result(from, to, []);

    const entryIds = [...new Set(cashLines.map((c) => c.entryId))];
    const counter = await this.prisma.$queryRaw<CounterLineRow[]>`
      SELECT l."entryId", a.code, a.name, a.subtype, l.debit, l.credit
      FROM "JournalLine" l
      JOIN "LedgerAccount" a ON a.id = l."accountId"
      WHERE l."entryId" IN (${Prisma.join(entryIds)})
        AND a.subtype NOT IN (${Prisma.join(OPERATING_CASH_SUBTYPES)})
    `;
    const counterByEntry = new Map<string, CounterLineRow[]>();
    for (const c of counter) {
      const list = counterByEntry.get(c.entryId) ?? [];
      list.push(c);
      counterByEntry.set(c.entryId, list);
    }

    const billCategory = await this.billCategories(cashLines, counterByEntry);

    const rows: MoneyFlowRow[] = [];
    for (const c of cashLines) {
      const net = Number(c.debit) - Number(c.credit);
      if (Math.abs(net) < 0.005) continue;
      const direction: FlowDirection = net < 0 ? 'out' : 'in';
      // The account on the other side of the payment says what it was for.
      const other = (counterByEntry.get(c.entryId) ?? [])
        .map((l) => ({ ...l, amt: direction === 'out' ? Number(l.debit) : Number(l.credit) }))
        .filter((l) => l.amt > 0)
        .sort((a, b) => b.amt - a.amt)[0];
      const { party, note } = this.describe(c);
      const category = this.category(direction, other, c, billCategory);
      rows.push({
        id: `${c.entryId}:${c.code}`,
        date: c.date.toISOString(),
        direction,
        party,
        note,
        category,
        group: this.group(direction, c.cashFlowClass, other?.subtype),
        type: c.cashFlowLabel ?? (direction === 'out' ? 'Other payments' : 'Other receipts'),
        accountCode: c.code,
        accountName: c.code === ACC.BANK_UNASSIGNED ? 'Not recorded' : c.name,
        accountRecorded: c.code !== ACC.BANK_UNASSIGNED,
        amount: r2(Math.abs(net)),
        sourceType: c.sourceType,
        sourceId: c.sourceId,
      });
    }
    rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.amount - a.amount));
    return this.result(from, to, rows);
  }

  private result(from: Date, to: Date, rows: MoneyFlowRow[]) {
    const sum = (f: (r: MoneyFlowRow) => boolean) => r2(rows.filter(f).reduce((s, r) => s + r.amount, 0));
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      totals: {
        out: sum((r) => r.direction === 'out'),
        in: sum((r) => r.direction === 'in'),
        net: r2(sum((r) => r.direction === 'in') - sum((r) => r.direction === 'out')),
      },
      rows,
    };
  }

  /**
   * A bill payment's other side is "accounts payable"; look through to the
   * bill itself to say what was bought (rent, suppliers, equipment…).
   */
  private async billCategories(cashLines: CashLineRow[], counterByEntry: Map<string, CounterLineRow[]>) {
    const viaPayable = cashLines.filter((c) =>
      (counterByEntry.get(c.entryId) ?? []).some((l) => l.subtype === SUBTYPE.PAYABLE),
    );
    const billIdByEntry = new Map<string, string>();
    for (const c of viaPayable) if (c.sourceType === 'BILL_PAYMENT') billIdByEntry.set(c.entryId, c.sourceId);
    const expenseIds = viaPayable.filter((c) => c.sourceType === 'EXPENSE').map((c) => c.sourceId);
    if (expenseIds.length) {
      const expenses = await this.prisma.expense.findMany({
        where: { id: { in: expenseIds } },
        select: { id: true, billId: true },
      });
      const billOf = new Map(expenses.map((e) => [e.id, e.billId]));
      for (const c of viaPayable) {
        const billId = c.sourceType === 'EXPENSE' ? billOf.get(c.sourceId) : null;
        if (billId) billIdByEntry.set(c.entryId, billId);
      }
    }
    const billIds = [...new Set(billIdByEntry.values())];
    const accountByBill = new Map<string, { name: string; subtype: string }>();
    if (billIds.length) {
      const lines = await this.prisma.$queryRaw<Array<{ sourceId: string; name: string; subtype: string; debit: Prisma.Decimal }>>`
        SELECT e."sourceId", a.name, a.subtype, l.debit
        FROM "JournalEntry" e
        JOIN "JournalLine" l ON l."entryId" = e.id
        JOIN "LedgerAccount" a ON a.id = l."accountId"
        WHERE e.kind = 'POSTING' AND e."supersededAt" IS NULL AND e."sourceType" = 'BILL'
          AND e."sourceId" IN (${Prisma.join(billIds)})
          AND l.debit > 0 AND a.subtype NOT IN ('PAYABLE', 'VAT_RECEIVABLE')
        ORDER BY l.debit DESC
      `;
      for (const l of lines) if (!accountByBill.has(l.sourceId)) accountByBill.set(l.sourceId, { name: l.name, subtype: l.subtype });
    }
    const result = new Map<string, { name: string; subtype: string }>();
    for (const [entryId, billId] of billIdByEntry) {
      const acc = accountByBill.get(billId);
      if (acc) result.set(entryId, acc);
    }
    return result;
  }

  private category(
    direction: FlowDirection,
    other: { code: string; name: string; subtype: string } | undefined,
    c: CashLineRow,
    billCategory: Map<string, { name: string; subtype: string }>,
  ): string {
    if (!other) return direction === 'out' ? 'Other payments' : 'Other receipts';
    let acc: { name: string; subtype: string } = other;
    if (other.subtype === SUBTYPE.PAYABLE) {
      const bill = billCategory.get(c.entryId);
      if (!bill) return 'Supplier bills';
      acc = bill;
    }
    const out = direction === 'out';
    switch (acc.subtype) {
      case SUBTYPE.RECEIVABLE:
        return out ? 'Client refunds' : 'Client payments';
      case SUBTYPE.EMPLOYEE_ADVANCE:
        return out ? 'Salary advances' : 'Salary advances repaid';
      case SUBTYPE.SALARIES_PAYABLE:
        return 'Salaries';
      case SUBTYPE.PAYROLL_LIABILITY:
        return 'PAYE & payroll deductions';
      case SUBTYPE.VAT_PAYABLE:
      case SUBTYPE.VAT_RECEIVABLE:
        return out ? 'VAT paid' : 'VAT refunds';
      case SUBTYPE.LOAN:
        return out ? 'Loan repayments' : 'Loans received';
      case SUBTYPE.CAPITAL:
      case SUBTYPE.OPENING_EQUITY:
        return out ? 'Owner drawings' : 'Owner capital';
      case SUBTYPE.RESERVE:
        return out ? 'Saved to reserve' : 'Taken from reserve';
      case SUBTYPE.FIXED_ASSET:
        return out ? 'Equipment & assets' : 'Asset sales';
      default:
        return clean(acc.name.replace(/\s*\(non-payroll\)\s*/i, ' '));
    }
  }

  private group(direction: FlowDirection, cashFlowClass: string, subtype?: string): OutGroup | InGroup {
    if (direction === 'out') {
      if (cashFlowClass === 'INTERNAL' || cashFlowClass === 'INVESTING') return 'savings';
      if (cashFlowClass === 'FINANCING' || subtype === SUBTYPE.RECEIVABLE || subtype === SUBTYPE.EMPLOYEE_ADVANCE) return 'loans';
      if (cashFlowClass === 'OPERATING') return 'costs';
      return 'other';
    }
    if (cashFlowClass === 'FINANCING' || subtype === SUBTYPE.LOAN || subtype === SUBTYPE.CAPITAL) return 'loans';
    if (cashFlowClass === 'INTERNAL' || cashFlowClass === 'INVESTING') return 'reserve';
    if (cashFlowClass === 'OPERATING') return 'business';
    return 'other';
  }

  /** Who was paid (or paid us), and a short note, from the entry's description. */
  private describe(c: CashLineRow): { party: string; note: string } {
    const d = clean(c.description);
    const invoice = /invoice\s+(\S+)\s*\(([^)]+)\)\s*$/i.exec(d);
    if (c.sourceType === 'PAYMENT' && invoice) return { party: invoice[2], note: `Invoice ${invoice[1]}` };
    const reserve = /reserve\s+"([^"]+)"(?:\s+—\s+(.*))?$/i.exec(d);
    if (c.sourceType === 'RESERVE_TRANSFER' && reserve) return { party: reserve[1], note: reserve[2] ?? '' };
    const payroll = /—\s+(.+?)\s*\((\d{4}-\d{2})\)\s*$/.exec(d);
    if (c.sourceType === 'PAYROLL_PAYMENT' && payroll) return { party: payroll[1], note: `Salary ${payroll[2]}` };
    const i = d.indexOf(' — ');
    if (i >= 0) return { party: d.slice(i + 3), note: d.slice(0, i) };
    return { party: d, note: '' };
  }
}
