import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ReserveCategory, ReserveType } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { LedgerQueryService } from '../../accounting/ledger-query.service';
import { ALL_CASH_SUBTYPES, SUBTYPE } from '../../accounting/chart-of-accounts';
import { DepositDto } from './dto/deposit.dto';
import { WithdrawDto } from './dto/withdraw.dto';
import { CreateReserveAccountDto, UpdateReserveAccountDto } from './dto/reserve-account.dto';

export const RESERVE_CATEGORY_LABELS: Record<ReserveCategory, string> = {
  EMERGENCY: 'Emergency Reserve',
  EQUIPMENT: 'Equipment Reserve',
  TAX: 'Tax Reserve',
  GENERAL_SAVINGS: 'General Savings',
  OTHER: 'Other Reserve',
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Reserve accounts are money set aside inside the business. Moving money in
 * or out of a reserve is an INTERNAL TRANSFER: it never creates an expense or
 * income record. The central ledger posts each ReserveTransaction as
 * Dr Reserve / Cr operating cash (deposit) or the reverse (withdrawal).
 */
@Injectable()
export class ReserveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly ledger: LedgerQueryService,
  ) {}

  // ─── Accounts ────────────────────────────────────────────────

  /** All reserve accounts with deposited / withdrawn totals. */
  async listAccounts(includeInactive = false) {
    const accounts = await this.prisma.reserveAccount.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    const totals = await this.prisma.reserveTransaction.groupBy({
      by: ['reserveAccountId', 'type'],
      where: { reserveAccountId: { in: accounts.map((a) => a.id) } },
      _sum: { amount: true },
      _count: { id: true },
      _max: { transactionDate: true },
    });
    return accounts.map((a) => {
      const t = totals.filter((x) => x.reserveAccountId === a.id);
      const dep = t.find((x) => x.type === ReserveType.DEPOSIT);
      const wd = t.find((x) => x.type === ReserveType.WITHDRAWAL);
      const last = [dep?._max.transactionDate, wd?._max.transactionDate]
        .filter(Boolean)
        .sort((x, y) => (y as Date).getTime() - (x as Date).getTime())[0];
      return {
        ...a,
        balance: Number(a.balance),
        categoryLabel: RESERVE_CATEGORY_LABELS[a.category],
        totalDeposited: Number(dep?._sum.amount ?? 0),
        totalWithdrawn: Number(wd?._sum.amount ?? 0),
        transactionCount: (dep?._count.id ?? 0) + (wd?._count.id ?? 0),
        lastTransactionAt: last ?? null,
      };
    });
  }

  async getAccountById(id: string) {
    const account = await this.prisma.reserveAccount.findFirst({
      where: { id },
      include: {
        transactions: { orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }] },
      },
    });
    if (!account) throw new NotFoundException('Reserve account not found');
    const deposited = account.transactions
      .filter((t) => t.type === ReserveType.DEPOSIT)
      .reduce((s, t) => s + Number(t.amount), 0);
    const withdrawn = account.transactions
      .filter((t) => t.type === ReserveType.WITHDRAWAL)
      .reduce((s, t) => s + Number(t.amount), 0);
    return {
      ...account,
      balance: Number(account.balance),
      categoryLabel: RESERVE_CATEGORY_LABELS[account.category],
      totalDeposited: r2(deposited),
      totalWithdrawn: r2(withdrawn),
      transactions: account.transactions.map((t) => ({
        ...t,
        amount: Number(t.amount),
        balanceAfter: Number(t.balanceAfter),
      })),
    };
  }

  /**
   * Legacy single-account endpoint (GET /finance/reserve). Returns the first
   * reserve account plus every account, so older clients keep working.
   */
  async getAccount() {
    const accounts = await this.listAccounts();
    if (accounts.length === 0) throw new NotFoundException('Reserve account not found');
    const first = await this.prisma.reserveAccount.findFirst({
      where: { id: accounts[0].id },
      include: { transactions: { orderBy: { transactionDate: 'desc' }, take: 50 } },
    });
    return { ...first, accounts };
  }

  async createAccount(dto: CreateReserveAccountDto, userId: string, userEmail: string) {
    const account = await this.prisma.reserveAccount.create({
      data: {
        name: dto.name.trim(),
        category: dto.category,
        description: dto.description ?? null,
        currency: dto.currency ?? 'RWF',
        notes: dto.notes ?? null,
        createdBy: userId,
      },
    });
    this.auditService.log({
      userId,
      userEmail,
      action: 'reserve.account.create',
      entityType: 'ReserveAccount',
      entityId: account.id,
      newValue: { name: account.name, category: account.category },
    });
    return account;
  }

  async updateAccount(id: string, dto: UpdateReserveAccountDto, userId: string, userEmail: string) {
    const existing = await this.prisma.reserveAccount.findFirst({ where: { id } });
    if (!existing) throw new NotFoundException('Reserve account not found');
    if (dto.isActive === false && Number(existing.balance) !== 0) {
      throw new BadRequestException(
        'Withdraw the remaining balance before deactivating this reserve account',
      );
    }
    if (dto.currency && dto.currency !== existing.currency) {
      const txCount = await this.prisma.reserveTransaction.count({ where: { reserveAccountId: id } });
      if (txCount > 0) throw new BadRequestException('Currency cannot change once transactions exist');
    }
    const updated = await this.prisma.reserveAccount.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.category !== undefined && { category: dto.category }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      },
    });
    this.auditService.log({
      userId,
      userEmail,
      action: 'reserve.account.update',
      entityType: 'ReserveAccount',
      entityId: id,
      previousValue: { name: existing.name, category: existing.category, isActive: existing.isActive },
      newValue: { name: updated.name, category: updated.category, isActive: updated.isActive },
    });
    return updated;
  }

  // ─── Transfers ───────────────────────────────────────────────

  private async resolveAccount(tx: Prisma.TransactionClient, id?: string) {
    const account = id
      ? await tx.reserveAccount.findFirst({ where: { id } })
      : await tx.reserveAccount.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
    if (!account) throw new NotFoundException('Reserve account not found');
    if (!account.isActive) throw new BadRequestException('This reserve account is inactive');
    return account;
  }

  private async assertCompanyAccount(tx: Prisma.TransactionClient, id?: string) {
    if (!id) return;
    const acc = await tx.companyAccount.findFirst({ where: { id } });
    if (!acc) throw new BadRequestException('Company account not found');
  }

  private parseDate(value?: string): Date {
    if (!value) return new Date();
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) throw new BadRequestException('Invalid transaction date');
    if (d.getTime() > Date.now() + 24 * 3600 * 1000) {
      throw new BadRequestException('Transaction date cannot be in the future');
    }
    return d;
  }

  async deposit(dto: DepositDto, userId: string, userEmail: string) {
    if (Number(dto.amount) <= 0) {
      throw new BadRequestException('Deposit amount must be greater than zero');
    }
    const transactionDate = this.parseDate(dto.transactionDate);

    return this.prisma.$transaction(async (tx) => {
      const account = await this.resolveAccount(tx, dto.reserveAccountId);
      await this.assertCompanyAccount(tx, dto.companyAccountId);

      const updated = await tx.reserveAccount.update({
        where: { id: account.id },
        data: { balance: { increment: dto.amount } },
      });
      const newBalance = Number(updated.balance);

      const transaction = await tx.reserveTransaction.create({
        data: {
          reserveAccountId: account.id,
          type: ReserveType.DEPOSIT,
          amount: dto.amount,
          balanceAfter: newBalance,
          description: dto.description,
          reference: dto.reference,
          companyAccountId: dto.companyAccountId ?? null,
          transactionDate,
          createdBy: userId,
        },
      });

      this.auditService.log({
        userId,
        userEmail,
        action: 'reserve.deposit',
        entityType: 'ReserveAccount',
        entityId: account.id,
        newValue: {
          amount: dto.amount,
          balanceAfter: newBalance,
          description: dto.description,
          companyAccountId: dto.companyAccountId ?? null,
        },
      });

      return transaction;
    });
  }

  async withdraw(dto: WithdrawDto, userId: string, userEmail: string) {
    if (Number(dto.amount) <= 0) {
      throw new BadRequestException('Withdrawal amount must be greater than zero');
    }
    const transactionDate = this.parseDate(dto.transactionDate);

    const result = await this.prisma.$transaction(async (tx) => {
      const account = await this.resolveAccount(tx, dto.reserveAccountId);
      await this.assertCompanyAccount(tx, dto.companyAccountId);

      // Conditional decrement guards against concurrent over-withdrawal.
      const { count } = await tx.reserveAccount.updateMany({
        where: { id: account.id, balance: { gte: dto.amount } },
        data: { balance: { decrement: dto.amount } },
      });
      if (count === 0) {
        throw new BadRequestException(
          `Insufficient reserve balance. ` +
            `Available: ${account.currency} ${Number(account.balance).toLocaleString()}. ` +
            `Requested: ${account.currency} ${Number(dto.amount).toLocaleString()}.`,
        );
      }
      const after = await tx.reserveAccount.findFirstOrThrow({ where: { id: account.id } });
      const newBalance = Number(after.balance);

      const transaction = await tx.reserveTransaction.create({
        data: {
          reserveAccountId: account.id,
          type: ReserveType.WITHDRAWAL,
          amount: dto.amount,
          balanceAfter: newBalance,
          description: dto.description,
          reference: dto.reference,
          companyAccountId: dto.companyAccountId ?? null,
          transactionDate,
          createdBy: userId,
        },
      });

      this.auditService.log({
        userId,
        userEmail,
        action: 'reserve.withdrawal',
        entityType: 'ReserveAccount',
        entityId: account.id,
        newValue: {
          amount: dto.amount,
          balanceAfter: newBalance,
          description: dto.description,
          companyAccountId: dto.companyAccountId ?? null,
        },
      });

      return { transaction, account: after };
    });

    const bal = Number(result.account.balance);
    if (bal < 100000) {
      this.notificationsService.createForRoleAsync('CEO', {
        type: 'SYSTEM',
        title: 'Reserve balance low',
        body:
          `${result.account.name} balance is now ${result.account.currency} ${bal.toLocaleString()}. ` +
          `Consider topping up.`,
        link: '/finance/reserve',
      });
    }
    return result.transaction;
  }

  async getTransactions(filters?: {
    type?: ReserveType;
    from?: string;
    to?: string;
    reserveAccountId?: string;
  }) {
    const rows = await this.prisma.reserveTransaction.findMany({
      where: {
        ...(filters?.reserveAccountId && { reserveAccountId: filters.reserveAccountId }),
        ...(filters?.type && { type: filters.type }),
        ...((filters?.from || filters?.to) && {
          transactionDate: {
            ...(filters?.from && { gte: new Date(filters.from) }),
            ...(filters?.to && { lte: new Date(filters.to) }),
          },
        }),
      },
      include: { reserveAccount: { select: { id: true, name: true, category: true } } },
      orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((t) => ({ ...t, amount: Number(t.amount), balanceAfter: Number(t.balanceAfter) }));
  }

  /**
   * Reserve summary: totals across all reserve accounts plus the cash
   * position from the central ledger (Total Cash & Bank, Total Reserved,
   * Available Operating Cash = total − reserved).
   */
  async getMonthlySummary() {
    const accounts = await this.prisma.reserveAccount.findMany({
      where: { isActive: true },
      select: { id: true, balance: true, currency: true },
    });
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [deposits, withdrawals] = await Promise.all([
      this.prisma.reserveTransaction.aggregate({
        where: { type: ReserveType.DEPOSIT, transactionDate: { gte: monthStart } },
        _sum: { amount: true },
      }),
      this.prisma.reserveTransaction.aggregate({
        where: { type: ReserveType.WITHDRAWAL, transactionDate: { gte: monthStart } },
        _sum: { amount: true },
      }),
    ]);

    const totalReserved = r2(accounts.reduce((s, a) => s + Number(a.balance), 0));

    let totalCashAndBank: number | null = null;
    try {
      await this.ledger.ensureSynced();
      const balances = await this.ledger.accountBalances(now);
      totalCashAndBank = this.ledger.sumBy(balances, (a) => ALL_CASH_SUBTYPES.includes(a.subtype));
      const ledgerReserved = this.ledger.sumBy(balances, (a) => a.subtype === SUBTYPE.RESERVE);
      // Ledger value is authoritative for the dashboard figure.
      return {
        balance: ledgerReserved,
        totalReserved: ledgerReserved,
        totalCashAndBank,
        availableOperatingCash: r2(totalCashAndBank - ledgerReserved),
        accountCount: accounts.length,
        currency: accounts[0]?.currency ?? 'RWF',
        depositsThisMonth: Number(deposits._sum.amount ?? 0),
        withdrawalsThisMonth: Number(withdrawals._sum.amount ?? 0),
      };
    } catch {
      return {
        balance: totalReserved,
        totalReserved,
        totalCashAndBank,
        availableOperatingCash: null,
        accountCount: accounts.length,
        currency: accounts[0]?.currency ?? 'RWF',
        depositsThisMonth: Number(deposits._sum.amount ?? 0),
        withdrawalsThisMonth: Number(withdrawals._sum.amount ?? 0),
      };
    }
  }
}
