import { Injectable } from '@nestjs/common';
import { InvoiceStatus, TaxType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SUBTYPE } from './chart-of-accounts';
import { LedgerQueryService } from './ledger-query.service';
import { endOfDay, startOfDay } from './accounting-reports.service';

export type VatStatus = 'PAID' | 'UNPAID' | 'PENDING';

export interface VatTransaction {
  direction: 'OUTPUT' | 'INPUT';
  source: 'INVOICE' | 'CREDIT_NOTE' | 'DIRECT_INCOME' | 'EXPENSE' | 'BILL';
  sourceId: string;
  party: string;
  invoiceNumber: string | null;
  date: string;
  taxableAmount: number;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
  /** OUTPUT: whether the client has paid (VAT collected). INPUT: whether we paid the supplier. */
  status: VatStatus;
  /** OUTPUT: VAT actually collected so far. */
  vatCollected?: number;
  /** INPUT: only eligible input VAT (valid VAT invoice on file) is recoverable. */
  recoverable?: boolean;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const rateOf = (vat: number, taxable: number) => (taxable > 0 ? r2((vat / taxable) * 100) : 0);

/**
 * VAT & Tax portal. Output VAT is recognised when an invoice is issued
 * (charged) and tracked separately from VAT actually collected; input VAT is
 * recoverable only when flagged eligible with supporting documentation.
 * VAT never counts as revenue or expense: the ledger posts it to VAT
 * payable / VAT recoverable.
 */
@Injectable()
export class VatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerQueryService,
  ) {}

  private range(fromInput?: string, toInput?: string) {
    const now = new Date();
    const from = startOfDay(fromInput ? new Date(fromInput) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    const to = endOfDay(toInput ? new Date(toInput) : now);
    return { from, to };
  }

  async transactions(fromInput?: string, toInput?: string): Promise<VatTransaction[]> {
    const { from, to } = this.range(fromInput, toInput);
    const [invoices, creditNotes, directIncome, expenses, bills] = await Promise.all([
      this.prisma.invoice.findMany({
        where: {
          deletedAt: null,
          status: { not: InvoiceStatus.DRAFT },
          taxAmount: { gt: 0 },
          OR: [
            { sentAt: { gte: from, lte: to } },
            { sentAt: null, createdAt: { gte: from, lte: to } },
          ],
        },
        include: {
          client: { select: { companyName: true, contactName: true } },
          payments: { where: { deletedAt: null }, select: { amount: true } },
        },
      }),
      this.prisma.creditNote.findMany({
        where: { deletedAt: null, status: { not: 'VOID' }, issuedAt: { gte: from, lte: to } },
        include: {
          invoice: {
            select: {
              invoiceNumber: true,
              total: true,
              taxAmount: true,
              status: true,
              deletedAt: true,
              client: { select: { companyName: true, contactName: true } },
            },
          },
        },
      }),
      this.prisma.directIncome.findMany({
        where: { deletedAt: null, isInternalTransfer: false, vatAmount: { gt: 0 }, date: { gte: from, lte: to } },
        include: { client: { select: { companyName: true, contactName: true } } },
      }),
      this.prisma.expense.findMany({
        where: {
          deletedAt: null,
          inputVatAmount: { gt: 0 },
          billId: null,
          isInternalTransfer: false,
          date: { gte: from, lte: to },
        },
      }),
      this.prisma.bill.findMany({
        where: { deletedAt: null, vatAmount: { gt: 0 }, createdAt: { gte: from, lte: to } },
      }),
    ]);

    const out: VatTransaction[] = [];
    for (const inv of invoices) {
      const total = Number(inv.total);
      const vat = Number(inv.taxAmount);
      const paid = inv.payments.reduce((s, p) => s + Number(p.amount), 0);
      const share = total > 0 ? Math.min(1, paid / total) : 0;
      out.push({
        direction: 'OUTPUT',
        source: 'INVOICE',
        sourceId: inv.id,
        party: inv.client?.companyName || inv.client?.contactName || '—',
        invoiceNumber: inv.invoiceNumber,
        date: (inv.sentAt ?? inv.createdAt).toISOString(),
        taxableAmount: r2(total - vat),
        vatRate: Number(inv.taxRate),
        vatAmount: vat,
        totalAmount: total,
        status: inv.status === InvoiceStatus.PAID ? 'PAID' : paid > 0 ? 'PENDING' : 'UNPAID',
        vatCollected: r2(vat * share),
      });
    }
    for (const cn of creditNotes) {
      const inv = cn.invoice;
      if (!inv || inv.deletedAt || inv.status === InvoiceStatus.DRAFT || Number(inv.taxAmount) <= 0) continue;
      const share = Number(inv.taxAmount) / Number(inv.total);
      const amount = Number(cn.amount);
      const vat = r2(amount * share);
      out.push({
        direction: 'OUTPUT',
        source: 'CREDIT_NOTE',
        sourceId: cn.id,
        party: inv.client?.companyName || inv.client?.contactName || '—',
        invoiceNumber: `${cn.creditNoteNumber} (on ${inv.invoiceNumber})`,
        date: cn.issuedAt.toISOString(),
        taxableAmount: -r2(amount - vat),
        vatRate: rateOf(vat, amount - vat),
        vatAmount: -vat,
        totalAmount: -amount,
        status: 'PAID',
        vatCollected: 0,
      });
    }
    for (const di of directIncome) {
      const amount = Number(di.amount);
      const vat = Number(di.vatAmount);
      out.push({
        direction: 'OUTPUT',
        source: 'DIRECT_INCOME',
        sourceId: di.id,
        party: di.client?.companyName || di.client?.contactName || di.description,
        invoiceNumber: di.reference,
        date: di.date.toISOString(),
        taxableAmount: r2(amount - vat),
        vatRate: rateOf(vat, amount - vat),
        vatAmount: vat,
        totalAmount: amount,
        status: 'PAID',
        vatCollected: vat,
      });
    }
    for (const e of expenses) {
      const amount = Number(e.amount);
      const vat = Number(e.inputVatAmount);
      out.push({
        direction: 'INPUT',
        source: 'EXPENSE',
        sourceId: e.id,
        party: e.vendorName,
        invoiceNumber: e.supplierInvoiceNumber,
        date: e.date.toISOString(),
        taxableAmount: r2(amount - vat),
        vatRate: rateOf(vat, amount - vat),
        vatAmount: vat,
        totalAmount: amount,
        status: 'PAID',
        recoverable: e.inputVatEligible,
      });
    }
    for (const b of bills) {
      const amount = Number(b.amount);
      const vat = Number(b.vatAmount);
      out.push({
        direction: 'INPUT',
        source: 'BILL',
        sourceId: b.id,
        party: b.vendorName,
        invoiceNumber: b.supplierInvoiceNumber,
        date: b.createdAt.toISOString(),
        taxableAmount: r2(amount - vat),
        vatRate: rateOf(vat, amount - vat),
        vatAmount: vat,
        totalAmount: amount,
        status: b.status === 'PAID' ? 'PAID' : b.status === 'PARTIALLY_PAID' ? 'PENDING' : 'UNPAID',
        recoverable: b.vatEligible,
      });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }

  private summarise(txs: VatTransaction[], vatPaid: number) {
    const output = txs.filter((t) => t.direction === 'OUTPUT');
    const input = txs.filter((t) => t.direction === 'INPUT');
    const totalTaxableSales = r2(output.reduce((s, t) => s + t.taxableAmount, 0));
    const outputVat = r2(output.reduce((s, t) => s + t.vatAmount, 0));
    const outputVatCollected = r2(output.reduce((s, t) => s + (t.vatCollected ?? 0), 0));
    const eligibleInputVat = r2(input.filter((t) => t.recoverable).reduce((s, t) => s + t.vatAmount, 0));
    const ineligibleInputVat = r2(input.filter((t) => !t.recoverable).reduce((s, t) => s + t.vatAmount, 0));
    const netVatPayable = r2(outputVat - eligibleInputVat);
    return {
      totalTaxableSales,
      outputVatCharged: outputVat,
      outputVatCollected,
      outputVatUncollected: r2(outputVat - outputVatCollected),
      eligibleInputVat,
      ineligibleInputVat,
      netVatPayable,
      vatPaid: r2(vatPaid),
      balanceForPeriod: r2(netVatPayable - vatPaid),
    };
  }

  async payments(fromInput?: string, toInput?: string) {
    const where = fromInput || toInput ? { paidAt: this.dateFilter(fromInput, toInput) } : {};
    const rows = await this.prisma.taxPayment.findMany({
      where: { deletedAt: null, taxType: TaxType.VAT, ...where },
      orderBy: { paidAt: 'desc' },
    });
    return rows.map((p) => ({
      id: p.id,
      authorityName: p.authorityName,
      amount: Number(p.amount),
      currency: p.currency,
      paidAt: p.paidAt.toISOString(),
      reference: p.reference,
      periodFrom: p.periodFrom.toISOString(),
      periodTo: p.periodTo.toISOString(),
      notes: p.notes,
    }));
  }

  private dateFilter(fromInput?: string, toInput?: string) {
    const { from, to } = this.range(fromInput, toInput);
    return { gte: from, lte: to };
  }

  /** Portal overview: totals for the period + monthly or quarterly breakdown. */
  async portal(fromInput?: string, toInput?: string, granularity: 'month' | 'quarter' = 'month') {
    await this.ledger.ensureSynced();
    const { from, to } = this.range(fromInput, toInput);
    const [txs, payments, balances] = await Promise.all([
      this.transactions(from.toISOString(), to.toISOString()),
      this.payments(from.toISOString(), to.toISOString()),
      this.ledger.accountBalances(new Date()),
    ]);

    const step = granularity === 'quarter' ? 3 : 1;
    const periods: Array<{ key: string; label: string; from: Date; to: Date }> = [];
    let y = from.getUTCFullYear();
    let m = granularity === 'quarter' ? Math.floor(from.getUTCMonth() / 3) * 3 : from.getUTCMonth();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    while (Date.UTC(y, m, 1) <= to.getTime()) {
      const pFrom = new Date(Date.UTC(y, m, 1));
      const pTo = new Date(Date.UTC(y, m + step, 0, 23, 59, 59, 999));
      periods.push({
        key: granularity === 'quarter' ? `${y}-Q${m / 3 + 1}` : `${y}-${String(m + 1).padStart(2, '0')}`,
        label: granularity === 'quarter' ? `Q${m / 3 + 1} ${y}` : `${monthNames[m]} ${y}`,
        from: pFrom,
        to: pTo,
      });
      m += step;
      if (m > 11) {
        m -= 12;
        y += 1;
      }
    }
    const breakdown = periods.map((p) => {
      const inP = txs.filter((t) => {
        const d = new Date(t.date);
        return d >= p.from && d <= p.to;
      });
      const paid = payments
        .filter((x) => {
          const d = new Date(x.paidAt);
          return d >= p.from && d <= p.to;
        })
        .reduce((s, x) => s + x.amount, 0);
      return { period: p.key, label: p.label, ...this.summarise(inP, paid) };
    });

    const outstanding = r2(
      this.ledger.sumBy(balances, (a) => a.subtype === SUBTYPE.VAT_PAYABLE) -
        this.ledger.sumBy(balances, (a) => a.subtype === SUBTYPE.VAT_RECEIVABLE),
    );

    return {
      period: { from: from.toISOString(), to: to.toISOString() },
      granularity,
      summary: {
        ...this.summarise(
          txs,
          payments.reduce((s, x) => s + x.amount, 0),
        ),
        outstandingVatObligations: outstanding,
      },
      breakdown,
      standardRate: 18,
    };
  }

  /** CSV export for accounting / RRA filing. */
  async exportCsv(kind: 'transactions' | 'output' | 'input' | 'payments' | 'summary', fromInput?: string, toInput?: string, granularity: 'month' | 'quarter' = 'month') {
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const toCsv = (header: string[], rows: unknown[][]) =>
      [header, ...rows].map((r) => r.map(esc).join(',')).join('\n');

    if (kind === 'payments') {
      const rows = await this.payments(fromInput, toInput);
      return toCsv(
        ['Paid at', 'Authority', 'Amount', 'Currency', 'Reference', 'Period from', 'Period to', 'Notes'],
        rows.map((p) => [p.paidAt.slice(0, 10), p.authorityName, p.amount, p.currency, p.reference, p.periodFrom.slice(0, 10), p.periodTo.slice(0, 10), p.notes]),
      );
    }
    if (kind === 'summary') {
      const portal = await this.portal(fromInput, toInput, granularity);
      return toCsv(
        ['Period', 'Taxable sales', 'Output VAT charged', 'Output VAT collected', 'Eligible input VAT', 'Net VAT payable', 'VAT paid', 'Balance'],
        portal.breakdown.map((b) => [b.label, b.totalTaxableSales, b.outputVatCharged, b.outputVatCollected, b.eligibleInputVat, b.netVatPayable, b.vatPaid, b.balanceForPeriod]),
      );
    }
    const txs = (await this.transactions(fromInput, toInput)).filter(
      (t) => kind === 'transactions' || t.direction === kind.toUpperCase(),
    );
    return toCsv(
      ['Direction', 'Source', 'Client / supplier', 'Invoice number', 'Date', 'Taxable amount', 'VAT rate %', 'VAT amount', 'Total amount', 'Status', 'VAT collected', 'Recoverable'],
      txs.map((t) => [
        t.direction,
        t.source,
        t.party,
        t.invoiceNumber,
        t.date.slice(0, 10),
        t.taxableAmount,
        t.vatRate,
        t.vatAmount,
        t.totalAmount,
        t.status,
        t.vatCollected ?? '',
        t.recoverable === undefined ? '' : t.recoverable ? 'YES' : 'NO',
      ]),
    );
  }
}
