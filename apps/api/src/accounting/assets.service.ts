import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AssetCategory, AssetStatus, DepreciationMethod, FixedAsset, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { bookValueAt, depreciationSchedule } from './depreciation.util';
import { CreateFixedAssetDto, DisposeFixedAssetDto, UpdateFixedAssetDto } from './dto/fixed-asset.dto';

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  EQUIPMENT_MACHINERY: 'Equipment & machinery',
  FURNITURE_OFFICE: 'Furniture & office equipment',
  COMPUTERS_IT: 'Computers & IT',
  VEHICLES: 'Vehicles',
  OTHER: 'Other assets',
};

interface Actor {
  userId: string;
  userEmail: string;
}

/** Fixed-asset register with depreciation tracking (book value over time). */
@Injectable()
export class AssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private serialize(a: FixedAsset & { expense?: { vendorName: string; date: Date } | null }) {
    const base = {
      purchaseValue: Number(a.purchaseValue),
      salvageValue: Number(a.salvageValue),
      purchaseDate: a.purchaseDate,
      usefulLifeMonths: a.usefulLifeMonths,
      depreciationMethod: a.depreciationMethod,
      disposedAt: a.disposedAt,
    };
    const { accumulated, bookValue } = bookValueAt(base, a.disposedAt ?? new Date());
    const monthlyCharge =
      a.depreciationMethod === DepreciationMethod.STRAIGHT_LINE
        ? Number(((base.purchaseValue - base.salvageValue) / Math.max(1, a.usefulLifeMonths)).toFixed(2))
        : null;
    return {
      id: a.id,
      name: a.name,
      category: a.category,
      categoryLabel: ASSET_CATEGORY_LABELS[a.category],
      purchaseValue: base.purchaseValue,
      purchaseDate: a.purchaseDate.toISOString(),
      usefulLifeMonths: a.usefulLifeMonths,
      depreciationMethod: a.depreciationMethod,
      salvageValue: base.salvageValue,
      description: a.description,
      expenseId: a.expenseId,
      fundingAccountId: a.fundingAccountId,
      source: a.expenseId ? 'EXPENSE' : a.fundingAccountId ? 'DIRECT_PURCHASE' : 'EXISTING_ASSET',
      status: a.status,
      disposedAt: a.disposedAt?.toISOString() ?? null,
      disposalValue: a.disposalValue === null ? null : Number(a.disposalValue),
      accumulatedDepreciation: accumulated,
      bookValue,
      monthlyCharge,
      createdAt: a.createdAt.toISOString(),
    };
  }

  async list(filters: { category?: AssetCategory; status?: AssetStatus }) {
    const assets = await this.prisma.fixedAsset.findMany({
      where: {
        deletedAt: null,
        ...(filters.category ? { category: filters.category } : {}),
        ...(filters.status ? { status: filters.status } : {}),
      },
      orderBy: { purchaseDate: 'desc' },
    });
    const rows = assets.map((a) => this.serialize(a));
    const active = rows.filter((r) => r.status === AssetStatus.ACTIVE);
    return {
      data: rows,
      totals: {
        count: rows.length,
        cost: Number(active.reduce((s, r) => s + r.purchaseValue, 0).toFixed(2)),
        accumulatedDepreciation: Number(active.reduce((s, r) => s + r.accumulatedDepreciation, 0).toFixed(2)),
        bookValue: Number(active.reduce((s, r) => s + r.bookValue, 0).toFixed(2)),
        byCategory: Object.values(AssetCategory).map((c) => {
          const inCat = active.filter((r) => r.category === c);
          return {
            category: c,
            label: ASSET_CATEGORY_LABELS[c],
            count: inCat.length,
            cost: Number(inCat.reduce((s, r) => s + r.purchaseValue, 0).toFixed(2)),
            bookValue: Number(inCat.reduce((s, r) => s + r.bookValue, 0).toFixed(2)),
          };
        }),
      },
    };
  }

  async get(id: string) {
    const a = await this.prisma.fixedAsset.findFirst({ where: { id, deletedAt: null } });
    if (!a) throw new NotFoundException('Asset not found');
    const schedule = depreciationSchedule(
      {
        purchaseValue: Number(a.purchaseValue),
        salvageValue: Number(a.salvageValue),
        purchaseDate: a.purchaseDate,
        usefulLifeMonths: a.usefulLifeMonths,
        depreciationMethod: a.depreciationMethod,
        disposedAt: a.disposedAt,
      },
      // Full projected schedule over the asset's life for planning.
      new Date(Date.UTC(a.purchaseDate.getUTCFullYear(), a.purchaseDate.getUTCMonth() + a.usefulLifeMonths, 1)),
    ).map((p) => ({ ...p, periodEnd: p.periodEnd.toISOString(), posted: p.periodEnd <= new Date() }));
    return { ...this.serialize(a), schedule };
  }

  /** Build asset data from a DTO (shared with expense → asset creation). */
  static toCreateData(dto: CreateFixedAssetDto, userId: string, expenseId?: string): Prisma.FixedAssetUncheckedCreateInput {
    if (dto.salvageValue !== undefined && dto.salvageValue > dto.purchaseValue) {
      throw new BadRequestException('Salvage value cannot exceed purchase value');
    }
    return {
      name: dto.name,
      category: dto.category,
      purchaseValue: dto.purchaseValue,
      purchaseDate: new Date(dto.purchaseDate),
      usefulLifeMonths: dto.usefulLifeMonths,
      depreciationMethod: dto.depreciationMethod ?? DepreciationMethod.STRAIGHT_LINE,
      salvageValue: dto.salvageValue ?? 0,
      description: dto.description ?? null,
      expenseId: expenseId ?? null,
      fundingAccountId: expenseId ? null : (dto.fundingAccountId ?? null),
      createdBy: userId,
    };
  }

  async create(dto: CreateFixedAssetDto, actor: Actor) {
    const a = await this.prisma.fixedAsset.create({ data: AssetsService.toCreateData(dto, actor.userId) });
    this.audit.log({ ...actor, action: 'asset.created', entityType: 'FixedAsset', entityId: a.id, newValue: this.serialize(a) });
    return this.serialize(a);
  }

  async update(id: string, dto: UpdateFixedAssetDto, actor: Actor) {
    const existing = await this.prisma.fixedAsset.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Asset not found');
    const a = await this.prisma.fixedAsset.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.category !== undefined && { category: dto.category }),
        ...(dto.purchaseValue !== undefined && !existing.expenseId && { purchaseValue: dto.purchaseValue }),
        ...(dto.purchaseDate !== undefined && { purchaseDate: new Date(dto.purchaseDate) }),
        ...(dto.usefulLifeMonths !== undefined && { usefulLifeMonths: dto.usefulLifeMonths }),
        ...(dto.depreciationMethod !== undefined && { depreciationMethod: dto.depreciationMethod }),
        ...(dto.salvageValue !== undefined && { salvageValue: dto.salvageValue }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.fundingAccountId !== undefined && !existing.expenseId && { fundingAccountId: dto.fundingAccountId || null }),
      },
    });
    this.audit.log({
      ...actor,
      action: 'asset.updated',
      entityType: 'FixedAsset',
      entityId: id,
      previousValue: this.serialize(existing),
      newValue: this.serialize(a),
    });
    return this.serialize(a);
  }

  async dispose(id: string, dto: DisposeFixedAssetDto, actor: Actor) {
    const existing = await this.prisma.fixedAsset.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Asset not found');
    if (existing.status === AssetStatus.DISPOSED) throw new BadRequestException('Asset already disposed');
    const disposedAt = new Date(dto.disposedAt);
    if (disposedAt < existing.purchaseDate) throw new BadRequestException('Disposal date is before purchase date');
    const a = await this.prisma.fixedAsset.update({
      where: { id },
      data: {
        status: AssetStatus.DISPOSED,
        disposedAt,
        disposalValue: dto.disposalValue ?? 0,
        disposalAccountId: dto.disposalAccountId ?? null,
      },
    });
    this.audit.log({ ...actor, action: 'asset.disposed', entityType: 'FixedAsset', entityId: id, newValue: this.serialize(a) });
    return this.serialize(a);
  }

  async remove(id: string, actor: Actor) {
    const existing = await this.prisma.fixedAsset.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Asset not found');
    if (existing.expenseId) {
      throw new BadRequestException('This asset was bought through an expense — delete or reclassify the expense instead');
    }
    await this.prisma.fixedAsset.update({ where: { id }, data: { deletedAt: new Date() } });
    this.audit.log({ ...actor, action: 'asset.deleted', entityType: 'FixedAsset', entityId: id, previousValue: this.serialize(existing) });
    return { message: 'Asset deleted' };
  }
}
