import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import {
  BillStatus,
  DepreciationMethod,
  ExpenseCategory,
  ExpenseClassification,
  Prisma,
} from '@prisma/client';
import { Role } from '@cdy/shared';
import { PrismaService } from '../prisma/prisma.service';
import { FileUploadService } from './file-upload.service';
import { AuditService } from '../audit/audit.service';
import { AuditContext } from '../common/audit/audit.context';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { UpdateExpenseDto } from './dto/update-expense.dto';
import { ReclassifyExpenseDto } from './dto/reclassify-expense.dto';
import { ExpenseFiltersDto } from './dto/expense-filters.dto';

const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ExpensesService {
  private readonly logger = new Logger(ExpensesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fileUploadService: FileUploadService,
    private readonly auditService: AuditService,
  ) {}

  async create(
    dto: CreateExpenseDto,
    userId: string,
    auditCtx: AuditContext,
    file?: Express.Multer.File,
  ) {
    let receiptUrl: string | undefined;
    let uploadPath: string | undefined;

    if (file) {
      const upload = this.fileUploadService.upload(file);
      receiptUrl = upload.url;
      uploadPath = upload.path;
    }

    if (dto.projectId) {
      const budget = await this.prisma.projectBudget.findUnique({
        where: { projectId: dto.projectId },
      });

      if (budget?.isBlocked) {
        throw new BadRequestException(
          `Project "${budget.projectName}" is over budget and expense logging is blocked. Submit a budget increase request to continue.`,
        );
      }
    }

    const classification = dto.classification ?? ExpenseClassification.OPERATING_EXPENSE;
    const inputVat = dto.inputVatAmount ?? 0;
    if (inputVat > dto.amount) {
      throw new BadRequestException('Input VAT cannot exceed the expense amount');
    }
    if (classification === ExpenseClassification.ASSET_PURCHASE) {
      if (!dto.assetName || !dto.assetCategory || !dto.usefulLifeMonths) {
        throw new BadRequestException(
          'Asset purchases need an asset name, category and useful life',
        );
      }
      if (dto.category === ExpenseCategory.LOAN) {
        throw new BadRequestException('A loan repayment cannot be classified as an asset purchase');
      }
    }

    const expense = await this.prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data: {
        classification,
        accountId: dto.accountId || null,
        inputVatAmount: inputVat,
        inputVatEligible: dto.inputVatEligible ?? false,
        supplierInvoiceNumber: dto.supplierInvoiceNumber,
        supplierTin: dto.supplierTin,
        vendorName: dto.vendorName,
        category: dto.category,
        amount: dto.amount,
        currency: dto.currency ?? 'RWF',
        date: new Date(dto.date),
        projectId: dto.projectId,
        ventureId: dto.ventureId,
        ventureSharePercent: dto.ventureSharePercent,
        notes: dto.notes,
        paymentMethod: dto.paymentMethod,
        paymentReference: dto.paymentReference,
        receiptUrl,
        uploadPath,
        createdBy: userId,
      } as any,
      });

      // Asset purchases go to the fixed-asset register (and Balance Sheet),
      // not the P&L. Capitalised value excludes recoverable input VAT.
      if (classification === ExpenseClassification.ASSET_PURCHASE) {
        const recoverableVat = dto.inputVatEligible ? inputVat : 0;
        await tx.fixedAsset.create({
          data: {
            name: dto.assetName as string,
            category: dto.assetCategory!,
            purchaseValue: Number((dto.amount - recoverableVat).toFixed(2)),
            purchaseDate: new Date(dto.date),
            usefulLifeMonths: dto.usefulLifeMonths as number,
            depreciationMethod: dto.depreciationMethod ?? DepreciationMethod.STRAIGHT_LINE,
            salvageValue: dto.salvageValue ?? 0,
            description: dto.assetDescription ?? dto.notes ?? null,
            expenseId: created.id,
            createdBy: userId,
          },
        });
      }
      return created;
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const serialized = this.serialize(expense as any);
    this.auditService.log({
      ...auditCtx,
      action: 'expense.created',
      entityType: 'Expense',
      entityId: expense.id,
      newValue: serialized,
    });

    return serialized;
  }

  async findAll(filters: ExpenseFiltersDto) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 25;
    const skip = (page - 1) * limit;

    const where: Prisma.ExpenseWhereInput = { deletedAt: null };

    if (filters.category) {
      where.category = filters.category;
    }

    if (filters.dateFrom || filters.dateTo) {
      where.date = {};
      if (filters.dateFrom) where.date.gte = new Date(filters.dateFrom);
      if (filters.dateTo) {
        const end = new Date(filters.dateTo);
        end.setHours(23, 59, 59, 999);
        where.date.lte = end;
      }
    }

    if (filters.ventureId) {
      const isUntagged = filters.ventureId === 'none' || filters.ventureId === 'cdy-main';
      where.ventureId = isUntagged ? null : filters.ventureId;
    }

    const [expenses, total, categoryCounts] = await Promise.all([
      this.prisma.expense.findMany({
        where,
        include: { asset: { select: { id: true, name: true, category: true, usefulLifeMonths: true, depreciationMethod: true, salvageValue: true, description: true, status: true, deletedAt: true } } },
        orderBy: { date: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.expense.count({ where }),
      this.prisma.expense.groupBy({
        by: ['category'],
        where: { deletedAt: null, date: where.date },
        _count: true,
        _sum: { amount: true },
      }),
    ]);

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const monthTotal = await this.prisma.expense.aggregate({
      _sum: { amount: true },
      where: { deletedAt: null, date: { gte: monthStart } },
    });

    const topCategory = categoryCounts.sort(
      (a, b) => Number(b._sum.amount ?? 0) - Number(a._sum.amount ?? 0),
    )[0];

    return {
      data: expenses.map((e) => this.serialize(e)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      summary: {
        thisMonthTotal: Number(monthTotal._sum.amount ?? 0),
        topCategory: topCategory?.category ?? null,
        topCategoryAmount: Number(topCategory?._sum.amount ?? 0),
        categoryCounts: categoryCounts.map((c) => ({
          category: c.category,
          count: c._count,
        })),
      },
    };
  }

  async findOne(id: string) {
    const expense = await this.prisma.expense.findFirst({
      where: { id, deletedAt: null },
      include: { asset: { select: { id: true, name: true, category: true, usefulLifeMonths: true, depreciationMethod: true, salvageValue: true, description: true, status: true, deletedAt: true } } },
    });

    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.serialize(expense as any);
  }

  async update(id: string, dto: UpdateExpenseDto, auditCtx: AuditContext) {
    const existing = await this.getOrThrow(id);
    this.assertEditWindow(existing.createdAt);

    if (
      existing.createdBy === auditCtx.userId &&
      auditCtx.userRoleKey === Role.FINANCE_MANAGER
    ) {
      this.auditService.log({
        userId: auditCtx.userId,
        userEmail: auditCtx.userEmail,
        action: 'expense.self_edit_blocked',
        entityType: 'Expense',
        entityId: existing.id,
        ipAddress: auditCtx.ipAddress,
        userAgent: auditCtx.userAgent,
      });
      throw new ForbiddenException(
        'Finance managers cannot edit their own expense records. Contact the Operations Manager.',
      );
    }

    const before = this.serialize(existing);

    // Reclassifying: an expense logged as a running cost can be turned into an
    // asset purchase (it then joins the asset register and leaves the P&L), and
    // back. Needed to correct equipment that was booked as a cost.
    const newClassification =
      dto.classification !== undefined && dto.classification !== existing.classification
        ? dto.classification
        : undefined;
    if (newClassification === ExpenseClassification.ASSET_PURCHASE) {
      if (!dto.assetName || !dto.assetCategory || !dto.usefulLifeMonths) {
        throw new BadRequestException('Asset purchases need an asset name, category and useful life');
      }
      if ((dto.category ?? existing.category) === ExpenseCategory.LOAN) {
        throw new BadRequestException('A loan repayment cannot be classified as an asset purchase');
      }
    }
    if (newClassification === ExpenseClassification.OPERATING_EXPENSE) {
      const disposed = await this.prisma.fixedAsset.count({
        where: { expenseId: id, deletedAt: null, status: { not: 'ACTIVE' } },
      });
      if (disposed > 0) {
        throw new BadRequestException('This asset has been disposed of; it cannot be turned back into a cost');
      }
    }

    const expense = await this.prisma.expense.update({
      where: { id },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data: {
        ...(dto.vendorName !== undefined && { vendorName: dto.vendorName }),
        ...(dto.category !== undefined && { category: dto.category }),
        ...(dto.amount !== undefined && { amount: dto.amount }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.date !== undefined && { date: new Date(dto.date) }),
        ...(dto.projectId !== undefined && { projectId: dto.projectId }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
        ...(dto.paymentMethod !== undefined && { paymentMethod: dto.paymentMethod }),
        ...(dto.paymentReference !== undefined && { paymentReference: dto.paymentReference }),
        ...(dto.accountId !== undefined && { accountId: dto.accountId || null }),
        ...(dto.inputVatAmount !== undefined && { inputVatAmount: dto.inputVatAmount }),
        ...(dto.inputVatEligible !== undefined && { inputVatEligible: dto.inputVatEligible }),
        ...(dto.supplierInvoiceNumber !== undefined && { supplierInvoiceNumber: dto.supplierInvoiceNumber }),
        ...(dto.supplierTin !== undefined && { supplierTin: dto.supplierTin }),
        ...(newClassification !== undefined && { classification: newClassification }),
      } as any,
    });

    if (newClassification === ExpenseClassification.ASSET_PURCHASE) {
      const vat = expense.inputVatEligible ? Number(expense.inputVatAmount) : 0;
      await this.prisma.fixedAsset.create({
        data: {
          name: dto.assetName as string,
          category: dto.assetCategory!,
          purchaseValue: Number((Number(expense.amount) - vat).toFixed(2)),
          purchaseDate: expense.date,
          usefulLifeMonths: dto.usefulLifeMonths as number,
          depreciationMethod: dto.depreciationMethod ?? DepreciationMethod.STRAIGHT_LINE,
          salvageValue: dto.salvageValue ?? 0,
          description: dto.assetDescription ?? expense.notes ?? null,
          expenseId: id,
          createdBy: auditCtx.userId,
        },
      });
    } else if (newClassification === ExpenseClassification.OPERATING_EXPENSE) {
      // Unlink as well as remove, so the expense can become an asset again later.
      await this.prisma.fixedAsset.updateMany({
        where: { expenseId: id },
        data: { deletedAt: new Date(), expenseId: null },
      });
    } else if (existing.classification === ExpenseClassification.ASSET_PURCHASE) {
      // Keep the linked asset's capitalised value in step with the expense.
      const vat = expense.inputVatEligible ? Number(expense.inputVatAmount) : 0;
      await this.prisma.fixedAsset.updateMany({
        where: { expenseId: id, deletedAt: null },
        data: {
          purchaseValue: Number((Number(expense.amount) - vat).toFixed(2)),
          purchaseDate: expense.date,
          ...(dto.assetName !== undefined && { name: dto.assetName }),
          ...(dto.assetCategory !== undefined && { category: dto.assetCategory }),
          ...(dto.usefulLifeMonths !== undefined && { usefulLifeMonths: dto.usefulLifeMonths }),
          ...(dto.depreciationMethod !== undefined && { depreciationMethod: dto.depreciationMethod }),
          ...(dto.salvageValue !== undefined && { salvageValue: dto.salvageValue }),
        },
      });
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const serialized = this.serialize(expense as any);
    this.auditService.log({
      ...auditCtx,
      action: 'expense.updated',
      entityType: 'Expense',
      entityId: id,
      previousValue: before,
      newValue: serialized,
    });

    return serialized;
  }

  /**
   * Move an expense into the asset register (equipment booked as a cost by
   * mistake) or back to running costs. Not limited by the 24-hour edit window:
   * only the classification changes, the amount, date and supplier do not.
   */
  async reclassify(id: string, dto: ReclassifyExpenseDto, auditCtx: AuditContext) {
    const existing = await this.getOrThrow(id);
    if (dto.classification === existing.classification) {
      throw new BadRequestException(
        dto.classification === ExpenseClassification.ASSET_PURCHASE
          ? 'This expense is already in the asset register'
          : 'This expense is already a running cost',
      );
    }
    if (existing.isPayrollExpense || existing.payrollRunId) {
      throw new BadRequestException('Salary expenses created by payroll cannot be moved to assets');
    }
    if (existing.isInternalTransfer) {
      throw new BadRequestException('A transfer between company accounts cannot be moved to assets');
    }
    const billId = (existing as { billId?: string | null }).billId;
    if (billId && (await this.prisma.fixedAsset.count({ where: { billId, deletedAt: null } }))) {
      throw new BadRequestException(
        'This is an instalment payment for equipment already in the asset register: it only pays down the debt',
      );
    }
    if (
      existing.createdBy === auditCtx.userId &&
      auditCtx.userRoleKey === Role.FINANCE_MANAGER
    ) {
      throw new ForbiddenException(
        'Finance managers cannot change their own expense records. Contact the Operations Manager.',
      );
    }

    const toAsset = dto.classification === ExpenseClassification.ASSET_PURCHASE;
    if (toAsset) {
      if (existing.category === ExpenseCategory.LOAN) {
        throw new BadRequestException('A loan repayment cannot be classified as an asset purchase');
      }
    } else {
      const disposed = await this.prisma.fixedAsset.count({
        where: { expenseId: id, deletedAt: null, status: { not: 'ACTIVE' } },
      });
      if (disposed > 0) {
        throw new BadRequestException('This asset has been disposed of; it cannot be turned back into a cost');
      }
    }

    const before = this.serialize(existing);
    const vat = existing.inputVatEligible ? Number(existing.inputVatAmount) : 0;
    const [expense] = await this.prisma.$transaction([
      this.prisma.expense.update({ where: { id }, data: { classification: dto.classification } }),
      toAsset
        ? this.prisma.fixedAsset.create({
            data: {
              name: dto.assetName as string,
              category: dto.assetCategory!,
              purchaseValue: Number((Number(existing.amount) - vat).toFixed(2)),
              purchaseDate: existing.date,
              usefulLifeMonths: dto.usefulLifeMonths as number,
              depreciationMethod: dto.depreciationMethod ?? DepreciationMethod.STRAIGHT_LINE,
              salvageValue: dto.salvageValue ?? 0,
              description: dto.assetDescription ?? existing.notes ?? null,
              expenseId: id,
              createdBy: auditCtx.userId,
            },
          })
        : // Unlink as well as remove, so the expense can become an asset again later.
          this.prisma.fixedAsset.updateMany({
            where: { expenseId: id },
            data: { deletedAt: new Date(), expenseId: null },
          }),
    ]);

    const serialized = this.serialize(expense);
    this.auditService.log({
      ...auditCtx,
      action: toAsset ? 'expense.moved_to_assets' : 'expense.moved_to_costs',
      entityType: 'Expense',
      entityId: id,
      previousValue: before,
      newValue: { ...serialized, ...(toAsset && { assetName: dto.assetName, usefulLifeMonths: dto.usefulLifeMonths }) },
    });
    return serialized;
  }

  async softDelete(id: string): Promise<{ message: string }> {
    const existing = await this.getOrThrow(id);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.expense.update({ where: { id }, data: { deletedAt: now } });
      // An asset bought through this expense leaves the register with it.
      await tx.fixedAsset.updateMany({ where: { expenseId: id, deletedAt: null }, data: { deletedAt: now } });
      // A payment on a supplier bill: the bill is owed again (in full or in part).
      const billId = (existing as { billId?: string | null }).billId;
      if (billId) {
        const bill = await tx.bill.findFirst({ where: { id: billId, deletedAt: null } });
        if (bill) {
          const agg = await tx.expense.aggregate({
            where: { billId, deletedAt: null },
            _sum: { amount: true },
          });
          const paid = Number(agg._sum.amount ?? 0);
          const status =
            paid >= Number(bill.amount) - 0.005
              ? BillStatus.PAID
              : paid > 0
                ? BillStatus.PARTIALLY_PAID
                : BillStatus.UNPAID;
          if (status !== bill.status) {
            await tx.bill.update({
              where: { id: billId },
              data: { status, ...(status !== BillStatus.PAID && { paidAt: null }) },
            });
          }
        }
      }
    });
    return { message: 'Expense deleted' };
  }

  private assertEditWindow(createdAt: Date): void {
    const elapsed = Date.now() - createdAt.getTime();
    if (elapsed > EDIT_WINDOW_MS) {
      throw new BadRequestException(
        'Expenses can only be edited within 24 hours of creation',
      );
    }
  }

  private async getOrThrow(id: string) {
    const expense = await this.prisma.expense.findFirst({
      where: { id, deletedAt: null },
    });
    if (!expense) {
      throw new NotFoundException('Expense not found');
    }
    return expense;
  }

  private serialize(expense: {
    id: string;
    vendorName: string;
    category: ExpenseCategory;
    amount: Prisma.Decimal;
    currency: string;
    date: Date;
    projectId: string | null;
    receiptUrl: string | null;
    uploadPath: string | null;
    notes: string | null;
    isPayrollExpense: boolean;
    payrollRunId: string | null;
    paymentMethod: string | null;
    paymentReference: string | null;
    createdBy: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      ...expense,
      amount: Number(expense.amount),
      ...('inputVatAmount' in expense && {
        inputVatAmount: Number((expense as { inputVatAmount: unknown }).inputVatAmount ?? 0),
      }),
      ...('asset' in expense && {
        asset: (() => {
          const a = (expense as { asset: { deletedAt: Date | null; salvageValue: unknown } | null }).asset;
          return a && !a.deletedAt ? { ...a, salvageValue: Number(a.salvageValue ?? 0) } : null;
        })(),
      }),
      canEdit: !expense.isPayrollExpense && Date.now() - expense.createdAt.getTime() <= EDIT_WINDOW_MS,
      // Moving between running costs and the asset register is allowed at any time.
      canReclassify:
        !expense.isPayrollExpense &&
        !expense.payrollRunId &&
        !(expense as { isInternalTransfer?: boolean }).isInternalTransfer &&
        expense.category !== ExpenseCategory.LOAN &&
        // A payment for equipment bought on instalments: the asset is on the bill.
        !(
          (expense as { billId?: string | null }).billId &&
          (expense as { classification?: string }).classification === ExpenseClassification.ASSET_PURCHASE &&
          !(expense as { asset?: { deletedAt: Date | null } | null }).asset
        ),
    };
  }
}
