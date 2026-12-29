import { BadRequestException } from '@nestjs/common';
import { BillStatus, ExpenseClassification } from '@prisma/client';
import { BillsService } from './bills.service';
import { allocateInstalments } from './bill-balances';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { AuditContext } from '../common/audit/audit.context';

const ctx = { userId: 'u1', userRoleKey: 'OPERATIONS_MANAGER' } as unknown as AuditContext;
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** In-memory bills, instalments, assets and expenses behind a Prisma-shaped mock. */
function setup() {
  const bills: Array<Record<string, unknown>> = [];
  const schedule: Array<Record<string, unknown>> = [];
  const assets: Array<Record<string, unknown>> = [];
  const expenses: Array<Record<string, unknown>> = [];
  const withRelations = (b: Record<string, unknown>) => ({
    ...b,
    schedule: schedule.filter((s) => s.billId === b.id).sort((x, y) => Number(x.number) - Number(y.number)),
    asset: assets.find((a) => a.billId === b.id) ?? null,
  });
  const prisma: Record<string, unknown> = {
    bill: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const { schedule: sched, ...rest } = data as { schedule?: { create: Array<Record<string, unknown>> } };
        const b = {
          id: `b${bills.length + 1}`,
          status: BillStatus.UNPAID,
          paidAt: null,
          attachmentUrl: null,
          instalmentId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          billDate: null,
          vatAmount: 0,
          ...rest,
        };
        bills.push(b);
        for (const s of sched?.create ?? []) schedule.push({ id: `s${schedule.length + 1}`, billId: b.id, ...s });
        return withRelations(b);
      }),
      findFirst: jest.fn(async ({ where }: { where: { id: string } }) => {
        const b = bills.find((x) => x.id === where.id && !x.deletedAt);
        return b ? withRelations(b) : null;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const b = bills.find((x) => x.id === where.id)!;
        Object.assign(b, data);
        return withRelations(b);
      }),
    },
    fixedAsset: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        assets.push({ id: `fa${assets.length + 1}`, deletedAt: null, ...data });
      }),
    },
    expense: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        expenses.push({ id: `e${expenses.length + 1}`, deletedAt: null, ...data });
      }),
      groupBy: jest.fn(async ({ where }: { where: { billId: { in: string[] } } }) =>
        where.billId.in.map((id) => ({
          billId: id,
          _sum: { amount: expenses.filter((e) => e.billId === id).reduce((s, e) => s + Number(e.amount), 0) },
        })),
      ),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown): Promise<unknown> => fn(prisma)),
  };
  const audit = { log: jest.fn() } as unknown as AuditService;
  const service = new BillsService(prisma as unknown as PrismaService, audit);
  return { service, bills, assets, expenses };
}

const machine = {
  vendorName: 'Machine supplier',
  category: 'EQUIPMENT',
  amount: 3_000_000,
  purchaseDate: '2026-12-10',
  instalments: [
    { amount: 1_000_000, dueDate: '2026-12-10' },
    { amount: 1_000_000, dueDate: '2027-01-10' },
    { amount: 1_000_000, dueDate: '2027-02-10' },
  ],
  asset: { name: 'Printing machine', category: 'EQUIPMENT_MACHINERY' as never, usefulLifeMonths: 36 },
};

describe('allocateInstalments', () => {
  it('pays the oldest instalment first and marks late ones overdue', () => {
    const sched = [
      { id: 'a', number: 1, amount: 100, dueDate: day('2026-11-01') },
      { id: 'b', number: 2, amount: 100, dueDate: day('2026-12-01') },
      { id: 'c', number: 3, amount: 100, dueDate: day('2027-01-01') },
    ];
    const v = allocateInstalments(sched, 150, day('2026-12-15'));
    expect(v.map((i) => [i.state, i.paid, i.remaining])).toEqual([
      ['PAID', 100, 0],
      ['OVERDUE', 50, 50],
      ['DUE', 0, 100],
    ]);
  });
});

describe('BillsService instalment purchases', () => {
  it('records the full price as owed and puts the machine in the asset register', async () => {
    const { service, bills, assets } = setup();
    const out = await service.createInstalmentPurchase(machine, 'u1', ctx);
    expect(bills[0]).toMatchObject({ amount: 3_000_000, billDate: day('2026-12-10') });
    expect(assets[0]).toMatchObject({ billId: 'b1', purchaseValue: 3_000_000, purchaseDate: day('2026-12-10'), usefulLifeMonths: 36 });
    expect(out.balance).toBe(3_000_000);
    expect(out.instalments).toHaveLength(3);
    expect(out.asset).toMatchObject({ name: 'Printing machine' });
  });

  it('refuses instalments that do not add up to the price', async () => {
    const { service } = setup();
    await expect(
      service.createInstalmentPurchase(
        { ...machine, instalments: machine.instalments.slice(0, 2) },
        'u1',
        ctx,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('pays the deposit at once, then instalments one by one until the bill is paid', async () => {
    const { service, expenses } = setup();
    const first = await service.createInstalmentPurchase(
      { ...machine, paidNow: { amount: 1_000_000, paidAt: '2026-12-10', method: 'BANK_TRANSFER' as never } },
      'u1',
      ctx,
    );
    expect(first.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(first.balance).toBe(2_000_000);
    expect(first.nextInstalment?.number).toBe(2);
    expect(first.dueDate).toEqual(day('2027-01-10'));
    // The payment is shown with asset purchases, not running costs.
    expect(expenses[0]).toMatchObject({ amount: 1_000_000, billId: 'b1', classification: ExpenseClassification.ASSET_PURCHASE });

    await expect(
      service.markAsPaid('b1', { paidAt: '2027-01-10', amount: 2_500_000, method: 'CASH' as never }, ctx),
    ).rejects.toThrow('more than what is left to pay');

    const second = await service.markAsPaid('b1', { paidAt: '2027-01-10', amount: 1_000_000, method: 'CASH' as never }, ctx);
    expect(second.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(second.amountPaid).toBe(2_000_000);

    const last = await service.markAsPaid('b1', { paidAt: '2027-02-10', method: 'CASH' as never }, ctx);
    expect(last.status).toBe(BillStatus.PAID);
    expect(last.balance).toBe(0);
    expect(expenses.map((e) => e.amount)).toEqual([1_000_000, 1_000_000, 1_000_000]);
    await expect(
      service.markAsPaid('b1', { paidAt: '2027-02-11', method: 'CASH' as never }, ctx),
    ).rejects.toThrow('already paid');
  });

  it('without an asset: each instalment is an expense in the bill category with its share of VAT', async () => {
    const { service, expenses, assets } = setup();
    const out = await service.createInstalmentPurchase(
      {
        ...machine,
        asset: undefined,
        category: 'EQUIPMENT_RENTAL',
        vatAmount: 300_000,
        vatEligible: true,
        paidNow: { amount: 1_000_000, paidAt: '2026-12-10', method: 'BANK_TRANSFER' as never },
      },
      'u1',
      ctx,
    );
    expect(assets).toHaveLength(0);
    expect(out.costWhenPaid).toBe(true);
    expect(expenses[0]).toMatchObject({
      amount: 1_000_000,
      category: 'EQUIPMENT_RENTAL',
      classification: ExpenseClassification.OPERATING_EXPENSE,
      inputVatAmount: 100_000,
      inputVatEligible: true,
    });
  });

  it('lets an ordinary bill be paid in part, as a running cost', async () => {
    const { service, expenses } = setup();
    await service.create(
      { vendorName: 'Printer', category: 'OFFICE', amount: 100_000, dueDate: '2027-01-05' },
      'u1',
      ctx,
    );
    const part = await service.markAsPaid('b1', { paidAt: '2026-12-20', amount: 40_000, method: 'CASH' as never }, ctx);
    expect(part.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(part.balance).toBe(60_000);
    expect(expenses[0]).toMatchObject({ classification: ExpenseClassification.OPERATING_EXPENSE });
  });
});
