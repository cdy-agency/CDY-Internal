'use client';

import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { AlertTriangle, CheckCircle2, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  useJournal,
  useLedgerAccounts,
  useTrialBalance,
  useManualJournals,
  useManualJournalAccounts,
  useCreateManualJournal,
  useDeleteManualJournal,
  useSyncLedger,
  type JournalAccount,
  type JournalFilters,
  type LedgerAccountType,
} from '@/hooks/useAccounting';
import { usePermissions } from '@/context/PermissionContext';
import { formatCurrency, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { FeatureReadGate } from '@/components/FeatureReadGate';
import { PermissionGate } from '@/components/PermissionGate';

const SOURCE_TYPES: { value: string; label: string }[] = [
  { value: 'INVOICE', label: 'Invoice' },
  { value: 'PAYMENT', label: 'Payment received' },
  { value: 'CREDIT_NOTE', label: 'Credit note' },
  { value: 'CREDIT_NOTE_REFUND', label: 'Credit note refund' },
  { value: 'INVOICE_WRITEOFF', label: 'Invoice write-off' },
  { value: 'DIRECT_INCOME', label: 'Direct income' },
  { value: 'BILL', label: 'Bill' },
  { value: 'BILL_PAYMENT', label: 'Bill payment' },
  { value: 'EXPENSE', label: 'Expense' },
  { value: 'PAYROLL_RUN', label: 'Payroll run' },
  { value: 'PAYROLL_PAYMENT', label: 'Payroll payment' },
  { value: 'SALARY_ADVANCE', label: 'Salary advance' },
  { value: 'ADVANCE_REPAYMENT', label: 'Advance repayment' },
  { value: 'RESERVE_TRANSFER', label: 'Reserve transfer' },
  { value: 'TAX_PAYMENT', label: 'Tax payment' },
  { value: 'FIXED_ASSET', label: 'Fixed asset' },
  { value: 'DEPRECIATION', label: 'Depreciation' },
  { value: 'ASSET_DISPOSAL', label: 'Asset disposal' },
  { value: 'OPENING_BALANCE', label: 'Opening balance' },
  { value: 'MANUAL_JOURNAL', label: 'Manual journal' },
  { value: 'BALANCE_SHEET_ENTRY', label: 'Balance sheet entry' },
];

const sourceLabel = (s: string): string =>
  SOURCE_TYPES.find((t) => t.value === s)?.label ?? s.replace(/_/g, ' ').toLowerCase();

const TYPE_ORDER: LedgerAccountType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];

const selectClass =
  'h-10 rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white';

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }): JSX.Element {
  return (
    <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
      <p className="text-sm text-[var(--cdy-danger)]">{message}</p>
      <button onClick={onRetry} className="text-sm text-cdy-muted underline hover:text-cdy-white">
        Retry
      </button>
    </div>
  );
}

// ─── General ledger (audit trail) ─────────────────────────────────

function LedgerTab(): JSX.Element {
  const [filters, setFilters] = useState<JournalFilters>({ page: 1, limit: 50 });
  const [searchInput, setSearchInput] = useState('');
  const { data, isLoading, isFetching, isError, refetch } = useJournal(filters);
  const { data: accounts } = useLedgerAccounts();

  function update(patch: Partial<JournalFilters>): void {
    setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
        <div>
          <label className="mb-1 block text-xs text-cdy-muted">From</label>
          <Input type="date" className="w-40" value={filters.from ?? ''} onChange={(e) => update({ from: e.target.value || undefined })} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-cdy-muted">To</label>
          <Input type="date" className="w-40" value={filters.to ?? ''} onChange={(e) => update({ to: e.target.value || undefined })} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-cdy-muted">Source</label>
          <select
            className={selectClass}
            value={filters.sourceType ?? ''}
            onChange={(e) => update({ sourceType: e.target.value || undefined })}
          >
            <option value="">All sources</option>
            {SOURCE_TYPES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-cdy-muted">Account</label>
          <select
            className={cn(selectClass, 'max-w-[260px]')}
            value={filters.accountId ?? ''}
            onChange={(e) => update({ accountId: e.target.value || undefined })}
          >
            <option value="">All accounts</option>
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>
            ))}
          </select>
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            update({ search: searchInput.trim() || undefined });
          }}
        >
          <div>
            <label className="mb-1 block text-xs text-cdy-muted">Description</label>
            <Input className="w-48" placeholder="Search…" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        {(filters.from || filters.to || filters.sourceType || filters.accountId || filters.search) && (
          <button
            type="button"
            className="pb-2 text-xs text-cdy-muted underline hover:text-cdy-white"
            onClick={() => {
              setSearchInput('');
              setFilters({ page: 1, limit: filters.limit });
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {isLoading && <InvoiceTableSkeleton />}
      {isError && <ErrorBox message="Failed to load the general ledger." onRetry={() => void refetch()} />}

      {data && (
        <>
          <div className="overflow-x-auto rounded-lg border border-cdy-navy-border">
            <table className={cn('w-full min-w-[900px] text-sm', isFetching && 'opacity-70')}>
              <thead className="bg-cdy-navy text-left text-xs uppercase text-cdy-muted">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Memo</th>
                  <th className="px-4 py-3 text-right">Debit</th>
                  <th className="px-4 py-3 text-right">Credit</th>
                </tr>
              </thead>
              <tbody className="bg-cdy-navy-light">
                {data.data.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-cdy-muted">
                      No journal entries match these filters.
                    </td>
                  </tr>
                )}
                {data.data.map((entry) => (
                  <Fragment key={entry.id}>
                    <tr className={cn('border-t border-cdy-navy-border', entry.superseded && 'opacity-60')}>
                      <td className="px-4 pb-1 pt-3 align-top text-cdy-white">
                        {format(new Date(entry.date), 'MMM d, yyyy')}
                      </td>
                      <td colSpan={4} className="px-4 pb-1 pt-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-cdy-white">{entry.description}</span>
                          <span className="rounded-full border border-cdy-navy-border px-2 py-0.5 text-[11px] text-cdy-muted">
                            {sourceLabel(entry.sourceType)}
                          </span>
                          {entry.kind !== 'POSTING' && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">
                              {entry.kind.toLowerCase()}
                            </span>
                          )}
                          {entry.version > 1 && (
                            <span className="text-[11px] text-cdy-dim">v{entry.version}</span>
                          )}
                          {entry.superseded && (
                            <span className="rounded-full bg-cdy-red/15 px-2 py-0.5 text-[11px] text-cdy-red">
                              superseded {entry.supersededAt ? format(new Date(entry.supersededAt), 'MMM d, yyyy') : ''}
                            </span>
                          )}
                          <span className="ml-auto text-[11px] text-cdy-dim">
                            posted {format(new Date(entry.postedAt), 'MMM d, yyyy HH:mm')}
                          </span>
                        </div>
                      </td>
                    </tr>
                    {entry.lines.map((l, i) => (
                      <tr key={`${entry.id}-${i}`} className="text-xs">
                        <td />
                        <td className={cn('px-4 py-1 text-cdy-muted', l.credit > 0 && 'pl-10')}>
                          <span className="font-mono text-cdy-dim">{l.accountCode}</span> {l.accountName}
                        </td>
                        <td className="px-4 py-1 text-cdy-dim">{l.memo ?? ''}</td>
                        <td className="px-4 py-1 text-right font-mono text-cdy-white">
                          {l.debit ? formatCurrency(l.debit) : ''}
                        </td>
                        <td className="px-4 py-1 text-right font-mono text-cdy-white">
                          {l.credit ? formatCurrency(l.credit) : ''}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-cdy-muted">
            <span>
              {data.total} entr{data.total === 1 ? 'y' : 'ies'} · page {data.page} of {data.totalPages}
            </span>
            <div className="flex items-center gap-2">
              <select
                className={cn(selectClass, 'h-9')}
                value={filters.limit}
                onChange={(e) => update({ limit: Number(e.target.value) })}
              >
                {[25, 50, 100, 200].map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                size="sm"
                disabled={filters.page <= 1}
                onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={filters.page >= data.totalPages}
                onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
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

// ─── Trial balance ────────────────────────────────────────────────

function TrialBalanceTab(): JSX.Element {
  const [asOf, setAsOf] = useState(format(new Date(), 'yyyy-MM-dd'));
  const { data, isLoading, isError, refetch } = useTrialBalance(asOf || undefined);

  const grouped = useMemo(
    () =>
      TYPE_ORDER.map((t) => ({ type: t, rows: (data?.rows ?? []).filter((r) => r.type === t) })).filter(
        (g) => g.rows.length > 0,
      ),
    [data],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
        <label className="text-sm text-cdy-muted" htmlFor="tb-asof">
          As of
        </label>
        <Input id="tb-asof" type="date" className="w-44" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
        {data && (
          <span
            className={cn(
              'ml-auto flex items-center gap-2 text-sm',
              data.balanced ? 'text-green-400' : 'text-[var(--cdy-danger)]',
            )}
          >
            {data.balanced ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            {data.balanced
              ? 'Debits equal credits'
              : `Out of balance by ${formatCurrency(Math.abs(data.totalDebit - data.totalCredit))}`}
          </span>
        )}
      </div>

      {isLoading && <InvoiceTableSkeleton />}
      {isError && <ErrorBox message="Failed to load trial balance." onRetry={() => void refetch()} />}

      {data && (
        <div className="overflow-x-auto rounded-lg border border-cdy-navy-border">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-cdy-navy text-left text-xs uppercase text-cdy-muted">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3 text-right">Debit</th>
                <th className="px-4 py-3 text-right">Credit</th>
              </tr>
            </thead>
            <tbody className="bg-cdy-navy-light">
              {grouped.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-cdy-muted">
                    No postings up to this date.
                  </td>
                </tr>
              )}
              {grouped.map((g) => (
                <Fragment key={g.type}>
                  <tr>
                    <td colSpan={4} className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-cdy-dim">
                      {g.type.toLowerCase()}
                    </td>
                  </tr>
                  {g.rows.map((r) => (
                    <tr key={r.code} className="border-t border-cdy-navy-border/40">
                      <td className="px-4 py-2 font-mono text-cdy-dim">{r.code}</td>
                      <td className="px-4 py-2 text-cdy-white">{r.name}</td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-white">
                        {r.debit ? formatCurrency(r.debit) : ''}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-cdy-white">
                        {r.credit ? formatCurrency(r.credit) : ''}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-cdy-navy-border bg-cdy-navy font-semibold">
                <td className="px-4 py-3" />
                <td className="px-4 py-3 text-cdy-white">TOTAL</td>
                <td className="px-4 py-3 text-right font-mono text-cdy-white">{formatCurrency(data.totalDebit)}</td>
                <td className="px-4 py-3 text-right font-mono text-cdy-white">{formatCurrency(data.totalCredit)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Manual journals ──────────────────────────────────────────────

interface DraftLine {
  key: number;
  accountCode: string;
  debit: string;
  credit: string;
  memo: string;
}

let lineKey = 0;
const blankLine = (): DraftLine => ({ key: ++lineKey, accountCode: '', debit: '', credit: '', memo: '' });

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function JournalForm({
  accounts,
  onClose,
}: {
  accounts: JournalAccount[];
  onClose: () => void;
}): JSX.Element {
  const create = useCreateManualJournal();
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([blankLine(), blankLine()]);

  const totalDebit = r2(lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const totalCredit = r2(lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
  const balanced = totalDebit > 0 && totalDebit === totalCredit;

  const accountsByType = TYPE_ORDER.map((t) => ({
    type: t,
    accounts: accounts.filter((a) => a.type === t),
  })).filter((g) => g.accounts.length > 0);

  function patchLine(key: number, patch: Partial<DraftLine>): void {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  async function submit(): Promise<void> {
    if (!description.trim()) {
      toast.error('Description is required');
      return;
    }
    const payloadLines = lines
      .filter((l) => l.accountCode || Number(l.debit) || Number(l.credit))
      .map((l) => ({
        accountCode: l.accountCode,
        debit: r2(Number(l.debit) || 0),
        credit: r2(Number(l.credit) || 0),
        memo: l.memo.trim() || undefined,
      }));
    if (payloadLines.length < 2) {
      toast.error('A journal needs at least two lines');
      return;
    }
    if (payloadLines.some((l) => !l.accountCode)) {
      toast.error('Choose an account on every line');
      return;
    }
    if (payloadLines.some((l) => (l.debit > 0) === (l.credit > 0))) {
      toast.error('Each line must have either a debit or a credit (not both)');
      return;
    }
    if (!balanced) {
      toast.error('Debits must equal credits');
      return;
    }
    try {
      await create.mutateAsync({
        date,
        description: description.trim(),
        reference: reference.trim() || undefined,
        lines: payloadLines,
      });
      toast.success('Journal posted');
      onClose();
    } catch {
      /* interceptor shows the error */
    }
  }

  return (
    <div className="space-y-4 rounded-lg border border-cdy-navy-border bg-cdy-navy p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-cdy-white">New manual journal</h3>
        <button type="button" onClick={onClose} className="text-cdy-muted hover:text-cdy-white" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-cdy-muted">Date</label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-cdy-muted">Description</label>
          <Input
            value={description}
            placeholder="e.g. Opening balance — cash on hand"
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-cdy-muted">Reference (optional)</label>
          <Input value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs text-cdy-muted">
              <th className="pb-2 font-medium">Account</th>
              <th className="pb-2 font-medium">Memo</th>
              <th className="pb-2 text-right font-medium">Debit</th>
              <th className="pb-2 text-right font-medium">Credit</th>
              <th className="pb-2" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key}>
                <td className="py-1 pr-2">
                  <select
                    className={cn(selectClass, 'w-full')}
                    value={l.accountCode}
                    onChange={(e) => patchLine(l.key, { accountCode: e.target.value })}
                  >
                    <option value="">Select account…</option>
                    {accountsByType.map((g) => (
                      <optgroup key={g.type} label={g.type}>
                        {g.accounts.map((a) => (
                          <option key={a.code} value={a.code}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </td>
                <td className="py-1 pr-2">
                  <Input value={l.memo} onChange={(e) => patchLine(l.key, { memo: e.target.value })} />
                </td>
                <td className="w-36 py-1 pr-2">
                  <Input
                    type="number"
                    min={0}
                    className="text-right"
                    value={l.debit}
                    onChange={(e) => patchLine(l.key, { debit: e.target.value, credit: e.target.value ? '' : l.credit })}
                  />
                </td>
                <td className="w-36 py-1 pr-2">
                  <Input
                    type="number"
                    min={0}
                    className="text-right"
                    value={l.credit}
                    onChange={(e) => patchLine(l.key, { credit: e.target.value, debit: e.target.value ? '' : l.debit })}
                  />
                </td>
                <td className="py-1">
                  <button
                    type="button"
                    disabled={lines.length <= 2}
                    onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                    className="p-2 text-cdy-muted hover:text-cdy-red disabled:opacity-30"
                    aria-label="Remove line"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-cdy-navy-border text-sm font-medium">
              <td className="pt-2">
                <button
                  type="button"
                  onClick={() => setLines((prev) => [...prev, blankLine()])}
                  className="flex items-center gap-1 text-xs text-cdy-red hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add line
                </button>
              </td>
              <td className="pt-2 text-right text-cdy-muted">Totals</td>
              <td className="pt-2 pr-2 text-right font-mono text-cdy-white">{formatCurrency(totalDebit)}</td>
              <td className="pt-2 pr-2 text-right font-mono text-cdy-white">{formatCurrency(totalCredit)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={cn('text-xs', balanced ? 'text-green-400' : 'text-amber-300')}>
          {balanced
            ? 'Balanced — ready to post.'
            : `Difference: ${formatCurrency(Math.abs(totalDebit - totalCredit))}. Debits must equal credits.`}
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!balanced || create.isPending}>
            {create.isPending ? 'Posting…' : 'Post journal'}
          </Button>
        </div>
      </div>
      <p className="text-[11px] text-cdy-dim">
        Use manual journals for opening balances (e.g. Dr Cash on hand / Cr Opening balance equity) and accountant
        adjustments. Deleting a journal reverses it in the ledger; the audit trail keeps both postings.
      </p>
    </div>
  );
}

function ManualJournalsTab(): JSX.Element {
  const { canWrite } = usePermissions();
  const { data, isLoading, isError, refetch } = useManualJournals();
  const { data: accounts } = useManualJournalAccounts();
  const del = useDeleteManualJournal();
  const [formOpen, setFormOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const accountName = (code: string): string => accounts?.find((a) => a.code === code)?.name ?? code;

  async function confirmDelete(): Promise<void> {
    if (!deleteId) return;
    try {
      await del.mutateAsync(deleteId);
      toast.success('Journal reversed');
      setDeleteId(null);
    } catch {
      /* interceptor */
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-cdy-muted">
          Balanced journals entered by hand for opening balances and adjustments.
        </p>
        <PermissionGate feature="finance.settings" action="write">
          {!formOpen && (
            <Button size="sm" onClick={() => setFormOpen(true)}>
              <Plus className="h-4 w-4" /> New journal
            </Button>
          )}
        </PermissionGate>
      </div>

      {formOpen && canWrite('finance.settings') && (
        <JournalForm accounts={accounts ?? []} onClose={() => setFormOpen(false)} />
      )}

      {isLoading && <InvoiceTableSkeleton />}
      {isError && <ErrorBox message="Failed to load manual journals." onRetry={() => void refetch()} />}

      {data && data.length === 0 && (
        <p className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-8 text-center text-sm text-cdy-muted">
          No manual journals yet.
        </p>
      )}

      {data && data.length > 0 && (
        <div className="space-y-3">
          {data.map((j) => {
            const total = j.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
            return (
              <div key={j.id} className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-cdy-white">{j.description}</p>
                    <p className="text-xs text-cdy-muted">
                      {format(new Date(j.date), 'MMM d, yyyy')}
                      {j.reference ? ` · Ref ${j.reference}` : ''} · created{' '}
                      {format(new Date(j.createdAt), 'MMM d, yyyy')}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm text-cdy-white">{formatCurrency(total)}</span>
                    <PermissionGate feature="finance.settings" action="write">
                      <Button variant="ghost" size="sm" onClick={() => setDeleteId(j.id)}>
                        <Trash2 className="h-4 w-4" /> Delete
                      </Button>
                    </PermissionGate>
                  </div>
                </div>
                <table className="mt-3 w-full text-xs">
                  <tbody>
                    {j.lines.map((l, i) => (
                      <tr key={i} className="border-t border-cdy-navy-border/40">
                        <td className={cn('py-1 text-cdy-muted', Number(l.credit) > 0 && 'pl-6')}>
                          <span className="font-mono text-cdy-dim">{l.accountCode}</span> {accountName(l.accountCode)}
                          {l.memo ? <span className="text-cdy-dim"> — {l.memo}</span> : null}
                        </td>
                        <td className="w-32 py-1 text-right font-mono text-cdy-white">
                          {Number(l.debit) ? formatCurrency(Number(l.debit)) : ''}
                        </td>
                        <td className="w-32 py-1 text-right font-mono text-cdy-white">
                          {Number(l.credit) ? formatCurrency(Number(l.credit)) : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={deleteId !== null}
        title="Delete this journal?"
        description="The journal will be reversed in the general ledger. The audit trail keeps the original posting and its reversal."
        confirmLabel="Delete"
        isLoading={del.isPending}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────

type Tab = 'ledger' | 'trial' | 'manual';

export default function GeneralLedgerPage(): JSX.Element {
  const [tab, setTab] = useState<Tab>('ledger');
  const sync = useSyncLedger();

  async function handleSync(): Promise<void> {
    try {
      await sync.mutateAsync();
      toast.success('Ledger synchronised');
    } catch {
      /* interceptor */
    }
  }

  return (
    <FeatureReadGate feature="finance.reports" featureName="Financial Reports">
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-cdy-muted">
              <Link href="/finance/reports" className="hover:text-cdy-white">
                Reports
              </Link>{' '}
              / General Ledger
            </p>
            <h1 className="text-2xl font-semibold text-cdy-white">General Ledger</h1>
            <p className="mt-1 text-xs text-cdy-muted">
              Every posting and reversal, generated from recorded transactions.
            </p>
          </div>
          <Button variant="outline" onClick={() => void handleSync()} disabled={sync.isPending}>
            <RefreshCw className={cn('h-4 w-4', sync.isPending && 'animate-spin')} />
            {sync.isPending ? 'Syncing…' : 'Re-sync ledger'}
          </Button>
        </div>

        <div className="flex gap-1 border-b border-cdy-navy-border">
          {([
            ['ledger', 'Audit trail'],
            ['trial', 'Trial balance'],
            ['manual', 'Manual journals'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                '-mb-px border-b-2 px-4 py-2 text-sm transition-colors',
                tab === key
                  ? 'border-cdy-red text-cdy-white'
                  : 'border-transparent text-cdy-muted hover:text-cdy-white',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'ledger' && <LedgerTab />}
        {tab === 'trial' && <TrialBalanceTab />}
        {tab === 'manual' && <ManualJournalsTab />}
      </div>
    </FeatureReadGate>
  );
}
