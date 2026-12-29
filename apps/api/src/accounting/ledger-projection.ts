import {
  AssetCategory,
  BalanceSheetType,
  DepreciationMethod,
  ExpenseCategory,
  ExpenseClassification,
  IncomeCategory,
  PaymentMethod,
  TaxType,
} from '@prisma/client';
import {
  ACC,
  ACCUM_DEPRECIATION_ACCOUNT,
  EXPENSE_ACCOUNT,
  FIXED_ASSET_ACCOUNT,
  INCOME_CREDIT_ACCOUNT,
  companyAccountCode,
  manualAccountCode,
  reserveAccountCode,
} from './chart-of-accounts';
import { depreciationSchedule } from './depreciation.util';
import {
  INCOME_CATEGORY_LABELS,
  incomeCategoryFromLegacyText,
  incomeCategoryFromServiceType,
  isRevenueCategory,
} from './income-category.util';

// ─── Output shape ──────────────────────────────────────────────

export type CashFlowClass =
  | 'OPERATING'
  | 'INVESTING'
  | 'FINANCING'
  | 'INTERNAL'
  | 'OPENING'
  | 'ADJUSTMENT'
  | 'NONE';

export interface DesiredLine {
  accountCode: string;
  debit: number;
  credit: number;
  memo?: string | null;
  incomeCategory?: IncomeCategory | null;
  clientId?: string | null;
  employeeId?: string | null;
}

export interface DesiredEntry {
  sourceType: string;
  sourceId: string;
  sourceKey: string;
  date: Date;
  description: string;
  cashFlowClass: CashFlowClass;
  cashFlowLabel?: string | null;
  lines: DesiredLine[];
}

/** Source types whose cash effect counts as money received ("Income"). */
export const INFLOW_SOURCE_TYPES = [
  'PAYMENT',
  'INVOICE_SETTLEMENT',
  'DIRECT_INCOME',
  'ADVANCE_REPAYMENT',
  'ASSET_DISPOSAL',
];

// ─── Input shapes (subset of Prisma rows) ──────────────────────

type Num = number | { toString(): string };

export interface ProjectionInput {
  now: Date;
  /**
   * Pre-migration data cutoff (FinanceSetting exclude_old_data_*). When set,
   * activity dated before it is collapsed into one carried-forward opening
   * entry; see applyCutoff().
   */
  cutoff?: Date | null;
  companyAccountIds: Set<string>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    clientId: string;
    status: string;
    serviceType: string;
    incomeCategory: IncomeCategory | null;
    subtotal: Num;
    taxAmount: Num;
    total: Num;
    sentAt: Date | null;
    createdAt: Date;
    writtenOffAt: Date | null;
    updatedAt: Date;
    /** Set when the invoice was marked PAID. */
    paidAt?: Date | null;
    clientName?: string | null;
  }>;
  payments: Array<{
    id: string;
    invoiceId: string;
    amount: Num;
    method: PaymentMethod;
    accountId: string | null;
    paidAt: Date;
  }>;
  creditNotes: Array<{
    id: string;
    creditNoteNumber: string;
    invoiceId: string;
    amount: Num;
    status: string;
    issuedAt: Date;
    refundPaidAt: Date | null;
  }>;
  directIncome: Array<{
    id: string;
    description: string;
    clientId: string | null;
    amount: Num;
    vatAmount: Num;
    paymentMethod: PaymentMethod;
    accountId: string | null;
    category: string | null;
    incomeCategory: IncomeCategory | null;
    isInternalTransfer: boolean;
    date: Date;
  }>;
  expenses: Array<{
    id: string;
    vendorName: string;
    category: ExpenseCategory;
    classification: ExpenseClassification;
    amount: Num;
    inputVatAmount: Num;
    inputVatEligible: boolean;
    paymentMethod: PaymentMethod | null;
    accountId: string | null;
    billId: string | null;
    notes?: string | null;
    isPayrollExpense: boolean;
    isInternalTransfer: boolean;
    date: Date;
    assetCategory?: AssetCategory | null;
  }>;
  bills: Array<{
    id: string;
    vendorName: string;
    category: string;
    notes?: string | null;
    amount: Num;
    vatAmount: Num;
    vatEligible: boolean;
    status: string;
    paidAt: Date | null;
    createdAt: Date;
    /** Day the goods were received; the cost and the debt start here. */
    billDate?: Date | null;
    /** Set when the bill buys a fixed asset on credit (instalment purchase). */
    assetCategory?: AssetCategory | null;
    /**
     * Paid in instalments, each counted as a running cost on the day it is
     * paid: the bill posts nothing and its payments are ordinary expenses.
     */
    costWhenPaid?: boolean;
  }>;
  payrollRuns: Array<{
    id: string;
    month: string;
    status: string;
    processedAt: Date | null;
    lineItems: Array<{
      id: string;
      employeeId: string;
      employeeName: string;
      baseSalary: Num;
      bonus: Num;
      commission: Num;
      grossPay: Num;
      taxDeduction: Num;
      otherDeductions: Num;
      advanceRecovery: Num;
      netPay: Num;
      paymentStatus: string;
      paidAt: Date | null;
    }>;
  }>;
  advances: Array<{
    id: string;
    employeeId: string;
    employeeName: string;
    amount: Num;
    status: string;
    paymentDate: Date | null;
    paidFromAccountId: string | null;
  }>;
  advanceRecoveries: Array<{
    id: string;
    advanceId: string;
    employeeId: string;
    amount: Num;
    method: string;
    accountId: string | null;
    recoveredAt: Date;
  }>;
  reserveTransactions: Array<{
    id: string;
    reserveAccountId: string;
    reserveName: string;
    type: 'DEPOSIT' | 'WITHDRAWAL';
    amount: Num;
    companyAccountId: string | null;
    transactionDate: Date;
    description: string;
  }>;
  taxPayments: Array<{
    id: string;
    taxType: TaxType;
    authorityName: string;
    amount: Num;
    accountId: string | null;
    paidAt: Date;
  }>;
  assets: Array<{
    id: string;
    name: string;
    category: AssetCategory;
    purchaseValue: Num;
    salvageValue: Num;
    purchaseDate: Date;
    usefulLifeMonths: number;
    depreciationMethod: DepreciationMethod;
    expenseId: string | null;
    /** Bought on credit through this bill: the bill posts the purchase. */
    billId?: string | null;
    fundingAccountId: string | null;
    status: string;
    disposedAt: Date | null;
    disposalValue: Num | null;
    disposalAccountId: string | null;
  }>;
  companyAccounts: Array<{
    id: string;
    name: string;
    openingBalance: Num;
    openingBalanceDate: Date | null;
    createdAt: Date;
  }>;
  manualJournals: Array<{
    id: string;
    date: Date;
    description: string;
    lines: unknown;
  }>;
  balanceSheetEntries: Array<{
    id: string;
    type: BalanceSheetType;
    label: string;
    amount: Num;
    asOfDate: Date;
    createdAt: Date;
  }>;
}

// ─── Helpers ───────────────────────────────────────────────────

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: Num | null | undefined) => (v === null || v === undefined ? 0 : Number(v.toString()));

function dr(accountCode: string, amount: number, extra: Partial<DesiredLine> = {}): DesiredLine {
  return { accountCode, debit: r2(amount), credit: 0, ...extra };
}
function cr(accountCode: string, amount: number, extra: Partial<DesiredLine> = {}): DesiredLine {
  return { accountCode, debit: 0, credit: r2(amount), ...extra };
}

/**
 * Normalise lines: drop zeros, flip negatives to the other side, and add a
 * rounding line if cents drifted. Always returns a balanced set.
 */
export function normaliseLines(lines: DesiredLine[]): DesiredLine[] {
  const out: DesiredLine[] = [];
  for (const l of lines) {
    let d = r2(l.debit);
    let c = r2(l.credit);
    if (d < 0) {
      c = r2(c - d);
      d = 0;
    }
    if (c < 0) {
      d = r2(d - c);
      c = 0;
    }
    if (d === 0 && c === 0) continue;
    out.push({ ...l, debit: d, credit: c });
  }
  const diff = r2(out.reduce((s, l) => s + l.debit - l.credit, 0));
  if (diff !== 0 && Math.abs(diff) <= 0.05 && out.length) {
    // Absorb sub-5-cent rounding into the largest line on the short side.
    const side = diff > 0 ? 'credit' : 'debit';
    const target = out
      .filter((l) => l[side] > 0)
      .sort((a, b) => b[side] - a[side])[0];
    if (target) target[side] = r2(target[side] + Math.abs(diff));
  }
  return out;
}

export function isBalanced(lines: DesiredLine[]): boolean {
  return r2(lines.reduce((s, l) => s + l.debit - l.credit, 0)) === 0;
}

/** Ledger cash account for a receipt / payment. */
export function cashAccountFor(
  companyAccountIds: Set<string>,
  accountId: string | null | undefined,
  method: PaymentMethod | null | undefined,
): string {
  if (accountId && companyAccountIds.has(accountId)) return companyAccountCode(accountId);
  if (method === PaymentMethod.CASH) return ACC.CASH_ON_HAND;
  return ACC.BANK_UNASSIGNED;
}

/**
 * What a supplier bill really is. Bills are also used to pay back loans and to
 * refund clients; those are not costs.
 * - LOAN: repays borrowed money (reduces the loan), unless the text shows it is
 *   interest or a fee, which is a finance cost.
 * - REFUND: pays back a client whose credit note left money owed to them
 *   (settles the client's balance).
 */
export type BillKind = 'COST' | 'LOAN_REPAYMENT' | 'FINANCE_COST' | 'CLIENT_REFUND';
const FINANCE_COST_TEXT = /interest|inyungu|\bfees?\b|charges?|notary|notaire/i;
export function billKind(category: string | null | undefined, text?: string | null): BillKind {
  const key = (category ?? '').toUpperCase().trim();
  if (/^LOANS?$/.test(key)) return FINANCE_COST_TEXT.test(text ?? '') ? 'FINANCE_COST' : 'LOAN_REPAYMENT';
  if (/^REFUNDS?$/.test(key)) return 'CLIENT_REFUND';
  return 'COST';
}

const ASSET_PAYMENT_CLASS = { cashFlowClass: 'INVESTING' as CashFlowClass, cashFlowLabel: 'Purchase of assets' };

function billPaymentClass(kind: BillKind): { cashFlowClass: CashFlowClass; cashFlowLabel: string } {
  if (kind === 'LOAN_REPAYMENT') return { cashFlowClass: 'FINANCING', cashFlowLabel: 'Loan repayments' };
  if (kind === 'CLIENT_REFUND') return { cashFlowClass: 'OPERATING', cashFlowLabel: 'Refunds to clients' };
  if (kind === 'FINANCE_COST') return { cashFlowClass: 'OPERATING', cashFlowLabel: 'Loan interest & finance charges' };
  return { cashFlowClass: 'OPERATING', cashFlowLabel: 'Payments to suppliers' };
}

const BILL_PAYMENT_NOTE = /^\s*bill payment\s*:\s*(.*)$/i;
const BILL_MATCH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const normName = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Edit distance, capped: enough to tell a typo ("UUKAMEZI" / "UMUKAMEZI") from a different vendor. */
function nameDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Paying a bill creates an expense linked to it ("Bill payment: <category>").
 * When that link is lost (the bill was re-created, or the link cleared), the
 * expense still pays the bill: without this match the bill would be settled
 * from itself AND the expense booked as a cost, counting the cash twice.
 *
 * A match needs: an unlinked expense whose notes start "Bill payment:", the
 * same amount as a PAID bill with no linked expense, and a date within 7 days
 * of the bill's payment date. Among several candidates the closest vendor
 * name, then the category named in the note, then the nearest date wins; each
 * expense pays at most one bill and each bill takes at most one expense.
 */
export function inferBillPayments(
  expenses: ProjectionInput['expenses'],
  bills: ProjectionInput['bills'],
  billIds: Set<string>,
): Map<string, string> {
  const linked = new Set(expenses.filter((e) => e.billId && billIds.has(e.billId)).map((e) => e.billId as string));
  const openBills = bills.filter(
    (b) => b.status === 'PAID' && b.paidAt && b.category !== 'TAX_REMITTANCE' && !linked.has(b.id),
  );
  const pairs: Array<{ e: string; b: string; score: number }> = [];
  for (const e of expenses) {
    if ((e.billId && billIds.has(e.billId)) || e.isPayrollExpense || e.isInternalTransfer) continue;
    const note = BILL_PAYMENT_NOTE.exec(e.notes ?? '');
    if (!note) continue;
    for (const b of openBills) {
      if (Math.round(num(b.amount)) !== Math.round(num(e.amount))) continue;
      const gap = Math.abs(e.date.getTime() - (b.paidAt as Date).getTime());
      if (gap > BILL_MATCH_WINDOW_MS) continue;
      const dist = nameDistance(normName(e.vendorName), normName(b.vendorName));
      const vendorScore = dist === 0 ? 3 : dist <= 2 ? 2 : 0;
      const categoryScore = normName(note[1]) === normName(b.category) ? 1 : 0;
      pairs.push({ e: e.id, b: b.id, score: vendorScore * 10 + categoryScore * 5 - gap / BILL_MATCH_WINDOW_MS });
    }
  }
  pairs.sort((x, y) => y.score - x.score || x.e.localeCompare(y.e) || x.b.localeCompare(y.b));
  const result = new Map<string, string>();
  const usedBills = new Set<string>();
  for (const p of pairs) {
    if (result.has(p.e) || usedBills.has(p.b)) continue;
    result.set(p.e, p.b);
    usedBills.add(p.b);
  }
  return result;
}

function billExpenseAccount(category: string): string {
  const key = (category ?? '').toUpperCase().replace(/[\s&-]+/g, '_');
  if (key in EXPENSE_ACCOUNT && key !== 'LOAN') return EXPENSE_ACCOUNT[key as ExpenseCategory];
  if (/RENT/.test(key)) return EXPENSE_ACCOUNT.RENT;
  if (/UTILIT|ELECTRIC|WATER|INTERNET/.test(key)) return EXPENSE_ACCOUNT.UTILITIES;
  if (/SOFTWARE|SUBSCRIPTION/.test(key)) return EXPENSE_ACCOUNT.SOFTWARE;
  if (/MARKETING|ADVERT/.test(key)) return EXPENSE_ACCOUNT.MARKETING;
  if (/TRAVEL|TRANSPORT|FUEL/.test(key)) return EXPENSE_ACCOUNT.TRAVEL;
  if (/OFFICE/.test(key)) return EXPENSE_ACCOUNT.OFFICE;
  if (/EQUIPMENT_RENT|RENTAL/.test(key)) return EXPENSE_ACCOUNT.EQUIPMENT_RENTAL;
  if (/SUPPLIER|PRODUCTION|VENDOR/.test(key)) return EXPENSE_ACCOUNT.SUPPLIER;
  return EXPENSE_ACCOUNT.OTHER;
}

export function invoiceIncomeCategory(inv: {
  incomeCategory: IncomeCategory | null;
  serviceType: string;
}): IncomeCategory {
  return inv.incomeCategory ?? incomeCategoryFromServiceType(inv.serviceType);
}

export function directIncomeCategory(di: {
  incomeCategory: IncomeCategory | null;
  category: string | null;
}): IncomeCategory {
  return di.incomeCategory ?? incomeCategoryFromLegacyText(di.category);
}

function inflowClass(cat: IncomeCategory): CashFlowClass {
  return cat === IncomeCategory.LOAN || cat === IncomeCategory.CAPITAL ? 'FINANCING' : 'OPERATING';
}

function inflowLabel(cat: IncomeCategory, fromClient: boolean): string {
  if (cat === IncomeCategory.LOAN) return 'Loans received';
  if (cat === IncomeCategory.CAPITAL) return 'Capital contributions';
  if (cat === IncomeCategory.OTHER_INFLOW) return 'Other cash inflows';
  return fromClient ? 'Receipts from clients' : 'Other business receipts';
}

// ─── Projection ────────────────────────────────────────────────

/**
 * Pure function: every financial source record → the balanced journal
 * entry it should currently be represented by. The sync service diffs this
 * against the posted ledger. No I/O here so the rules are unit-testable.
 */
export function projectLedger(input: ProjectionInput): DesiredEntry[] {
  const out: DesiredEntry[] = [];
  const ca = input.companyAccountIds;
  const push = (e: DesiredEntry) => {
    const lines = normaliseLines(e.lines);
    if (!lines.length) return;
    if (!isBalanced(lines)) {
      throw new Error(`Unbalanced ledger projection for ${e.sourceKey}`);
    }
    out.push({ ...e, lines });
  };

  const invoiceById = new Map(input.invoices.map((i) => [i.id, i]));

  // 1. Invoices issued — revenue & receivable recognised, VAT liability split out.
  for (const inv of input.invoices) {
    if (inv.status === 'DRAFT') continue;
    const cat = invoiceIncomeCategory(inv);
    const total = num(inv.total);
    const vat = num(inv.taxAmount);
    const credit = INCOME_CREDIT_ACCOUNT[cat];
    push({
      sourceType: 'INVOICE',
      sourceId: inv.id,
      sourceKey: `INVOICE:${inv.id}`,
      date: inv.sentAt ?? inv.createdAt,
      description: `Invoice ${inv.invoiceNumber}${inv.clientName ? ` — ${inv.clientName}` : ''}`,
      cashFlowClass: 'NONE',
      lines: [
        dr(ACC.AR, total, { clientId: inv.clientId, incomeCategory: cat }),
        cr(credit, total - vat, { clientId: inv.clientId, incomeCategory: cat }),
        cr(ACC.VAT_PAYABLE, vat, { clientId: inv.clientId, memo: 'Output VAT' }),
      ],
    });
  }

  // 2. Credit notes reverse revenue + VAT proportionally; refunds pay cash out.
  const creditedByInvoice = new Map<string, number>();
  for (const cn of input.creditNotes) {
    const inv = invoiceById.get(cn.invoiceId);
    if (!inv || inv.status === 'DRAFT' || cn.status === 'VOID') continue;
    const amount = num(cn.amount);
    creditedByInvoice.set(inv.id, (creditedByInvoice.get(inv.id) ?? 0) + amount);
    const total = num(inv.total);
    const vatShare = total > 0 ? num(inv.taxAmount) / total : 0;
    const cat = invoiceIncomeCategory(inv);
    const vatPart = r2(amount * vatShare);
    push({
      sourceType: 'CREDIT_NOTE',
      sourceId: cn.id,
      sourceKey: `CREDIT_NOTE:${cn.id}`,
      date: cn.issuedAt,
      description: `Credit note ${cn.creditNoteNumber} (invoice ${inv.invoiceNumber})`,
      cashFlowClass: 'NONE',
      lines: [
        dr(INCOME_CREDIT_ACCOUNT[cat], amount - vatPart, { clientId: inv.clientId, incomeCategory: cat }),
        dr(ACC.VAT_PAYABLE, vatPart, { clientId: inv.clientId, memo: 'Output VAT reversed' }),
        cr(ACC.AR, amount, { clientId: inv.clientId }),
      ],
    });
    if (cn.status === 'REFUND_PAID' && cn.refundPaidAt) {
      push({
        sourceType: 'CREDIT_NOTE_REFUND',
        sourceId: cn.id,
        sourceKey: `CREDIT_NOTE_REFUND:${cn.id}`,
        date: cn.refundPaidAt,
        description: `Refund paid — credit note ${cn.creditNoteNumber}`,
        cashFlowClass: 'OPERATING',
        cashFlowLabel: 'Refunds to clients',
        lines: [dr(ACC.AR, amount, { clientId: inv.clientId }), cr(ACC.BANK_UNASSIGNED, amount)],
      });
    }
  }

  // 3. Client payments: cash in, receivable down.
  const paidByInvoice = new Map<string, number>();
  for (const p of input.payments) {
    const inv = invoiceById.get(p.invoiceId);
    if (!inv) continue; // invoice deleted → its payments leave the ledger too
    const amount = num(p.amount);
    paidByInvoice.set(inv.id, (paidByInvoice.get(inv.id) ?? 0) + amount);
    const cat = invoiceIncomeCategory(inv);
    push({
      sourceType: 'PAYMENT',
      sourceId: p.id,
      sourceKey: `PAYMENT:${p.id}`,
      date: p.paidAt,
      description: `Payment — invoice ${inv.invoiceNumber}${inv.clientName ? ` (${inv.clientName})` : ''}`,
      cashFlowClass: inflowClass(cat),
      cashFlowLabel: inflowLabel(cat, true),
      lines: [
        dr(cashAccountFor(ca, p.accountId, p.method), amount, {
          incomeCategory: cat,
          clientId: inv.clientId,
        }),
        cr(ACC.AR, amount, { clientId: inv.clientId }),
      ],
    });
  }

  // 3b. Invoices marked PAID without (enough) payment records — e.g. imported
  // history, or invoices settled before payments were recorded in the system.
  // The invoice's own status is the evidence the money was received, so the
  // uncovered balance is settled on its paid date. Without this the amount
  // would stay in receivables forever and never reach cash.
  for (const inv of input.invoices) {
    if (inv.status !== 'PAID' || !inv.paidAt) continue;
    const remaining = r2(
      num(inv.total) - (paidByInvoice.get(inv.id) ?? 0) - (creditedByInvoice.get(inv.id) ?? 0),
    );
    if (remaining <= 0.005) continue;
    const cat = invoiceIncomeCategory(inv);
    push({
      sourceType: 'INVOICE_SETTLEMENT',
      sourceId: inv.id,
      sourceKey: `INVOICE_SETTLEMENT:${inv.id}`,
      date: inv.paidAt,
      description: `Settlement recorded on invoice ${inv.invoiceNumber} (no payment record)${inv.clientName ? ` — ${inv.clientName}` : ''}`,
      cashFlowClass: inflowClass(cat),
      cashFlowLabel: inflowLabel(cat, true),
      lines: [
        dr(ACC.BANK_UNASSIGNED, remaining, { incomeCategory: cat, clientId: inv.clientId }),
        cr(ACC.AR, remaining, { clientId: inv.clientId }),
      ],
    });
  }

  // 4. Write-offs: whatever was still owed becomes a bad-debt expense.
  for (const inv of input.invoices) {
    if (inv.status !== 'WRITTEN_OFF') continue;
    const remaining = r2(
      num(inv.total) - (paidByInvoice.get(inv.id) ?? 0) - (creditedByInvoice.get(inv.id) ?? 0),
    );
    if (remaining <= 0) continue;
    push({
      sourceType: 'INVOICE_WRITEOFF',
      sourceId: inv.id,
      sourceKey: `INVOICE_WRITEOFF:${inv.id}`,
      date: inv.writtenOffAt ?? inv.updatedAt,
      description: `Write-off — invoice ${inv.invoiceNumber}`,
      cashFlowClass: 'NONE',
      lines: [dr(ACC.BAD_DEBTS, remaining), cr(ACC.AR, remaining, { clientId: inv.clientId })],
    });
  }

  // 5. Direct income: revenue, loans (liability), capital (equity), other inflows.
  for (const di of input.directIncome) {
    if (di.isInternalTransfer) continue;
    const cat = directIncomeCategory(di);
    const amount = num(di.amount);
    const vat = isRevenueCategory(cat) ? Math.min(num(di.vatAmount), amount) : 0;
    push({
      sourceType: 'DIRECT_INCOME',
      sourceId: di.id,
      sourceKey: `DIRECT_INCOME:${di.id}`,
      date: di.date,
      description: `${INCOME_CATEGORY_LABELS[cat]} — ${di.description}`,
      cashFlowClass: inflowClass(cat),
      cashFlowLabel: inflowLabel(cat, !!di.clientId),
      lines: [
        dr(cashAccountFor(ca, di.accountId, di.paymentMethod), amount, {
          incomeCategory: cat,
          clientId: di.clientId,
        }),
        cr(INCOME_CREDIT_ACCOUNT[cat], amount - vat, { incomeCategory: cat, clientId: di.clientId }),
        cr(ACC.VAT_PAYABLE, vat, { memo: 'Output VAT', clientId: di.clientId }),
      ],
    });
  }

  // 6. Supplier bills: cost (or input VAT) recognised against accounts payable.
  // Instalment bills counted when paid post nothing themselves: their
  // payments go through as ordinary expenses (section 7).
  const costWhenPaidBills = new Set(input.bills.filter((b) => b.costWhenPaid).map((b) => b.id));
  const apBills = input.bills.filter((b) => !costWhenPaidBills.has(b.id));
  const billIds = new Set(apBills.map((b) => b.id));
  const billKindById = new Map(
    apBills.map((b) => [b.id, billKind(b.category, `${b.vendorName} ${b.notes ?? ''}`)] as const),
  );
  // A bill paid for equipment: when its payment expense is marked "asset
  // purchase", the bill is capitalised instead of expensed.
  const inferredBill = inferBillPayments(
    input.expenses.filter((e) => !(e.billId && costWhenPaidBills.has(e.billId))),
    apBills,
    billIds,
  );
  const linkedBillId = (e: (typeof input.expenses)[number]): string | undefined =>
    e.billId && billIds.has(e.billId) ? e.billId : inferredBill.get(e.id);
  const billAssetAccount = new Map<string, string>();
  // Equipment bought on credit (instalments): the bill itself is the asset.
  for (const b of apBills) {
    if (b.assetCategory) billAssetAccount.set(b.id, FIXED_ASSET_ACCOUNT[b.assetCategory]);
  }
  for (const e of input.expenses) {
    const bid = linkedBillId(e);
    if (bid && !billAssetAccount.has(bid) && e.classification === ExpenseClassification.ASSET_PURCHASE) {
      billAssetAccount.set(bid, FIXED_ASSET_ACCOUNT[e.assetCategory ?? AssetCategory.OTHER]);
    }
  }
  // What the linked payment expenses have already paid on each bill.
  const paidByExpense = new Map<string, number>();
  for (const e of input.expenses) {
    if (e.isInternalTransfer || e.isPayrollExpense) continue;
    const id = linkedBillId(e);
    if (id) paidByExpense.set(id, (paidByExpense.get(id) ?? 0) + num(e.amount));
  }
  for (const b of apBills) {
    // Tax remittances also create a PAID bill for the bills list; the ledger
    // posts them once, from the TaxPayment record (Dr VAT payable / Cr cash).
    if (b.category === 'TAX_REMITTANCE') continue;
    const amount = num(b.amount);
    const kind = b.assetCategory ? 'COST' : billKind(b.category, `${b.vendorName} ${b.notes ?? ''}`);
    const vat = kind === 'COST' && b.vatEligible ? Math.min(num(b.vatAmount), amount) : 0;
    const assetAccount = kind === 'COST' ? billAssetAccount.get(b.id) : undefined;
    const debitAccount = assetAccount
      ? assetAccount
      : kind === 'LOAN_REPAYMENT'
        ? ACC.LOANS
        : kind === 'CLIENT_REFUND'
          ? ACC.AR
          : kind === 'FINANCE_COST'
            ? ACC.FINANCE_COSTS
            : billExpenseAccount(b.category);
    const payClass = assetAccount ? ASSET_PAYMENT_CLASS : billPaymentClass(kind);
    push({
      sourceType: 'BILL',
      sourceId: b.id,
      sourceKey: `BILL:${b.id}`,
      date: b.billDate ?? b.createdAt,
      description:
        assetAccount
          ? `Asset purchase (bill) — ${b.vendorName}`
          : kind === 'LOAN_REPAYMENT'
          ? `Loan repayment due — ${b.vendorName}`
          : kind === 'CLIENT_REFUND'
            ? `Client refund due — ${b.vendorName}`
            : `Supplier bill — ${b.vendorName}`,
      cashFlowClass: 'NONE',
      lines: [
        dr(debitAccount, amount - vat),
        dr(ACC.VAT_RECOVERABLE, vat, { memo: 'Input VAT' }),
        cr(ACC.AP, amount),
      ],
    });
    // Paid bill whose linked payment expenses do not cover it (e.g. the
    // auto-expense failed): settle the rest of the payable from the bill
    // itself so AP never stays open.
    const unsettled = r2(amount - (paidByExpense.get(b.id) ?? 0));
    if (b.status === 'PAID' && b.paidAt && unsettled > 0.005) {
      push({
        sourceType: 'BILL_PAYMENT',
        sourceId: b.id,
        sourceKey: `BILL_PAYMENT:${b.id}`,
        date: b.paidAt,
        description: `Bill paid — ${b.vendorName}`,
        cashFlowClass: payClass.cashFlowClass,
        cashFlowLabel: payClass.cashFlowLabel,
        lines: [dr(ACC.AP, unsettled), cr(ACC.BANK_UNASSIGNED, unsettled)],
      });
    }
  }

  // 7. Expenses. Payroll expenses are posted from the payroll run itself
  //    (gross → liabilities) so they are skipped here to avoid double counting.
  for (const e of input.expenses) {
    if (e.isInternalTransfer || e.isPayrollExpense) continue;
    const amount = num(e.amount);
    const cash = cashAccountFor(ca, e.accountId, e.paymentMethod);
    const vat = e.inputVatEligible ? Math.min(num(e.inputVatAmount), amount) : 0;

    const billId = linkedBillId(e);
    if (billId) {
      const payClass =
        billAssetAccount.has(billId) && billKindById.get(billId) === 'COST'
          ? ASSET_PAYMENT_CLASS
          : billPaymentClass(billKindById.get(billId) ?? 'COST');
      push({
        sourceType: 'EXPENSE',
        sourceId: e.id,
        sourceKey: `EXPENSE:${e.id}`,
        date: e.date,
        description: `Bill payment — ${e.vendorName}`,
        cashFlowClass: payClass.cashFlowClass,
        cashFlowLabel: payClass.cashFlowLabel,
        lines: [dr(ACC.AP, amount), cr(cash, amount)],
      });
      continue;
    }
    if (e.category === ExpenseCategory.LOAN && FINANCE_COST_TEXT.test(`${e.vendorName} ${e.notes ?? ''}`)) {
      push({
        sourceType: 'EXPENSE',
        sourceId: e.id,
        sourceKey: `EXPENSE:${e.id}`,
        date: e.date,
        description: `Loan interest / fees — ${e.vendorName}`,
        cashFlowClass: 'OPERATING',
        cashFlowLabel: 'Loan interest & finance charges',
        lines: [dr(ACC.FINANCE_COSTS, amount), cr(cash, amount)],
      });
      continue;
    }
    if (e.category === ExpenseCategory.LOAN) {
      push({
        sourceType: 'EXPENSE',
        sourceId: e.id,
        sourceKey: `EXPENSE:${e.id}`,
        date: e.date,
        description: `Loan repayment — ${e.vendorName}`,
        cashFlowClass: 'FINANCING',
        cashFlowLabel: 'Loan repayments',
        lines: [dr(ACC.LOANS, amount), cr(cash, amount)],
      });
      continue;
    }
    if (e.classification === ExpenseClassification.ASSET_PURCHASE) {
      const assetAcc = FIXED_ASSET_ACCOUNT[e.assetCategory ?? AssetCategory.OTHER];
      push({
        sourceType: 'EXPENSE',
        sourceId: e.id,
        sourceKey: `EXPENSE:${e.id}`,
        date: e.date,
        description: `Asset purchase — ${e.vendorName}`,
        cashFlowClass: 'INVESTING',
        cashFlowLabel: 'Purchase of assets',
        lines: [
          dr(assetAcc, amount - vat),
          dr(ACC.VAT_RECOVERABLE, vat, { memo: 'Input VAT' }),
          cr(cash, amount),
        ],
      });
      continue;
    }
    push({
      sourceType: 'EXPENSE',
      sourceId: e.id,
      sourceKey: `EXPENSE:${e.id}`,
      date: e.date,
      description: `Expense — ${e.vendorName}`,
      cashFlowClass: 'OPERATING',
      cashFlowLabel: 'Operating expenses paid',
      lines: [
        dr(EXPENSE_ACCOUNT[e.category], amount - vat),
        dr(ACC.VAT_RECOVERABLE, vat, { memo: 'Input VAT' }),
        cr(cash, amount),
      ],
    });
  }

  // 8. Payroll runs: gross salary expense; deductions, advance recovery and
  //    net pay become liabilities / receivable settlement.
  for (const run of input.payrollRuns) {
    if (run.status !== 'PROCESSED' && run.status !== 'LOCKED') continue;
    const [y, m] = run.month.split('-').map(Number);
    const runDate = run.processedAt ?? new Date(Date.UTC(y, m, 0, 23, 59, 59));
    const lines: DesiredLine[] = [];
    let salaries = 0;
    let commissions = 0;
    let deductions = 0;
    let net = 0;
    for (const li of run.lineItems) {
      const gross = num(li.grossPay);
      const commission = num(li.commission);
      salaries += gross - commission;
      commissions += commission;
      const ded = num(li.taxDeduction) + num(li.otherDeductions);
      deductions += ded;
      const adv = num(li.advanceRecovery);
      if (adv > 0) {
        lines.push(
          cr(ACC.EMPLOYEE_ADVANCES, adv, {
            employeeId: li.employeeId,
            memo: `Advance recovered — ${li.employeeName}`,
          }),
        );
      }
      net += gross - ded - adv;
    }
    lines.unshift(dr(ACC.SALARIES, salaries), dr(ACC.COMMISSIONS, commissions));
    lines.push(cr(ACC.PAYROLL_DEDUCTIONS, deductions), cr(ACC.SALARIES_PAYABLE, net));
    push({
      sourceType: 'PAYROLL_RUN',
      sourceId: run.id,
      sourceKey: `PAYROLL_RUN:${run.id}`,
      date: runDate,
      description: `Payroll ${run.month}`,
      cashFlowClass: 'NONE',
      lines,
    });
    for (const li of run.lineItems) {
      if (li.paymentStatus !== 'PAID') continue;
      const netPay = r2(
        num(li.grossPay) - num(li.taxDeduction) - num(li.otherDeductions) - num(li.advanceRecovery),
      );
      push({
        sourceType: 'PAYROLL_PAYMENT',
        sourceId: li.id,
        sourceKey: `PAYROLL_PAYMENT:${li.id}`,
        date: li.paidAt ?? runDate,
        description: `Salary paid — ${li.employeeName} (${run.month})`,
        cashFlowClass: 'OPERATING',
        cashFlowLabel: 'Salaries paid',
        lines: [
          dr(ACC.SALARIES_PAYABLE, netPay, { employeeId: li.employeeId }),
          cr(ACC.BANK_UNASSIGNED, netPay),
        ],
      });
    }
  }

  // 9. Salary advances: receivable, NOT an expense.
  for (const a of input.advances) {
    if (!['PAID', 'PARTIALLY_RECOVERED', 'RECOVERED'].includes(a.status)) continue;
    const amount = num(a.amount);
    push({
      sourceType: 'SALARY_ADVANCE',
      sourceId: a.id,
      sourceKey: `SALARY_ADVANCE:${a.id}`,
      date: a.paymentDate ?? input.now,
      description: `Salary advance — ${a.employeeName}`,
      cashFlowClass: 'OPERATING',
      cashFlowLabel: 'Salary advances paid',
      lines: [
        dr(ACC.EMPLOYEE_ADVANCES, amount, { employeeId: a.employeeId }),
        cr(cashAccountFor(ca, a.paidFromAccountId, null), amount),
      ],
    });
  }
  for (const rec of input.advanceRecoveries) {
    if (rec.method !== 'CASH') continue; // payroll recoveries live in the payroll run entry
    const amount = num(rec.amount);
    push({
      sourceType: 'ADVANCE_REPAYMENT',
      sourceId: rec.id,
      sourceKey: `ADVANCE_REPAYMENT:${rec.id}`,
      date: rec.recoveredAt,
      description: 'Salary advance repaid in cash',
      cashFlowClass: 'OPERATING',
      cashFlowLabel: 'Salary advances repaid',
      lines: [
        dr(cashAccountFor(ca, rec.accountId, null), amount),
        cr(ACC.EMPLOYEE_ADVANCES, amount, { employeeId: rec.employeeId }),
      ],
    });
  }

  // 10. Reserve transfers — internal, never income or expense.
  for (const t of input.reserveTransactions) {
    const amount = num(t.amount);
    const reserve = reserveAccountCode(t.reserveAccountId);
    const operating = cashAccountFor(ca, t.companyAccountId, null);
    const deposit = t.type === 'DEPOSIT';
    push({
      sourceType: 'RESERVE_TRANSFER',
      sourceId: t.id,
      sourceKey: `RESERVE_TRANSFER:${t.id}`,
      date: t.transactionDate,
      description: `${deposit ? 'Transfer to' : 'Withdrawal from'} reserve "${t.reserveName}" — ${t.description}`,
      cashFlowClass: 'INTERNAL',
      cashFlowLabel: deposit ? 'Allocated to reserves' : 'Released from reserves',
      lines: deposit
        ? [dr(reserve, amount), cr(operating, amount)]
        : [dr(operating, amount), cr(reserve, amount)],
    });
  }

  // 11. Tax payments.
  for (const t of input.taxPayments) {
    const amount = num(t.amount);
    const debit =
      t.taxType === TaxType.VAT
        ? ACC.VAT_PAYABLE
        : t.taxType === TaxType.PAYE
          ? ACC.PAYROLL_DEDUCTIONS
          : ACC.OTHER_TAXES;
    push({
      sourceType: 'TAX_PAYMENT',
      sourceId: t.id,
      sourceKey: `TAX_PAYMENT:${t.id}`,
      date: t.paidAt,
      description: `${t.taxType} paid — ${t.authorityName}`,
      cashFlowClass: 'OPERATING',
      cashFlowLabel: t.taxType === TaxType.VAT ? 'VAT paid' : 'Taxes paid',
      lines: [dr(debit, amount), cr(cashAccountFor(ca, t.accountId, null), amount)],
    });
  }

  // 12. Fixed assets: direct registrations, monthly depreciation, disposals.
  for (const a of input.assets) {
    const cost = num(a.purchaseValue);
    const assetAcc = FIXED_ASSET_ACCOUNT[a.category];
    const accDep = ACCUM_DEPRECIATION_ACCOUNT[a.category];
    // Bought through an expense or a supplier bill: that record posts the purchase.
    if (!a.expenseId && !a.billId) {
      const funded = a.fundingAccountId && ca.has(a.fundingAccountId);
      push({
        sourceType: 'FIXED_ASSET',
        sourceId: a.id,
        sourceKey: `FIXED_ASSET:${a.id}`,
        date: a.purchaseDate,
        description: `Asset registered — ${a.name}`,
        cashFlowClass: funded ? 'INVESTING' : 'OPENING',
        cashFlowLabel: funded ? 'Purchase of assets' : null,
        lines: [
          dr(assetAcc, cost),
          cr(funded ? companyAccountCode(a.fundingAccountId as string) : ACC.OPENING_EQUITY, cost),
        ],
      });
    }
    const schedule = depreciationSchedule(
      {
        purchaseValue: cost,
        salvageValue: num(a.salvageValue),
        purchaseDate: a.purchaseDate,
        usefulLifeMonths: a.usefulLifeMonths,
        depreciationMethod: a.depreciationMethod,
        disposedAt: a.disposedAt,
      },
      input.now,
    );
    for (const p of schedule) {
      push({
        sourceType: 'DEPRECIATION',
        sourceId: a.id,
        sourceKey: `DEPRECIATION:${a.id}:${p.month}`,
        date: p.periodEnd,
        description: `Depreciation ${p.month} — ${a.name}`,
        cashFlowClass: 'NONE',
        lines: [dr(ACC.DEPRECIATION, p.charge), cr(accDep, p.charge)],
      });
    }
    if (a.status === 'DISPOSED' && a.disposedAt) {
      const accumulated = schedule.length ? schedule[schedule.length - 1].accumulated : 0;
      const proceeds = num(a.disposalValue);
      const book = r2(cost - accumulated);
      const gain = r2(proceeds - book);
      push({
        sourceType: 'ASSET_DISPOSAL',
        sourceId: a.id,
        sourceKey: `ASSET_DISPOSAL:${a.id}`,
        date: a.disposedAt,
        description: `Asset disposed — ${a.name}`,
        cashFlowClass: 'INVESTING',
        cashFlowLabel: 'Proceeds from asset disposals',
        lines: [
          dr(cashAccountFor(ca, a.disposalAccountId, null), proceeds),
          dr(accDep, accumulated),
          cr(assetAcc, cost),
          gain >= 0 ? cr(ACC.DISPOSAL_GAIN, gain) : dr(ACC.DISPOSAL_LOSS, -gain),
        ],
      });
    }
  }

  // 13. Opening balances of company bank / mobile-money accounts.
  for (const acct of input.companyAccounts) {
    const ob = num(acct.openingBalance);
    if (ob === 0) continue;
    push({
      sourceType: 'OPENING_BALANCE',
      sourceId: acct.id,
      sourceKey: `OPENING_BALANCE:${acct.id}`,
      date: acct.openingBalanceDate ?? acct.createdAt,
      description: `Opening balance — ${acct.name}`,
      cashFlowClass: 'OPENING',
      lines: [dr(companyAccountCode(acct.id), ob), cr(ACC.OPENING_EQUITY, ob)],
    });
  }

  // 14. Manual journals.
  for (const mj of input.manualJournals) {
    const raw = Array.isArray(mj.lines) ? (mj.lines as Array<Record<string, unknown>>) : [];
    const lines = raw.map((l) => ({
      accountCode: String(l.accountCode ?? ''),
      debit: Number(l.debit ?? 0),
      credit: Number(l.credit ?? 0),
      memo: (l.memo as string | undefined) ?? null,
    }));
    if (!lines.length || !isBalanced(normaliseLines(lines))) continue; // validated at write time
    push({
      sourceType: 'MANUAL_JOURNAL',
      sourceId: mj.id,
      sourceKey: `MANUAL_JOURNAL:${mj.id}`,
      date: mj.date,
      description: mj.description,
      cashFlowClass: 'ADJUSTMENT',
      cashFlowLabel: 'Manual adjustments',
      lines,
    });
  }

  // 15. Legacy manual balance-sheet entries are point-in-time snapshots per
  //     label ("latest wins"). Post each version as the delta from the
  //     previous one so the ledger balance equals the latest snapshot.
  const groups = new Map<string, typeof input.balanceSheetEntries>();
  for (const b of input.balanceSheetEntries) {
    const key = `${b.type}|${b.label.trim().toLowerCase()}`;
    const g = groups.get(key) ?? [];
    g.push(b);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    g.sort((a, b) => a.asOfDate.getTime() - b.asOfDate.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
    let prev = 0;
    for (const b of g) {
      const delta = r2(num(b.amount) - prev);
      prev = num(b.amount);
      const isAsset = b.type === BalanceSheetType.ASSET;
      const code = manualAccountCode(isAsset ? 'ASSET' : 'LIABILITY', b.label);
      push({
        sourceType: 'BALANCE_SHEET_ENTRY',
        sourceId: b.id,
        sourceKey: `BALANCE_SHEET_ENTRY:${b.id}`,
        date: b.asOfDate,
        description: `${isAsset ? 'Asset' : 'Liability'} balance — ${b.label}`,
        cashFlowClass: 'OPENING',
        lines: isAsset
          ? [dr(code, delta, { memo: b.label }), cr(ACC.OPENING_EQUITY, delta)]
          : [dr(ACC.OPENING_EQUITY, delta), cr(code, delta, { memo: b.label })],
      });
    }
  }

  return input.cutoff ? applyCutoff(out, input.cutoff) : out;
}

/** Source types never collapsed by the cutoff: they ARE opening figures / explicit adjustments. */
const CUTOFF_KEEP_SOURCE_TYPES = new Set(['OPENING_BALANCE', 'MANUAL_JOURNAL']);

/** Operating cash accounts: their pre-cutoff history is replaced by the real
 *  balances finance enters as company-account opening balances. */
const isOperatingCashCode = (code: string) =>
  code === ACC.CASH_ON_HAND || code === ACC.BANK_UNASSIGNED || code.startsWith('BANK:');
/** Revenue (4xxx) and expense (5xxx) accounts: pre-cutoff results go to opening equity. */
const isProfitAndLossCode = (code: string) => /^[45]\d{3}$/.test(code);

/**
 * Respect the pre-migration cutoff (the same setting that filters the Finance
 * and CEO dashboards). Every entry dated before the cutoff is removed and
 * replaced by ONE carried-forward entry dated just before the cutoff, which
 * keeps what was still open at that moment:
 *  - receivables, payables, loans, VAT, staff advances, reserves, fixed assets
 *    and accumulated depreciation are carried forward at their net balance,
 *    so a payment after the cutoff against an older invoice clears it;
 *  - operating cash (cash on hand / bank / mobile money) is NOT carried: the
 *    real balances on the cutoff date are entered as company-account opening
 *    balances;
 *  - pre-cutoff revenue and expenses are not reported; the difference is
 *    absorbed by Opening balances (pre-system equity).
 * Company-account opening balances and manual journals are kept as entered.
 */
export function applyCutoff(entries: DesiredEntry[], cutoff: Date): DesiredEntry[] {
  const kept: DesiredEntry[] = [];
  const carried = new Map<string, number>();
  for (const e of entries) {
    if (e.date >= cutoff || CUTOFF_KEEP_SOURCE_TYPES.has(e.sourceType)) {
      kept.push(e);
      continue;
    }
    for (const l of e.lines) {
      if (isOperatingCashCode(l.accountCode) || isProfitAndLossCode(l.accountCode)) continue;
      carried.set(l.accountCode, (carried.get(l.accountCode) ?? 0) + l.debit - l.credit);
    }
  }
  const lines: DesiredLine[] = [];
  let net = 0;
  for (const [code, bal] of [...carried.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const v = r2(bal);
    if (Math.abs(v) < 0.005) continue;
    net += v;
    lines.push(v > 0 ? dr(code, v) : cr(code, -v));
  }
  if (lines.length) {
    const balancing = r2(net);
    if (balancing > 0) lines.push(cr(ACC.OPENING_EQUITY, balancing, { memo: 'Pre-cutoff net position' }));
    else if (balancing < 0) lines.push(dr(ACC.OPENING_EQUITY, -balancing, { memo: 'Pre-cutoff net position' }));
    const normalised = normaliseLines(lines);
    if (normalised.length && isBalanced(normalised)) {
      const day = cutoff.toISOString().slice(0, 10);
      kept.push({
        sourceType: 'CUTOFF_CARRY_FORWARD',
        sourceId: day,
        sourceKey: 'CUTOFF_CARRY_FORWARD',
        date: new Date(cutoff.getTime() - 1),
        description: `Balances carried forward at the data cutoff (${day})`,
        cashFlowClass: 'OPENING',
        lines: normalised,
      });
    }
  }
  return kept;
}

/** Stable fingerprint: date + cash-flow class + sorted lines. */
export function fingerprintEntry(e: Pick<DesiredEntry, 'date' | 'cashFlowClass' | 'lines'>): string {
  const lines = [...e.lines]
    .map(
      (l) =>
        `${l.accountCode}|${l.debit.toFixed(2)}|${l.credit.toFixed(2)}|${l.incomeCategory ?? ''}|${l.clientId ?? ''}|${l.employeeId ?? ''}`,
    )
    .sort();
  return `${e.date.toISOString()}#${e.cashFlowClass}#${lines.join(';')}`;
}
