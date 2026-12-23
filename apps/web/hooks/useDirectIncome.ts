'use client';

import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import type { ApiResponse } from '@cdy/shared';
import type { DirectIncomeEntry } from '@/hooks/useVentures';
import type { IncomeCategory } from '@/components/finance/directIncome/incomeCategories';

/** GET /finance/income/direct row (direct-income.service.ts serialize). */
export interface DirectIncomeRecord extends DirectIncomeEntry {
  incomeCategory: IncomeCategory | null;
  incomeCategoryLabel: string | null;
  accountId: string | null;
  projectId: string | null;
  vatAmount: number;
  isInternalTransfer?: boolean;
}

export interface DirectIncomeList {
  data: DirectIncomeRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: { totalThisMonth: number; countThisMonth: number };
}

export interface DirectIncomeFilters {
  incomeCategory?: IncomeCategory;
  clientId?: string;
  ventureId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export function useDirectIncomeList(filters: DirectIncomeFilters, enabled = true) {
  return useQuery({
    queryKey: ['direct-income', filters],
    queryFn: async (): Promise<DirectIncomeList> => {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v !== undefined && v !== '') params.set(k, String(v));
      });
      const res = await api.get<ApiResponse<DirectIncomeList>>(
        `/finance/income/direct?${params.toString()}`,
      );
      return res.data.data;
    },
    enabled,
    staleTime: 30_000,
  });
}
