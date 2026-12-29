import { LedgerAccountType } from '@prisma/client';
import { SUBTYPE } from './chart-of-accounts';
import { DashboardService } from './dashboard.service';
import { LedgerQueryService, PeriodRow } from './ledger-query.service';
import { MoneyFlowRow, MoneyFlowsService } from './money-flows.service';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerSyncService } from './ledger-sync.service';

const NOW = new Date('2026-12-24T10:00:00Z');

// One month of activity: revenue, running costs, a bad debt; cash in and out.
const MONTHS: Array<[string, number, number, number]> = [
  // month start, revenue, running costs, bad debts
  ['2026-06-01', 432_500, 525_000, 0],
  ['2026-07-01', 4_235_000, 4_240_500, 0],
  ['2026-08-01', 3_805_001, 2_921_438, 250_000],
  ['2026-09-01', 3_610_001, 2_780_000, 300_001],
  ['2026-10-01', 5_264_003, 5_608_000, 470_003],
  ['2026-11-01', 3_420_001, 3_501_564, 300_000],
  ['2026-12-01', 3_588_000, 4_990_000, 150_000],
];

const row = (period: string, type: LedgerAccountType, subtype: string, debit: number, credit: number): PeriodRow => ({
  period: new Date(`${period}T00:00:00Z`),
  type,
  subtype,
  incomeCategory: null,
  sourceType: 'JOURNAL',
  debit,
  credit,
});

const allRows: PeriodRow[] = MONTHS.flatMap(([m, rev, cost, bad]) => [
  row(m, LedgerAccountType.REVENUE, SUBTYPE.REVENUE, 0, rev),
  row(m, LedgerAccountType.EXPENSE, SUBTYPE.OPEX, cost, 0),
  row(m, LedgerAccountType.EXPENSE, SUBTYPE.BAD_DEBT, bad, 0),
]);

const flow = (date: string, direction: 'in' | 'out', group: MoneyFlowRow['group'], amount: number, recorded = true) =>
  ({ date: `${date}T12:00:00.000Z`, direction, group, amount, accountRecorded: recorded }) as MoneyFlowRow;

const allFlows: MoneyFlowRow[] = [
  flow('2026-11-10', 'in', 'business', 3_334_564),
  flow('2026-11-11', 'in', 'loans', 500_000),
  flow('2026-11-12', 'out', 'costs', 3_834_564),
  flow('2026-12-05', 'in', 'business', 3_068_000),
  flow('2026-12-06', 'in', 'loans', 2_070_000),
  flow('2026-12-07', 'in', 'reserve', 250_000),
  flow('2026-12-08', 'out', 'costs', 4_990_000, false),
  flow('2026-12-09', 'out', 'savings', 550_000),
  flow('2026-12-10', 'out', 'loans', 30_000),
];

function setup() {
  const prisma = {
    financeSetting: {
      findMany: jest.fn().mockResolvedValue([
        { key: 'exclude_old_data_enabled', value: 'true' },
        { key: 'exclude_old_data_cutoff', value: '2026-06-22' },
      ]),
    },
    journalEntry: { findFirst: jest.fn() },
    bill: { findMany: jest.fn().mockResolvedValue([]) },
    expense: { groupBy: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  } as unknown as PrismaService;
  const ledger = new LedgerQueryService(prisma, {} as LedgerSyncService);
  jest.spyOn(ledger, 'ensureSynced').mockResolvedValue(undefined as never);
  jest.spyOn(ledger, 'accountBalances').mockResolvedValue([]);
  const periodRows = jest
    .spyOn(ledger, 'periodRows')
    .mockImplementation(async (from: Date, to: Date, unit) => {
      const q = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), unit === 'quarter' ? d.getUTCMonth() - (d.getUTCMonth() % 3) : unit === 'year' ? 0 : d.getUTCMonth(), 1));
      const inRange = allRows.filter((r) => r.period >= new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1)) && r.period <= to);
      return inRange.map((r) => ({ ...r, period: q(r.period) }));
    });
  const moneyFlows = {
    list: jest.fn(async (from: string, to: string) => ({
      rows: allFlows.filter((f) => f.date.slice(0, 10) >= from && f.date.slice(0, 10) <= to),
    })),
  } as unknown as MoneyFlowsService;
  return { service: new DashboardService(prisma, ledger, moneyFlows), periodRows, ledger, prisma };
}

describe('DashboardService', () => {
  it('this month: December figures compared with November, bad debts apart from running costs', async () => {
    const { service } = setup();
    const d = await service.get('this_month', NOW);
    expect(d.layout).toBe('single');
    expect(d.from).toBe('2026-12-01T00:00:00.000Z');
    expect(d.current).toMatchObject({
      revenue: 3_588_000,
      badDebts: 150_000,
      costs: 4_990_000,
      profit: -1_552_000,
      cashIn: 5_388_000,
      cashFromBusiness: 3_068_000,
      loansIn: 2_070_000,
      fromReserve: 250_000,
      cashOut: 5_570_000,
      costsPaid: 4_990_000,
      netCash: -182_000,
      unrecordedOut: 4_990_000,
    });
    expect(d.previousLabel).toBe('Nov');
    expect(d.previous).toMatchObject({ revenue: 3_420_001, costs: 3_501_564, netCash: 0 });
    expect(d.periods.map((p) => p.label)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(d.moneyOut).toEqual([
      { label: 'Running costs paid', amount: 4_990_000 },
      { label: 'Loan repayments, refunds & salary advances', amount: 30_000 },
      { label: 'Put into reserve / equipment bought', amount: 550_000 },
    ]);
    expect(d.alerts.map((a) => a.title)).toEqual(
      expect.arrayContaining([expect.stringContaining('came from loans'), expect.stringContaining('no bank or cash account')]),
    );
  });

  it('this year: starts at the books start and has nothing to compare with', async () => {
    const { service } = setup();
    const d = await service.get('this_year', NOW);
    expect(d.from).toBe('2026-06-22T00:00:00.000Z');
    expect(d.previous).toBeNull();
    expect(d.current.revenue).toBe(24_354_506);
    expect(d.current.badDebts).toBe(1_470_004);
    expect(d.current.profit).toBe(-1_682_000);
    expect(d.periods[0]).toMatchObject({ label: 'Jun', partial: true });
  });

  it('quarterly: one row per quarter since the books start', async () => {
    const { service } = setup();
    const d = await service.get('quarterly', NOW);
    expect(d.layout).toBe('series');
    expect(d.periods.map((p) => [p.label, p.revenue])).toEqual([
      ['Q2 2026', 432_500],
      ['Q3 2026', 11_650_002],
      ['Q4 2026', 12_272_004],
    ]);
  });

  it('lists each money account, operating first, the unassigned one last, reserve apart', async () => {
    const { service, ledger } = setup();
    const acc = (code: string, name: string, subtype: string, balance: number) => ({
      id: code, code, name, type: LedgerAccountType.ASSET, subtype,
      debit: Math.max(balance, 0) + 1, credit: Math.max(-balance, 0) + 1, balance,
    });
    jest.spyOn(ledger, 'accountBalances').mockResolvedValue([
      acc('1010', 'Bank & mobile money (unassigned)', SUBTYPE.BANK, -1_551_000),
      acc('1000', 'Cash on hand', SUBTYPE.CASH, 369_000),
      acc('BANK:x', 'CDY MARKETING COMPANY LTD (bank)', SUBTYPE.BANK, 559_700),
      acc('RSV:cdy-reserve', 'Reserve — CDY Company Reserve', SUBTYPE.RESERVE, 0),
      { ...acc('BANK:idle', 'Unused account', SUBTYPE.BANK, 0), debit: 0, credit: 0 },
    ]);
    const d = await service.get('this_month', NOW);
    expect(d.balances.accounts.map((a) => [a.code, a.kind, a.unassigned, a.balance])).toEqual([
      ['BANK:x', 'operating', false, 559_700],
      ['1000', 'operating', false, 369_000],
      ['1010', 'operating', true, -1_551_000],
      ['RSV:cdy-reserve', 'reserve', false, 0],
    ]);
    expect(d.balances.cashNow).toBe(-622_300);
  });

  it('counts supplier instalments due soon and overdue', async () => {
    const { service, prisma } = setup();
    const inst = (number: number, dueDate: string) => ({
      id: `i${number}`,
      number,
      amount: 1_000_000,
      dueDate: new Date(`${dueDate}T00:00:00Z`),
    });
    (prisma.bill.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'machine',
        vendorName: 'Machine supplier',
        category: 'EQUIPMENT',
        currency: 'RWF',
        amount: 3_000_000,
        dueDate: new Date('2026-12-20T00:00:00Z'),
        createdAt: new Date('2026-12-01T00:00:00Z'),
        schedule: [inst(1, '2026-12-01'), inst(2, '2026-12-20'), inst(3, '2027-01-10')],
      },
    ]);
    (prisma.expense.groupBy as jest.Mock).mockResolvedValue([
      { billId: 'machine', _sum: { amount: 1_000_000 } },
    ]);
    const d = await service.get('this_month', NOW);
    expect(d.balances.instalments).toEqual({
      owed: 2_000_000,
      dueSoonCount: 1,
      dueSoonAmount: 1_000_000,
      overdueCount: 1,
      overdueAmount: 1_000_000,
    });
    expect(d.alerts.map((a) => a.title)).toEqual(
      expect.arrayContaining([
        '1 supplier instalment is overdue (RWF 1,000,000).',
        '1 supplier instalment due in the next 30 days (RWF 1,000,000).',
      ]),
    );
  });

  it('this quarter compares Q4 with Q3', async () => {
    const { service } = setup();
    const d = await service.get('this_quarter', NOW);
    expect(d.previousLabel).toBe('Q3 2026');
    expect(d.current.revenue).toBe(12_272_004);
    expect(d.previous?.revenue).toBe(11_650_002);
  });
});
