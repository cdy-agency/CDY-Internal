import { LedgerAccountType } from '@prisma/client';
import { SUBTYPE } from './chart-of-accounts';
import { LedgerQueryService, PeriodRow } from './ledger-query.service';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerSyncService } from './ledger-sync.service';

const row = (type: LedgerAccountType, subtype: string, debit: number, credit: number): PeriodRow =>
  ({
    period: new Date('2026-12-01'),
    type,
    subtype,
    incomeCategory: null,
    sourceType: 'JOURNAL',
    debit,
    credit,
  }) as PeriodRow;

describe('LedgerQueryService.totalsFromRows', () => {
  const service = new LedgerQueryService({} as PrismaService, {} as LedgerSyncService);

  it('keeps bad debts out of running costs and takes them off revenue for profit', () => {
    const t = service.totalsFromRows([
      row(LedgerAccountType.REVENUE, SUBTYPE.REVENUE, 0, 3_588_000),
      row(LedgerAccountType.EXPENSE, SUBTYPE.OPEX, 3_963_000, 0),
      row(LedgerAccountType.EXPENSE, SUBTYPE.PAYROLL_EXPENSE, 1_027_000, 0),
      row(LedgerAccountType.EXPENSE, SUBTYPE.BAD_DEBT, 150_000, 0),
    ]);
    expect(t.revenue).toBe(3_588_000);
    expect(t.badDebts).toBe(150_000);
    expect(t.expenses).toBe(4_990_000);
    expect(t.netProfit).toBe(-1_552_000);
  });
});
