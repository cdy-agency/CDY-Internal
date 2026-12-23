'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { X, Loader2, Info, Plus, PiggyBank, ArrowDownLeft, ArrowUpRight, Pencil } from 'lucide-react';
import toast from 'react-hot-toast';
import type { AxiosError } from 'axios';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PermissionGate } from '@/components/PermissionGate';
import { CompanyAccountSelect } from '@/components/finance/accounts/CompanyAccountSelect';
import { useCompanyAccountLookup } from '@/hooks/useCompanyAccounts';
import { formatCurrency } from '@/lib/utils';
import type { ApiResponse } from '@cdy/shared';

// ─── Types (apps/api/src/finance/reserve/reserve.service.ts) ──────────────────

type ReserveCategory = 'EMERGENCY' | 'EQUIPMENT' | 'TAX' | 'GENERAL_SAVINGS' | 'OTHER';
type ReserveTxType = 'DEPOSIT' | 'WITHDRAWAL';

const RESERVE_CATEGORIES: { value: ReserveCategory; label: string }[] = [
  { value: 'EMERGENCY', label: 'Emergency Reserve' },
  { value: 'EQUIPMENT', label: 'Equipment Reserve' },
  { value: 'TAX', label: 'Tax Reserve' },
  { value: 'GENERAL_SAVINGS', label: 'General Savings' },
  { value: 'OTHER', label: 'Other Reserve' },
];

interface ReserveAccount {
  id: string;
  name: string;
  category: ReserveCategory;
  categoryLabel: string;
  description: string | null;
  notes: string | null;
  balance: number;
  currency: string;
  isActive: boolean;
  totalDeposited: number;
  totalWithdrawn: number;
  transactionCount: number;
  lastTransactionAt: string | null;
}

interface ReserveSummary {
  totalReserved: number;
  totalCashAndBank: number | null;
  availableOperatingCash: number | null;
  depositsThisMonth: number;
  withdrawalsThisMonth: number;
  accountCount: number;
  currency: string;
}

interface ReserveTransaction {
  id: string;
  reserveAccountId: string;
  type: ReserveTxType;
  amount: number;
  balanceAfter: number;
  description: string;
  reference: string | null;
  companyAccountId: string | null;
  transactionDate: string | null;
  createdAt: string;
  reserveAccount?: { id: string; name: string; category: ReserveCategory } | null;
}

const SELECT_CLASS =
  'flex h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white';

const RESERVE_KEY = ['finance', 'reserve'] as const;

function todayStr(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function errMessage(err: unknown, fallback: string): string {
  return (err as AxiosError<{ message?: string | string[] }>).response?.data?.message
    ? String((err as AxiosError<{ message?: string | string[] }>).response?.data?.message)
    : fallback;
}

// ─── Data hooks ───────────────────────────────────────────────────────────────

function useReserveSummary() {
  return useQuery({
    queryKey: [...RESERVE_KEY, 'summary'],
    queryFn: async (): Promise<ReserveSummary> => {
      const res = await api.get<ApiResponse<ReserveSummary>>('/finance/reserve/summary');
      return res.data.data;
    },
    staleTime: 30_000,
  });
}

function useReserveAccounts(includeInactive: boolean) {
  return useQuery({
    queryKey: [...RESERVE_KEY, 'accounts', includeInactive],
    queryFn: async (): Promise<ReserveAccount[]> => {
      const res = await api.get<ApiResponse<ReserveAccount[]>>(
        `/finance/reserve/accounts${includeInactive ? '?includeInactive=true' : ''}`,
      );
      return res.data.data.map((a) => ({
        ...a,
        balance: Number(a.balance),
        totalDeposited: Number(a.totalDeposited),
        totalWithdrawn: Number(a.totalWithdrawn),
      }));
    },
    staleTime: 30_000,
  });
}

function useReserveTransactions(filters: { reserveAccountId?: string; type?: ReserveTxType }) {
  return useQuery({
    queryKey: [...RESERVE_KEY, 'transactions', filters],
    queryFn: async (): Promise<ReserveTransaction[]> => {
      const params = new URLSearchParams();
      if (filters.reserveAccountId) params.set('reserveAccountId', filters.reserveAccountId);
      if (filters.type) params.set('type', filters.type);
      const qs = params.toString();
      const res = await api.get<ApiResponse<ReserveTransaction[]>>(
        `/finance/reserve/transactions${qs ? `?${qs}` : ''}`,
      );
      return res.data.data.map((t) => ({
        ...t,
        amount: Number(t.amount),
        balanceAfter: Number(t.balanceAfter),
      }));
    },
    staleTime: 30_000,
  });
}

// ─── Modal shell ──────────────────────────────────────────────────────────────

function Modal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose} role="presentation" />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-6 shadow-xl"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-cdy-white">{title}</h2>
              {subtitle && <p className="mt-0.5 text-sm text-cdy-muted">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1 text-cdy-muted hover:bg-cdy-navy hover:text-cdy-white"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}

// ─── Create / edit reserve account ───────────────────────────────────────────

function ReserveAccountModal({
  account,
  onClose,
  onSaved,
}: {
  /** null = create */
  account: ReserveAccount | null;
  onClose: () => void;
  onSaved: () => void;
}): JSX.Element {
  const isEdit = Boolean(account);
  const [name, setName] = useState(account?.name ?? '');
  const [category, setCategory] = useState<ReserveCategory>(account?.category ?? 'EMERGENCY');
  const [description, setDescription] = useState(account?.description ?? '');
  const [currency, setCurrency] = useState(account?.currency ?? 'RWF');
  const [notes, setNotes] = useState(account?.notes ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const currencyLocked = isEdit && (account?.transactionCount ?? 0) > 0;

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!name.trim()) {
      setError('Name is required');
      return;
    }
    if (!/^[A-Za-z]{3}$/.test(currency.trim())) {
      setError('Currency must be a 3-letter code, e.g. RWF');
      return;
    }
    setLoading(true);
    setError('');
    const payload = {
      name: name.trim(),
      category,
      description: description.trim() || undefined,
      notes: notes.trim() || undefined,
      ...(currencyLocked ? {} : { currency: currency.trim().toUpperCase() }),
    };
    try {
      if (isEdit && account) {
        await api.patch(`/finance/reserve/accounts/${account.id}`, payload, { skipErrorToast: true });
        toast.success('Reserve account updated');
      } else {
        await api.post('/finance/reserve/accounts', payload, { skipErrorToast: true });
        toast.success('Reserve account created');
      }
      onSaved();
    } catch (err) {
      setError(errMessage(err, 'Failed to save reserve account'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal title={isEdit ? 'Edit Reserve Account' : 'New Reserve Account'} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-red-800 bg-red-900/20 p-3 text-sm text-red-400">{error}</div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="ra-name">Name *</Label>
          <Input
            id="ra-name"
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Emergency Fund"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ra-category">Category *</Label>
          <select
            id="ra-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ReserveCategory)}
            className={SELECT_CLASS}
          >
            {RESERVE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ra-currency">Currency</Label>
          <Input
            id="ra-currency"
            value={currency}
            maxLength={3}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            disabled={currencyLocked}
          />
          {currencyLocked && (
            <p className="text-xs text-cdy-muted">Currency cannot change once transactions exist.</p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ra-description">Description</Label>
          <Input
            id="ra-description"
            value={description}
            maxLength={500}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What is this money set aside for?"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ra-notes">Notes</Label>
          <textarea
            id="ra-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="flex w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white"
          />
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {isEdit ? 'Save Changes' : 'Create Account'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Deposit / withdraw ───────────────────────────────────────────────────────

function TransferModal({
  mode,
  accounts,
  initialAccountId,
  onClose,
  onDone,
}: {
  mode: ReserveTxType;
  accounts: ReserveAccount[];
  initialAccountId?: string;
  onClose: () => void;
  onDone: () => void;
}): JSX.Element {
  const isDeposit = mode === 'DEPOSIT';
  const activeAccounts = accounts.filter((a) => a.isActive);
  const [reserveAccountId, setReserveAccountId] = useState(
    initialAccountId ?? activeAccounts[0]?.id ?? '',
  );
  const [companyAccountId, setCompanyAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayStr());
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const selected = activeAccounts.find((a) => a.id === reserveAccountId);
  const currency = selected?.currency ?? 'RWF';
  const amountNum = Number(amount);
  const isOverBalance = !isDeposit && selected !== undefined && amountNum > selected.balance;

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!reserveAccountId) {
      setError('Choose a reserve account');
      return;
    }
    if (!(amountNum >= 1)) {
      setError('Enter an amount of at least 1');
      return;
    }
    if (isOverBalance) {
      setError(`Amount exceeds the available balance (${formatCurrency(selected?.balance ?? 0, currency)})`);
      return;
    }
    if (!description.trim()) {
      setError('Description is required');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await api.post(
        isDeposit ? '/finance/reserve/deposit' : '/finance/reserve/withdraw',
        {
          reserveAccountId,
          amount: amountNum,
          description: description.trim(),
          reference: reference.trim() || undefined,
          companyAccountId: companyAccountId || undefined,
          transactionDate: date || undefined,
        },
        { skipErrorToast: true },
      );
      toast.success(isDeposit ? 'Deposit recorded' : 'Withdrawal recorded');
      onDone();
    } catch (err) {
      setError(errMessage(err, isDeposit ? 'Failed to record deposit' : 'Failed to record withdrawal'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      title={isDeposit ? 'Move money into a reserve' : 'Move money out of a reserve'}
      subtitle={
        isDeposit
          ? 'Transfer from an operating account into a reserve account.'
          : 'Transfer from a reserve account back to an operating account.'
      }
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="flex gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 text-xs text-blue-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This is an internal transfer between company accounts. It is <strong>not</strong> income
            or an expense and does not affect profit.
          </span>
        </div>

        {error && (
          <div className="rounded-lg border border-red-800 bg-red-900/20 p-3 text-sm text-red-400">{error}</div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="tr-reserve">Reserve account *</Label>
          <select
            id="tr-reserve"
            value={reserveAccountId}
            onChange={(e) => setReserveAccountId(e.target.value)}
            className={SELECT_CLASS}
          >
            <option value="">— Select reserve account —</option>
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {formatCurrency(a.balance, a.currency)}
              </option>
            ))}
          </select>
        </div>

        <CompanyAccountSelect
          id="tr-company"
          label={isDeposit ? 'From operating account' : 'To operating account'}
          value={companyAccountId}
          onChange={setCompanyAccountId}
          hint={
            isDeposit
              ? 'The bank / mobile-money / cash account the money leaves.'
              : 'The bank / mobile-money / cash account the money returns to.'
          }
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="tr-amount">Amount ({currency}) *</Label>
            <Input
              id="tr-amount"
              type="number"
              min="1"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={isOverBalance ? 'border-red-600' : ''}
            />
            {!isDeposit && selected && (
              <p className={`text-xs ${isOverBalance ? 'text-red-400' : 'text-cdy-muted'}`}>
                Available: {formatCurrency(selected.balance, currency)}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr-date">Date</Label>
            <Input
              id="tr-date"
              type="date"
              value={date}
              max={todayStr()}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tr-description">Description *</Label>
          <Input
            id="tr-description"
            value={description}
            maxLength={500}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={isDeposit ? 'e.g. Monthly emergency top-up' : 'e.g. Laptop replacement'}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tr-reference">Reference</Label>
          <Input
            id="tr-reference"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="Bank / MoMo transaction ID (optional)"
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading || isOverBalance || activeAccounts.length === 0}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {isDeposit ? 'Record Deposit' : 'Record Withdrawal'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Page pieces ──────────────────────────────────────────────────────────────

function SummaryCard({
  label,
  value,
  currency,
  loading,
  hint,
  tone = 'default',
}: {
  label: string;
  value: number | null | undefined;
  currency: string;
  loading: boolean;
  hint?: string;
  tone?: 'default' | 'reserve' | 'available';
}): JSX.Element {
  const color =
    tone === 'reserve' ? 'text-amber-300' : tone === 'available' ? 'text-green-400' : 'text-cdy-white';
  return (
    <div className="rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-5">
      <p className="text-sm text-cdy-muted">{label}</p>
      {loading ? (
        <div className="mt-2 h-8 w-40 animate-pulse rounded bg-cdy-navy" />
      ) : (
        <p className={`mt-1 font-mono text-2xl font-bold ${color}`}>
          {value === null || value === undefined ? '—' : formatCurrency(value, currency)}
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-cdy-dim">{hint}</p>}
    </div>
  );
}

function ReserveAccountCard({
  account,
  selected,
  onSelect,
  onDeposit,
  onWithdraw,
  onEdit,
  onToggleActive,
  toggling,
}: {
  account: ReserveAccount;
  selected: boolean;
  onSelect: () => void;
  onDeposit: () => void;
  onWithdraw: () => void;
  onEdit: () => void;
  onToggleActive: () => void;
  toggling: boolean;
}): JSX.Element {
  const canDeactivate = account.balance === 0;
  return (
    <div
      className={`flex flex-col rounded-xl border bg-cdy-navy-light p-5 transition-colors ${
        selected ? 'border-cdy-red' : 'border-cdy-navy-border'
      } ${account.isActive ? '' : 'opacity-60'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-cdy-white">{account.name}</p>
          <span className="mt-1 inline-flex rounded-full border border-cdy-navy-border bg-cdy-navy px-2 py-0.5 text-xs text-cdy-muted">
            {account.categoryLabel}
          </span>
          {!account.isActive && (
            <span className="ml-2 inline-flex rounded-full border border-gray-600 px-2 py-0.5 text-xs text-gray-400">
              Inactive
            </span>
          )}
        </div>
        <PermissionGate feature="finance.reserve" action="write">
          <button
            type="button"
            onClick={onEdit}
            className="rounded-md p-1 text-cdy-muted hover:bg-cdy-navy hover:text-cdy-white"
            aria-label={`Edit ${account.name}`}
          >
            <Pencil className="h-4 w-4" />
          </button>
        </PermissionGate>
      </div>
      {account.description && (
        <p className="mt-2 line-clamp-2 text-xs text-cdy-muted">{account.description}</p>
      )}

      <p className="mt-4 text-xs text-cdy-dim">Balance</p>
      <p className="font-mono text-2xl font-bold text-cdy-white">
        {formatCurrency(account.balance, account.currency)}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-cdy-navy-border pt-3 text-xs">
        <div>
          <dt className="text-cdy-dim">Total deposited</dt>
          <dd className="font-mono text-green-400">{formatCurrency(account.totalDeposited, account.currency)}</dd>
        </div>
        <div>
          <dt className="text-cdy-dim">Total withdrawn</dt>
          <dd className="font-mono text-red-400">{formatCurrency(account.totalWithdrawn, account.currency)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-cdy-dim">Last transaction</dt>
          <dd className="text-cdy-muted">
            {account.lastTransactionAt
              ? format(new Date(account.lastTransactionAt), 'MMM d, yyyy')
              : 'No transactions yet'}
            {account.transactionCount > 0 && ` · ${account.transactionCount} total`}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={onSelect}>
          {selected ? 'Showing history' : 'History'}
        </Button>
        {account.isActive && (
          <PermissionGate feature="finance.reserve" action="write">
            <Button variant="outline" size="sm" onClick={onDeposit}>
              <ArrowDownLeft className="h-3.5 w-3.5" /> Deposit
            </Button>
            <Button variant="outline" size="sm" onClick={onWithdraw} disabled={account.balance <= 0}>
              <ArrowUpRight className="h-3.5 w-3.5" /> Withdraw
            </Button>
          </PermissionGate>
        )}
        <PermissionGate feature="finance.reserve" action="write">
          <Button
            variant="ghost"
            size="sm"
            onClick={onToggleActive}
            disabled={toggling || (account.isActive && !canDeactivate)}
            title={
              account.isActive && !canDeactivate
                ? 'Withdraw the remaining balance before deactivating'
                : undefined
            }
          >
            {toggling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {account.isActive ? 'Deactivate' : 'Reactivate'}
          </Button>
        </PermissionGate>
      </div>
    </div>
  );
}

const TYPE_FILTERS = [
  { key: '', label: 'All' },
  { key: 'DEPOSIT', label: 'Deposits' },
  { key: 'WITHDRAWAL', label: 'Withdrawals' },
] as const;

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ReservePage(): JSX.Element {
  const queryClient = useQueryClient();
  const [showInactive, setShowInactive] = useState(false);
  const [historyAccountId, setHistoryAccountId] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | ReserveTxType>('');
  const [accountModal, setAccountModal] = useState<{ account: ReserveAccount | null } | null>(null);
  const [transfer, setTransfer] = useState<{ mode: ReserveTxType; accountId?: string } | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const summary = useReserveSummary();
  const accountsQuery = useReserveAccounts(showInactive);
  const transactions = useReserveTransactions({
    reserveAccountId: historyAccountId || undefined,
    type: typeFilter || undefined,
  });
  const { data: companyAccounts } = useCompanyAccountLookup();

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const activeAccounts = accounts.filter((a) => a.isActive);
  const currency = summary.data?.currency ?? 'RWF';

  // Drop a history selection that points at an account no longer listed.
  useEffect(() => {
    if (historyAccountId && accountsQuery.data && !accounts.some((a) => a.id === historyAccountId)) {
      setHistoryAccountId('');
    }
  }, [accounts, accountsQuery.data, historyAccountId]);

  const accountName = (id: string): string => accounts.find((a) => a.id === id)?.name ?? '—';
  const companyAccountName = (id: string | null): string =>
    (id && companyAccounts?.find((a) => a.id === id)?.name) || '—';

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: RESERVE_KEY });
    void queryClient.invalidateQueries({ queryKey: ['finance', 'summary'] });
    void queryClient.invalidateQueries({ queryKey: ['accounting'] });
  }

  async function toggleActive(account: ReserveAccount): Promise<void> {
    setTogglingId(account.id);
    try {
      await api.patch(`/finance/reserve/accounts/${account.id}`, { isActive: !account.isActive });
      toast.success(account.isActive ? 'Reserve account deactivated' : 'Reserve account reactivated');
      refresh();
    } catch {
      /* interceptor shows the error */
    } finally {
      setTogglingId(null);
    }
  }

  const s = summary.data;

  return (
    <div className="max-w-6xl space-y-6 md:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-cdy-white">Reserve Accounts</h1>
          <p className="mt-0.5 text-sm text-cdy-muted">
            Money set aside inside the business — emergency, equipment, tax and savings reserves.
          </p>
        </div>
        <PermissionGate feature="finance.reserve" action="write">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setAccountModal({ account: null })}>
              <Plus className="h-4 w-4" /> New reserve
            </Button>
            <Button
              variant="outline"
              onClick={() => setTransfer({ mode: 'DEPOSIT' })}
              disabled={activeAccounts.length === 0}
            >
              + Deposit
            </Button>
            <Button
              onClick={() => setTransfer({ mode: 'WITHDRAWAL' })}
              disabled={!activeAccounts.some((a) => a.balance > 0)}
            >
              − Withdraw
            </Button>
          </div>
        </PermissionGate>
      </div>

      <div className="flex gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Deposits and withdrawals are <strong>internal transfers</strong> between your operating
          accounts and reserves. They are not income or expenses and never affect profit — they only
          change how much operating cash is available.
        </span>
      </div>

      {(summary.isError || accountsQuery.isError) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-800/40 bg-red-900/10 px-4 py-3">
          <p className="text-sm text-red-400">Failed to load reserve data.</p>
          <button
            type="button"
            onClick={() => {
              void summary.refetch();
              void accountsQuery.refetch();
            }}
            className="text-sm text-cdy-muted underline hover:text-cdy-white"
          >
            Retry
          </button>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <SummaryCard
          label="Total Cash & Bank"
          value={s?.totalCashAndBank}
          currency={currency}
          loading={summary.isLoading}
          hint="All bank, mobile-money, cash and reserve balances"
        />
        <SummaryCard
          label="Total Reserved"
          value={s?.totalReserved}
          currency={currency}
          loading={summary.isLoading}
          tone="reserve"
          hint={
            s
              ? `${s.accountCount} active reserve${s.accountCount === 1 ? '' : 's'} · +${formatCurrency(
                  s.depositsThisMonth,
                  currency,
                )} / −${formatCurrency(s.withdrawalsThisMonth, currency)} this month`
              : undefined
          }
        />
        <SummaryCard
          label="Available Operating Cash"
          value={s?.availableOperatingCash}
          currency={currency}
          loading={summary.isLoading}
          tone="available"
          hint={
            s && s.availableOperatingCash === null
              ? 'Ledger unavailable — figure could not be computed'
              : 'Cash & bank minus reserved money'
          }
        />
      </div>

      {/* Accounts */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-cdy-white">
            Reserve accounts
          </h2>
          <label className="flex items-center gap-2 text-xs text-cdy-muted">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            Show inactive
          </label>
        </div>

        {accountsQuery.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-64 animate-pulse rounded-xl border border-cdy-navy-border bg-cdy-navy-light" />
            ))}
          </div>
        ) : accounts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-cdy-navy-border bg-cdy-navy-light p-10 text-center">
            <PiggyBank className="mx-auto mb-3 h-8 w-8 text-cdy-muted" />
            <p className="text-sm text-cdy-muted">No reserve accounts yet.</p>
            <PermissionGate feature="finance.reserve" action="write">
              <Button className="mt-4" onClick={() => setAccountModal({ account: null })}>
                <Plus className="h-4 w-4" /> Create your first reserve
              </Button>
            </PermissionGate>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {accounts.map((a) => (
              <ReserveAccountCard
                key={a.id}
                account={a}
                selected={historyAccountId === a.id}
                onSelect={() => setHistoryAccountId(historyAccountId === a.id ? '' : a.id)}
                onDeposit={() => setTransfer({ mode: 'DEPOSIT', accountId: a.id })}
                onWithdraw={() => setTransfer({ mode: 'WITHDRAWAL', accountId: a.id })}
                onEdit={() => setAccountModal({ account: a })}
                onToggleActive={() => void toggleActive(a)}
                toggling={togglingId === a.id}
              />
            ))}
          </div>
        )}
      </div>

      {/* Transaction history */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-cdy-white">
            Transaction history
            {historyAccountId && (
              <span className="ml-2 normal-case text-cdy-muted">— {accountName(historyAccountId)}</span>
            )}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={historyAccountId}
              onChange={(e) => setHistoryAccountId(e.target.value)}
              className="h-8 rounded-md border border-cdy-navy-border bg-cdy-navy px-2 text-xs text-cdy-white"
              aria-label="Reserve account"
            >
              <option value="">All reserve accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {TYPE_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setTypeFilter(f.key)}
                className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${
                  typeFilter === f.key ? 'bg-blue-900/40 text-blue-400' : 'text-cdy-muted hover:bg-cdy-navy-light'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-cdy-navy-border bg-cdy-navy-light">
          {transactions.isLoading ? (
            <div className="space-y-2 p-4">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-8 animate-pulse rounded bg-cdy-navy" />
              ))}
            </div>
          ) : transactions.isError ? (
            <div className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-red-400">
              Failed to load transactions.
              <button
                type="button"
                onClick={() => void transactions.refetch()}
                className="text-cdy-muted underline hover:text-cdy-white"
              >
                Retry
              </button>
            </div>
          ) : (transactions.data ?? []).length === 0 ? (
            <div className="py-12 text-center text-sm text-cdy-muted">
              {typeFilter
                ? `No ${typeFilter === 'DEPOSIT' ? 'deposits' : 'withdrawals'} yet.`
                : 'No transactions yet. Make the first deposit to start a reserve.'}
            </div>
          ) : (
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-cdy-navy-border text-left text-xs text-cdy-muted">
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 text-right font-medium">Balance after</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium">Reserve account</th>
                  <th className="px-4 py-3 font-medium">Operating account</th>
                </tr>
              </thead>
              <tbody>
                {(transactions.data ?? []).map((t) => {
                  const acc = accounts.find((a) => a.id === t.reserveAccountId);
                  const cur = acc?.currency ?? currency;
                  const isDeposit = t.type === 'DEPOSIT';
                  return (
                    <tr key={t.id} className="border-b border-cdy-navy-border/50 last:border-0">
                      <td className="px-4 py-3 text-cdy-white">
                        {format(new Date(t.transactionDate ?? t.createdAt), 'MMM d, yyyy')}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                            isDeposit ? 'bg-green-900/30 text-green-400' : 'bg-red-900/30 text-red-400'
                          }`}
                        >
                          {isDeposit ? 'Deposit' : 'Withdrawal'}
                        </span>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold ${
                          isDeposit ? 'text-green-400' : 'text-red-400'
                        }`}
                      >
                        {isDeposit ? '+' : '−'} {formatCurrency(t.amount, cur)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-cdy-muted">
                        {formatCurrency(t.balanceAfter, cur)}
                      </td>
                      <td className="px-4 py-3 text-cdy-white">
                        {t.description}
                        {t.reference && <span className="block text-xs text-cdy-dim">Ref: {t.reference}</span>}
                      </td>
                      <td className="px-4 py-3 text-cdy-muted">
                        {t.reserveAccount?.name ?? accountName(t.reserveAccountId)}
                      </td>
                      <td className="px-4 py-3 text-cdy-muted">
                        {t.companyAccountId ? (
                          <>
                            {isDeposit ? 'from ' : 'to '}
                            {companyAccountName(t.companyAccountId)}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {accountModal && (
        <ReserveAccountModal
          account={accountModal.account}
          onClose={() => setAccountModal(null)}
          onSaved={() => {
            setAccountModal(null);
            refresh();
          }}
        />
      )}
      {transfer && (
        <TransferModal
          mode={transfer.mode}
          accounts={accounts}
          initialAccountId={transfer.accountId}
          onClose={() => setTransfer(null)}
          onDone={() => {
            setTransfer(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
