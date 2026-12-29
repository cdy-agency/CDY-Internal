import { DesiredEntry, ProjectionInput, projectLedger } from './ledger-projection';
import { ACC } from './chart-of-accounts';
import { computeVat } from '../common/vat.util';
import { depreciationSchedule } from './depreciation.util';

const d = (s: string) => new Date(`${s}T12:00:00.000Z`);
const REVENUE_CODES = ['4000', '4010', '4020', '4030', '4040'];

function emptyInput(now = d('2026-06-30')): ProjectionInput {
  return {
    now,
    companyAccountIds: new Set(['bank1']),
    invoices: [],
    payments: [],
    creditNotes: [],
    directIncome: [],
    expenses: [],
    bills: [],
    payrollRuns: [],
    advances: [],
    advanceRecoveries: [],
    reserveTransactions: [],
    taxPayments: [],
    assets: [],
    companyAccounts: [],
    manualJournals: [],
    balanceSheetEntries: [],
  };
}

/** Natural debit-minus-credit balance per account code. */
function balances(entries: DesiredEntry[]) {
  const b = new Map<string, number>();
  for (const e of entries) {
    for (const l of e.lines) b.set(l.accountCode, (b.get(l.accountCode) ?? 0) + l.debit - l.credit);
  }
  return (code: string) => Math.round((b.get(code) ?? 0) * 100) / 100;
}
const revenue = (entries: DesiredEntry[]) => {
  const bal = balances(entries);
  return 0 - REVENUE_CODES.reduce((s, c) => s + bal(c), 0) + 0;
};
const expenseTotal = (entries: DesiredEntry[]) =>
  entries.flatMap((e) => e.lines).filter((l) => l.accountCode.startsWith('5')).reduce((s, l) => s + l.debit - l.credit, 0);

function expectBalanced(entries: DesiredEntry[]) {
  for (const e of entries) {
    const dr = e.lines.reduce((s, l) => s + l.debit, 0);
    const cr = e.lines.reduce((s, l) => s + l.credit, 0);
    expect(Math.abs(dr - cr)).toBeLessThan(0.005);
  }
}

const baseExpense = {
  vendorName: 'Vendor',
  category: 'OFFICE' as never,
  classification: 'OPERATING_EXPENSE' as never,
  inputVatAmount: 0,
  inputVatEligible: false,
  paymentMethod: 'BANK_TRANSFER' as never,
  accountId: null,
  billId: null,
  isPayrollExpense: false,
  isInternalTransfer: false,
};

describe('computeVat', () => {
  it('adds VAT on top for exclusive pricing', () => {
    expect(computeVat(500000, 18, false)).toEqual({ net: 500000, rate: 18, vat: 90000, gross: 590000 });
  });
  it('backs VAT out of inclusive prices without charging it twice', () => {
    expect(computeVat(590000, 18, true)).toEqual({ net: 500000, rate: 18, vat: 90000, gross: 590000 });
  });
  it('always reconciles net + vat = gross to the cent', () => {
    for (const amt of [1, 99.99, 1234.57, 333333.33]) {
      const v = computeVat(amt, 18, true);
      expect(Math.round((v.net + v.vat) * 100)).toBe(Math.round(v.gross * 100));
    }
  });
});

describe('projectLedger', () => {
  it('posts an invoice net to revenue and VAT to VAT payable (VAT is not revenue)', () => {
    const input = emptyInput();
    input.invoices.push({
      id: 'inv1',
      invoiceNumber: 'INV-1',
      clientId: 'c1',
      status: 'SENT',
      serviceType: 'retainer',
      incomeCategory: null,
      subtotal: 500000,
      taxAmount: 90000,
      total: 590000,
      sentAt: d('2026-03-01'),
      createdAt: d('2026-03-01'),
      writtenOffAt: null,
      updatedAt: d('2026-03-01'),
    });
    input.payments.push({ id: 'p1', invoiceId: 'inv1', amount: 590000, method: 'BANK_TRANSFER' as never, accountId: 'bank1', paidAt: d('2026-03-10') });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(revenue(entries)).toBe(500000);
    expect(bal('4000')).toBe(-500000); // retainer revenue
    expect(bal(ACC.VAT_PAYABLE)).toBe(-90000);
    expect(bal(ACC.AR)).toBe(0); // fully paid
    expect(bal('BANK:bank1')).toBe(590000);
  });

  it('settles a PAID invoice that has no payment record on its paid date', () => {
    const input = emptyInput();
    const base = {
      clientId: 'c1',
      serviceType: 'historical_import',
      incomeCategory: null,
      subtotal: 300000,
      taxAmount: 0,
      total: 300000,
      sentAt: d('2025-06-01'),
      createdAt: d('2025-06-01'),
      writtenOffAt: null,
      updatedAt: d('2025-06-10'),
    };
    // Fully unpaid in the payments table, marked PAID.
    input.invoices.push({ ...base, id: 'h1', invoiceNumber: 'H-1', status: 'PAID', paidAt: d('2025-06-10') });
    // Partly recorded: only the uncovered 100k is settled.
    input.invoices.push({ ...base, id: 'h2', invoiceNumber: 'H-2', status: 'PAID', paidAt: d('2025-06-12') });
    input.payments.push({ id: 'p2', invoiceId: 'h2', amount: 200000, method: 'BANK_TRANSFER' as never, accountId: 'bank1', paidAt: d('2025-06-12') });
    // Genuinely open invoice stays in receivables.
    input.invoices.push({ ...base, id: 'h3', invoiceNumber: 'H-3', status: 'OVERDUE', paidAt: null });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    const settlements = entries.filter((e) => e.sourceType === 'INVOICE_SETTLEMENT');
    expect(settlements.map((e) => e.sourceId).sort()).toEqual(['h1', 'h2']);
    expect(settlements.find((e) => e.sourceId === 'h1')!.date).toEqual(d('2025-06-10'));
    expect(bal(ACC.AR)).toBe(300000); // only h3
    expect(bal(ACC.BANK_UNASSIGNED)).toBe(400000); // 300k + 100k
    expect(bal('BANK:bank1')).toBe(200000);
    expect(revenue(entries)).toBe(900000);
  });

  it('treats loans as liabilities and capital as equity, never revenue', () => {
    const input = emptyInput();
    const di = {
      description: 'x',
      clientId: null,
      vatAmount: 0,
      paymentMethod: 'BANK_TRANSFER' as never,
      accountId: 'bank1',
      category: null,
      isInternalTransfer: false,
      date: d('2026-02-01'),
    };
    input.directIncome.push({ ...di, id: 'l1', amount: 1000000, incomeCategory: 'LOAN' as never });
    input.directIncome.push({ ...di, id: 'k1', amount: 2000000, incomeCategory: 'CAPITAL' as never });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(revenue(entries)).toBe(0);
    expect(bal(ACC.LOANS)).toBe(-1000000);
    expect(bal(ACC.CAPITAL)).toBe(-2000000);
    expect(bal('BANK:bank1')).toBe(3000000);
  });

  it('posts reserve transfers as internal movements with no income or expense', () => {
    const input = emptyInput();
    input.reserveTransactions.push(
      { id: 'r1', reserveAccountId: 'rsv', reserveName: 'Tax', type: 'DEPOSIT', amount: 300000, companyAccountId: 'bank1', transactionDate: d('2026-04-01'), description: 'Set aside' },
      { id: 'r2', reserveAccountId: 'rsv', reserveName: 'Tax', type: 'WITHDRAWAL', amount: 100000, companyAccountId: 'bank1', transactionDate: d('2026-04-15'), description: 'Use' },
    );
    // A legacy reserve-deposit Expense row flagged as internal must be ignored.
    input.expenses.push({ ...baseExpense, id: 'legacy', amount: 300000, isInternalTransfer: true, date: d('2026-04-01') });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(entries.every((e) => e.sourceType !== 'EXPENSE')).toBe(true);
    expect(entries.filter((e) => e.sourceType === 'RESERVE_TRANSFER').every((e) => e.cashFlowClass === 'INTERNAL')).toBe(true);
    expect(bal('RSV:rsv')).toBe(200000);
    expect(bal('BANK:bank1')).toBe(-200000);
    expect(expenseTotal(entries)).toBe(0);
    expect(revenue(entries)).toBe(0);
  });

  it('books a salary advance as a receivable and recovers it through payroll without a second expense', () => {
    const input = emptyInput();
    input.advances.push({ id: 'a1', employeeId: 'u1', employeeName: 'Emp', amount: 100000, status: 'RECOVERED', paymentDate: d('2026-05-05'), paidFromAccountId: 'bank1' });
    input.payrollRuns.push({
      id: 'run1',
      month: '2026-05',
      status: 'PROCESSED',
      processedAt: d('2026-05-31'),
      lineItems: [
        {
          id: 'li1',
          employeeId: 'u1',
          employeeName: 'Emp',
          baseSalary: 500000,
          bonus: 0,
          commission: 0,
          grossPay: 500000,
          taxDeduction: 50000,
          otherDeductions: 0,
          advanceRecovery: 100000,
          netPay: 350000,
          paymentStatus: 'PAID',
          paidAt: d('2026-05-31'),
        },
      ],
    });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(expenseTotal(entries)).toBe(500000); // gross salary expensed once; the advance never is
    expect(bal(ACC.EMPLOYEE_ADVANCES)).toBe(0); // paid then fully recovered
    expect(bal(ACC.SALARIES_PAYABLE)).toBe(0); // net paid
    expect(bal(ACC.PAYROLL_DEDUCTIONS)).toBe(-50000);
    expect(bal('BANK:bank1')).toBe(-100000);
    expect(bal(ACC.BANK_UNASSIGNED)).toBe(-350000);
  });

  it('capitalises an asset purchase and depreciates it monthly instead of expensing it', () => {
    const input = emptyInput(d('2026-12-31'));
    input.expenses.push({
      ...baseExpense,
      id: 'e1',
      category: 'EQUIPMENT' as never,
      classification: 'ASSET_PURCHASE' as never,
      assetCategory: 'EQUIPMENT_MACHINERY' as never,
      amount: 1200000,
      accountId: 'bank1',
      date: d('2026-01-10'),
    });
    input.assets.push({
      id: 'fa1',
      name: 'Camera',
      category: 'EQUIPMENT_MACHINERY' as never,
      purchaseValue: 1200000,
      salvageValue: 0,
      purchaseDate: d('2026-01-10'),
      usefulLifeMonths: 12,
      depreciationMethod: 'STRAIGHT_LINE' as never,
      expenseId: 'e1',
      fundingAccountId: 'bank1',
      status: 'ACTIVE',
      disposedAt: null,
      disposalValue: null,
      disposalAccountId: null,
    });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(bal('1500')).toBe(1200000);
    expect(bal('1590')).toBe(-1200000);
    expect(bal(ACC.DEPRECIATION)).toBe(1200000);
    expect(entries.filter((e) => e.sourceType.startsWith('DEPRECIATION')).length).toBe(12);
    // The only expense is depreciation; the purchase itself is not expensed.
    expect(expenseTotal(entries)).toBe(1200000);
  });

  it('splits recoverable input VAT from an operating expense', () => {
    const input = emptyInput();
    input.expenses.push({ ...baseExpense, id: 'e2', amount: 118000, inputVatAmount: 18000, inputVatEligible: true, accountId: 'bank1', date: d('2026-03-03') });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(bal(ACC.VAT_RECOVERABLE)).toBe(18000);
    expect(expenseTotal(entries)).toBe(100000);
  });

  it('does not double count tax remittance bills (posted once from the tax payment)', () => {
    const input = emptyInput();
    input.taxPayments.push({ id: 't1', taxType: 'VAT' as never, authorityName: 'RRA', amount: 90000, accountId: 'bank1', paidAt: d('2026-04-15') });
    input.bills.push({ id: 'b1', vendorName: 'RRA', category: 'TAX_REMITTANCE', amount: 90000, vatAmount: 0, vatEligible: false, status: 'PAID', paidAt: d('2026-04-15'), createdAt: d('2026-04-15') });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(bal(ACC.VAT_PAYABLE)).toBe(90000);
    expect(bal('BANK:bank1')).toBe(-90000);
    expect(expenseTotal(entries)).toBe(0);
  });

  it('books LOAN bills as loan repayments, interest as a finance cost, and REFUND bills as client refunds', () => {
    const input = emptyInput();
    const bill = (id: string, vendorName: string, category: string, amount: number) => ({
      id, vendorName, category, amount, vatAmount: 0, vatEligible: false, status: 'PAID', paidAt: d('2026-05-10'), createdAt: d('2026-05-01'),
    });
    input.bills.push(
      bill('b1', 'MTN loan', 'LOAN', 280000),
      bill('b2', 'MTN loan interest', 'LOAN', 30000),
      bill('b3', 'Refund — client', 'REFUND', 50000),
      bill('b4', 'Printer paper', 'OFFICE', 10000),
    );
    // b1 and b3 paid through the auto-created expense; b2 and b4 settled from the bill itself.
    input.expenses.push(
      { ...baseExpense, id: 'e1', vendorName: 'MTN loan', category: 'SUPPLIER' as never, amount: 280000, billId: 'b1', notes: 'Bill payment: LOAN', accountId: 'bank1', date: d('2026-05-10') },
      { ...baseExpense, id: 'e3', vendorName: 'Refund — client', category: 'SUPPLIER' as never, amount: 50000, billId: 'b3', notes: 'Bill payment: REFUND', accountId: 'bank1', date: d('2026-05-10') },
      { ...baseExpense, id: 'e5', vendorName: 'Copedu', category: 'LOAN' as never, amount: 15000, notes: 'Loan interest for 2 weeks', accountId: 'bank1', date: d('2026-05-12') },
    );
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(bal(ACC.LOANS)).toBe(280000); // loan owed goes down
    expect(bal(ACC.FINANCE_COSTS)).toBe(45000); // 30k interest bill + 15k interest expense
    expect(bal(ACC.AR)).toBe(50000); // refund settles the client's credit balance
    expect(bal('5120')).toBe(10000); // an ordinary bill is still a cost
    expect(bal('5190')).toBe(0);
    expect(expenseTotal(entries)).toBe(55000); // only interest + the real office cost
    expect(bal(ACC.AP)).toBe(0);
    const loanPay = entries.find((e) => e.sourceKey === 'EXPENSE:e1');
    expect(loanPay?.cashFlowClass).toBe('FINANCING');
  });

  it('capitalises equipment paid through a bill when the payment is marked as an asset purchase', () => {
    const input = emptyInput();
    input.bills.push({ id: 'b1', vendorName: 'Camera shop', category: 'SUPPLIER', amount: 1600000, vatAmount: 0, vatEligible: false, status: 'PAID', paidAt: d('2026-05-10'), createdAt: d('2026-05-01') });
    input.expenses.push({ ...baseExpense, id: 'e1', vendorName: 'Camera shop', category: 'SUPPLIER' as never, classification: 'ASSET_PURCHASE' as never, assetCategory: 'EQUIPMENT_MACHINERY' as never, amount: 1600000, billId: 'b1', accountId: 'bank1', date: d('2026-05-10') });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(bal('1500')).toBe(1600000);
    expect(bal('5140')).toBe(0);
    expect(bal(ACC.AP)).toBe(0);
    expect(bal('BANK:bank1')).toBe(-1600000);
    expect(entries.find((e) => e.sourceKey === 'EXPENSE:e1')?.cashFlowClass).toBe('INVESTING');
  });

  it('books a machine bought on instalments as an asset at full price, owed to the supplier, paid down by each instalment', () => {
    const input = emptyInput(d('2026-06-30'));
    // 3,000,000 machine received 10 Apr, recorded 12 Apr; 2 of 3 instalments paid.
    input.bills.push({
      id: 'b1', vendorName: 'Machine supplier', category: 'EQUIPMENT', amount: 3000000, vatAmount: 0, vatEligible: false,
      status: 'PARTIALLY_PAID', paidAt: null, createdAt: d('2026-04-12'), billDate: d('2026-04-10'),
      assetCategory: 'EQUIPMENT_MACHINERY' as never,
    });
    input.assets.push({
      id: 'fa1', name: 'Printing machine', category: 'EQUIPMENT_MACHINERY' as never, purchaseValue: 3000000, salvageValue: 0,
      purchaseDate: d('2026-04-10'), usefulLifeMonths: 30, depreciationMethod: 'STRAIGHT_LINE' as never,
      expenseId: null, billId: 'b1', fundingAccountId: null, status: 'ACTIVE', disposedAt: null, disposalValue: null, disposalAccountId: null,
    });
    const pay = (id: string, date: string) => ({
      ...baseExpense, id, vendorName: 'Machine supplier', category: 'SUPPLIER' as never, classification: 'ASSET_PURCHASE' as never,
      amount: 1000000, billId: 'b1', accountId: 'bank1', notes: 'Bill payment: EQUIPMENT (instalment payment)', date: d(date),
    });
    input.expenses.push(pay('e1', '2026-04-10'), pay('e2', '2026-05-10'));
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(bal('1500')).toBe(3000000); // full price in the asset register
    expect(bal(ACC.AP)).toBe(-1000000); // one instalment still owed
    expect(bal('BANK:bank1')).toBe(-2000000);
    expect(bal(ACC.OPENING_EQUITY)).toBe(0); // not registered as an owned-before asset
    // Only depreciation hits profit: Apr–Jun = 3 months of 100,000.
    expect(expenseTotal(entries)).toBe(300000);
    expect(bal(ACC.DEPRECIATION)).toBe(300000);
    const billEntry = entries.find((e) => e.sourceKey === 'BILL:b1');
    expect(billEntry?.date).toEqual(d('2026-04-10'));
    expect(billEntry?.lines.find((l) => l.accountCode === '1500')?.debit).toBe(3000000);
    expect(entries.find((e) => e.sourceKey === 'EXPENSE:e2')?.cashFlowClass).toBe('INVESTING');
    expect(entries.some((e) => e.sourceKey === 'FIXED_ASSET:fa1')).toBe(false);
  });

  it('counts each instalment of a purchase as a running cost on the day it is paid', () => {
    const input = emptyInput(d('2026-06-30'));
    // 3,000,000 in 3 instalments, 2 paid; recorded on 10 Apr.
    input.bills.push({
      id: 'b1', vendorName: 'Machine supplier', category: 'SUPPLIER', amount: 3000000, vatAmount: 0, vatEligible: false,
      status: 'PARTIALLY_PAID', paidAt: null, createdAt: d('2026-04-10'), billDate: d('2026-04-10'), costWhenPaid: true,
    });
    const pay = (id: string, date: string) => ({
      ...baseExpense, id, vendorName: 'Machine supplier', category: 'SUPPLIER' as never,
      amount: 1000000, billId: 'b1', accountId: 'bank1', notes: 'Bill payment: SUPPLIER (instalment payment)', date: d(date),
    });
    input.expenses.push(pay('e1', '2026-04-10'), pay('e2', '2026-06-10'));
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(entries.some((e) => e.sourceKey === 'BILL:b1')).toBe(false);
    expect(bal(ACC.AP)).toBe(0); // nothing owed in the books
    expect(expenseTotal(entries)).toBe(2000000); // only what was paid
    expect(bal('BANK:bank1')).toBe(-2000000);
    expect(entries.find((e) => e.sourceKey === 'EXPENSE:e2')?.date).toEqual(d('2026-06-10'));
  });

  it('settles only the unpaid rest of a paid bill whose linked payments do not cover it', () => {
    const input = emptyInput();
    input.bills.push({ id: 'b1', vendorName: 'Printer', category: 'OFFICE', amount: 100000, vatAmount: 0, vatEligible: false, status: 'PAID', paidAt: d('2026-05-20'), createdAt: d('2026-05-01') });
    input.expenses.push({ ...baseExpense, id: 'e1', vendorName: 'Printer', category: 'SUPPLIER' as never, amount: 40000, billId: 'b1', accountId: 'bank1', date: d('2026-05-05') });
    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    expect(bal(ACC.AP)).toBe(0);
    expect(bal('BANK:bank1')).toBe(-40000);
    expect(bal(ACC.BANK_UNASSIGNED)).toBe(-60000);
  });

  it('treats an unlinked "Bill payment:" expense as the payment of its bill (no double count)', () => {
    const input = emptyInput();
    const bill = (id: string, vendorName: string, category: string, amount: number, paidAt: string) => ({
      id, vendorName, category, amount, vatAmount: 0, vatEligible: false, status: 'PAID', paidAt: d(paidAt), createdAt: d(paidAt),
    });
    input.bills.push(
      bill('b1', 'UUKAMEZI', 'SUPPLIER', 1020000, '2026-11-05'), // vendor typo on the bill
      bill('b2', 'office utensils', 'Utilities', 10000, '2026-07-01'), // two 10k bills the same day,
      bill('b3', 'Electricity', 'OFFICE', 10000, '2026-07-01'), //       only one 10k payment
      bill('b4', 'MTN loan', 'LOAN', 20000, '2026-08-25'), // paid, but no expense of that amount
    );
    input.expenses.push(
      { ...baseExpense, id: 'e1', vendorName: 'UMUKAMEZI', category: 'SUPPLIER' as never, amount: 1020000, notes: 'Bill payment: SUPPLIER', accountId: 'bank1', date: d('2026-11-05') },
      { ...baseExpense, id: 'e2', vendorName: 'Electricity', category: 'UTILITIES' as never, amount: 10000, notes: 'Bill payment: Utilities', accountId: 'bank1', date: d('2026-07-01') },
      { ...baseExpense, id: 'e3', vendorName: 'MTN loan', category: 'LOAN' as never, amount: 200000, notes: 'Bill payment: LOAN', accountId: 'bank1', date: d('2026-08-25') },
      // A real cost whose note merely mentions a bill, far from any bill date: stays a cost.
      { ...baseExpense, id: 'e4', vendorName: 'UMUKAMEZI', category: 'SUPPLIER' as never, amount: 1020000, notes: 'Bill payment: SUPPLIER', accountId: 'bank1', date: d('2026-12-20') },
    );
    const entries = projectLedger(input);
    expectBalanced(entries);
    const keys = new Set(entries.map((e) => e.sourceKey));
    expect(keys.has('BILL_PAYMENT:b1')).toBe(false); // paid by e1
    expect(keys.has('BILL_PAYMENT:b3')).toBe(false); // e2 goes to the same-vendor bill
    expect(keys.has('BILL_PAYMENT:b2')).toBe(true); // the other 10k bill still settles itself
    expect(keys.has('BILL_PAYMENT:b4')).toBe(true); // 200k expense does not match a 20k bill
    expect(entries.find((e) => e.sourceKey === 'EXPENSE:e1')?.description).toBe('Bill payment — UMUKAMEZI');
    const bal = balances(entries);
    expect(bal(ACC.AP)).toBe(0);
    // Cash out: e1 1,020,000 + e2 10,000 + e3 200,000 + e4 1,020,000 + b2 10,000 + b4 20,000
    expect(bal('BANK:bank1') + bal(ACC.BANK_UNASSIGNED)).toBe(-2280000);
  });

  it('keeps the books balanced (Assets = Liabilities + Equity) and is deterministic', () => {
    const input = emptyInput();
    input.companyAccounts.push({ id: 'bank1', name: 'BK', openingBalance: 1000000, openingBalanceDate: d('2026-01-01'), createdAt: d('2026-01-01') });
    input.expenses.push({ ...baseExpense, id: 'e3', amount: 50000, accountId: 'bank1', date: d('2026-02-02') });
    const a = projectLedger(input);
    const b = projectLedger(input);
    expect(a.map((e) => e.sourceKey)).toEqual(b.map((e) => e.sourceKey));
    const total = a.flatMap((e) => e.lines).reduce((s, l) => s + l.debit - l.credit, 0);
    expect(Math.abs(total)).toBeLessThan(0.005);
    expect(balances(a)('BANK:bank1')).toBe(950000);
  });
});

describe('pre-migration cutoff', () => {
  const inv = (id: string, total: number, date: string, status = 'SENT', paidAt: Date | null = null) => ({
    id, invoiceNumber: id, clientId: 'c1', status, serviceType: 'retainer', incomeCategory: null,
    subtotal: total, taxAmount: 0, total, sentAt: d(date), createdAt: d(date), writtenOffAt: null,
    updatedAt: d(date), paidAt,
  });

  it('carries open balances forward, drops old cash and P&L, keeps post-cutoff activity', () => {
    const input = emptyInput(d('2026-12-01'));
    input.cutoff = new Date('2026-06-22T00:00:00.000Z');
    // Old invoice, paid before the cutoff (no payment record) → fully gone.
    input.invoices.push(inv('OLD-PAID', 500000, '2026-01-10', 'PAID', d('2026-02-01')));
    // Old invoice still open at the cutoff, paid in July → AR carried then cleared.
    input.invoices.push(inv('OLD-OPEN', 200000, '2026-05-10'));
    input.payments.push({ id: 'p1', invoiceId: 'OLD-OPEN', amount: 200000, method: 'BANK_TRANSFER' as never, accountId: 'bank1', paidAt: d('2026-07-05') });
    // Old loan still owed, old expense, old reserve deposit.
    input.directIncome.push({ id: 'loan', description: 'loan', clientId: null, amount: 1000000, vatAmount: 0, paymentMethod: 'BANK_TRANSFER' as never, accountId: 'bank1', category: null, incomeCategory: 'LOAN' as never, isInternalTransfer: false, date: d('2026-03-01') });
    input.expenses.push({ ...baseExpense, id: 'old-exp', amount: 80000, accountId: 'bank1', date: d('2026-04-01') });
    input.reserveTransactions.push({ id: 'r1', reserveAccountId: 'rsv', reserveName: 'Tax', type: 'DEPOSIT', amount: 300000, companyAccountId: 'bank1', transactionDate: d('2026-05-01'), description: 'x' });
    // Real bank balance entered at the cutoff, plus new activity after it.
    input.companyAccounts.push({ id: 'bank1', name: 'BK', openingBalance: 900000, openingBalanceDate: d('2026-06-21'), createdAt: d('2026-01-01') });
    input.invoices.push(inv('NEW', 400000, '2026-07-01'));
    input.expenses.push({ ...baseExpense, id: 'new-exp', amount: 50000, accountId: 'bank1', date: d('2026-07-10') });

    const entries = projectLedger(input);
    expectBalanced(entries);
    const bal = balances(entries);
    // Nothing dated before the cutoff except the opening balance and the carry-forward.
    const early = entries.filter((e) => e.date < input.cutoff!);
    expect(early.map((e) => e.sourceType).sort()).toEqual(['CUTOFF_CARRY_FORWARD', 'OPENING_BALANCE']);
    expect(bal(ACC.AR)).toBe(400000); // OLD-OPEN cleared in July, NEW still open
    expect(bal(ACC.LOANS)).toBe(-1000000); // loan still owed
    expect(bal('RSV:rsv')).toBe(300000); // reserve carried
    expect(bal('BANK:bank1')).toBe(900000 + 200000 - 50000); // real opening + post-cutoff only
    expect(revenue(entries)).toBe(400000); // only post-cutoff revenue
    expect(expenseTotal(entries)).toBe(50000);
    // Whole ledger still balances.
    const total = entries.flatMap((e) => e.lines).reduce((s, l) => s + l.debit - l.credit, 0);
    expect(Math.abs(total)).toBeLessThan(0.005);
  });

  it('changes nothing when the cutoff is off', () => {
    const input = emptyInput();
    input.invoices.push(inv('A', 100000, '2026-01-10'));
    const off = projectLedger(input);
    input.cutoff = new Date('2025-01-01T00:00:00.000Z');
    expect(projectLedger(input)).toEqual(off);
  });
});

describe('depreciationSchedule', () => {
  it('stops at salvage value for declining balance', () => {
    const rows = depreciationSchedule(
      {
        purchaseValue: 1000000,
        salvageValue: 100000,
        purchaseDate: d('2026-01-01'),
        usefulLifeMonths: 24,
        depreciationMethod: 'DECLINING_BALANCE' as never,
        disposedAt: null,
      } as never,
      d('2030-12-31'),
    );
    const total = rows.reduce((s, r) => s + r.charge, 0);
    expect(Math.round(total)).toBe(900000);
    expect(rows[rows.length - 1].bookValue).toBe(100000);
  });
});
