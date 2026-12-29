import type { BillRecord } from '@cdy/shared';

export type InstalmentState = 'PAID' | 'PART_PAID' | 'DUE' | 'OVERDUE';

export interface BillInstalmentView {
  id: string;
  number: number;
  amount: number;
  dueDate: string;
  paid: number;
  remaining: number;
  state: InstalmentState;
}

/** Fields the API returns on a bill for part payments and instalments (not yet in @cdy/shared). */
export interface BillPaymentFields {
  amountPaid?: number;
  balance?: number;
  isInstalmentPurchase?: boolean;
  /** Each instalment is a running cost on the day it is paid. */
  costWhenPaid?: boolean;
  instalments?: BillInstalmentView[];
  nextInstalment?: BillInstalmentView | null;
  asset?: { id: string; name: string; category: string } | null;
  billDate?: string | null;
}

export type BillWithPayments = BillRecord & BillPaymentFields;

export const asBill = (b: BillRecord): BillWithPayments => b as BillWithPayments;

/** What is still owed on a bill (older API responses have no balance). */
export function billBalance(b: BillWithPayments): number {
  if (typeof b.balance === 'number') return b.balance;
  return b.status === 'PAID' ? 0 : Number(b.amount);
}

/**
 * Split a price into instalments: an optional deposit on the purchase day,
 * then equal payments every `everyMonths` months. Rounds to whole francs; the
 * last payment takes the rounding difference.
 */
export function buildSchedule(opts: {
  total: number;
  deposit: number;
  depositDate: string;
  count: number;
  firstDueDate: string;
  everyMonths: number;
}): { amount: number; dueDate: string }[] {
  const out: { amount: number; dueDate: string }[] = [];
  const deposit = Math.max(0, Math.min(opts.deposit, opts.total));
  if (deposit > 0) out.push({ amount: deposit, dueDate: opts.depositDate });
  const rest = opts.total - deposit;
  const n = Math.max(1, Math.floor(opts.count));
  if (rest <= 0) return out;
  const each = Math.floor(rest / n);
  const [y, m, d] = opts.firstDueDate.split('-').map(Number);
  for (let i = 0; i < n; i++) {
    const date = new Date(Date.UTC(y, m - 1 + i * opts.everyMonths, 1));
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(d, lastDay));
    out.push({
      amount: i === n - 1 ? rest - each * (n - 1) : each,
      dueDate: date.toISOString().slice(0, 10),
    });
  }
  return out;
}

export const INSTALMENT_STATE_LABEL: Record<InstalmentState, { label: string; className: string }> = {
  PAID: { label: 'Paid', className: 'text-emerald-400' },
  PART_PAID: { label: 'Part paid', className: 'text-blue-300' },
  DUE: { label: 'To pay', className: 'text-cdy-muted' },
  OVERDUE: { label: 'Overdue', className: 'text-[var(--cdy-danger)]' },
};
