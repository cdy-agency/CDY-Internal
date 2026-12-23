'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { Info, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { PermissionGate } from '@/components/PermissionGate';
import { useCanWrite } from '@/hooks/usePermission';
import { useEmployeeSalaries } from '@/hooks/usePayroll';
import { useCompanyAccountLookup } from '@/hooks/useCompanyAccounts';
import {
  ADVANCE_RECOVERY_METHOD_LABELS,
  SALARY_ADVANCE_STATUSES,
  useApproveSalaryAdvance,
  useCancelSalaryAdvance,
  useCreateSalaryAdvance,
  usePaySalaryAdvance,
  useRecordAdvanceRepayment,
  useRejectSalaryAdvance,
  useSalaryAdvance,
  useSalaryAdvances,
  useSalaryAdvancesByEmployee,
  type AdvanceRecoveryMethod,
  type SalaryAdvance,
  type SalaryAdvanceStatus,
} from '@/hooks/useSalaryAdvances';
import { cn, formatCurrency } from '@/lib/utils';
import type { ApiResponse, UserProfile } from '@cdy/shared';

// ─── Helpers ────────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<SalaryAdvanceStatus, { label: string; className: string }> = {
  PENDING: { label: 'Pending', className: 'bg-amber-500/20 text-amber-400' },
  APPROVED: { label: 'Approved', className: 'bg-blue-500/20 text-blue-400' },
  PAID: { label: 'Paid', className: 'bg-purple-500/20 text-purple-300' },
  PARTIALLY_RECOVERED: {
    label: 'Partially recovered',
    className: 'bg-cyan-500/20 text-cyan-300',
  },
  RECOVERED: { label: 'Recovered', className: 'bg-green-500/20 text-green-400' },
  REJECTED: { label: 'Rejected', className: 'bg-red-500/20 text-red-400' },
  CANCELLED: { label: 'Cancelled', className: 'bg-gray-500/20 text-gray-400' },
};

function StatusBadge({ status }: { status: SalaryAdvanceStatus }): JSX.Element {
  const s = STATUS_STYLES[status] ?? { label: status, className: 'bg-gray-500/20 text-gray-400' };
  return (
    <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', s.className)}>
      {s.label}
    </span>
  );
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : format(d, 'dd MMM yyyy');
}

function today(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

const selectClass =
  'h-10 rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white';

function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}): JSX.Element {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        className={cn(
          'max-h-[90vh] w-full overflow-y-auto rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-6',
          wide ? 'max-w-2xl' : 'max-w-md',
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold text-cdy-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-cdy-muted hover:text-cdy-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

function ReceivableNote(): JSX.Element {
  return (
    <div className="flex gap-3 rounded-lg border border-blue-500/30 bg-blue-500/10 p-4 text-sm text-cdy-muted">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
      <p>
        A salary advance is a <span className="font-medium text-cdy-white">staff receivable</span>{' '}
        (an asset owed back to the company), <span className="font-medium text-cdy-white">not an expense</span>.
        Paying an advance moves cash into &ldquo;Staff advances receivable&rdquo;; it is recovered through
        payroll deductions or cash repayments. The salary itself is expensed once, in the payroll run.
      </p>
    </div>
  );
}

// ─── Create advance ─────────────────────────────────────────────────────────

function CreateAdvanceModal({
  employees,
  onClose,
}: {
  employees: Array<{ id: string; name: string }>;
  onClose: () => void;
}): JSX.Element {
  const create = useCreateSalaryAdvance();
  const [employeeId, setEmployeeId] = useState('');
  const [amount, setAmount] = useState('');
  const [requestDate, setRequestDate] = useState(today());
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<AdvanceRecoveryMethod>('SINGLE_DEDUCTION');
  const [instalment, setInstalment] = useState('');
  const [expectedRecoveryDate, setExpectedRecoveryDate] = useState('');
  const [notes, setNotes] = useState('');

  const amountNum = parseFloat(amount) || 0;
  const instalmentNum = parseFloat(instalment) || 0;
  const instalmentCount =
    method === 'INSTALMENTS' && instalmentNum > 0 && amountNum > 0
      ? Math.ceil(amountNum / instalmentNum)
      : null;

  async function submit(): Promise<void> {
    if (!employeeId) return void toast.error('Select an employee');
    if (amountNum < 1) return void toast.error('Enter an amount');
    if (!reason.trim()) return void toast.error('Reason is required');
    if (method === 'INSTALMENTS') {
      if (instalmentNum < 1) return void toast.error('Enter the instalment amount');
      if (instalmentNum > amountNum) {
        return void toast.error('Instalment cannot exceed the advance amount');
      }
    }
    try {
      await create.mutateAsync({
        employeeId,
        amount: amountNum,
        requestDate,
        reason: reason.trim(),
        recoveryMethod: method,
        instalmentAmount: method === 'INSTALMENTS' ? instalmentNum : undefined,
        expectedRecoveryDate: expectedRecoveryDate || undefined,
        notes: notes.trim() || undefined,
      });
      toast.success('Salary advance recorded');
      onClose();
    } catch {
      /* interceptor */
    }
  }

  return (
    <Modal title="New salary advance" onClose={onClose}>
      <div className="space-y-3">
        <label className="block text-sm text-cdy-muted">
          Employee
          <select
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            className={cn(selectClass, 'mt-1 w-full')}
          >
            <option value="">Select employee…</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          {employees.length === 0 && (
            <span className="mt-1 block text-xs">
              No employees with a payroll salary.{' '}
              <Link href="/finance/payroll/salaries" className="text-cdy-red hover:underline">
                Set up salaries
              </Link>
            </span>
          )}
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-cdy-muted">
            Amount (RWF)
            <Input
              type="number"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1"
            />
          </label>
          <label className="block text-sm text-cdy-muted">
            Request date
            <Input
              type="date"
              value={requestDate}
              onChange={(e) => setRequestDate(e.target.value)}
              className="mt-1"
            />
          </label>
        </div>
        <label className="block text-sm text-cdy-muted">
          Reason
          <Input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1" />
        </label>
        <label className="block text-sm text-cdy-muted">
          Recovery method
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as AdvanceRecoveryMethod)}
            className={cn(selectClass, 'mt-1 w-full')}
          >
            {(Object.keys(ADVANCE_RECOVERY_METHOD_LABELS) as AdvanceRecoveryMethod[]).map((m) => (
              <option key={m} value={m}>
                {ADVANCE_RECOVERY_METHOD_LABELS[m]}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs">
            {method === 'SINGLE_DEDUCTION' &&
              'The full outstanding balance is deducted from the next payroll.'}
            {method === 'INSTALMENTS' &&
              'A fixed amount is deducted from each payroll until fully recovered.'}
            {method === 'MANUAL' &&
              'Nothing is deducted automatically — finance enters the recovery on the payroll line or records cash repayments.'}
          </span>
        </label>
        {method === 'INSTALMENTS' && (
          <label className="block text-sm text-cdy-muted">
            Instalment amount per payroll (RWF)
            <Input
              type="number"
              min={1}
              value={instalment}
              onChange={(e) => setInstalment(e.target.value)}
              className="mt-1"
            />
            {instalmentCount !== null && (
              <span className="mt-1 block text-xs">
                ≈ {instalmentCount} payroll{instalmentCount !== 1 ? 's' : ''} to recover
              </span>
            )}
          </label>
        )}
        <label className="block text-sm text-cdy-muted">
          Expected recovery date (optional)
          <Input
            type="date"
            value={expectedRecoveryDate}
            onChange={(e) => setExpectedRecoveryDate(e.target.value)}
            className="mt-1"
          />
        </label>
        <label className="block text-sm text-cdy-muted">
          Notes (optional)
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" />
        </label>
        <p className="text-xs text-cdy-muted">
          The advance is created as <span className="text-cdy-white">Pending</span> and must be
          approved, then marked as paid, before it can be recovered.
        </p>
      </div>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          className="bg-cdy-red hover:bg-cdy-red/90"
          disabled={create.isPending}
          onClick={() => void submit()}
        >
          {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Record advance'}
        </Button>
      </div>
    </Modal>
  );
}

// ─── Action modals ──────────────────────────────────────────────────────────

function RejectModal({ advance, onClose }: { advance: SalaryAdvance; onClose: () => void }): JSX.Element {
  const reject = useRejectSalaryAdvance();
  const [reason, setReason] = useState('');
  async function submit(): Promise<void> {
    if (!reason.trim()) return void toast.error('Reason is required');
    try {
      await reject.mutateAsync({ id: advance.id, reason: reason.trim() });
      toast.success('Advance rejected');
      onClose();
    } catch {
      /* interceptor */
    }
  }
  return (
    <Modal title={`Reject advance — ${advance.employeeName}`} onClose={onClose}>
      <label className="block text-sm text-cdy-muted">
        Reason (required)
        <Input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1" />
      </label>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          className="bg-cdy-red hover:bg-cdy-red/90"
          disabled={reject.isPending}
          onClick={() => void submit()}
        >
          {reject.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Reject'}
        </Button>
      </div>
    </Modal>
  );
}

function AccountSelect({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}): JSX.Element {
  const { data: accounts, isLoading, isError } = useCompanyAccountLookup();
  return (
    <label className="block text-sm text-cdy-muted">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(selectClass, 'mt-1 w-full')}
        disabled={isLoading}
      >
        <option value="">{isLoading ? 'Loading accounts…' : 'Not specified'}</option>
        {(accounts ?? []).map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
            {a.provider ? ` — ${a.provider}` : ''}
            {a.currency ? ` (${a.currency})` : ''}
          </option>
        ))}
      </select>
      {isError && (
        <span className="mt-1 block text-xs text-amber-400">
          Could not load company accounts.
        </span>
      )}
    </label>
  );
}

function PayModal({ advance, onClose }: { advance: SalaryAdvance; onClose: () => void }): JSX.Element {
  const pay = usePaySalaryAdvance();
  const [paymentDate, setPaymentDate] = useState(today());
  const [accountId, setAccountId] = useState('');
  async function submit(): Promise<void> {
    try {
      await pay.mutateAsync({ id: advance.id, paymentDate, paidFromAccountId: accountId });
      toast.success('Advance marked as paid');
      onClose();
    } catch {
      /* interceptor */
    }
  }
  return (
    <Modal title={`Mark advance paid — ${advance.employeeName}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-cdy-muted">
          Amount:{' '}
          <span className="font-medium text-cdy-white">
            {formatCurrency(advance.amount, advance.currency)}
          </span>
        </p>
        <label className="block text-sm text-cdy-muted">
          Payment date
          <Input
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            className="mt-1"
          />
        </label>
        <AccountSelect label="Paid from (company account)" value={accountId} onChange={setAccountId} />
        <p className="text-xs text-cdy-muted">
          This posts Dr Staff advances receivable / Cr cash — it is not recorded as an expense.
        </p>
      </div>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          className="bg-cdy-red hover:bg-cdy-red/90"
          disabled={pay.isPending}
          onClick={() => void submit()}
        >
          {pay.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Mark paid'}
        </Button>
      </div>
    </Modal>
  );
}

function RepaymentModal({
  advance,
  onClose,
}: {
  advance: SalaryAdvance;
  onClose: () => void;
}): JSX.Element {
  const repay = useRecordAdvanceRepayment();
  const [amount, setAmount] = useState(String(advance.outstanding));
  const [recoveredAt, setRecoveredAt] = useState(today());
  const [accountId, setAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const amountNum = parseFloat(amount) || 0;

  async function submit(): Promise<void> {
    if (amountNum < 1) return void toast.error('Enter an amount');
    if (amountNum > advance.outstanding + 0.001) {
      return void toast.error('Repayment exceeds the outstanding balance');
    }
    try {
      await repay.mutateAsync({
        id: advance.id,
        amount: amountNum,
        recoveredAt,
        accountId,
        notes: notes.trim(),
      });
      toast.success('Repayment recorded');
      onClose();
    } catch {
      /* interceptor */
    }
  }

  return (
    <Modal title={`Record cash repayment — ${advance.employeeName}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-cdy-muted">
          Outstanding:{' '}
          <span className="font-medium text-cdy-white">
            {formatCurrency(advance.outstanding, advance.currency)}
          </span>
        </p>
        <label className="block text-sm text-cdy-muted">
          Amount repaid
          <Input
            type="number"
            min={1}
            max={advance.outstanding}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="mt-1"
          />
        </label>
        <label className="block text-sm text-cdy-muted">
          Date received
          <Input
            type="date"
            value={recoveredAt}
            onChange={(e) => setRecoveredAt(e.target.value)}
            className="mt-1"
          />
        </label>
        <AccountSelect label="Received into (company account)" value={accountId} onChange={setAccountId} />
        <label className="block text-sm text-cdy-muted">
          Notes (optional)
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" />
        </label>
      </div>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          className="bg-cdy-red hover:bg-cdy-red/90"
          disabled={repay.isPending}
          onClick={() => void submit()}
        >
          {repay.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Record repayment'}
        </Button>
      </div>
    </Modal>
  );
}

// ─── Detail ─────────────────────────────────────────────────────────────────

type SubAction = 'reject' | 'pay' | 'repay' | null;

function AdvanceDetailModal({
  advanceId,
  currentUserId,
  onClose,
}: {
  advanceId: string;
  currentUserId: string | null;
  onClose: () => void;
}): JSX.Element {
  const { data: advance, isLoading, isError } = useSalaryAdvance(advanceId);
  const approve = useApproveSalaryAdvance();
  const cancel = useCancelSalaryAdvance();
  const canWrite = useCanWrite('finance.payroll');
  const [sub, setSub] = useState<SubAction>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  async function doApprove(): Promise<void> {
    try {
      await approve.mutateAsync(advanceId);
      toast.success('Advance approved');
    } catch {
      /* interceptor */
    }
  }

  async function doCancel(): Promise<void> {
    try {
      await cancel.mutateAsync(advanceId);
      toast.success('Advance cancelled');
      setConfirmCancel(false);
    } catch {
      /* interceptor */
    }
  }

  const isOwn = !!advance && advance.employeeId === currentUserId;
  const unpaid = advance?.status === 'PENDING' || advance?.status === 'APPROVED';
  const recoverable = advance?.status === 'PAID' || advance?.status === 'PARTIALLY_RECOVERED';

  return (
    <>
      <Modal title="Salary advance" onClose={onClose} wide>
        {isLoading && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-cdy-muted" />
          </div>
        )}
        {isError && <p className="py-6 text-center text-sm text-red-400">Could not load this advance.</p>}
        {advance && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-lg font-semibold text-cdy-white">{advance.employeeName}</p>
                <p className="text-xs text-cdy-muted">Requested {fmtDate(advance.requestDate)}</p>
              </div>
              <StatusBadge status={advance.status} />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ['Amount', formatCurrency(advance.amount, advance.currency)],
                ['Recovered', formatCurrency(advance.recoveredAmount, advance.currency)],
                ['Outstanding', formatCurrency(advance.outstanding, advance.currency)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md bg-cdy-navy p-3">
                  <p className="text-xs text-cdy-muted">{label}</p>
                  <p className="mt-1 font-semibold text-cdy-white">{value}</p>
                </div>
              ))}
            </div>

            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {[
                ['Reason', advance.reason],
                [
                  'Recovery method',
                  ADVANCE_RECOVERY_METHOD_LABELS[advance.recoveryMethod] ?? advance.recoveryMethod,
                ],
                [
                  'Instalment',
                  advance.instalmentAmount != null
                    ? formatCurrency(advance.instalmentAmount, advance.currency)
                    : '—',
                ],
                ['Expected recovery', fmtDate(advance.expectedRecoveryDate)],
                ['Approved', advance.approvedAt ? fmtDate(advance.approvedAt) : '—'],
                ['Paid on', fmtDate(advance.paymentDate)],
                ...(advance.rejectionReason ? [['Rejection reason', advance.rejectionReason]] : []),
                ...(advance.notes ? [['Notes', advance.notes]] : []),
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 border-b border-cdy-navy-border/50 py-1">
                  <dt className="text-cdy-muted">{label}</dt>
                  <dd className="text-right text-cdy-white">{value}</dd>
                </div>
              ))}
            </dl>

            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-cdy-muted">
                Recovery history
              </p>
              {advance.recoveries.length === 0 ? (
                <p className="text-sm text-cdy-muted">No recoveries recorded yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-md border border-cdy-navy-border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-cdy-navy-border text-left text-cdy-muted">
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Method</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                        <th className="px-3 py-2 font-medium">Reference</th>
                      </tr>
                    </thead>
                    <tbody>
                      {advance.recoveries.map((r) => (
                        <tr key={r.id} className="border-b border-cdy-navy-border/50">
                          <td className="px-3 py-2 text-cdy-white">{fmtDate(r.recoveredAt)}</td>
                          <td className="px-3 py-2 text-cdy-muted">
                            {r.method === 'PAYROLL' ? 'Payroll deduction' : r.method === 'CASH' ? 'Cash repayment' : r.method}
                          </td>
                          <td className="px-3 py-2 text-right text-cdy-white">
                            {formatCurrency(r.amount, advance.currency)}
                          </td>
                          <td className="px-3 py-2 text-cdy-muted">
                            {r.payrollRunId ? (
                              <Link
                                href={`/finance/payroll/${r.payrollRunId}`}
                                className="text-cdy-red hover:underline"
                              >
                                Payroll run
                              </Link>
                            ) : (
                              r.notes ?? '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {canWrite && (unpaid || recoverable) && (
              <PermissionGate feature="finance.payroll" action="write">
                <div className="flex flex-wrap justify-end gap-2 border-t border-cdy-navy-border pt-4">
                  {advance.status === 'PENDING' && (
                    <Button
                      size="sm"
                      className="bg-green-600 hover:bg-green-600/90"
                      disabled={approve.isPending || isOwn}
                      title={isOwn ? 'You cannot approve your own advance' : undefined}
                      onClick={() => void doApprove()}
                    >
                      {approve.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Approve'}
                    </Button>
                  )}
                  {advance.status === 'APPROVED' && (
                    <Button size="sm" className="bg-cdy-red hover:bg-cdy-red/90" onClick={() => setSub('pay')}>
                      Mark paid
                    </Button>
                  )}
                  {unpaid && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setSub('reject')}>
                        Reject
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmCancel(true)}>
                        Cancel advance
                      </Button>
                    </>
                  )}
                  {recoverable && (
                    <Button size="sm" className="bg-cdy-red hover:bg-cdy-red/90" onClick={() => setSub('repay')}>
                      Record cash repayment
                    </Button>
                  )}
                </div>
              </PermissionGate>
            )}
            {isOwn && advance.status === 'PENDING' && (
              <p className="text-right text-xs text-cdy-muted">
                Your own advance must be approved by someone else.
              </p>
            )}
          </div>
        )}
      </Modal>

      {advance && sub === 'reject' && <RejectModal advance={advance} onClose={() => setSub(null)} />}
      {advance && sub === 'pay' && <PayModal advance={advance} onClose={() => setSub(null)} />}
      {advance && sub === 'repay' && <RepaymentModal advance={advance} onClose={() => setSub(null)} />}
      {advance && confirmCancel && (
        <Modal title="Cancel this advance?" onClose={() => setConfirmCancel(false)}>
          <p className="text-sm text-cdy-muted">
            The {formatCurrency(advance.amount, advance.currency)} advance for {advance.employeeName} will be
            cancelled. This cannot be undone.
          </p>
          <div className="mt-6 flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
              Keep
            </Button>
            <Button
              className="bg-cdy-red hover:bg-cdy-red/90"
              disabled={cancel.isPending}
              onClick={() => void doCancel()}
            >
              {cancel.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cancel advance'}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

export default function SalaryAdvancesPage(): JSX.Element {
  const [employeeId, setEmployeeId] = useState('');
  const [status, setStatus] = useState<SalaryAdvanceStatus | ''>('');
  const [outstandingOnly, setOutstandingOnly] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  const { data: advances, isLoading, isError, refetch } = useSalaryAdvances({
    employeeId: employeeId || undefined,
    status: status || undefined,
    outstanding: outstandingOnly,
  });
  const { data: byEmployee, isLoading: byEmployeeLoading } = useSalaryAdvancesByEmployee();
  const { data: salaries } = useEmployeeSalaries();

  useEffect(() => {
    void api
      .get<ApiResponse<UserProfile>>('/auth/me')
      .then((res) => setUserId(res.data.data.id))
      .catch(() => setUserId(null));
  }, []);

  /** Employees for the picker: payroll salaries (employeeId = User id). */
  const payrollEmployees = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of salaries ?? []) {
      if (s.isActive && !map.has(s.employeeId)) map.set(s.employeeId, s.employeeName);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [salaries]);

  /** Employees for the filter: payroll employees + anyone with an advance. */
  const filterEmployees = useMemo(() => {
    const map = new Map<string, string>(payrollEmployees.map((e) => [e.id, e.name]));
    for (const e of byEmployee ?? []) if (!map.has(e.employeeId)) map.set(e.employeeId, e.employeeName);
    for (const a of advances ?? []) if (!map.has(a.employeeId)) map.set(a.employeeId, a.employeeName);
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [payrollEmployees, byEmployee, advances]);

  const totals = useMemo(() => {
    const rows = byEmployee ?? [];
    return {
      advanced: rows.reduce((s, r) => s + r.totalAdvanced, 0),
      recovered: rows.reduce((s, r) => s + r.totalRecovered, 0),
      outstanding: rows.reduce((s, r) => s + r.outstanding, 0),
      employeesOutstanding: rows.filter((r) => r.outstanding > 0).length,
    };
  }, [byEmployee]);

  const pendingCount = (advances ?? []).filter((a) => a.status === 'PENDING').length;
  const hasFilters = !!employeeId || !!status || outstandingOnly;

  return (
    <div className="space-y-6">
      <nav className="text-sm text-cdy-muted">
        <Link href="/finance" className="hover:text-cdy-white">Finance</Link>
        <span className="mx-2">/</span>
        <Link href="/finance/payroll" className="hover:text-cdy-white">Payroll</Link>
        <span className="mx-2">/</span>
        <span className="text-cdy-white">Salary advances</span>
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-cdy-white">Salary advances</h1>
          <p className="mt-1 text-sm text-cdy-muted">
            Request, approve, pay and recover staff salary advances.
          </p>
        </div>
        <PermissionGate feature="finance.payroll" action="write">
          <Button className="bg-cdy-red hover:bg-cdy-red/90" onClick={() => setCreateOpen(true)}>
            New advance
          </Button>
        </PermissionGate>
      </div>

      <ReceivableNote />

      {/* Totals */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Outstanding (receivable)', value: formatCurrency(totals.outstanding) },
          { label: 'Total advanced', value: formatCurrency(totals.advanced) },
          { label: 'Total recovered', value: formatCurrency(totals.recovered) },
          { label: 'Employees with balance', value: String(totals.employeesOutstanding) },
        ].map((c) => (
          <div key={c.label} className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
            <p className="text-xs text-cdy-muted">{c.label}</p>
            <p className="mt-1 text-xl font-semibold text-cdy-white">
              {byEmployeeLoading ? <span className="text-cdy-muted">…</span> : c.value}
            </p>
          </div>
        ))}
      </div>

      {/* Per-employee summary */}
      <div className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light">
        <div className="border-b border-cdy-navy-border px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-cdy-muted">By employee</p>
          <p className="mt-0.5 text-xs text-cdy-muted">Advances paid out, recovered and outstanding.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead>
              <tr className="border-b border-cdy-navy-border text-left text-cdy-muted">
                <th className="px-4 py-2 font-medium">Employee</th>
                <th className="px-4 py-2 text-right font-medium">Advances</th>
                <th className="px-4 py-2 text-right font-medium">Advanced</th>
                <th className="px-4 py-2 text-right font-medium">Recovered</th>
                <th className="px-4 py-2 text-right font-medium">Outstanding</th>
                <th className="px-4 py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {byEmployeeLoading && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-cdy-muted">Loading…</td>
                </tr>
              )}
              {!byEmployeeLoading && (byEmployee ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-cdy-muted">
                    No advances have been paid out yet.
                  </td>
                </tr>
              )}
              {(byEmployee ?? []).map((e) => (
                <tr key={e.employeeId} className="border-b border-cdy-navy-border/50">
                  <td className="px-4 py-2 text-cdy-white">{e.employeeName}</td>
                  <td className="px-4 py-2 text-right text-cdy-muted">
                    {e.count}
                    {e.openAdvances > 0 && <span className="ml-1 text-xs">({e.openAdvances} open)</span>}
                  </td>
                  <td className="px-4 py-2 text-right text-cdy-white">{formatCurrency(e.totalAdvanced)}</td>
                  <td className="px-4 py-2 text-right text-cdy-white">{formatCurrency(e.totalRecovered)}</td>
                  <td
                    className={cn(
                      'px-4 py-2 text-right font-medium',
                      e.outstanding > 0 ? 'text-amber-400' : 'text-cdy-muted',
                    )}
                  >
                    {formatCurrency(e.outstanding)}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      className="text-xs text-cdy-red hover:underline"
                      onClick={() => setEmployeeId(e.employeeId)}
                    >
                      View advances
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={employeeId}
          onChange={(e) => setEmployeeId(e.target.value)}
          className={selectClass}
          aria-label="Filter by employee"
        >
          <option value="">All employees</option>
          {filterEmployees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as SalaryAdvanceStatus | '')}
          className={selectClass}
          aria-label="Filter by status"
          disabled={outstandingOnly}
        >
          <option value="">All statuses</option>
          {SALARY_ADVANCE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_STYLES[s].label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm text-cdy-muted">
          <input
            type="checkbox"
            checked={outstandingOnly}
            onChange={(e) => {
              setOutstandingOnly(e.target.checked);
              if (e.target.checked) setStatus('');
            }}
          />
          Outstanding only
        </label>
        {hasFilters && (
          <button
            type="button"
            className="text-xs text-cdy-muted underline hover:text-cdy-white"
            onClick={() => {
              setEmployeeId('');
              setStatus('');
              setOutstandingOnly(false);
            }}
          >
            Clear filters
          </button>
        )}
        {pendingCount > 0 && (
          <span className="ml-auto rounded-full bg-amber-500/20 px-3 py-1 text-xs text-amber-400">
            {pendingCount} awaiting approval
          </span>
        )}
      </div>

      {/* List */}
      {isLoading ? (
        <InvoiceTableSkeleton />
      ) : isError ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-center text-sm text-red-400">
          Could not load salary advances.{' '}
          <button type="button" className="underline" onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-cdy-navy-border bg-cdy-navy-light">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-cdy-navy-border text-left text-cdy-muted">
                <th className="px-4 py-3 font-medium">Employee</th>
                <th className="px-4 py-3 font-medium">Requested</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Recovery</th>
                <th className="px-4 py-3 text-right font-medium">Recovered</th>
                <th className="px-4 py-3 text-right font-medium">Outstanding</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {(advances ?? []).length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-cdy-muted">
                    {hasFilters ? 'No advances match these filters.' : 'No salary advances yet.'}
                  </td>
                </tr>
              )}
              {(advances ?? []).map((a) => (
                <tr key={a.id} className="border-b border-cdy-navy-border/50">
                  <td className="px-4 py-3 text-cdy-white">
                    <div>{a.employeeName}</div>
                    <div className="max-w-[220px] truncate text-xs text-cdy-muted" title={a.reason}>
                      {a.reason}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-cdy-muted">{fmtDate(a.requestDate)}</td>
                  <td className="px-4 py-3 text-right text-cdy-white">
                    {formatCurrency(a.amount, a.currency)}
                  </td>
                  <td className="px-4 py-3 text-cdy-muted">
                    {ADVANCE_RECOVERY_METHOD_LABELS[a.recoveryMethod] ?? a.recoveryMethod}
                    {a.recoveryMethod === 'INSTALMENTS' && a.instalmentAmount != null && (
                      <div className="text-xs">{formatCurrency(a.instalmentAmount, a.currency)} / payroll</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-cdy-white">
                    {formatCurrency(a.recoveredAmount, a.currency)}
                  </td>
                  <td
                    className={cn(
                      'px-4 py-3 text-right font-medium',
                      a.outstanding > 0 ? 'text-amber-400' : 'text-cdy-muted',
                    )}
                  >
                    {formatCurrency(a.outstanding, a.currency)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={a.status} />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="text-xs text-cdy-red hover:underline"
                      onClick={() => setSelectedId(a.id)}
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen && (
        <CreateAdvanceModal employees={payrollEmployees} onClose={() => setCreateOpen(false)} />
      )}
      {selectedId && (
        <AdvanceDetailModal
          advanceId={selectedId}
          currentUserId={userId}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
