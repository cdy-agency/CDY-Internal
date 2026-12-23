import { IncomeCategory } from '@prisma/client';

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

/** Categories that are earned business revenue (P&L). */
export const REVENUE_CATEGORIES: IncomeCategory[] = [
  IncomeCategory.RETAINER,
  IncomeCategory.NON_RETAINER,
  IncomeCategory.SOFTWARE,
  IncomeCategory.PRODUCTION_EVENTS,
  IncomeCategory.OTHER_BUSINESS,
];

export const isRevenueCategory = (c: IncomeCategory) => REVENUE_CATEGORIES.includes(c);

/**
 * Legacy invoices carry only `serviceType`. Map it onto the new income
 * categories so historical revenue lands in the right bucket without
 * rewriting the original rows.
 */
export function incomeCategoryFromServiceType(serviceType: string | null | undefined): IncomeCategory {
  switch ((serviceType ?? '').toLowerCase()) {
    case 'retainer':
      return IncomeCategory.RETAINER;
    case 'software_dev':
    case 'software':
    case 'website':
      return IncomeCategory.SOFTWARE;
    case 'branding':
    case 'production':
    case 'events':
    case 'production_events':
      return IncomeCategory.PRODUCTION_EVENTS;
    case 'owner_capital':
      return IncomeCategory.CAPITAL;
    case 'loan':
      return IncomeCategory.LOAN;
    case 'historical_import':
      return IncomeCategory.OTHER_BUSINESS;
    case 'social_media':
    case 'influencer_marketing':
    case 'sales_services':
    case 'general':
    default:
      return IncomeCategory.NON_RETAINER;
  }
}

/** Legacy direct-income rows only carry a free-text `category`. */
export function incomeCategoryFromLegacyText(category: string | null | undefined): IncomeCategory {
  const c = (category ?? '').toLowerCase();
  if (/loan|borrow/.test(c)) return IncomeCategory.LOAN;
  if (/capital|owner|investment|shareholder/.test(c)) return IncomeCategory.CAPITAL;
  if (/retainer/.test(c)) return IncomeCategory.RETAINER;
  if (/software|website|web dev|app/.test(c)) return IncomeCategory.SOFTWARE;
  if (/production|event|video|branding|photo/.test(c)) return IncomeCategory.PRODUCTION_EVENTS;
  if (/project|campaign/.test(c)) return IncomeCategory.NON_RETAINER;
  if (/refund|grant|donation|other inflow/.test(c)) return IncomeCategory.OTHER_INFLOW;
  return IncomeCategory.OTHER_BUSINESS;
}
