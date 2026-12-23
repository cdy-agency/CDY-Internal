'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { Pencil, Wallet } from 'lucide-react';
import { useDirectIncomeList, type DirectIncomeFilters, type DirectIncomeRecord } from '@/hooks/useDirectIncome';
import { useCompanyAccountLookup } from '@/hooks/useCompanyAccounts';
import { PaymentMethodBadge } from '@/components/finance/payments/PaymentMethodBadge';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { EmptyState } from '@/components/finance/EmptyState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PermissionGate } from '@/components/PermissionGate';
import { formatCurrency } from '@/lib/utils';
import type { PaymentMethod } from '@cdy/shared';
import {
  INCOME_CATEGORIES,
  IncomeCategoryBadge,
  type IncomeCategory,
} from '@/components/finance/directIncome/incomeCategories';

interface DirectIncomeListProps {
  onEdit: (entry: DirectIncomeRecord) => void;
}

/** Direct income records with their income classification, filterable by category. */
export function DirectIncomeList({ onEdit }: DirectIncomeListProps): JSX.Element {
  const [filters, setFilters] = useState<DirectIncomeFilters>({ page: 1, limit: 25 });
  const { data, isLoading, isError } = useDirectIncomeList(filters);
  const { data: accounts } = useCompanyAccountLookup();
  const accountName = (id: string | null): string =>
    (id && accounts?.find((a) => a.id === id)?.name) || '—';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={filters.incomeCategory ?? ''}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              incomeCategory: (e.target.value as IncomeCategory) || undefined,
              page: 1,
            }))
          }
          className="h-10 rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white"
          aria-label="Income category"
        >
          <option value="">All income categories</option>
          {INCOME_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <Input
          type="date"
          className="w-full sm:w-40"
          value={filters.dateFrom ?? ''}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, dateFrom: e.target.value || undefined, page: 1 }))
          }
        />
        <Input
          type="date"
          className="w-full sm:w-40"
          value={filters.dateTo ?? ''}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, dateTo: e.target.value || undefined, page: 1 }))
          }
        />
      </div>

      {isLoading && <InvoiceTableSkeleton />}

      {isError && (
        <div className="rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3 text-sm text-[var(--cdy-danger)]">
          Failed to load direct income. Please try again.
        </div>
      )}

      {!isLoading && !isError && data && data.data.length === 0 && (
        <EmptyState
          icon={Wallet}
          title="No direct income found"
          description={
            filters.incomeCategory || filters.dateFrom || filters.dateTo
              ? 'Try adjusting your filters'
              : 'Record income received outside of invoices to see it here'
          }
        />
      )}

      {!isLoading && data && data.data.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-lg border border-cdy-navy-border">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-cdy-navy-border bg-cdy-navy-light text-left text-cdy-muted">
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Client</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium text-right">VAT</th>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium">Received Into</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.data.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-cdy-navy-border/50 hover:bg-cdy-navy-light/50"
                  >
                    <td className="px-4 py-3 text-cdy-white">
                      {format(new Date(row.date), 'MMM d, yyyy')}
                    </td>
                    <td className="px-4 py-3 text-cdy-white">{row.description}</td>
                    <td className="px-4 py-3">
                      <IncomeCategoryBadge
                        category={row.incomeCategory}
                        label={row.incomeCategoryLabel}
                      />
                    </td>
                    <td className="px-4 py-3 text-cdy-muted">{row.clientName ?? '—'}</td>
                    <td className="px-4 py-3 text-right font-medium text-[var(--cdy-success)]">
                      {formatCurrency(row.amount, row.currency)}
                    </td>
                    <td className="px-4 py-3 text-right text-cdy-muted">
                      {row.vatAmount > 0 ? formatCurrency(row.vatAmount, row.currency) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <PaymentMethodBadge method={row.paymentMethod as PaymentMethod} />
                    </td>
                    <td className="px-4 py-3 text-cdy-muted">{accountName(row.accountId)}</td>
                    <td className="px-4 py-3 text-right">
                      <PermissionGate feature="finance.payments" action="write">
                        <Button variant="outline" size="sm" onClick={() => onEdit(row)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      </PermissionGate>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-cdy-muted">
            <span>
              Page {data.page} of {data.totalPages} ({data.total} records)
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={data.page <= 1}
                onClick={() => setFilters((prev) => ({ ...prev, page: (prev.page ?? 1) - 1 }))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={data.page >= data.totalPages}
                onClick={() => setFilters((prev) => ({ ...prev, page: (prev.page ?? 1) + 1 }))}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
