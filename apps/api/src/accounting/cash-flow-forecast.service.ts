import { Injectable } from '@nestjs/common';
import { InvoiceStatus, RetainerStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { openBillBalances } from '../bills/bill-balances';
import { computeVat } from '../common/vat.util';
import { invoiceRemainingBalance } from '../common/invoice-balance.util';
import { OPERATING_CASH_SUBTYPES, SUBTYPE } from './chart-of-accounts';
import { LedgerQueryService } from './ledger-query.service';
import { startOfDay } from './accounting-reports.service';

export interface ForecastItem {
  date: string;
  amount: number;
  direction: 'IN' | 'OUT';
  category: string;
  label: string;
  /** Already past due when the forecast was produced. */
  overdue?: boolean;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const DAY = 86_400_000;

export const FORECAST_CATEGORY_LABELS: Record<string, string> = {
  CLIENT_INVOICES: 'Outstanding client invoices',
  RETAINERS: 'Upcoming retainer payments',
  PROJECT: 'Expected project payments',
  CONFIRMED_INCOME: 'Other confirmed income',
  OTHER_IN: 'Other expected inflows',
  SALARIES: 'Salaries',
  RENT: 'Rent',
  UTILITIES: 'Utilities',
  SUPPLIER: 'Supplier payments',
  LOAN_REPAYMENT: 'Loan repayments',
  VAT: 'VAT payments',
  OTHER: 'Other scheduled expenses',
};

/**
 * Forward-looking cash position. Opening balance comes from the ledger and
 * covers OPERATING cash only — reserve balances are reported beside it and
 * are never assumed available to cover expenses.
 */
@Injectable()
export class CashFlowForecastService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerQueryService,
  ) {}

  async forecast(daysInput = 90) {
    await this.ledger.ensureSynced();
    const days = Math.min(365, Math.max(7, Math.floor(daysInput)));
    const today = startOfDay(new Date());
    const horizonEnd = new Date(today.getTime() + days * DAY - 1);

    const balances = await this.ledger.accountBalances(new Date());
    const operating = this.ledger.sumBy(balances, (a) => OPERATING_CASH_SUBTYPES.includes(a.subtype));
    const reserves = balances
      .filter((a) => a.subtype === SUBTYPE.RESERVE && Math.abs(a.balance) > 0.005)
      .map((a) => ({ name: a.name.replace(/^Reserve — /, ''), balance: a.balance }));
    const vatOutstanding = r2(
      this.ledger.sumBy(balances, (a) => a.subtype === SUBTYPE.VAT_PAYABLE) -
        this.ledger.sumBy(balances, (a) => a.subtype === SUBTYPE.VAT_RECEIVABLE),
    );
    const unpaidSalaries = this.ledger.sumBy(balances, (a) => a.subtype === SUBTYPE.SALARIES_PAYABLE);

    const items: ForecastItem[] = [];
    const add = (date: Date, amount: number, direction: 'IN' | 'OUT', category: string, label: string) => {
      if (amount <= 0.005) return;
      const overdue = date < today;
      const effective = overdue ? today : date;
      if (effective > horizonEnd) return;
      items.push({ date: effective.toISOString(), amount: r2(amount), direction, category, label, overdue });
    };

    // ── Inflows ─────────────────────────────────────────────────
    const invoices = await this.prisma.invoice.findMany({
      where: {
        deletedAt: null,
        status: { in: [InvoiceStatus.SENT, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] },
      },
      include: {
        client: { select: { companyName: true, contactName: true } },
        payments: { where: { deletedAt: null }, select: { amount: true } },
        creditNotes: { where: { deletedAt: null }, select: { amount: true, status: true } },
        paymentPlan: {
          include: { instalments: { where: { deletedAt: null, status: { not: 'PAID' } } } },
        },
      },
    });
    for (const inv of invoices) {
      const remaining = invoiceRemainingBalance(inv);
      if (remaining <= 0) continue;
      const who = inv.client?.companyName || inv.client?.contactName || 'Client';
      const plan = inv.paymentPlan && inv.paymentPlan.status === 'ACTIVE' && !inv.paymentPlan.deletedAt;
      if (plan && inv.paymentPlan!.instalments.length) {
        let left = remaining;
        for (const ins of inv.paymentPlan!.instalments.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())) {
          const amt = Math.min(left, Number(ins.amount));
          left -= amt;
          add(ins.dueDate, amt, 'IN', 'PROJECT', `${inv.invoiceNumber} instalment ${ins.instalmentNumber} — ${who}`);
        }
      } else {
        add(inv.dueDate, remaining, 'IN', 'CLIENT_INVOICES', `${inv.invoiceNumber} — ${who}`);
      }
    }

    const retainers = await this.prisma.retainerContract.findMany({
      where: { deletedAt: null, status: RetainerStatus.ACTIVE },
      include: {
        taxRate: true,
        client: { select: { companyName: true, contactName: true, vatApplicable: true, vatRate: true } },
      },
    });
    for (const r of retainers) {
      const rate = r.taxRate
        ? Number(r.taxRate.ratePercent)
        : r.client.vatApplicable
          ? Number(r.client.vatRate)
          : 0;
      const gross = computeVat(Number(r.amount), rate, false).gross;
      let billing = new Date(r.nextBillingDate);
      while (billing <= horizonEnd) {
        if (r.endDate && billing > r.endDate) break;
        // Retainer invoices are due 30 days after billing.
        add(new Date(billing.getTime() + 30 * DAY), gross, 'IN', 'RETAINERS', `Retainer — ${r.client.companyName || r.client.contactName}: ${r.serviceName}`);
        billing = new Date(Date.UTC(billing.getUTCFullYear(), billing.getUTCMonth() + 1, billing.getUTCDate()));
      }
    }

    // ── Outflows ────────────────────────────────────────────────
    // What is still owed, on each due date (one line per unpaid instalment).
    for (const b of await openBillBalances(this.prisma)) {
      for (const d of b.due) {
        add(
          d.dueDate,
          d.amount,
          'OUT',
          'SUPPLIER',
          d.instalmentNumber ? `Instalment ${d.instalmentNumber} — ${b.vendorName}` : `Bill — ${b.vendorName}`,
        );
      }
    }

    if (unpaidSalaries > 0) add(today, unpaidSalaries, 'OUT', 'SALARIES', 'Processed payroll not yet paid');
    const payroll = await this.prisma.employee.aggregate({
      where: { status: 'ACTIVE', deletedAt: null },
      _sum: { baseSalary: true },
    });
    const monthlyPayroll = Number(payroll._sum.baseSalary ?? 0);
    for (let i = 0; i <= Math.ceil(days / 28) + 1; i++) {
      const payday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + i + 1, 0, 12));
      if (payday < today) continue;
      add(payday, monthlyPayroll, 'OUT', 'SALARIES', `Payroll ${payday.toISOString().slice(0, 7)} (active staff)`);
    }

    if (vatOutstanding > 0) {
      // Rwanda: VAT return and payment due by the 15th of the following month.
      const due = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 15, 12));
      add(due, vatOutstanding, 'OUT', 'VAT', 'VAT payable to RRA');
    }

    const adjustments = await this.prisma.cashFlowAdjustment.findMany({ where: { deletedAt: null } });
    for (const a of adjustments) {
      const dir = a.direction === 'IN' ? 'IN' : 'OUT';
      const category = a.category && a.category !== 'OTHER' ? a.category : dir === 'IN' ? 'OTHER_IN' : 'OTHER';
      if (a.recurrence === 'MONTHLY') {
        let d = new Date(a.date);
        while (d <= horizonEnd) {
          if (a.endDate && d > a.endDate) break;
          if (d >= today) add(d, Number(a.amount), dir, category, a.label);
          d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 12));
        }
      } else if (new Date(a.date) >= today) {
        add(a.date, Number(a.amount), dir, category, a.label);
      }
    }

    items.sort((a, b) => a.date.localeCompare(b.date));

    // ── Aggregation ─────────────────────────────────────────────
    const window = (d: number) => {
      const end = today.getTime() + d * DAY;
      const inWin = items.filter((i) => new Date(i.date).getTime() < end);
      const inflows = r2(inWin.filter((i) => i.direction === 'IN').reduce((s, i) => s + i.amount, 0));
      const outflows = r2(inWin.filter((i) => i.direction === 'OUT').reduce((s, i) => s + i.amount, 0));
      return { days: d, inflows, outflows, closing: r2(operating + inflows - outflows) };
    };
    const horizons = [30, 60, 90].filter((d) => d <= days).map(window);
    if (!horizons.some((h) => h.days === days)) horizons.push(window(days));

    const weeks: Array<{ start: string; end: string; inflows: number; outflows: number; closing: number }> = [];
    let running = operating;
    for (let s = today.getTime(); s <= horizonEnd.getTime(); s += 7 * DAY) {
      const e = Math.min(s + 7 * DAY - 1, horizonEnd.getTime());
      const wk = items.filter((i) => {
        const t = new Date(i.date).getTime();
        return t >= s && t <= e;
      });
      const inflows = r2(wk.filter((i) => i.direction === 'IN').reduce((a, i) => a + i.amount, 0));
      const outflows = r2(wk.filter((i) => i.direction === 'OUT').reduce((a, i) => a + i.amount, 0));
      running = r2(running + inflows - outflows);
      weeks.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString(), inflows, outflows, closing: running });
    }

    const byCategory = Object.entries(
      items.reduce<Record<string, { direction: string; amount: number }>>((acc, i) => {
        acc[i.category] ??= { direction: i.direction, amount: 0 };
        acc[i.category].amount = r2(acc[i.category].amount + i.amount);
        return acc;
      }, {}),
    ).map(([category, v]) => ({ category, label: FORECAST_CATEGORY_LABELS[category] ?? category, ...v }));

    const totalReserves = r2(reserves.reduce((s, r) => s + r.balance, 0));
    const lowest = weeks.reduce((m, w) => Math.min(m, w.closing), operating);
    return {
      asOf: today.toISOString(),
      horizonDays: days,
      openingBalance: { operating, reserves: totalReserves, total: r2(operating + totalReserves) },
      reserves,
      horizons,
      weeks,
      byCategory,
      items,
      lowestProjectedOperatingBalance: r2(lowest),
      shortfall: lowest < 0,
      note: 'Reserved money is shown separately and is not used to cover projected outflows unless it is released.',
    };
  }
}
