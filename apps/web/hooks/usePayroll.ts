'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import type {
  ApiResponse,
  PayrollLineItem,
  PayrollRun,
  EmployeeSalary,
} from '@cdy/shared';

/** Line item as returned by the API — includes the salary advance recovery
 * (not yet on the shared PayrollLineItem type). */
export type PayrollLineItemWithAdvance = PayrollLineItem & { advanceRecovery?: number };

export function usePayrollRuns(month?: string) {
  return useQuery({
    queryKey: ['payroll', 'runs', month],
    queryFn: async (): Promise<PayrollRun[]> => {
      const qs = month ? `?month=${month}` : '';
      const res = await api.get<ApiResponse<PayrollRun[]>>(`/payroll/runs${qs}`);
      return res.data.data;
    },
    staleTime: 30_000,
  });
}

export function usePayrollRun(id: string) {
  return useQuery({
    queryKey: ['payroll', 'run', id],
    queryFn: async (): Promise<PayrollRun> => {
      const res = await api.get<ApiResponse<PayrollRun>>(`/payroll/runs/${id}`);
      return res.data.data;
    },
    enabled: !!id,
    staleTime: 15_000,
  });
}

export interface PayrollPreviewEmployee {
  id: string;
  name: string;
  email: string;
  baseSalary: number;
  commission: number;
  grossPay: number;
  /** Planned salary advance recovery for this month (deducted from net). */
  advanceRecovery: number;
  /** Total outstanding (paid, not yet recovered) advances of the employee. */
  outstandingAdvances: number;
  netPay: number;
  alreadyInRun: boolean;
}

export interface PayrollPreview {
  employeeCount: number;
  approvedCommissionTotal: number;
  agentCount: number;
  estimatedTotalNet: number;
  employees: PayrollPreviewEmployee[];
}

export function usePayrollPreview(month: string) {
  return useQuery({
    queryKey: ['payroll', 'preview', month],
    queryFn: async (): Promise<PayrollPreview> => {
      const res = await api.get<ApiResponse<PayrollPreview>>(
        `/payroll/runs/preview?month=${month}`,
      );
      return res.data.data;
    },
    enabled: !!month,
    staleTime: 30_000,
  });
}

export function useMarkPayrollItemPaid(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (itemId: string): Promise<PayrollLineItem> => {
      const res = await api.patch<ApiResponse<PayrollLineItem>>(
        `/payroll/runs/${runId}/items/${itemId}/mark-paid`,
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['payroll', 'run', runId] });
      void queryClient.invalidateQueries({ queryKey: ['payroll', 'dashboard'] });
    },
  });
}

export function useEmployeeSalaries() {
  return useQuery({
    queryKey: ['payroll', 'salaries'],
    queryFn: async (): Promise<EmployeeSalary[]> => {
      const res = await api.get<ApiResponse<EmployeeSalary[]>>('/payroll/salaries');
      return res.data.data;
    },
    staleTime: 60_000,
  });
}
