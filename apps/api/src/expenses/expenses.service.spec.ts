import { BadRequestException } from '@nestjs/common';
import { ExpenseCategory, ExpenseClassification, Prisma } from '@prisma/client';
import { ExpensesService } from './expenses.service';
import { PrismaService } from '../prisma/prisma.service';
import { FileUploadService } from './file-upload.service';
import { AuditService } from '../audit/audit.service';

const ctx = { userId: 'u-ops', userEmail: 'ops@example.com', userRoleKey: 'OPERATIONS_MANAGER' };

const oldExpense = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  vendorName: 'Camera shop',
  category: ExpenseCategory.SUPPLIER,
  amount: new Prisma.Decimal(1_200_000),
  currency: 'RWF',
  date: new Date('2026-09-10'),
  projectId: null,
  receiptUrl: null,
  uploadPath: null,
  notes: 'Sony FX3',
  isPayrollExpense: false,
  payrollRunId: null,
  isInternalTransfer: false,
  billId: null,
  paymentMethod: null,
  paymentReference: null,
  classification: ExpenseClassification.OPERATING_EXPENSE,
  inputVatEligible: false,
  inputVatAmount: new Prisma.Decimal(0),
  createdBy: 'u-finance',
  // Logged three months ago: far outside the 24-hour edit window.
  createdAt: new Date('2026-09-10T08:00:00Z'),
  updatedAt: new Date('2026-09-10T08:00:00Z'),
  deletedAt: null,
  ...over,
});

function setup(expense: ReturnType<typeof oldExpense>) {
  const created: unknown[] = [];
  const prisma = {
    expense: {
      findFirst: jest.fn().mockResolvedValue(expense),
      update: jest.fn((args: { data: { classification: ExpenseClassification } }) => ({
        ...expense,
        classification: args.data.classification,
      })),
    },
    fixedAsset: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn((args: unknown) => {
        created.push(args);
        return args;
      }),
      updateMany: jest.fn().mockReturnValue({ count: 1 }),
    },
    $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
  } as unknown as PrismaService;
  const audit = { log: jest.fn() } as unknown as AuditService;
  return { service: new ExpensesService(prisma, {} as FileUploadService, audit), prisma, audit, created };
}

const toAsset = {
  classification: ExpenseClassification.ASSET_PURCHASE,
  assetName: 'Sony FX3 camera',
  assetCategory: 'EQUIPMENT_MACHINERY' as const,
  usefulLifeMonths: 36,
};

describe('ExpensesService.reclassify', () => {
  it('moves an old expense to the asset register, ignoring the 24-hour edit window', async () => {
    const { service, created, audit } = setup(oldExpense());
    const out = await service.reclassify('e1', toAsset, ctx);
    expect((out as unknown as { classification: string }).classification).toBe(ExpenseClassification.ASSET_PURCHASE);
    expect(created).toHaveLength(1);
    expect((created[0] as { data: Record<string, unknown> }).data).toMatchObject({
      name: 'Sony FX3 camera',
      purchaseValue: 1_200_000,
      usefulLifeMonths: 36,
      expenseId: 'e1',
    });
    expect((audit.log as jest.Mock).mock.calls[0][0].action).toBe('expense.moved_to_assets');
  });

  it('moves an asset purchase back to running costs and unlinks the asset', async () => {
    const { service, prisma } = setup(oldExpense({ classification: ExpenseClassification.ASSET_PURCHASE }));
    const out = await service.reclassify('e1', { classification: ExpenseClassification.OPERATING_EXPENSE }, ctx);
    expect((out as unknown as { classification: string }).classification).toBe(ExpenseClassification.OPERATING_EXPENSE);
    expect(prisma.fixedAsset.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ expenseId: null }) }),
    );
  });

  it.each([
    ['payroll salary expenses', { isPayrollExpense: true, payrollRunId: 'run1' }],
    ['transfers to the reserve', { isInternalTransfer: true }],
    ['loan repayments', { category: ExpenseCategory.LOAN }],
  ])('refuses %s', async (_label, over) => {
    const { service } = setup(oldExpense(over));
    await expect(service.reclassify('e1', toAsset, ctx)).rejects.toBeInstanceOf(BadRequestException);
  });
});
