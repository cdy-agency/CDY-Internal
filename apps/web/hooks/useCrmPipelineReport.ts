'use client';

import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import type { ApiResponse, CrmSummary } from '@cdy/shared';

/**
 * CRM summary as returned by GET /crm/summary — the shared CrmSummary type
 * does not yet include the monthly pipeline fields.
 */
export type CrmSummaryWithMonthlyPipeline = CrmSummary & {
  /** Pipeline value of opportunities created this month only (resets monthly). */
  currentMonthPipelineValue?: number;
  currentMonthActiveOpportunities?: number;
  currentMonthWonValue?: number;
};

export type PipelineGranularity = 'month' | 'quarter' | 'year';

export interface PipelinePeriodRow {
  period: string;
  label: string;
  from: string;
  to: string;
  pipelineValue: number;
  opportunities: number;
  activeOpportunities: number;
  won: number;
  wonValue: number;
  lost: number;
  lostValue: number;
  conversionRate: number;
  byStage: Record<string, { count: number; value: number }>;
  bySalesperson: Array<{
    salespersonId: string | null;
    name: string;
    pipelineValue: number;
    opportunities: number;
    won: number;
    wonValue: number;
  }>;
}

export interface PipelineMonthlyReport {
  granularity: PipelineGranularity;
  from: string;
  to: string;
  filters: { salespersonId: string | null; stage: string | null };
  note: string;
  periods: PipelinePeriodRow[];
  totals: {
    opportunities: number;
    won: number;
    wonValue: number;
    lost: number;
    lostValue: number;
    conversionRate: number;
  };
}

export interface PipelineMonthlyFilters {
  /** YYYY-MM */
  from?: string;
  /** YYYY-MM */
  to?: string;
  granularity?: PipelineGranularity;
  salespersonId?: string;
  stage?: string;
}

export function usePipelineMonthlyReport(filters: PipelineMonthlyFilters) {
  return useQuery({
    queryKey: ['crm', 'reports', 'pipeline-monthly', filters],
    queryFn: async (): Promise<PipelineMonthlyReport> => {
      const params = new URLSearchParams();
      if (filters.from) params.set('from', filters.from);
      if (filters.to) params.set('to', filters.to);
      if (filters.granularity) params.set('granularity', filters.granularity);
      if (filters.salespersonId) params.set('salespersonId', filters.salespersonId);
      if (filters.stage) params.set('stage', filters.stage);
      const qs = params.toString();
      const res = await api.get<ApiResponse<PipelineMonthlyReport>>(
        `/crm/reports/pipeline-monthly${qs ? `?${qs}` : ''}`,
      );
      return res.data.data;
    },
    staleTime: 120_000,
  });
}
