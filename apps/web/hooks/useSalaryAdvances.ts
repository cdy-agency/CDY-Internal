'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import type { ApiResponse } from '@cdy/shared';

// ─── Types (mirror apps/api/src/payroll/salary-advances.service.ts) ─────────

export type SalaryAdvanceStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'PAID'
  | 'PARTIALLY_RECOVERED'
  | 'RECOVERED'
  | 'REJECTED'
  | 'CANCELLED';

export type AdvanceRecoveryMethod = 'SINGLE_DEDUCTION' | 'INSTALMENTS' | 'MANUAL';

export const SALARY_ADVANCE_STATUSES: SalaryAdvanceStatus[] = [
  'PENDING',
  'APPROVED',
  'PAID',
  'PARTIALLY_RECOVERED',
  'RECOVERED',
  'REJECTED',
  'CANCELLED',
];

export const ADVANCE_RECOVERY_METHOD_LABELS: Record<AdvanceRecoveryMethod, string> = {
  SINGLE_DEDUCTION: 'Full deduction (next payroll)',
  INSTALMENTS: 'Instalments',
  MANUAL: 'Manual',
};

export interface SalaryAdvanceRecovery {
  id: string;
  amount: number;
  recoveredAt: string;
  /** PAYROLL | CASH */
  method: string;
  payrollRunId: string | null;
  accountId: string | null;
  notes: string | null;
}

export interface SalaryAdvance {
  id: string;
  employeeId: string;
  employeeName: string;
  amount: number;
  currency: string;
  requestDate: string;
  paymentDate: string | null;
  reason: string;
  approvedBy: string | null;
  approvedAt: string | null;
  recoveryMethod: AdvanceRecoveryMethod;
  instalmentAmount: number | null;
  expectedRecoveryDate: string | null;
  status: SalaryAdvanceStatus;
  recoveredAmount: number;
  outstanding: number;
  paidFromAccountId: string | null;
  rejectionReason: string | null;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  recoveries: SalaryAdvanceRecovery[];
}

export interface SalaryAdvanceEmployeeSummary {
  employeeId: string;
  employeeName: string;
  count: number;
  totalAdvanced: number;
  totalRecovered: number;
  outstanding: number;
  openAdvances: number;
}

export interface SalaryAdvanceFilters {
  employeeId?: string;
  status?: SalaryAdvanceStatus;
  outstanding?: boolean;
}

export interface CreateSalaryAdvanceInput {
  employeeId: string;
  amount: number;
  requestDate: string;
  reason: string;
  recoveryMethod: AdvanceRecoveryMethod;
  instalmentAmount?: number;
  expectedRecoveryDate?: string;
  notes?: string;
}

export interface PayrollDashboard {
  month: string;
  runs: Array<{ id: string; status: string; employees: number }>;
  totalMonthlyPayroll: number;
  totalTax: number;
  totalOtherDeductions: number;
  totalAdvanceRecoveries: number;
  totalDeductions: number;
  netPayable: number;
  advancesPaidThisMonth: number;
  advancesPaidCount: number;
  outstandingAdvances: number;
  employeesWithOutstandingAdvances: number;
  advancesPendingApproval: number;
  paymentStatus: {
    employees: number;
    paid: number;
    pending: number;
    amountPaid: number;
    amountUnpaid: number;
    /** NO_RUN | PAID | PARTIALLY_PAID | UNPAID */
    status: string;
  };
}

// ─── Queries ────────────────────────────────────────────────────────────────

export function useSalaryAdvances(filters: SalaryAdvanceFilters = {}) {
  return useQuery({
    queryKey: ['payroll', 'advances', 'list', filters],
    queryFn: async (): Promise<SalaryAdvance[]> => {
      const params = new URLSearchParams();
      if (filters.employeeId) params.set('employeeId', filters.employeeId);
      if (filters.status) params.set('status', filters.status);
      if (filters.outstanding) params.set('outstanding', 'true');
      const qs = params.toString();
      const res = await api.get<ApiResponse<SalaryAdvance[]>>(
        `/payroll/advances${qs ? `?${qs}` : ''}`,
      );
      return res.data.data;
    },
    staleTime: 15_000,
  });
}

export function useSalaryAdvancesByEmployee() {
  return useQuery({
    queryKey: ['payroll', 'advances', 'by-employee'],
    queryFn: async (): Promise<SalaryAdvanceEmployeeSummary[]> => {
      const res = await api.get<ApiResponse<SalaryAdvanceEmployeeSummary[]>>(
        '/payroll/advances/by-employee',
      );
      return res.data.data;
    },
    staleTime: 15_000,
  });
}

export function useSalaryAdvance(id: string | null) {
  return useQuery({
    queryKey: ['payroll', 'advances', 'detail', id],
    queryFn: async (): Promise<SalaryAdvance> => {
      const res = await api.get<ApiResponse<SalaryAdvance>>(`/payroll/advances/${id}`);
      return res.data.data;
    },
    enabled: !!id,
    staleTime: 10_000,
  });
}

export function usePayrollDashboard(month: string) {
  return useQuery({
    queryKey: ['payroll', 'dashboard', month],
    queryFn: async (): Promise<PayrollDashboard> => {
      const res = await api.get<ApiResponse<PayrollDashboard>>(
        `/payroll/dashboard?month=${month}`,
      );
      return res.data.data;
    },
    enabled: /^\d{4}-\d{2}$/.test(month),
    staleTime: 30_000,
  });
}

// ─── Mutations ──────────────────────────────────────────────────────────────

/** Advances feed the payroll dashboard, previews and finance overview. */
function useInvalidateAdvances() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['payroll', 'advances'] });
    void queryClient.invalidateQueries({ queryKey: ['payroll', 'dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['payroll', 'preview'] });
    void queryClient.invalidateQueries({ queryKey: ['accounting'] });
    void queryClient.invalidateQueries({ queryKey: ['ceo'] });
  };
}

export function useCreateSalaryAdvance() {
  const invalidate = useInvalidateAdvances();
  return useMutation({
    mutationFn: async (input: CreateSalaryAdvanceInput): Promise<SalaryAdvance> => {
      const res = await api.post<ApiResponse<SalaryAdvance>>('/payroll/advances', input);
      return res.data.data;
    },
    onSuccess: invalidate,
  });
}

export function useApproveSalaryAdvance() {
  const invalidate = useInvalidateAdvances();
  return useMutation({
    mutationFn: async (id: string): Promise<SalaryAdvance> => {
      const res = await api.post<ApiResponse<SalaryAdvance>>(`/payroll/advances/${id}/approve`);
      return res.data.data;
    },
    onSuccess: invalidate,
  });
}

export function useRejectSalaryAdvance() {
  const invalidate = useInvalidateAdvances();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }): Promise<SalaryAdvance> => {
      const res = await api.post<ApiResponse<SalaryAdvance>>(`/payroll/advances/${id}/reject`, {
        reason,
      });
      return res.data.data;
    },
    onSuccess: invalidate,
  });
}

export function useCancelSalaryAdvance() {
  const invalidate = useInvalidateAdvances();
  return useMutation({
    mutationFn: async (id: string): Promise<SalaryAdvance> => {
      const res = await api.post<ApiResponse<SalaryAdvance>>(`/payroll/advances/${id}/cancel`);
      return res.data.data;
    },
    onSuccess: invalidate,
  });
}

export function usePaySalaryAdvance() {
  const invalidate = useInvalidateAdvances();
  return useMutation({
    mutationFn: async ({
      id,
      paymentDate,
      paidFromAccountId,
    }: {
      id: string;
      paymentDate?: string;
      paidFromAccountId?: string;
    }): Promise<SalaryAdvance> => {
      const res = await api.post<ApiResponse<SalaryAdvance>>(`/payroll/advances/${id}/pay`, {
        paymentDate: paymentDate || undefined,
        paidFromAccountId: paidFromAccountId || undefined,
      });
      return res.data.data;
    },
    onSuccess: invalidate,
  });
}

export function useRecordAdvanceRepayment() {
  const invalidate = useInvalidateAdvances();
  return useMutation({
    mutationFn: async ({
      id,
      amount,
      recoveredAt,
      accountId,
      notes,
    }: {
      id: string;
      amount: number;
      recoveredAt?: string;
      accountId?: string;
      notes?: string;
    }): Promise<SalaryAdvance> => {
      const res = await api.post<ApiResponse<SalaryAdvance>>(
        `/payroll/advances/${id}/repayments`,
        {
          amount,
          recoveredAt: recoveredAt || undefined,
          accountId: accountId || undefined,
          notes: notes || undefined,
        },
      );
      return res.data.data;
    },
    onSuccess: invalidate,
  });
}
