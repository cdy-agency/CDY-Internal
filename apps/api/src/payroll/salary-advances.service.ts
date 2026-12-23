import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AdvanceRecoveryMethod,
  PayrollLineItemPaymentStatus,
  Prisma,
  SalaryAdvance,
  SalaryAdvanceStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateSalaryAdvanceDto,
  PaySalaryAdvanceDto,
  RecordAdvanceRepaymentDto,
  SalaryAdvanceFiltersDto,
  UpdateSalaryAdvanceDto,
} from './dto/salary-advance.dto';

type Tx = Prisma.TransactionClient;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Advances that have been paid out and may still have a balance to recover. */
export const RECOVERABLE_STATUSES: SalaryAdvanceStatus[] = [
  SalaryAdvanceStatus.PAID,
  SalaryAdvanceStatus.PARTIALLY_RECOVERED,
];

/**
 * Salary advances.
 *
 * Accounting (posted by the central ledger, never as expenses):
 *  - advance paid      → Dr Staff advances receivable / Cr cash
 *  - payroll recovery  → part of the payroll run posting: the gross salary is
 *                        expensed once and the recovered part credits the
 *                        receivable instead of salaries payable
 *  - cash repayment    → Dr cash / Cr Staff advances receivable
 * so an advance is never expensed twice.
 */
@Injectable()
export class SalaryAdvancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  // ─── Queries ─────────────────────────────────────────────────

  async list(filters: SalaryAdvanceFiltersDto) {
    const rows = await this.prisma.salaryAdvance.findMany({
      where: {
        ...(filters.employeeId && { employeeId: filters.employeeId }),
        ...(filters.status && { status: filters.status }),
        ...(filters.outstanding === 'true' && { status: { in: RECOVERABLE_STATUSES } }),
      },
      include: { recoveries: { where: { deletedAt: null }, orderBy: { recoveredAt: 'asc' } } },
      orderBy: [{ requestDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((r) => this.serialize(r));
  }

  async get(id: string) {
    const row = await this.prisma.salaryAdvance.findFirst({
      where: { id },
      include: { recoveries: { where: { deletedAt: null }, orderBy: { recoveredAt: 'asc' } } },
    });
    if (!row) throw new NotFoundException('Salary advance not found');
    return this.serialize(row);
  }

  /** One row per employee: advances taken, recovered and outstanding. */
  async summaryByEmployee() {
    const rows = await this.prisma.salaryAdvance.findMany({
      where: {
        status: {
          in: [
            SalaryAdvanceStatus.PAID,
            SalaryAdvanceStatus.PARTIALLY_RECOVERED,
            SalaryAdvanceStatus.RECOVERED,
          ],
        },
      },
      select: { employeeId: true, employeeName: true, amount: true, recoveredAmount: true, status: true },
    });
    const byEmp = new Map<
      string,
      { employeeId: string; employeeName: string; count: number; totalAdvanced: number; totalRecovered: number; outstanding: number; openAdvances: number }
    >();
    for (const r of rows) {
      const e = byEmp.get(r.employeeId) ?? {
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        count: 0,
        totalAdvanced: 0,
        totalRecovered: 0,
        outstanding: 0,
        openAdvances: 0,
      };
      e.count += 1;
      e.totalAdvanced = r2(e.totalAdvanced + Number(r.amount));
      e.totalRecovered = r2(e.totalRecovered + Number(r.recoveredAmount));
      e.outstanding = r2(e.totalAdvanced - e.totalRecovered);
      if (RECOVERABLE_STATUSES.includes(r.status)) e.openAdvances += 1;
      byEmp.set(r.employeeId, e);
    }
    return [...byEmp.values()].sort((a, b) => b.outstanding - a.outstanding);
  }

  /**
   * Payroll dashboard for a month (YYYY-MM): total payroll, advances paid,
   * outstanding advances, deductions, net payable and payment status.
   */
  async payrollDashboard(month: string) {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException('month must be YYYY-MM');
    const [y, m] = month.split('-').map(Number);
    const from = new Date(Date.UTC(y, m - 1, 1));
    const to = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));

    const [runs, advancesPaid, outstanding, pendingApproval] = await Promise.all([
      this.prisma.payrollRun.findMany({
        where: { month },
        select: {
          id: true,
          status: true,
          lineItems: {
            select: {
              grossPay: true,
              taxDeduction: true,
              otherDeductions: true,
              advanceRecovery: true,
              netPay: true,
              paymentStatus: true,
            },
          },
        },
      }),
      this.prisma.salaryAdvance.aggregate({
        where: {
          status: { in: [...RECOVERABLE_STATUSES, SalaryAdvanceStatus.RECOVERED] },
          paymentDate: { gte: from, lte: to },
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.prisma.salaryAdvance.findMany({
        where: { status: { in: RECOVERABLE_STATUSES } },
        select: { amount: true, recoveredAmount: true, employeeId: true },
      }),
      this.prisma.salaryAdvance.count({ where: { status: SalaryAdvanceStatus.PENDING } }),
    ]);

    // Figures count processed / locked runs only (same as the finance
    // overview); draft runs are listed but not yet payable.
    const items = runs.filter((r) => r.status !== 'DRAFT').flatMap((r) => r.lineItems);
    const sum = (f: (i: (typeof items)[number]) => number) => r2(items.reduce((s, i) => s + f(i), 0));
    const paidItems = items.filter((i) => i.paymentStatus === PayrollLineItemPaymentStatus.PAID);
    const totalNet = sum((i) => Number(i.netPay));
    const paidNet = r2(paidItems.reduce((s, i) => s + Number(i.netPay), 0));
    const outstandingTotal = r2(outstanding.reduce((s, a) => s + Number(a.amount) - Number(a.recoveredAmount), 0));

    return {
      month,
      runs: runs.map((r) => ({ id: r.id, status: r.status, employees: r.lineItems.length })),
      draftRuns: runs.filter((r) => r.status === 'DRAFT').length,
      totalMonthlyPayroll: sum((i) => Number(i.grossPay)),
      totalTax: sum((i) => Number(i.taxDeduction)),
      totalOtherDeductions: sum((i) => Number(i.otherDeductions)),
      totalAdvanceRecoveries: sum((i) => Number(i.advanceRecovery)),
      totalDeductions: sum((i) => Number(i.taxDeduction) + Number(i.otherDeductions) + Number(i.advanceRecovery)),
      netPayable: totalNet,
      advancesPaidThisMonth: Number(advancesPaid._sum.amount ?? 0),
      advancesPaidCount: advancesPaid._count.id,
      outstandingAdvances: outstandingTotal,
      employeesWithOutstandingAdvances: new Set(outstanding.map((a) => a.employeeId)).size,
      advancesPendingApproval: pendingApproval,
      paymentStatus: {
        employees: items.length,
        paid: paidItems.length,
        pending: items.length - paidItems.length,
        amountPaid: paidNet,
        amountUnpaid: r2(totalNet - paidNet),
        status:
          items.length === 0
            ? 'NO_RUN'
            : paidItems.length === items.length
              ? 'PAID'
              : paidItems.length > 0
                ? 'PARTIALLY_PAID'
                : 'UNPAID',
      },
    };
  }

  // ─── Lifecycle ───────────────────────────────────────────────

  async create(dto: CreateSalaryAdvanceDto, userId: string, userEmail: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: dto.employeeId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!user) throw new BadRequestException('Employee not found');
    if (dto.recoveryMethod === AdvanceRecoveryMethod.INSTALMENTS && (dto.instalmentAmount ?? 0) > dto.amount) {
      throw new BadRequestException('Instalment amount cannot exceed the advance amount');
    }
    const employee = await this.prisma.employee.findFirst({
      where: { userId: dto.employeeId },
      select: { firstName: true, lastName: true },
    });
    const name = employee ?? user;

    const advance = await this.prisma.salaryAdvance.create({
      data: {
        employeeId: dto.employeeId,
        employeeName: `${name.firstName} ${name.lastName}`.trim(),
        amount: dto.amount,
        currency: dto.currency ?? 'RWF',
        requestDate: new Date(dto.requestDate),
        reason: dto.reason,
        recoveryMethod: dto.recoveryMethod,
        instalmentAmount:
          dto.recoveryMethod === AdvanceRecoveryMethod.INSTALMENTS ? dto.instalmentAmount : null,
        expectedRecoveryDate: dto.expectedRecoveryDate ? new Date(dto.expectedRecoveryDate) : null,
        notes: dto.notes ?? null,
        status: SalaryAdvanceStatus.PENDING,
        createdBy: userId,
      },
      include: { recoveries: true },
    });
    this.audit(userId, userEmail, 'salary_advance.created', advance.id, {
      employeeId: advance.employeeId,
      amount: dto.amount,
    });
    return this.serialize(advance);
  }

  async update(id: string, dto: UpdateSalaryAdvanceDto, userId: string, userEmail: string) {
    const existing = await this.findOrThrow(id);
    if (!['PENDING', 'APPROVED'].includes(existing.status)) {
      throw new BadRequestException('Only pending or approved (unpaid) advances can be edited');
    }
    const method = dto.recoveryMethod ?? existing.recoveryMethod;
    const amount = dto.amount ?? Number(existing.amount);
    const instalment =
      method === AdvanceRecoveryMethod.INSTALMENTS
        ? dto.instalmentAmount ?? (existing.instalmentAmount ? Number(existing.instalmentAmount) : undefined)
        : null;
    if (method === AdvanceRecoveryMethod.INSTALMENTS && !instalment) {
      throw new BadRequestException('Instalment amount is required for instalment recovery');
    }
    if (instalment && instalment > amount) {
      throw new BadRequestException('Instalment amount cannot exceed the advance amount');
    }
    const updated = await this.prisma.salaryAdvance.update({
      where: { id },
      data: {
        amount,
        recoveryMethod: method,
        instalmentAmount: instalment,
        ...(dto.requestDate !== undefined && { requestDate: new Date(dto.requestDate) }),
        ...(dto.reason !== undefined && { reason: dto.reason }),
        ...(dto.expectedRecoveryDate !== undefined && {
          expectedRecoveryDate: dto.expectedRecoveryDate ? new Date(dto.expectedRecoveryDate) : null,
        }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
      include: { recoveries: { where: { deletedAt: null } } },
    });
    this.audit(userId, userEmail, 'salary_advance.updated', id, dto, {
      amount: Number(existing.amount),
      recoveryMethod: existing.recoveryMethod,
    });
    return this.serialize(updated);
  }

  async approve(id: string, userId: string, userEmail: string) {
    const existing = await this.findOrThrow(id);
    if (existing.status !== SalaryAdvanceStatus.PENDING) {
      throw new BadRequestException(`Advance is ${existing.status} and cannot be approved`);
    }
    if (existing.employeeId === userId) {
      throw new ForbiddenException('You cannot approve your own salary advance');
    }
    const updated = await this.prisma.salaryAdvance.update({
      where: { id },
      data: { status: SalaryAdvanceStatus.APPROVED, approvedBy: userId, approvedAt: new Date() },
      include: { recoveries: true },
    });
    this.audit(userId, userEmail, 'salary_advance.approved', id);
    return this.serialize(updated);
  }

  async reject(id: string, reason: string, userId: string, userEmail: string) {
    const existing = await this.findOrThrow(id);
    if (!['PENDING', 'APPROVED'].includes(existing.status)) {
      throw new BadRequestException(`Advance is ${existing.status} and cannot be rejected`);
    }
    const updated = await this.prisma.salaryAdvance.update({
      where: { id },
      data: { status: SalaryAdvanceStatus.REJECTED, rejectionReason: reason },
      include: { recoveries: true },
    });
    this.audit(userId, userEmail, 'salary_advance.rejected', id, { reason });
    return this.serialize(updated);
  }

  async cancel(id: string, userId: string, userEmail: string) {
    const existing = await this.findOrThrow(id);
    if (!['PENDING', 'APPROVED'].includes(existing.status)) {
      throw new BadRequestException('Only unpaid advances can be cancelled');
    }
    const updated = await this.prisma.salaryAdvance.update({
      where: { id },
      data: { status: SalaryAdvanceStatus.CANCELLED },
      include: { recoveries: true },
    });
    this.audit(userId, userEmail, 'salary_advance.cancelled', id);
    return this.serialize(updated);
  }

  /** Advance handed to the employee: creates the receivable in the ledger. */
  async markPaid(id: string, dto: PaySalaryAdvanceDto, userId: string, userEmail: string) {
    const existing = await this.findOrThrow(id);
    if (existing.status !== SalaryAdvanceStatus.APPROVED) {
      throw new BadRequestException('Only approved advances can be marked as paid');
    }
    if (dto.paidFromAccountId) {
      const acc = await this.prisma.companyAccount.findFirst({ where: { id: dto.paidFromAccountId } });
      if (!acc) throw new BadRequestException('Company account not found');
    }
    const updated = await this.prisma.salaryAdvance.update({
      where: { id },
      data: {
        status: SalaryAdvanceStatus.PAID,
        paymentDate: dto.paymentDate ? new Date(dto.paymentDate) : new Date(),
        paidFromAccountId: dto.paidFromAccountId ?? null,
      },
      include: { recoveries: true },
    });
    this.audit(userId, userEmail, 'salary_advance.paid', id, {
      amount: Number(updated.amount),
      paidFromAccountId: dto.paidFromAccountId ?? null,
    });
    return this.serialize(updated);
  }

  /** Employee repays (part of) the advance directly, outside payroll. */
  async recordRepayment(id: string, dto: RecordAdvanceRepaymentDto, userId: string, userEmail: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const adv = await tx.salaryAdvance.findFirst({ where: { id } });
      if (!adv) throw new NotFoundException('Salary advance not found');
      if (!RECOVERABLE_STATUSES.includes(adv.status)) {
        throw new BadRequestException('This advance has no outstanding balance to repay');
      }
      const outstanding = r2(Number(adv.amount) - Number(adv.recoveredAmount));
      if (dto.amount > outstanding + 0.001) {
        throw new BadRequestException(`Repayment exceeds the outstanding balance (${outstanding.toLocaleString()})`);
      }
      if (dto.accountId) {
        const acc = await tx.companyAccount.findFirst({ where: { id: dto.accountId } });
        if (!acc) throw new BadRequestException('Company account not found');
      }
      await tx.salaryAdvanceRecovery.create({
        data: {
          advanceId: id,
          amount: dto.amount,
          recoveredAt: dto.recoveredAt ? new Date(dto.recoveredAt) : new Date(),
          method: 'CASH',
          accountId: dto.accountId ?? null,
          notes: dto.notes ?? null,
          createdBy: userId,
        },
      });
      await this.recompute(tx, id);
      return tx.salaryAdvance.findFirstOrThrow({
        where: { id },
        include: { recoveries: { where: { deletedAt: null }, orderBy: { recoveredAt: 'asc' } } },
      });
    });
    this.audit(userId, userEmail, 'salary_advance.repayment', id, { amount: dto.amount });
    return this.serialize(result);
  }

  // ─── Payroll integration ─────────────────────────────────────

  /**
   * Planned advance recovery per employee for a payroll month.
   *  SINGLE_DEDUCTION → full outstanding balance
   *  INSTALMENTS      → min(instalment, outstanding)
   *  MANUAL           → nothing automatic (finance enters it on the line)
   * Only advances paid on or before the end of the payroll month count.
   */
  async plannedRecoveries(
    employeeIds: string[],
    monthEnd: Date,
    client: Tx | PrismaService = this.prisma,
  ): Promise<Map<string, { planned: number; outstanding: number }>> {
    const out = new Map<string, { planned: number; outstanding: number }>();
    if (employeeIds.length === 0) return out;
    const advances = await client.salaryAdvance.findMany({
      where: {
        employeeId: { in: employeeIds },
        status: { in: RECOVERABLE_STATUSES },
        deletedAt: null,
        OR: [{ paymentDate: null }, { paymentDate: { lte: monthEnd } }],
      },
      orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
    });
    for (const a of advances) {
      const outstanding = r2(Number(a.amount) - Number(a.recoveredAmount));
      if (outstanding <= 0) continue;
      let planned = 0;
      if (a.recoveryMethod === AdvanceRecoveryMethod.SINGLE_DEDUCTION) planned = outstanding;
      else if (a.recoveryMethod === AdvanceRecoveryMethod.INSTALMENTS) {
        planned = Math.min(Number(a.instalmentAmount ?? outstanding), outstanding);
      }
      const cur = out.get(a.employeeId) ?? { planned: 0, outstanding: 0 };
      cur.planned = r2(cur.planned + planned);
      cur.outstanding = r2(cur.outstanding + outstanding);
      out.set(a.employeeId, cur);
    }
    return out;
  }

  /** Total outstanding (paid, not yet recovered) per employee. */
  async outstandingFor(employeeId: string, client: Tx | PrismaService = this.prisma): Promise<number> {
    const rows = await client.salaryAdvance.findMany({
      where: { employeeId, status: { in: RECOVERABLE_STATUSES }, deletedAt: null },
      select: { amount: true, recoveredAmount: true },
    });
    return r2(rows.reduce((s, a) => s + Number(a.amount) - Number(a.recoveredAmount), 0));
  }

  /**
   * When a payroll run is processed: allocate each line item's
   * advanceRecovery to the employee's open advances (oldest first) and
   * record SalaryAdvanceRecovery rows (method PAYROLL).
   */
  async applyPayrollRecoveries(
    tx: Tx,
    run: { id: string; month: string },
    lineItems: Array<{ id: string; employeeId: string; advanceRecovery: Prisma.Decimal | number }>,
    userId: string,
  ) {
    const [y, m] = run.month.split('-').map(Number);
    const recoveredAt = new Date(Date.UTC(y, m, 0, 12));
    for (const li of lineItems) {
      let remaining = r2(Number(li.advanceRecovery));
      if (remaining <= 0) continue;
      const advances = await tx.salaryAdvance.findMany({
        where: { employeeId: li.employeeId, status: { in: RECOVERABLE_STATUSES }, deletedAt: null },
        orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
      });
      for (const a of advances) {
        if (remaining <= 0) break;
        const outstanding = r2(Number(a.amount) - Number(a.recoveredAmount));
        const take = r2(Math.min(outstanding, remaining));
        if (take <= 0) continue;
        await tx.salaryAdvanceRecovery.create({
          data: {
            advanceId: a.id,
            amount: take,
            recoveredAt,
            method: 'PAYROLL',
            payrollRunId: run.id,
            payrollLineItemId: li.id,
            createdBy: userId,
          },
        });
        await this.recompute(tx, a.id);
        remaining = r2(remaining - take);
      }
      if (remaining > 0.009) {
        throw new BadRequestException(
          `Advance recovery for employee ${li.employeeId} exceeds their outstanding advances`,
        );
      }
    }
  }

  /** Undo the payroll recoveries of a run (run deleted before locking). */
  async reversePayrollRecoveries(tx: Tx, runId: string) {
    const recs = await tx.salaryAdvanceRecovery.findMany({
      where: { payrollRunId: runId, deletedAt: null },
      select: { id: true, advanceId: true },
    });
    if (recs.length === 0) return;
    await tx.salaryAdvanceRecovery.updateMany({
      where: { id: { in: recs.map((r) => r.id) } },
      data: { deletedAt: new Date() },
    });
    for (const advanceId of new Set(recs.map((r) => r.advanceId))) await this.recompute(tx, advanceId);
  }

  /** Recompute recoveredAmount + status from the (non-deleted) recoveries. */
  private async recompute(tx: Tx, advanceId: string) {
    const adv = await tx.salaryAdvance.findFirstOrThrow({ where: { id: advanceId } });
    const agg = await tx.salaryAdvanceRecovery.aggregate({
      where: { advanceId, deletedAt: null },
      _sum: { amount: true },
    });
    const recovered = r2(Number(agg._sum.amount ?? 0));
    const amount = Number(adv.amount);
    const status =
      recovered >= amount - 0.009
        ? SalaryAdvanceStatus.RECOVERED
        : recovered > 0
          ? SalaryAdvanceStatus.PARTIALLY_RECOVERED
          : SalaryAdvanceStatus.PAID;
    await tx.salaryAdvance.update({
      where: { id: advanceId },
      data: { recoveredAmount: recovered, status },
    });
  }

  // ─── Helpers ─────────────────────────────────────────────────

  private async findOrThrow(id: string) {
    const row = await this.prisma.salaryAdvance.findFirst({ where: { id } });
    if (!row) throw new NotFoundException('Salary advance not found');
    return row;
  }

  private audit(userId: string, userEmail: string, action: string, entityId: string, newValue?: object, previousValue?: object) {
    this.auditService.log({ userId, userEmail, action, entityType: 'SalaryAdvance', entityId, newValue, previousValue });
  }

  private serialize(
    a: SalaryAdvance & {
      recoveries?: Array<{
        id: string;
        amount: Prisma.Decimal;
        recoveredAt: Date;
        method: string;
        payrollRunId: string | null;
        accountId: string | null;
        notes: string | null;
        deletedAt: Date | null;
      }>;
    },
  ) {
    const amount = Number(a.amount);
    const recovered = Number(a.recoveredAmount);
    return {
      id: a.id,
      employeeId: a.employeeId,
      employeeName: a.employeeName,
      amount,
      currency: a.currency,
      requestDate: a.requestDate.toISOString(),
      paymentDate: a.paymentDate?.toISOString() ?? null,
      reason: a.reason,
      approvedBy: a.approvedBy,
      approvedAt: a.approvedAt?.toISOString() ?? null,
      recoveryMethod: a.recoveryMethod,
      instalmentAmount: a.instalmentAmount !== null ? Number(a.instalmentAmount) : null,
      expectedRecoveryDate: a.expectedRecoveryDate?.toISOString() ?? null,
      status: a.status,
      recoveredAmount: recovered,
      outstanding: RECOVERABLE_STATUSES.includes(a.status) ? r2(amount - recovered) : 0,
      paidFromAccountId: a.paidFromAccountId,
      rejectionReason: a.rejectionReason,
      notes: a.notes,
      createdBy: a.createdBy,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
      recoveries: (a.recoveries ?? [])
        .filter((r) => !r.deletedAt)
        .map((r) => ({
          id: r.id,
          amount: Number(r.amount),
          recoveredAt: r.recoveredAt.toISOString(),
          method: r.method,
          payrollRunId: r.payrollRunId,
          accountId: r.accountId,
          notes: r.notes,
        })),
    };
  }
}
