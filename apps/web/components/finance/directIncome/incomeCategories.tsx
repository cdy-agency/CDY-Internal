/** Mirrors the Prisma `IncomeCategory` enum. */
export type IncomeCategory =
  | 'RETAINER'
  | 'NON_RETAINER'
  | 'SOFTWARE'
  | 'PRODUCTION_EVENTS'
  | 'OTHER_BUSINESS'
  | 'LOAN'
  | 'CAPITAL'
  | 'OTHER_INFLOW';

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

export const INCOME_CATEGORIES: { value: IncomeCategory; label: string }[] = (
  Object.keys(INCOME_CATEGORY_LABELS) as IncomeCategory[]
).map((value) => ({ value, label: INCOME_CATEGORY_LABELS[value] }));

/** Business revenue (P&L). Everything else is a cash inflow that is not revenue. */
export const REVENUE_INCOME_CATEGORIES: IncomeCategory[] = [
  'RETAINER',
  'NON_RETAINER',
  'SOFTWARE',
  'PRODUCTION_EVENTS',
  'OTHER_BUSINESS',
];

export function isRevenueIncomeCategory(c: string | null | undefined): boolean {
  return Boolean(c) && REVENUE_INCOME_CATEGORIES.includes(c as IncomeCategory);
}

/** LOAN and CAPITAL never carry VAT (the API rejects it). */
export function incomeCategoryAllowsVat(c: string | null | undefined): boolean {
  return c !== 'LOAN' && c !== 'CAPITAL';
}

export function incomeCategoryLabel(c: string | null | undefined): string {
  if (!c) return 'Uncategorised';
  return INCOME_CATEGORY_LABELS[c as IncomeCategory] ?? c;
}

/** Short accounting treatment note shown under the category select. */
export function incomeCategoryHint(c: string | null | undefined): string {
  switch (c) {
    case 'LOAN':
      return 'Loans are a liability (money owed back) — they are not revenue and do not count as profit.';
    case 'CAPITAL':
      return 'Capital injected by owners is equity — it is not revenue and does not count as profit.';
    case 'OTHER_INFLOW':
      return 'Other cash inflows are not counted as business revenue.';
    case '':
    case null:
    case undefined:
      return 'Loans received are liabilities and capital injections are equity — neither is revenue.';
    default:
      return 'Counted as business revenue in the P&L.';
  }
}

export function IncomeCategoryBadge({
  category,
  label,
}: {
  category: string | null | undefined;
  label?: string | null;
}): JSX.Element {
  const revenue = isRevenueIncomeCategory(category);
  const cls = !category
    ? 'border-gray-500/30 bg-gray-500/10 text-gray-400'
    : revenue
      ? 'border-green-500/30 bg-green-500/10 text-green-400'
      : 'border-amber-500/30 bg-amber-500/10 text-amber-400';
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${cls}`}>
      {category ? (INCOME_CATEGORY_LABELS[category as IncomeCategory] ?? label ?? category) : 'Uncategorised'}
    </span>
  );
}
