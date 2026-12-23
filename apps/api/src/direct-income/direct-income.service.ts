import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuditContext } from '../common/audit/audit.context';
import { CreateDirectIncomeDto } from './dto/create-direct-income.dto';
import { UpdateDirectIncomeDto } from './dto/update-direct-income.dto';
import { DirectIncomeFiltersDto } from './dto/direct-income-filters.dto';
import { INCOME_CATEGORY_LABELS } from '../accounting/income-category.util';

@Injectable()
export class DirectIncomeService {
  private readonly logger = new Logger(DirectIncomeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private async validateRefs(dto: Partial<CreateDirectIncomeDto>, amount?: number) {
    if (dto.accountId) {
      const acc = await this.prisma.companyAccount.findFirst({ where: { id: dto.accountId } });
      if (!acc) throw new BadRequestException('Company account not found');
    }
    if (dto.projectId) {
      const project = await this.prisma.project.findFirst({ where: { id: dto.projectId } });
      if (!project) throw new BadRequestException('Project not found');
    }
    if (dto.vatAmount !== undefined && amount !== undefined && dto.vatAmount >= amount) {
      throw new BadRequestException('VAT amount must be less than the gross amount');
    }
    if (dto.vatAmount && dto.incomeCategory && ['LOAN', 'CAPITAL'].includes(dto.incomeCategory)) {
      throw new BadRequestException('Loans and capital injections do not carry VAT');
    }
  }

  async create(dto: CreateDirectIncomeDto, userId: string, auditCtx: AuditContext) {
    await this.validateRefs(dto, dto.amount);
    if (dto.clientId) {
      const client = await this.prisma.client.findFirst({
        where: { id: dto.clientId, deletedAt: null },
      });
      if (!client) throw new BadRequestException('Client not found');
    }

    const record = await this.prisma.directIncome.create({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data: {
        clientId: dto.clientId ?? null,
        ventureId: dto.ventureId ?? null,
        description: dto.description,
        amount: dto.amount,
        currency: dto.currency ?? 'RWF',
        paymentMethod: dto.paymentMethod,
        reference: dto.reference ?? null,
        category: dto.category ?? null,
        date: dto.date ? new Date(dto.date) : new Date(),
        notes: dto.notes ?? null,
        incomeCategory: dto.incomeCategory ?? null,
        accountId: dto.accountId ?? null,
        projectId: dto.projectId ?? null,
        vatAmount: dto.vatAmount ?? 0,
        createdBy: userId,
      } as any,
      include: {
        client: { select: { id: true, companyName: true, contactName: true } },
      },
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const serialized = this.serialize(record as any);
    this.auditService.log({
      ...auditCtx,
      action: 'direct_income.created',
      entityType: 'DirectIncome',
      entityId: record.id,
      newValue: serialized,
    });

    return serialized;
  }

  async update(
    id: string,
    dto: UpdateDirectIncomeDto,
    userId: string,
    auditCtx: AuditContext,
  ) {
    const existing = await this.prisma.directIncome.findFirst({
      where: { id, deletedAt: null },
      include: {
        client: { select: { id: true, companyName: true, contactName: true } },
      },
    });
    if (!existing) throw new NotFoundException('Direct income record not found');
    if (existing.createdBy !== userId) {
      throw new BadRequestException('Only the creator can edit this record');
    }

    await this.validateRefs(
      { ...dto, incomeCategory: dto.incomeCategory ?? existing.incomeCategory ?? undefined },
      dto.amount ?? Number(existing.amount),
    );
    if (existing.isInternalTransfer) {
      throw new BadRequestException('Reserve transfer records are managed from the Reserve page');
    }
    if (dto.clientId) {
      const client = await this.prisma.client.findFirst({
        where: { id: dto.clientId, deletedAt: null },
      });
      if (!client) throw new BadRequestException('Client not found');
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const before = this.serialize(existing as any);

    const record = await this.prisma.directIncome.update({
      where: { id },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data: {
        ...(dto.clientId !== undefined && { clientId: dto.clientId }),
        ...(dto.ventureId !== undefined && { ventureId: dto.ventureId }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.amount !== undefined && { amount: dto.amount }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.paymentMethod !== undefined && { paymentMethod: dto.paymentMethod }),
        ...(dto.reference !== undefined && { reference: dto.reference }),
        ...(dto.category !== undefined && { category: dto.category }),
        ...(dto.date !== undefined && { date: new Date(dto.date) }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
        ...(dto.incomeCategory !== undefined && { incomeCategory: dto.incomeCategory }),
        ...(dto.accountId !== undefined && { accountId: dto.accountId || null }),
        ...(dto.projectId !== undefined && { projectId: dto.projectId || null }),
        ...(dto.vatAmount !== undefined && { vatAmount: dto.vatAmount }),
      } as any,
      include: {
        client: { select: { id: true, companyName: true, contactName: true } },
      },
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const serialized = this.serialize(record as any);
    this.auditService.log({
      ...auditCtx,
      action: 'direct_income.updated',
      entityType: 'DirectIncome',
      entityId: id,
      previousValue: before,
      newValue: serialized,
    });

    return serialized;
  }

  async findAll(filters: DirectIncomeFiltersDto) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 25;
    const skip = (page - 1) * limit;

    const where: Prisma.DirectIncomeWhereInput = { deletedAt: null };

    if (filters.clientId) where.clientId = filters.clientId;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (filters.ventureId) (where as any).ventureId = filters.ventureId;
    if (filters.paymentMethod) where.paymentMethod = filters.paymentMethod;
    if (filters.category) where.category = { contains: filters.category, mode: 'insensitive' };
    if (filters.incomeCategory) where.incomeCategory = filters.incomeCategory;

    if (filters.dateFrom || filters.dateTo) {
      where.date = {};
      if (filters.dateFrom) where.date.gte = new Date(filters.dateFrom);
      if (filters.dateTo) {
        const end = new Date(filters.dateTo);
        end.setHours(23, 59, 59, 999);
        where.date.lte = end;
      }
    }

    const [records, total] = await Promise.all([
      this.prisma.directIncome.findMany({
        where,
        include: {
          client: { select: { id: true, companyName: true, contactName: true } },
        },
        orderBy: { date: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.directIncome.count({ where }),
    ]);

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const monthAgg = await this.prisma.directIncome.aggregate({
      _sum: { amount: true },
      _count: true,
      where: { deletedAt: null, isInternalTransfer: false, date: { gte: monthStart } },
    });

    return {
      data: records.map((r) => this.serialize(r)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      summary: {
        totalThisMonth: Number(monthAgg._sum.amount ?? 0),
        countThisMonth: monthAgg._count,
      },
    };
  }

  async findOne(id: string) {
    const record = await this.prisma.directIncome.findFirst({
      where: { id, deletedAt: null },
      include: {
        client: { select: { id: true, companyName: true, contactName: true } },
      },
    });
    if (!record) throw new NotFoundException('Direct income record not found');
    return this.serialize(record);
  }

  async softDelete(id: string, userId: string): Promise<{ message: string }> {
    const record = await this.prisma.directIncome.findFirst({
      where: { id, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Direct income record not found');
    if (record.createdBy !== userId) {
      throw new BadRequestException('Only the creator can delete this record');
    }

    await this.prisma.directIncome.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return { message: 'Record deleted' };
  }

  async getMonthlySummary(year?: number) {
    const targetYear = year ?? new Date().getFullYear();
    const start = new Date(`${targetYear}-01-01T00:00:00.000Z`);
    const end = new Date(`${targetYear + 1}-01-01T00:00:00.000Z`);

    const records = await this.prisma.directIncome.findMany({
      where: {
        deletedAt: null,
        isInternalTransfer: false,
        date: { gte: start, lt: end },
      },
      select: { amount: true, date: true, category: true },
    });

    const monthly: Record<number, { total: number; count: number }> = {};
    for (let m = 1; m <= 12; m++) monthly[m] = { total: 0, count: 0 };

    for (const r of records) {
      const month = r.date.getMonth() + 1;
      monthly[month].total += Number(r.amount);
      monthly[month].count += 1;
    }

    return Object.entries(monthly).map(([month, data]) => ({
      month: Number(month),
      total: Number(data.total.toFixed(2)),
      count: data.count,
    }));
  }

  private serialize(
    record: Prisma.DirectIncomeGetPayload<{
      include: { client: { select: { id: true; companyName: true; contactName: true } } };
    }>,
  ) {
    return {
      id: record.id,
      clientId: record.clientId,
      clientName: record.client?.companyName ?? record.client?.contactName ?? null,
      ventureId: (record as unknown as Record<string, unknown>).ventureId as string | null ?? null,
      description: record.description,
      amount: Number(record.amount),
      currency: record.currency,
      paymentMethod: record.paymentMethod,
      reference: record.reference,
      category: record.category,
      incomeCategory: record.incomeCategory,
      incomeCategoryLabel: record.incomeCategory ? INCOME_CATEGORY_LABELS[record.incomeCategory] : null,
      accountId: record.accountId,
      projectId: record.projectId,
      vatAmount: Number(record.vatAmount ?? 0),
      isInternalTransfer: record.isInternalTransfer,
      date: record.date.toISOString(),
      notes: record.notes,
      createdBy: record.createdBy,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
