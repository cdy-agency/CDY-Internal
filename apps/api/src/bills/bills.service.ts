import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import {
  BillStatus,
  DepreciationMethod,
  ExpenseCategory,
  ExpenseClassification,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBillDto, PayBillDto } from './dto/create-bill.dto';
import { UpdateBillDto } from './dto/update-bill.dto';
import { BillFiltersDto } from './dto/bill-filters.dto';
import { InstalmentPurchaseDto } from './dto/instalment-purchase.dto';
import { AuditService } from '../audit/audit.service';
import { AuditContext } from '../common/audit/audit.context';
import { allocateInstalments, OPEN_BILL_STATUSES as OPEN_STATUSES, startOfDay } from './bill-balances';

export { allocateInstalments };

const DAY_MS = 24 * 60 * 60 * 1000;
const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;


type BillRow = Prisma.BillGetPayload<{
  include: { schedule: true; asset: { select: { id: true; name: true; category: true; deletedAt: true } } };
}>;

const BILL_INCLUDE = {
  schedule: { orderBy: { number: 'asc' } },
  asset: { select: { id: true, name: true, category: true, deletedAt: true } },
} satisfies Prisma.BillInclude;


@Injectable()
export class BillsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(dto: CreateBillDto, userId: string, auditCtx: AuditContext) {
    const bill = await this.prisma.bill.create({
      data: {
        vendorName: dto.vendorName,
        category: dto.category,
        amount: dto.amount,
        currency: dto.currency ?? 'RWF',
        dueDate: new Date(dto.dueDate),
        notes: dto.notes,
        vatAmount: Math.min(dto.vatAmount ?? 0, dto.amount),
        vatEligible: dto.vatEligible ?? false,
        supplierInvoiceNumber: dto.supplierInvoiceNumber,
        createdBy: userId,
      },
      include: BILL_INCLUDE,
    });
    const serialized = this.serialize(bill, 0);
    this.auditService.log({
      ...auditCtx,
      action: 'bill.created',
      entityType: 'Bill',
      entityId: bill.id,
      newValue: serialized,
    });
    return serialized;
  }

  /**
   * A purchase paid to the supplier in instalments. The full price is owed
   * from the purchase date (accounts payable); equipment goes to the asset
   * register at its full price and is depreciated. Each payment only reduces
   * the debt, so it is never counted as a cost.
   */
  async createInstalmentPurchase(dto: InstalmentPurchaseDto, userId: string, auditCtx: AuditContext) {
    const total = r2(dto.amount);
    const scheduled = r2(dto.instalments.reduce((s, i) => s + i.amount, 0));
    if (Math.abs(scheduled - total) > 0.5) {
      throw new BadRequestException(
        `The instalments add up to ${scheduled.toLocaleString()} but the price is ${total.toLocaleString()}`,
      );
    }
    const purchaseDate = new Date(dto.purchaseDate);
    if (Number.isNaN(purchaseDate.getTime())) throw new BadRequestException('Invalid purchase date');
    if (dto.instalments.some((i) => new Date(i.dueDate).getTime() < startOfDay(purchaseDate).getTime())) {
      throw new BadRequestException('An instalment cannot fall due before the purchase date');
    }
    if (dto.paidNow && dto.paidNow.amount > total + 0.005) {
      throw new BadRequestException('The payment made now cannot be more than the price');
    }
    const vat = Math.min(dto.vatAmount ?? 0, total);
    if (dto.asset && dto.asset.salvageValue && dto.asset.salvageValue >= total - (dto.vatEligible ? vat : 0)) {
      throw new BadRequestException('The value left at the end must be less than the price');
    }
    const lines = [...dto.instalments].sort(
      (a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime(),
    );

    const billId = await this.prisma.$transaction(async (tx) => {
      const bill = await tx.bill.create({
        data: {
          vendorName: dto.vendorName,
          category: dto.category,
          amount: total,
          currency: dto.currency ?? 'RWF',
          billDate: purchaseDate,
          dueDate: new Date(lines[0].dueDate),
          notes: dto.notes,
          vatAmount: vat,
          vatEligible: dto.vatEligible ?? false,
          supplierInvoiceNumber: dto.supplierInvoiceNumber,
          createdBy: userId,
          schedule: {
            create: lines.map((l, idx) => ({
              number: idx + 1,
              amount: r2(l.amount),
              dueDate: new Date(l.dueDate),
            })),
          },
        },
      });
      if (dto.asset) {
        const recoverableVat = dto.vatEligible ? vat : 0;
        await tx.fixedAsset.create({
          data: {
            name: dto.asset.name,
            category: dto.asset.category,
            purchaseValue: r2(total - recoverableVat),
            purchaseDate,
            usefulLifeMonths: dto.asset.usefulLifeMonths,
            depreciationMethod: dto.asset.depreciationMethod ?? DepreciationMethod.STRAIGHT_LINE,
            salvageValue: dto.asset.salvageValue ?? 0,
            description:
              dto.asset.description ?? `Bought on instalments from ${dto.vendorName}`,
            billId: bill.id,
            createdBy: userId,
          },
        });
      }
      return bill.id;
    });

    this.auditService.log({
      ...auditCtx,
      action: 'bill.instalment_purchase_created',
      entityType: 'Bill',
      entityId: billId,
      newValue: { ...dto },
    });

    if (dto.paidNow) {
      return this.markAsPaid(
        billId,
        {
          paidAt: dto.paidNow.paidAt,
          amount: dto.paidNow.amount,
          method: dto.paidNow.method,
          accountId: dto.paidNow.accountId,
          reference: dto.paidNow.reference,
        },
        auditCtx,
      );
    }
    return this.findOne(billId);
  }

  async findAll(filters: BillFiltersDto) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 25;
    const skip = (page - 1) * limit;
    const now = new Date();

    const where: Prisma.BillWhereInput = { deletedAt: null };

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.overdue) {
      where.status = { in: OPEN_STATUSES };
      where.dueDate = { lt: now };
    }

    const [bills, total] = await Promise.all([
      this.prisma.bill.findMany({
        where,
        orderBy: { dueDate: 'asc' },
        skip,
        take: limit,
        include: BILL_INCLUDE,
      }),
      this.prisma.bill.count({ where }),
    ]);

    const in3Days = new Date(now.getTime() + 3 * DAY_MS);

    const open = await this.prisma.bill.findMany({
      where: { deletedAt: null, status: { in: OPEN_STATUSES }, dueDate: { lte: in3Days } },
      include: BILL_INCLUDE,
    });
    const paidMap = await this.paidByBill([...bills, ...open].map((b) => b.id));
    const openViews = open.map((b) => this.serialize(b, paidMap.get(b.id) ?? 0, now));
    // What is due now: the unpaid part of the instalments due by then (or the
    // whole balance for a bill without a schedule).
    const dueBy = (v: ReturnType<BillsService['serialize']>, until: Date, from?: Date) =>
      v.instalments.length
        ? v.instalments
            .filter((i) => i.remaining > 0 && i.dueDate <= until && (!from || i.dueDate >= from))
            .reduce((s, i) => s + i.remaining, 0)
        : v.balance;
    const overdue = openViews.filter((v) => v.isOverdue);
    const dueSoon = openViews.filter((v) => v.isDueSoon);
    const today = startOfDay(now);

    return {
      data: bills.map((b) => this.serialize(b, paidMap.get(b.id) ?? 0, now)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      alerts: {
        dueSoonCount: dueSoon.length,
        dueSoonTotal: r2(dueSoon.reduce((s, v) => s + dueBy(v, in3Days, today), 0)),
        overdueCount: overdue.length,
        overdueTotal: r2(overdue.reduce((s, v) => s + dueBy(v, new Date(today.getTime() - 1)), 0)),
      },
    };
  }

  async findOne(id: string) {
    const bill = await this.prisma.bill.findFirst({
      where: { id, deletedAt: null },
      include: BILL_INCLUDE,
    });
    if (!bill) {
      throw new NotFoundException('Bill not found');
    }
    const paid = await this.paidByBill([id]);
    return this.serialize(bill, paid.get(id) ?? 0);
  }

  async update(id: string, dto: UpdateBillDto) {
    const existing = await this.getOrThrow(id);
    const paid = (await this.paidByBill([id])).get(id) ?? 0;
    const hasSchedule = existing.schedule.length > 0;
    if (dto.amount !== undefined && Number(dto.amount) !== Number(existing.amount)) {
      if (hasSchedule) {
        throw new BadRequestException(
          'This bill is paid in instalments: delete it and record the purchase again to change the price',
        );
      }
      if (dto.amount < paid - 0.005) {
        throw new BadRequestException(
          `The amount cannot be less than what is already paid (${paid.toLocaleString()})`,
        );
      }
    }
    if (dto.dueDate !== undefined && hasSchedule) {
      throw new BadRequestException('The due dates of a bill paid in instalments come from its schedule');
    }
    const bill = await this.prisma.bill.update({
      where: { id },
      data: {
        ...(dto.vendorName !== undefined && { vendorName: dto.vendorName }),
        ...(dto.category !== undefined && { category: dto.category }),
        ...(dto.amount !== undefined && { amount: dto.amount }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.dueDate !== undefined && { dueDate: new Date(dto.dueDate) }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
        ...(dto.vatAmount !== undefined && { vatAmount: dto.vatAmount }),
        ...(dto.vatEligible !== undefined && { vatEligible: dto.vatEligible }),
        ...(dto.supplierInvoiceNumber !== undefined && { supplierInvoiceNumber: dto.supplierInvoiceNumber }),
      },
      include: BILL_INCLUDE,
    });
    if (dto.amount !== undefined && !hasSchedule) {
      const status = this.statusFor(Number(bill.amount), paid);
      if (status !== bill.status) {
        await this.prisma.bill.update({ where: { id }, data: { status } });
        bill.status = status;
      }
    }
    return this.serialize(bill, paid);
  }

  /**
   * Record a payment to the supplier: the whole balance, or part of it when
   * `amount` is given (instalments). Each payment creates an expense linked
   * to the bill; the ledger treats it as paying down the debt, not as a
   * second cost.
   */
  async markAsPaid(id: string, dto: PayBillDto, auditCtx: AuditContext) {
    const bill = await this.getOrThrow(id);
    if (bill.status === BillStatus.PAID) {
      throw new BadRequestException('Bill is already paid');
    }
    const paidBefore = (await this.paidByBill([id])).get(id) ?? 0;
    const before = this.serialize(bill, paidBefore);
    const balance = r2(Number(bill.amount) - paidBefore);
    const amount = r2(dto.amount ?? balance);
    if (amount <= 0) throw new BadRequestException('Nothing left to pay on this bill');
    if (amount > balance + 0.005) {
      throw new BadRequestException(
        `The payment (${amount.toLocaleString()}) is more than what is left to pay (${balance.toLocaleString()})`,
      );
    }

    const paidAt = new Date(dto.paidAt);
    const paidAfter = r2(paidBefore + amount);
    const status = this.statusFor(Number(bill.amount), paidAfter);
    const nextDue = allocateInstalments(bill.schedule, paidAfter, paidAt).find((i) => i.remaining > 0);
    const isAsset = Boolean(bill.asset && !bill.asset.deletedAt);
    // Instalments counted as a running cost when paid: the payment is an
    // ordinary expense in the bill's category, carrying its share of the VAT.
    const costWhenPaid = bill.schedule.length > 0 && !isAsset;
    const billVat = Number(bill.vatAmount ?? 0);
    const vatShare = costWhenPaid && billVat > 0 ? r2((billVat * amount) / Number(bill.amount)) : 0;
    const expenseCategory =
      costWhenPaid && (Object.values(ExpenseCategory) as string[]).includes(bill.category)
        ? (bill.category as ExpenseCategory)
        : ExpenseCategory.SUPPLIER;
    const payNo = bill.schedule.length
      ? ` (instalment payment, ${paidAfter.toLocaleString()} of ${Number(bill.amount).toLocaleString()} paid)`
      : status === BillStatus.PARTIALLY_PAID
        ? ` (part payment, ${paidAfter.toLocaleString()} of ${Number(bill.amount).toLocaleString()} paid)`
        : '';

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.expense.create({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: {
          vendorName: bill.vendorName,
          category: expenseCategory,
          ...(vatShare > 0 && {
            inputVatAmount: vatShare,
            inputVatEligible: bill.vatEligible,
            supplierInvoiceNumber: bill.supplierInvoiceNumber,
          }),
          // Paying for equipment bought on credit is shown with the asset
          // purchases, not with running costs.
          classification: isAsset
            ? ExpenseClassification.ASSET_PURCHASE
            : ExpenseClassification.OPERATING_EXPENSE,
          amount,
          currency: bill.currency,
          date: paidAt,
          notes: dto.notes ?? `Bill payment: ${bill.category}${payNo}`,
          createdBy: auditCtx.userId,
          paymentMethod: dto.method ?? null,
          paymentReference: dto.reference ?? null,
          // Links the payment to the bill: the ledger treats it as settling
          // accounts payable, not as a second expense.
          billId: bill.id,
          accountId: dto.accountId ?? null,
        } as any,
      });
      return tx.bill.update({
        where: { id },
        data: {
          status,
          paidAt: status === BillStatus.PAID ? paidAt : null,
          ...(nextDue && { dueDate: nextDue.dueDate }),
          notes: dto.reference
            ? `${bill.notes ?? ''}\nPaid ${amount.toLocaleString()} via ${dto.method}: ${dto.reference}`.trim()
            : bill.notes,
        },
        include: BILL_INCLUDE,
      });
    });

    const serialized = this.serialize(updated, paidAfter);
    this.auditService.log({
      ...auditCtx,
      action: status === BillStatus.PAID ? 'bill.paid' : 'bill.part_paid',
      entityType: 'Bill',
      entityId: id,
      previousValue: before,
      newValue: { ...serialized, paymentAmount: amount },
    });

    return serialized;
  }

  async softDelete(id: string): Promise<{ message: string }> {
    const bill = await this.getOrThrow(id);
    if (bill.status === BillStatus.PAID) {
      throw new BadRequestException('Paid bills cannot be deleted');
    }
    const paid = (await this.paidByBill([id])).get(id) ?? 0;
    if (paid > 0) {
      throw new BadRequestException(
        'Payments were already made on this bill: delete those payments on the Expenses page first',
      );
    }
    await this.prisma.$transaction([
      this.prisma.bill.update({ where: { id }, data: { deletedAt: new Date() } }),
      this.prisma.fixedAsset.updateMany({
        where: { billId: id, deletedAt: null },
        data: { deletedAt: new Date() },
      }),
    ]);
    return { message: 'Bill deleted' };
  }

  private statusFor(amount: number, paid: number): BillStatus {
    if (paid >= amount - 0.005) return BillStatus.PAID;
    return paid > 0 ? BillStatus.PARTIALLY_PAID : BillStatus.UNPAID;
  }

  /** Sum of the live payment expenses linked to each bill. */
  private async paidByBill(ids: string[]): Promise<Map<string, number>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await this.prisma.expense.groupBy({
      by: ['billId'],
      where: { billId: { in: unique }, deletedAt: null },
      _sum: { amount: true },
    });
    return new Map(rows.map((r) => [r.billId as string, Number(r._sum.amount ?? 0)]));
  }

  private async getOrThrow(id: string): Promise<BillRow> {
    const bill = await this.prisma.bill.findFirst({
      where: { id, deletedAt: null },
      include: BILL_INCLUDE,
    });
    if (!bill) {
      throw new NotFoundException('Bill not found');
    }
    return bill;
  }

  private serialize(bill: BillRow, linkedPaid: number, now = new Date()) {
    const amount = Number(bill.amount);
    // Bills paid before payments were linked to them count as fully paid.
    const amountPaid = bill.status === BillStatus.PAID ? amount : Math.min(r2(linkedPaid), amount);
    const balance = r2(amount - amountPaid);
    const instalments = allocateInstalments(bill.schedule, amountPaid, now);
    const next = instalments.find((i) => i.remaining > 0);
    const dueDate = next ? next.dueDate : bill.dueDate;
    const daysUntilDue = Math.ceil((dueDate.getTime() - now.getTime()) / DAY_MS);
    const open = bill.status !== BillStatus.PAID;
    const asset = bill.asset && !bill.asset.deletedAt ? bill.asset : null;
    const { schedule: _schedule, asset: _asset, ...rest } = bill;
    void _schedule;
    void _asset;

    return {
      ...rest,
      amount,
      dueDate,
      vatAmount: Number(bill.vatAmount ?? 0),
      amountPaid,
      balance,
      isInstalmentPurchase: instalments.length > 0,
      /** Each instalment is a running cost on the day it is paid (nothing is owed in the books). */
      costWhenPaid: instalments.length > 0 && !asset,
      instalments,
      nextInstalment: next ?? null,
      asset: asset ? { id: asset.id, name: asset.name, category: asset.category } : null,
      daysUntilDue,
      isOverdue: open && dueDate < startOfDay(now),
      isDueSoon: open && daysUntilDue >= 0 && daysUntilDue <= 3,
    };
  }
}
