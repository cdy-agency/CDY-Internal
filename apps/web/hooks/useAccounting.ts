'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import type { ApiResponse } from '@cdy/shared';

// ─── Shared helpers ──────────────────────────────────────────────

function buildQs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function getData<T>(url: string): Promise<T> {
  const res = await api.get<ApiResponse<T>>(url);
  return res.data.data;
}

// ─── Income categories ───────────────────────────────────────────

export const INCOME_CATEGORIES = [
  'RETAINER',
  'NON_RETAINER',
  'SOFTWARE',
  'PRODUCTION_EVENTS',
  'OTHER_BUSINESS',
  'LOAN',
  'CAPITAL',
  'OTHER_INFLOW',
] as const;
export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];

export const INCOME_CATEGORY_LABELS: Record<IncomeCategory, string> = {
  RETAINER: 'Retainer Clients',
  NON_RETAINER: 'Non-Retainer Clients',
  SOFTWARE: 'Software Projects',
  PRODUCTION_EVENTS: 'Production & Events',
  OTHER_BUSINESS: 'Other Business Income',
  LOAN: 'Loans Received',
  CAPITAL: 'Capital Injection',
  OTHER_INFLOW: 'Other Cash Inflows',
};

export type Granularity = 'month' | 'quarter' | 'year';

// ─── Types: reports ──────────────────────────────────────────────

export interface LedgerLine {
  code: string;
  label: string;
  amount: number;
}

export interface FixedAssetLine extends LedgerLine {
  cost: number;
  accumulatedDepreciation: number;
}

export interface LedgerBalanceSheet {
  asOf: string;
  assets: {
    current: {
      cashOnHand: LedgerLine[];
      bankBalances: LedgerLine[];
      reserveAccounts: LedgerLine[];
      accountsReceivable: LedgerLine[];
      staffAdvances: LedgerLine[];
      vatRecoverable: LedgerLine[];
    };
    fixedAssets: FixedAssetLine[];
    otherAssets: LedgerLine[];
    totals: {
      cashAndBank: number;
      reserved: number;
      operatingCash: number;
      fixedAssetsNbv: number;
    };
    totalAssets: number;
  };
  liabilities: {
    bankLoans: LedgerLine[];
    supplierPayables: LedgerLine[];
    salariesPayable: LedgerLine[];
    payrollDeductions: LedgerLine[];
    vatPayable: LedgerLine[];
    otherLiabilities: LedgerLine[];
    totalLiabilities: number;
  };
  equity: {
    ownersCapital: number;
    openingBalances: number;
    retainedEarnings: number;
    currentYearProfit: number;
    accumulatedProfits: number;
    totalEquity: number;
  };
  totalLiabilitiesAndEquity: number;
  balanced: boolean;
  difference: number;
  warnings: string[];
}

export interface LineGroup {
  lines: LedgerLine[];
  total: number;
}

export interface LedgerProfitAndLoss {
  period: { from: string; to: string };
  previousPeriod: { from: string; to: string };
  revenue: LineGroup;
  badDebts: LineGroup;
  revenueAfterBadDebts: number;
  expenses: {
    payroll: LineGroup;
    operating: LineGroup;
    depreciation: LineGroup;
    total: number;
  };
  operatingProfit: number;
  otherIncome: LineGroup;
  netProfit: number;
  netMargin: number;
  comparison: { revenue: number; badDebts?: number; expenses: number; netProfit: number };
  notes: string[];
}

export interface CashFlowSection {
  inflows: LedgerLine[];
  /** Outflow amounts are negative numbers. */
  outflows: LedgerLine[];
  net: number;
}

export interface CashSplit {
  operating: number;
  reserves: number;
  total: number;
}

export interface LedgerCashFlowStatement {
  period: { from: string; to: string };
  openingCash: CashSplit;
  operating: CashFlowSection;
  investing: CashFlowSection;
  financing: CashFlowSection;
  other: CashFlowSection;
  totalInflows: number;
  /** Negative number. */
  totalOutflows: number;
  netChangeBeforeReserves: number;
  reserveMovements: {
    allocatedToReserves: number;
    releasedFromReserves: number;
    netMovedToReserves: number;
  };
  closingCash: CashSplit;
  reconciles: boolean;
}

export interface ForecastItem {
  date: string;
  amount: number;
  direction: 'IN' | 'OUT';
  category: string;
  label: string;
  overdue?: boolean;
}

export interface LedgerCashFlowForecast {
  asOf: string;
  horizonDays: number;
  openingBalance: CashSplit;
  reserves: { name: string; balance: number }[];
  horizons: { days: number; inflows: number; outflows: number; closing: number }[];
  weeks: { start: string; end: string; inflows: number; outflows: number; closing: number }[];
  byCategory: { category: string; label: string; direction: string; amount: number }[];
  items: ForecastItem[];
  lowestProjectedOperatingBalance: number;
  shortfall: boolean;
  note: string;
}

export interface PerformanceTotals {
  revenue: number;
  income: number;
  /** Running costs: payroll, opex, depreciation. Excludes bad debts. */
  expenses: number;
  /** Invoices written off: their own line, taken off revenue before profit. */
  badDebts?: number;
  /** The part of expenses that never left a cash account. */
  depreciation?: number;
  netProfit: number;
}

export interface PerformanceData {
  granularity: Granularity;
  from: string;
  to: string;
  incomeCategories: IncomeCategory[];
  series: (PerformanceTotals & { period: string; label: string; start: string })[];
  totals: PerformanceTotals;
  bySource: { category: IncomeCategory; label: string; revenue: number; income: number }[];
}

export interface FinanceOverview {
  period: { from: string; to: string };
  asOf: string;
  totalBusinessRevenue: number;
  totalCashInflows: number;
  totalBadDebts: number;
  totalOperatingExpenses: number;
  netProfit: number;
  totalCashAndBank: number;
  totalReservedMoney: number;
  availableOperatingCash: number;
  totalOutstandingInvoices: number;
  totalAssets: number;
  totalLiabilities: number;
  totalVatPayable: number;
  totalStaffAdvances: number;
  unpaidSalaries: number;
  totalMonthlyPayroll: number;
  payroll: {
    monthlyPayroll: number;
    totalGrossPayroll: number;
    totalDeductions: number;
    netPayrollPayable: number;
    netPayrollPaid: number;
    netPayrollUnpaid: number;
    advancesPaid: number;
    runs: number;
    paymentStatus: 'NO_RUNS' | 'PAID' | 'PARTIALLY_PAID' | 'UNPAID';
  };
}

export type LedgerAccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

export interface TrialBalance {
  asOf: string;
  rows: { code: string; name: string; type: LedgerAccountType; debit: number; credit: number }[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}

export interface JournalEntryLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  memo: string | null;
}

export interface JournalEntry {
  id: string;
  date: string;
  description: string;
  sourceType: string;
  sourceId: string;
  version: number;
  kind: string;
  superseded: boolean;
  supersededAt: string | null;
  cashFlowClass: string;
  postedAt: string;
  lines: JournalEntryLine[];
}

export interface JournalPage {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  data: JournalEntry[];
}

export interface LedgerAccountBalance {
  id: string;
  code: string;
  name: string;
  type: LedgerAccountType;
  subtype: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface ManualJournalLine {
  accountCode: string;
  debit: number;
  credit: number;
  memo?: string | null;
}

export interface ManualJournal {
  id: string;
  date: string;
  description: string;
  reference: string | null;
  lines: ManualJournalLine[];
  createdBy: string;
  createdAt: string;
}

export interface JournalAccount {
  id: string;
  code: string;
  name: string;
  type: LedgerAccountType;
  subtype: string;
  isSystem: boolean;
}

export interface CreateManualJournalPayload {
  date: string;
  description: string;
  reference?: string;
  lines: { accountCode: string; debit: number; credit: number; memo?: string }[];
}

// ─── Types: VAT ──────────────────────────────────────────────────

export interface VatFigures {
  totalTaxableSales: number;
  outputVatCharged: number;
  outputVatCollected: number;
  outputVatUncollected: number;
  eligibleInputVat: number;
  ineligibleInputVat: number;
  netVatPayable: number;
  vatPaid: number;
  balanceForPeriod: number;
}

export interface VatPortal {
  period: { from: string; to: string };
  granularity: 'month' | 'quarter';
  summary: VatFigures & { outstandingVatObligations: number };
  breakdown: (VatFigures & { period: string; label: string })[];
  standardRate: number;
}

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
  status: 'PAID' | 'UNPAID' | 'PENDING';
  vatCollected?: number;
  recoverable?: boolean;
}

export interface VatPayment {
  id: string;
  authorityName: string;
  amount: number;
  currency: string;
  paidAt: string;
  reference: string | null;
  periodFrom: string;
  periodTo: string;
  notes: string | null;
}

export type VatExportKind = 'transactions' | 'output' | 'input' | 'payments' | 'summary';

// ─── Types: fixed assets ─────────────────────────────────────────

export const ASSET_CATEGORIES = [
  'EQUIPMENT_MACHINERY',
  'FURNITURE_OFFICE',
  'COMPUTERS_IT',
  'VEHICLES',
  'OTHER',
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  EQUIPMENT_MACHINERY: 'Equipment & machinery',
  FURNITURE_OFFICE: 'Furniture & office equipment',
  COMPUTERS_IT: 'Computers & IT',
  VEHICLES: 'Vehicles',
  OTHER: 'Other assets',
};

export const DEPRECIATION_METHODS = ['STRAIGHT_LINE', 'DECLINING_BALANCE', 'NONE'] as const;
export type DepreciationMethod = (typeof DEPRECIATION_METHODS)[number];

export const DEPRECIATION_METHOD_LABELS: Record<DepreciationMethod, string> = {
  STRAIGHT_LINE: 'Straight line',
  DECLINING_BALANCE: 'Declining balance (double)',
  NONE: 'No depreciation',
};

export type AssetStatus = 'ACTIVE' | 'DISPOSED';

export interface FixedAsset {
  id: string;
  name: string;
  category: AssetCategory;
  categoryLabel: string;
  purchaseValue: number;
  purchaseDate: string;
  usefulLifeMonths: number;
  depreciationMethod: DepreciationMethod;
  salvageValue: number;
  description: string | null;
  expenseId: string | null;
  fundingAccountId: string | null;
  source: 'EXPENSE' | 'DIRECT_PURCHASE' | 'EXISTING_ASSET';
  status: AssetStatus;
  disposedAt: string | null;
  disposalValue: number | null;
  accumulatedDepreciation: number;
  bookValue: number;
  monthlyCharge: number | null;
  createdAt: string;
}

export interface DepreciationPeriod {
  month: string;
  periodEnd: string;
  charge: number;
  accumulated: number;
  bookValue: number;
  posted: boolean;
}

export interface FixedAssetDetail extends FixedAsset {
  schedule: DepreciationPeriod[];
}

export interface FixedAssetList {
  data: FixedAsset[];
  totals: {
    count: number;
    cost: number;
    accumulatedDepreciation: number;
    bookValue: number;
    byCategory: { category: AssetCategory; label: string; count: number; cost: number; bookValue: number }[];
  };
}

export interface FixedAssetPayload {
  name: string;
  category: AssetCategory;
  purchaseValue: number;
  purchaseDate: string;
  usefulLifeMonths: number;
  depreciationMethod?: DepreciationMethod;
  salvageValue?: number;
  description?: string;
  fundingAccountId?: string;
}

export interface DisposeAssetPayload {
  disposedAt: string;
  disposalValue?: number;
  disposalAccountId?: string;
}

// ─── Types: invoice ageing (GET /reports/ageing, extended rows) ──

export interface AgeingInvoiceRow {
  id: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  total: number;
  originalAmount: number;
  vatAmount: number;
  amountPaid: number;
  remaining: number;
  outstanding: number;
  invoiceDate: string;
  dueDate: string;
  daysOverdue: number;
  status: string;
  currency: string;
}

export interface AgeingBucket {
  label: string;
  count: number;
  total: number;
  invoices: AgeingInvoiceRow[];
}

export interface InvoiceAgeing {
  asOf: string;
  totalOutstanding: number;
  buckets: {
    current: AgeingBucket;
    days1_30: AgeingBucket;
    days31_60: AgeingBucket;
    days61_90: AgeingBucket;
    days90plus: AgeingBucket;
  };
}

// ─── Query hooks ─────────────────────────────────────────────────

export function useFinanceOverview(params: { from?: string; to?: string } = {}) {
  return useQuery({
    queryKey: ['accounting', 'overview', params],
    queryFn: () => getData<FinanceOverview>(`/accounting/overview${buildQs(params)}`),
    staleTime: 60_000,
  });
}

export function usePerformance(params: {
  from?: string;
  to?: string;
  granularity: Granularity;
  incomeCategories?: IncomeCategory[];
}) {
  return useQuery({
    queryKey: ['accounting', 'performance', params],
    queryFn: () =>
      getData<PerformanceData>(
        `/accounting/performance${buildQs({
          from: params.from,
          to: params.to,
          granularity: params.granularity,
          incomeCategories: params.incomeCategories?.length
            ? params.incomeCategories.join(',')
            : undefined,
        })}`,
      ),
    staleTime: 60_000,
  });
}

export function useLedgerBalanceSheet(asOf?: string) {
  return useQuery({
    queryKey: ['accounting', 'balance-sheet', asOf ?? ''],
    queryFn: () => getData<LedgerBalanceSheet>(`/accounting/balance-sheet${buildQs({ asOf })}`),
    staleTime: 60_000,
  });
}

export function useLedgerProfitAndLoss(params: { from?: string; to?: string }) {
  return useQuery({
    queryKey: ['accounting', 'profit-and-loss', params],
    queryFn: () => getData<LedgerProfitAndLoss>(`/accounting/profit-and-loss${buildQs(params)}`),
    staleTime: 60_000,
  });
}

export function useCashFlowStatement(params: { from?: string; to?: string }) {
  return useQuery({
    queryKey: ['accounting', 'cash-flow-statement', params],
    queryFn: () =>
      getData<LedgerCashFlowStatement>(`/accounting/cash-flow-statement${buildQs(params)}`),
    staleTime: 60_000,
  });
}

export function useLedgerCashFlowForecast(days: number, enabled = true) {
  return useQuery({
    queryKey: ['accounting', 'cash-flow-forecast', days],
    queryFn: () => getData<LedgerCashFlowForecast>(`/accounting/cash-flow-forecast${buildQs({ days })}`),
    staleTime: 60_000,
    enabled,
  });
}

export function useTrialBalance(asOf?: string, enabled = true) {
  return useQuery({
    queryKey: ['accounting', 'trial-balance', asOf ?? ''],
    queryFn: () => getData<TrialBalance>(`/accounting/trial-balance${buildQs({ asOf })}`),
    staleTime: 60_000,
    enabled,
  });
}

export interface JournalFilters {
  page: number;
  limit: number;
  from?: string;
  to?: string;
  sourceType?: string;
  accountId?: string;
  search?: string;
}

export function useJournal(filters: JournalFilters, enabled = true) {
  return useQuery({
    queryKey: ['accounting', 'journal', filters],
    queryFn: () => getData<JournalPage>(`/accounting/journal${buildQs({ ...filters })}`),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
    enabled,
  });
}

export function useLedgerAccounts(asOf?: string) {
  return useQuery({
    queryKey: ['accounting', 'accounts', asOf ?? ''],
    queryFn: () => getData<LedgerAccountBalance[]>(`/accounting/accounts${buildQs({ asOf })}`),
    staleTime: 300_000,
  });
}

export function useManualJournals(enabled = true) {
  return useQuery({
    queryKey: ['accounting', 'manual-journals'],
    queryFn: () => getData<ManualJournal[]>('/accounting/manual-journals'),
    staleTime: 30_000,
    enabled,
  });
}

export function useManualJournalAccounts(enabled = true) {
  return useQuery({
    queryKey: ['accounting', 'manual-journals', 'accounts'],
    queryFn: () => getData<JournalAccount[]>('/accounting/manual-journals/accounts'),
    staleTime: 300_000,
    enabled,
  });
}

export function useVatPortal(params: { from?: string; to?: string; granularity: 'month' | 'quarter' }) {
  return useQuery({
    queryKey: ['accounting', 'vat', params],
    queryFn: () => getData<VatPortal>(`/accounting/vat${buildQs(params)}`),
    staleTime: 60_000,
  });
}

export function useVatTransactions(params: { from?: string; to?: string }) {
  return useQuery({
    queryKey: ['accounting', 'vat', 'transactions', params],
    queryFn: () => getData<VatTransaction[]>(`/accounting/vat/transactions${buildQs(params)}`),
    staleTime: 60_000,
  });
}

export function useVatPayments(params: { from?: string; to?: string }) {
  return useQuery({
    queryKey: ['accounting', 'vat', 'payments', params],
    queryFn: () => getData<VatPayment[]>(`/accounting/vat/payments${buildQs(params)}`),
    staleTime: 60_000,
  });
}

export function useFixedAssets(filters: { category?: AssetCategory; status?: AssetStatus } = {}) {
  return useQuery({
    queryKey: ['accounting', 'assets', filters],
    queryFn: () => getData<FixedAssetList>(`/accounting/assets${buildQs(filters)}`),
    staleTime: 60_000,
  });
}

export function useFixedAsset(id: string | null) {
  return useQuery({
    queryKey: ['accounting', 'assets', 'detail', id],
    queryFn: () => getData<FixedAssetDetail>(`/accounting/assets/${id ?? ''}`),
    enabled: !!id,
    staleTime: 30_000,
  });
}

/** Invoice ageing (GET /reports/ageing) with the extended per-invoice columns. */
export function useInvoiceAgeing(clientId?: string) {
  return useQuery({
    queryKey: ['reports', 'ageing', 'full', clientId ?? ''],
    queryFn: () => getData<InvoiceAgeing>(`/reports/ageing${buildQs({ clientId })}`),
    staleTime: 60_000,
  });
}

// ─── Mutations ───────────────────────────────────────────────────

function useInvalidateAccounting() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['accounting'] });
}

export function useCreateManualJournal() {
  const invalidate = useInvalidateAccounting();
  return useMutation({
    mutationFn: async (payload: CreateManualJournalPayload) => {
      const res = await api.post<ApiResponse<unknown>>('/accounting/manual-journals', payload);
      return res.data.data;
    },
    onSuccess: () => void invalidate(),
  });
}

export function useDeleteManualJournal() {
  const invalidate = useInvalidateAccounting();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/accounting/manual-journals/${id}`);
    },
    onSuccess: () => void invalidate(),
  });
}

export function useSyncLedger() {
  const invalidate = useInvalidateAccounting();
  return useMutation({
    mutationFn: async () => {
      await api.post('/accounting/sync');
    },
    onSuccess: () => void invalidate(),
  });
}

export function useCreateFixedAsset() {
  const invalidate = useInvalidateAccounting();
  return useMutation({
    mutationFn: async (payload: FixedAssetPayload) => {
      const res = await api.post<ApiResponse<FixedAsset>>('/accounting/assets', payload);
      return res.data.data;
    },
    onSuccess: () => void invalidate(),
  });
}

export function useUpdateFixedAsset() {
  const invalidate = useInvalidateAccounting();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Partial<FixedAssetPayload> }) => {
      const res = await api.patch<ApiResponse<FixedAsset>>(`/accounting/assets/${id}`, payload);
      return res.data.data;
    },
    onSuccess: () => void invalidate(),
  });
}

export function useDisposeFixedAsset() {
  const invalidate = useInvalidateAccounting();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: DisposeAssetPayload }) => {
      const res = await api.post<ApiResponse<FixedAsset>>(`/accounting/assets/${id}/dispose`, payload);
      return res.data.data;
    },
    onSuccess: () => void invalidate(),
  });
}

export function useDeleteFixedAsset() {
  const invalidate = useInvalidateAccounting();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/accounting/assets/${id}`);
    },
    onSuccess: () => void invalidate(),
  });
}

/** Download a VAT CSV export as a file (blob). */
export async function downloadVatCsv(
  kind: VatExportKind,
  params: { from?: string; to?: string; granularity?: 'month' | 'quarter' },
): Promise<void> {
  const res = await api.get<Blob>(`/accounting/vat/export${buildQs({ kind, ...params })}`, {
    responseType: 'blob',
  });
  const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: 'text/csv' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `CDY-VAT-${kind}-${params.from ?? ''}-${params.to ?? ''}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

// ─── Money in / out (every payment through cash, bank, mobile money) ──

export type MoneyFlowDirection = 'out' | 'in';

export interface MoneyFlowRow {
  id: string;
  date: string;
  direction: MoneyFlowDirection;
  party: string;
  note: string;
  category: string;
  group: 'costs' | 'loans' | 'savings' | 'business' | 'reserve' | 'other';
  type: string;
  accountCode: string;
  accountName: string;
  accountRecorded: boolean;
  amount: number;
  sourceType: string;
  sourceId: string;
}

export interface MoneyFlows {
  from: string;
  to: string;
  totals: { out: number; in: number; net: number };
  rows: MoneyFlowRow[];
}

export function useMoneyFlows(params: { from?: string; to?: string }) {
  return useQuery({
    queryKey: ['accounting', 'money-flows', params],
    queryFn: () => getData<MoneyFlows>(`/accounting/money-flows${buildQs(params)}`),
    staleTime: 60_000,
  });
}

// ─── Finance dashboard: seven period views (GET /accounting/dashboard) ──

export const DASHBOARD_VIEWS = [
  { id: 'this_month', label: 'This month' },
  { id: 'this_quarter', label: 'This quarter' },
  { id: 'this_year', label: 'This year' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'annually', label: 'Annually' },
  { id: 'overall', label: 'Overall' },
] as const;
export type DashboardView = (typeof DASHBOARD_VIEWS)[number]['id'];

export interface DashboardFigures {
  revenue: number;
  badDebts: number;
  costs: number;
  profit: number;
  margin: number | null;
  cashIn: number;
  cashFromBusiness: number;
  loansIn: number;
  fromReserve: number;
  cashOut: number;
  costsPaid: number;
  netCash: number;
  unrecordedOut: number;
}

export interface DashboardPeriod extends DashboardFigures {
  key: string;
  label: string;
  from: string;
  to: string;
  partial: boolean;
}

export interface DashboardAmount {
  label: string;
  amount: number;
}

export interface FinanceDashboardData {
  view: DashboardView;
  layout: 'single' | 'series' | 'overall';
  title: string;
  subtitle: string;
  unit: Granularity;
  booksStart: string;
  from: string;
  to: string;
  current: DashboardFigures;
  previous: DashboardFigures | null;
  previousLabel: string | null;
  periods: DashboardPeriod[];
  balances: {
    cashNow: number;
    reserve: number;
    receivables: number;
    overdueCount: number;
    overdueAmount: number;
    payables: number;
    instalments?: {
      owed: number;
      dueSoonCount: number;
      dueSoonAmount: number;
      overdueCount: number;
      overdueAmount: number;
    };
    loans: number;
    accounts: {
      code: string;
      name: string;
      kind: 'operating' | 'reserve';
      unassigned: boolean;
      balance: number;
    }[];
  };
  costsByCategory: DashboardAmount[];
  revenueByClient: DashboardAmount[];
  revenueByType: DashboardAmount[];
  moneyIn: DashboardAmount[];
  moneyOut: DashboardAmount[];
  alerts: { title: string; text: string; href?: string }[];
}

/** source 'ceo' reads the same dashboard through the CEO route (ceo.dashboard permission). */
export function useFinanceDashboard(view: DashboardView, source: 'finance' | 'ceo' = 'finance') {
  const path = source === 'ceo' ? '/ceo/finance-dashboard' : '/accounting/dashboard';
  return useQuery({
    queryKey: ['accounting', 'dashboard', source, view],
    queryFn: () => getData<FinanceDashboardData>(`${path}${buildQs({ view })}`),
    staleTime: 60_000,
  });
}
