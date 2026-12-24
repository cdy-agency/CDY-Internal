import { Prisma } from '@prisma/client';
import { MoneyFlowsService } from './money-flows.service';

const D = (n: number) => new Prisma.Decimal(n);
const cash = (entryId: string, sourceType: string, sourceId: string, description: string, cls: string, label: string, code: string, name: string, debit: number, credit: number) => ({
  entryId, date: new Date('2026-12-10T10:00:00Z'), description, sourceType, sourceId,
  cashFlowClass: cls, cashFlowLabel: label, code, name, debit: D(debit), credit: D(credit),
});
const other = (entryId: string, code: string, name: string, subtype: string, debit: number, credit: number) => ({
  entryId, code, name, subtype, debit: D(debit), credit: D(credit),
});

describe('MoneyFlowsService', () => {
  it('lists each payment once with who, what for, account and summary group', async () => {
    const cashLines = [
      cash('e1', 'EXPENSE', 'x1', 'Expense — Printing olivier', 'OPERATING', 'Operating expenses paid', 'BANK:a', 'CDY MARKETING COMPANY LTD (bank)', 0, 40000),
      cash('e2', 'EXPENSE', 'x2', 'Bill payment — Rent to Ronald', 'OPERATING', 'Payments to suppliers', '1010', 'Bank & mobile money (unassigned)', 0, 300000),
      cash('e3', 'RESERVE_TRANSFER', 'r1', 'Allocation to reserve "CDY Company Reserve" — For emergency', 'INTERNAL', 'Allocated to reserves', '1010', 'Bank & mobile money (unassigned)', 0, 300000),
      cash('e4', 'PAYROLL_PAYMENT', 'p1', 'Salary paid — Munya  Gwiza Blair (2026-12)', 'OPERATING', 'Salaries paid', '1000', 'Cash on hand', 0, 150000),
      cash('e5', 'PAYMENT', 'pay1', 'Payment — invoice CDY-2026-0157 (Hyper motors)', 'OPERATING', 'Receipts from clients', 'BANK:a', 'CDY MARKETING COMPANY LTD (bank)', 500000, 0),
      cash('e6', 'DIRECT_INCOME', 'd1', 'Loans Received — Louis', 'FINANCING', 'Loans received', '1010', 'Bank & mobile money (unassigned)', 200000, 0),
      cash('e7', 'EXPENSE', 'x3', 'Loan repayment — MTN loan', 'FINANCING', 'Loan repayments', '1010', 'Bank & mobile money (unassigned)', 0, 20000),
    ];
    const counter = [
      other('e1', '5140', 'Suppliers & production costs', 'OPEX', 40000, 0),
      other('e2', '2000', 'Accounts payable (supplier bills)', 'PAYABLE', 300000, 0),
      other('e3', 'RSV:cdy-reserve', 'Reserve — CDY Company Reserve', 'RESERVE', 300000, 0),
      other('e4', '2010', 'Salaries payable (unpaid payroll)', 'SALARIES_PAYABLE', 150000, 0),
      other('e5', '1200', 'Accounts receivable (client invoices)', 'RECEIVABLE', 0, 500000),
      other('e6', '2200', 'Bank loans & borrowings', 'LOAN', 0, 200000),
      other('e7', '2200', 'Bank loans & borrowings', 'LOAN', 20000, 0),
    ];
    const billLines = [{ sourceId: 'bill1', name: 'Rent', subtype: 'OPEX', debit: D(300000) }];
    const queryRaw = jest.fn().mockResolvedValueOnce(cashLines).mockResolvedValueOnce(counter).mockResolvedValueOnce(billLines);
    const prisma = {
      $queryRaw: queryRaw,
      expense: { findMany: jest.fn().mockResolvedValue([{ id: 'x2', billId: 'bill1' }]) },
    };
    const sync = { ensureSynced: jest.fn().mockResolvedValue(undefined) };
    const svc = new MoneyFlowsService(prisma as never, sync as never);

    const res = await svc.list('2026-12-01', '2026-12-31');
    const by = (id: string) => res.rows.find((r) => r.id.startsWith(`${id}:`))!;

    expect(sync.ensureSynced).toHaveBeenCalled();
    expect(res.totals).toEqual({ out: 810000, in: 700000, net: -110000 });

    expect(by('e1')).toMatchObject({ direction: 'out', party: 'Printing olivier', category: 'Suppliers & production costs', group: 'costs', accountRecorded: true });
    // Bill payment looks through accounts payable to the bill: rent.
    expect(by('e2')).toMatchObject({ party: 'Rent to Ronald', category: 'Rent', group: 'costs', accountRecorded: false, accountName: 'Not recorded' });
    expect(by('e3')).toMatchObject({ party: 'CDY Company Reserve', note: 'For emergency', category: 'Saved to reserve', group: 'savings' });
    expect(by('e4')).toMatchObject({ party: 'Munya Gwiza Blair', note: 'Salary 2026-12', category: 'Salaries', group: 'costs' });
    expect(by('e5')).toMatchObject({ direction: 'in', party: 'Hyper motors', note: 'Invoice CDY-2026-0157', category: 'Client payments', group: 'business' });
    expect(by('e6')).toMatchObject({ direction: 'in', party: 'Louis', category: 'Loans received', group: 'loans' });
    expect(by('e7')).toMatchObject({ category: 'Loan repayments', group: 'loans' });
  });

  it('returns empty totals when nothing moved', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]), expense: { findMany: jest.fn() } };
    const svc = new MoneyFlowsService(prisma as never, { ensureSynced: jest.fn() } as never);
    const res = await svc.list('2026-12-01', '2026-12-31');
    expect(res.rows).toEqual([]);
    expect(res.totals).toEqual({ out: 0, in: 0, net: 0 });
  });
});
