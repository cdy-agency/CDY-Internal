import { BillStatus, Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export type InstalmentState = 'PAID' | 'PART_PAID' | 'DUE' | 'OVERDUE';

export interface InstalmentView {
  id: string;
  number: number;
  amount: number;
  dueDate: Date;
  paid: number;
  remaining: number;
  state: InstalmentState;
}

export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/**
 * Which instalments the payments made so far cover: payments go to the
 * oldest instalment first.
 */
export function allocateInstalments(
  schedule: Array<{ id: string; number: number; amount: Prisma.Decimal | number; dueDate: Date }>,
  totalPaid: number,
  now: Date,
): InstalmentView[] {
  let left = totalPaid;
  return [...schedule]
    .sort((a, b) => a.number - b.number)
    .map((i) => {
      const amount = Number(i.amount);
      const paid = r2(Math.max(0, Math.min(amount, left)));
      left = r2(left - paid);
      const remaining = r2(amount - paid);
      const state: InstalmentState =
        remaining <= 0.005
          ? 'PAID'
          : i.dueDate.getTime() < startOfDay(now).getTime()
            ? 'OVERDUE'
            : paid > 0
              ? 'PART_PAID'
              : 'DUE';
      return { id: i.id, number: i.number, amount, dueDate: i.dueDate, paid, remaining, state };
    });
}

export const OPEN_BILL_STATUSES = [BillStatus.UNPAID, BillStatus.PARTIALLY_PAID];

export interface OpenBill {
  id: string;
  vendorName: string;
  category: string;
  currency: string;
  amount: number;
  paid: number;
  /** What is still owed. */
  balance: number;
  /** Next date something is due (next unpaid instalment, or the due date). */
  dueDate: Date;
  /** What is still owed, by due date (one line per unpaid instalment). */
  due: Array<{ dueDate: Date; amount: number; instalmentNumber: number | null }>;
  createdAt: Date;
  /** Instalments counted as a running cost when paid: not a debt in the books. */
  costWhenPaid: boolean;
}

/**
 * Unpaid and part-paid bills with what is still owed on each. Payments are
 * the live expenses linked to the bill (optionally only those made by
 * `paidAsOf`).
 */
export async function openBillBalances(
  prisma: PrismaService,
  opts: { where?: Prisma.BillWhereInput; paidAsOf?: Date } = {},
): Promise<OpenBill[]> {
  const bills = await prisma.bill.findMany({
    where: { deletedAt: null, status: { in: OPEN_BILL_STATUSES }, ...(opts.where ?? {}) },
    include: { schedule: true, asset: { select: { deletedAt: true } } },
  });
  if (!bills.length) return [];
  const rows = await prisma.expense.groupBy({
    by: ['billId'],
    where: {
      billId: { in: bills.map((b) => b.id) },
      deletedAt: null,
      ...(opts.paidAsOf ? { date: { lte: opts.paidAsOf } } : {}),
    },
    _sum: { amount: true },
  });
  const paidBy = new Map(rows.map((r) => [r.billId as string, Number(r._sum.amount ?? 0)]));
  const now = new Date();
  return bills
    .map((b) => {
      const amount = Number(b.amount);
      const paid = Math.min(r2(paidBy.get(b.id) ?? 0), amount);
      const balance = r2(amount - paid);
      const due = b.schedule.length
        ? allocateInstalments(b.schedule, paid, now)
            .filter((i) => i.remaining > 0)
            .map((i) => ({ dueDate: i.dueDate, amount: i.remaining, instalmentNumber: i.number }))
        : [{ dueDate: b.dueDate, amount: balance, instalmentNumber: null }];
      return {
        id: b.id,
        vendorName: b.vendorName,
        category: b.category,
        currency: b.currency,
        amount,
        paid,
        balance,
        dueDate: due[0]?.dueDate ?? b.dueDate,
        due,
        createdAt: b.createdAt,
        costWhenPaid: b.schedule.length > 0 && !(b.asset && !b.asset.deletedAt),
      };
    })
    .filter((b) => b.balance > 0.005);
}
