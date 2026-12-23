import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateManualJournalDto } from './dto/accounting.dto';
import { LedgerSyncService } from './ledger-sync.service';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Balanced journals entered by hand: opening balances (cash on hand, loans
 * that pre-date the system, …) and accountant corrections.
 */
@Injectable()
export class ManualJournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sync: LedgerSyncService,
  ) {}

  async accounts() {
    await this.sync.ensureAccounts();
    const accounts = await this.prisma.ledgerAccount.findMany({
      where: { isActive: true },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true, type: true, subtype: true, isSystem: true },
    });
    return accounts;
  }

  async list() {
    const rows = await this.prisma.manualJournal.findMany({
      where: { deletedAt: null },
      orderBy: { date: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      date: r.date.toISOString(),
      description: r.description,
      reference: r.reference,
      lines: r.lines,
      createdBy: r.createdBy,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async create(dto: CreateManualJournalDto, actor: { userId: string; userEmail: string }) {
    const lines = dto.lines.map((l) => ({
      accountCode: l.accountCode,
      debit: r2(l.debit),
      credit: r2(l.credit),
      memo: l.memo ?? null,
    }));
    if (lines.some((l) => (l.debit > 0 && l.credit > 0) || (l.debit === 0 && l.credit === 0))) {
      throw new BadRequestException('Each line must have either a debit or a credit amount');
    }
    const debits = r2(lines.reduce((s, l) => s + l.debit, 0));
    const credits = r2(lines.reduce((s, l) => s + l.credit, 0));
    if (debits !== credits) {
      throw new BadRequestException(`Journal is not balanced: debits ${debits} ≠ credits ${credits}`);
    }
    const codes = [...new Set(lines.map((l) => l.accountCode))];
    await this.sync.ensureAccounts();
    const found = await this.prisma.ledgerAccount.count({ where: { code: { in: codes } } });
    if (found !== codes.length) throw new BadRequestException('Unknown ledger account in journal lines');

    const row = await this.prisma.manualJournal.create({
      data: {
        date: new Date(dto.date),
        description: dto.description,
        reference: dto.reference ?? null,
        lines: lines as unknown as Prisma.InputJsonValue,
        createdBy: actor.userId,
      },
    });
    this.audit.log({ ...actor, action: 'journal.manual_created', entityType: 'ManualJournal', entityId: row.id, newValue: { ...dto } });
    await this.sync.ensureSynced(true);
    return row;
  }

  async remove(id: string, actor: { userId: string; userEmail: string }) {
    const row = await this.prisma.manualJournal.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw new NotFoundException('Journal not found');
    await this.prisma.manualJournal.update({ where: { id }, data: { deletedAt: new Date() } });
    this.audit.log({ ...actor, action: 'journal.manual_reversed', entityType: 'ManualJournal', entityId: id });
    await this.sync.ensureSynced(true);
    return { message: 'Journal reversed' };
  }
}
