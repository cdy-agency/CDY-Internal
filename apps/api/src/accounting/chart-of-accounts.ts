import {
  AssetCategory,
  ExpenseCategory,
  IncomeCategory,
  LedgerAccountType,
} from '@prisma/client';

/**
 * Account subtypes drive report grouping. Asset/liability/equity subtypes
 * map onto the Balance Sheet lines required by the spec; revenue/expense
 * subtypes onto the P&L.
 */
export const SUBTYPE = {
  CASH: 'CASH',
  BANK: 'BANK',
  RESERVE: 'RESERVE',
  RECEIVABLE: 'RECEIVABLE',
  EMPLOYEE_ADVANCE: 'EMPLOYEE_ADVANCE',
  VAT_RECEIVABLE: 'VAT_RECEIVABLE',
  FIXED_ASSET: 'FIXED_ASSET',
  ACCUM_DEPRECIATION: 'ACCUM_DEPRECIATION',
  OTHER_ASSET: 'OTHER_ASSET',
  PAYABLE: 'PAYABLE',
  SALARIES_PAYABLE: 'SALARIES_PAYABLE',
  PAYROLL_LIABILITY: 'PAYROLL_LIABILITY',
  VAT_PAYABLE: 'VAT_PAYABLE',
  LOAN: 'LOAN',
  OTHER_LIABILITY: 'OTHER_LIABILITY',
  CAPITAL: 'CAPITAL',
  OPENING_EQUITY: 'OPENING_EQUITY',
  REVENUE: 'REVENUE',
  OTHER_INCOME: 'OTHER_INCOME',
  OPEX: 'OPEX',
  PAYROLL_EXPENSE: 'PAYROLL_EXPENSE',
  DEPRECIATION: 'DEPRECIATION',
  BAD_DEBT: 'BAD_DEBT',
} as const;

/** Operating cash = cash on hand + bank / mobile money. Reserves are separate. */
export const OPERATING_CASH_SUBTYPES: string[] = [SUBTYPE.CASH, SUBTYPE.BANK];
export const ALL_CASH_SUBTYPES: string[] = [SUBTYPE.CASH, SUBTYPE.BANK, SUBTYPE.RESERVE];

export interface AccountDef {
  code: string;
  name: string;
  type: LedgerAccountType;
  subtype: string;
}

const A = LedgerAccountType.ASSET;
const L = LedgerAccountType.LIABILITY;
const E = LedgerAccountType.EQUITY;
const R = LedgerAccountType.REVENUE;
const X = LedgerAccountType.EXPENSE;

export const ACC = {
  CASH_ON_HAND: '1000',
  BANK_UNASSIGNED: '1010',
  AR: '1200',
  EMPLOYEE_ADVANCES: '1210',
  VAT_RECOVERABLE: '1220',
  AP: '2000',
  SALARIES_PAYABLE: '2010',
  PAYROLL_DEDUCTIONS: '2020',
  VAT_PAYABLE: '2100',
  LOANS: '2200',
  CAPITAL: '3000',
  OPENING_EQUITY: '3100',
  OTHER_INCOME: '4900',
  DISPOSAL_GAIN: '4950',
  SALARIES: '5200',
  COMMISSIONS: '5210',
  DEPRECIATION: '5300',
  BAD_DEBTS: '5310',
  DISPOSAL_LOSS: '5320',
  OTHER_TAXES: '5330',
  FINANCE_COSTS: '5340',
} as const;

export const SYSTEM_ACCOUNTS: AccountDef[] = [
  { code: ACC.CASH_ON_HAND, name: 'Cash on hand', type: A, subtype: SUBTYPE.CASH },
  { code: ACC.BANK_UNASSIGNED, name: 'Bank & mobile money (unassigned)', type: A, subtype: SUBTYPE.BANK },
  { code: ACC.AR, name: 'Accounts receivable (client invoices)', type: A, subtype: SUBTYPE.RECEIVABLE },
  { code: ACC.EMPLOYEE_ADVANCES, name: 'Staff salary advances', type: A, subtype: SUBTYPE.EMPLOYEE_ADVANCE },
  { code: ACC.VAT_RECOVERABLE, name: 'Input VAT recoverable', type: A, subtype: SUBTYPE.VAT_RECEIVABLE },
  { code: '1500', name: 'Equipment & machinery', type: A, subtype: SUBTYPE.FIXED_ASSET },
  { code: '1510', name: 'Furniture & office equipment', type: A, subtype: SUBTYPE.FIXED_ASSET },
  { code: '1520', name: 'Computers & IT equipment', type: A, subtype: SUBTYPE.FIXED_ASSET },
  { code: '1530', name: 'Vehicles', type: A, subtype: SUBTYPE.FIXED_ASSET },
  { code: '1540', name: 'Other company assets', type: A, subtype: SUBTYPE.FIXED_ASSET },
  { code: '1590', name: 'Accum. depreciation — equipment & machinery', type: A, subtype: SUBTYPE.ACCUM_DEPRECIATION },
  { code: '1591', name: 'Accum. depreciation — furniture & office', type: A, subtype: SUBTYPE.ACCUM_DEPRECIATION },
  { code: '1592', name: 'Accum. depreciation — computers & IT', type: A, subtype: SUBTYPE.ACCUM_DEPRECIATION },
  { code: '1593', name: 'Accum. depreciation — vehicles', type: A, subtype: SUBTYPE.ACCUM_DEPRECIATION },
  { code: '1594', name: 'Accum. depreciation — other assets', type: A, subtype: SUBTYPE.ACCUM_DEPRECIATION },
  { code: ACC.AP, name: 'Accounts payable (supplier bills)', type: L, subtype: SUBTYPE.PAYABLE },
  { code: ACC.SALARIES_PAYABLE, name: 'Salaries payable (unpaid payroll)', type: L, subtype: SUBTYPE.SALARIES_PAYABLE },
  { code: ACC.PAYROLL_DEDUCTIONS, name: 'PAYE & payroll deductions payable', type: L, subtype: SUBTYPE.PAYROLL_LIABILITY },
  { code: ACC.VAT_PAYABLE, name: 'VAT payable (output VAT)', type: L, subtype: SUBTYPE.VAT_PAYABLE },
  { code: ACC.LOANS, name: 'Bank loans & borrowings', type: L, subtype: SUBTYPE.LOAN },
  { code: ACC.CAPITAL, name: "Owner's capital contributions", type: E, subtype: SUBTYPE.CAPITAL },
  { code: ACC.OPENING_EQUITY, name: 'Opening balances (pre-system equity)', type: E, subtype: SUBTYPE.OPENING_EQUITY },
  { code: '4000', name: 'Retainer client revenue', type: R, subtype: SUBTYPE.REVENUE },
  { code: '4010', name: 'Non-retainer projects & campaigns', type: R, subtype: SUBTYPE.REVENUE },
  { code: '4020', name: 'Software & website projects', type: R, subtype: SUBTYPE.REVENUE },
  { code: '4030', name: 'Production & events', type: R, subtype: SUBTYPE.REVENUE },
  { code: '4040', name: 'Other business income', type: R, subtype: SUBTYPE.REVENUE },
  { code: ACC.OTHER_INCOME, name: 'Other non-operating income', type: R, subtype: SUBTYPE.OTHER_INCOME },
  { code: ACC.DISPOSAL_GAIN, name: 'Gain on asset disposal', type: R, subtype: SUBTYPE.OTHER_INCOME },
  { code: '5000', name: 'Staff costs (non-payroll)', type: X, subtype: SUBTYPE.OPEX },
  { code: '5100', name: 'Software & subscriptions', type: X, subtype: SUBTYPE.OPEX },
  { code: '5110', name: 'Marketing & advertising', type: X, subtype: SUBTYPE.OPEX },
  { code: '5120', name: 'Office & operational expenses', type: X, subtype: SUBTYPE.OPEX },
  { code: '5130', name: 'Travel & transport', type: X, subtype: SUBTYPE.OPEX },
  { code: '5140', name: 'Suppliers & production costs', type: X, subtype: SUBTYPE.OPEX },
  { code: '5150', name: 'Commissions (non-payroll)', type: X, subtype: SUBTYPE.OPEX },
  { code: '5160', name: 'Influencer payments', type: X, subtype: SUBTYPE.OPEX },
  { code: '5170', name: 'Rent', type: X, subtype: SUBTYPE.OPEX },
  { code: '5180', name: 'Utilities', type: X, subtype: SUBTYPE.OPEX },
  { code: '5185', name: 'Equipment rental', type: X, subtype: SUBTYPE.OPEX },
  { code: '5190', name: 'Other company expenses', type: X, subtype: SUBTYPE.OPEX },
  { code: ACC.SALARIES, name: 'Staff salaries (payroll)', type: X, subtype: SUBTYPE.PAYROLL_EXPENSE },
  { code: ACC.COMMISSIONS, name: 'Sales commissions (payroll)', type: X, subtype: SUBTYPE.PAYROLL_EXPENSE },
  { code: ACC.DEPRECIATION, name: 'Depreciation', type: X, subtype: SUBTYPE.DEPRECIATION },
  { code: ACC.BAD_DEBTS, name: 'Bad debts written off', type: X, subtype: SUBTYPE.BAD_DEBT },
  { code: ACC.DISPOSAL_LOSS, name: 'Loss on asset disposal', type: X, subtype: SUBTYPE.OPEX },
  { code: ACC.OTHER_TAXES, name: 'Other taxes & levies', type: X, subtype: SUBTYPE.OPEX },
  { code: ACC.FINANCE_COSTS, name: 'Loan interest & finance charges', type: X, subtype: SUBTYPE.OPEX },
];

export const EXPENSE_ACCOUNT: Record<ExpenseCategory, string> = {
  STAFF: '5000',
  SOFTWARE: '5100',
  MARKETING: '5110',
  OFFICE: '5120',
  TRAVEL: '5130',
  SUPPLIER: '5140',
  COMMISSION: '5150',
  INFLUENCER_PAYMENT: '5160',
  RENT: '5170',
  UTILITIES: '5180',
  EQUIPMENT_RENTAL: '5185',
  LOAN: ACC.LOANS, // a "loan" expense is a repayment of principal — see ledger mapping
  OTHER: '5190',
};

export const FIXED_ASSET_ACCOUNT: Record<AssetCategory, string> = {
  EQUIPMENT_MACHINERY: '1500',
  FURNITURE_OFFICE: '1510',
  COMPUTERS_IT: '1520',
  VEHICLES: '1530',
  OTHER: '1540',
};

export const ACCUM_DEPRECIATION_ACCOUNT: Record<AssetCategory, string> = {
  EQUIPMENT_MACHINERY: '1590',
  FURNITURE_OFFICE: '1591',
  COMPUTERS_IT: '1592',
  VEHICLES: '1593',
  OTHER: '1594',
};

/** Where an inflow of each category is credited. */
export const INCOME_CREDIT_ACCOUNT: Record<IncomeCategory, string> = {
  RETAINER: '4000',
  NON_RETAINER: '4010',
  SOFTWARE: '4020',
  PRODUCTION_EVENTS: '4030',
  OTHER_BUSINESS: '4040',
  LOAN: ACC.LOANS,
  CAPITAL: ACC.CAPITAL,
  OTHER_INFLOW: ACC.OTHER_INCOME,
};

export const companyAccountCode = (companyAccountId: string) => `BANK:${companyAccountId}`;
export const reserveAccountCode = (reserveAccountId: string) => `RSV:${reserveAccountId}`;
export const manualAccountCode = (kind: 'ASSET' | 'LIABILITY', label: string) =>
  `${kind === 'ASSET' ? 'MAN-A' : 'MAN-L'}:${label.trim().toLowerCase().replace(/\s+/g, ' ')}`;
