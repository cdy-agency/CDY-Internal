'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Package, Pencil, Plus, Trash2, X, Archive } from 'lucide-react';
import toast from 'react-hot-toast';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import type { ApiResponse } from '@cdy/shared';
import {
  useFixedAssets,
  useFixedAsset,
  useCreateFixedAsset,
  useUpdateFixedAsset,
  useDisposeFixedAsset,
  useDeleteFixedAsset,
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  DEPRECIATION_METHODS,
  DEPRECIATION_METHOD_LABELS,
  type AssetCategory,
  type AssetStatus,
  type DepreciationMethod,
  type FixedAsset,
  type FixedAssetPayload,
} from '@/hooks/useAccounting';
import { usePermissions } from '@/context/PermissionContext';
import { formatCurrency, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { InvoiceTableSkeleton } from '@/components/finance/skeletons/InvoiceTableSkeleton';
import { FeatureReadGate } from '@/components/FeatureReadGate';
import { PermissionGate } from '@/components/PermissionGate';

const selectClass =
  'h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white';

interface AccountOption {
  id: string;
  name: string;
}

/** Company accounts for the "paid from" pickers — silent if the user lacks lookup permission. */
function useAccountOptions() {
  return useQuery({
    queryKey: ['company-accounts', 'lookup', 'assets'],
    queryFn: async (): Promise<AccountOption[]> => {
      const res = await api.get<ApiResponse<AccountOption[]>>('/company-accounts/lookup', {
        skipErrorToast: true,
      });
      return res.data.data;
    },
    retry: false,
    staleTime: 300_000,
  });
}

function fmtDate(value: string | null): string {
  return value ? format(new Date(value), 'MMM d, yyyy') : '—';
}

function lifeLabel(months: number): string {
  if (months % 12 === 0) return `${months / 12} yr${months === 12 ? '' : 's'}`;
  return `${months} mo`;
}

const SOURCE_LABELS: Record<FixedAsset['source'], string> = {
  EXPENSE: 'Bought via expense',
  DIRECT_PURCHASE: 'Direct purchase',
  EXISTING_ASSET: 'Existing asset (pre-system)',
};

// ─── Create / edit drawer ─────────────────────────────────────────

function AssetFormDrawer({
  asset,
  onClose,
}: {
  asset: FixedAsset | null;
  onClose: () => void;
}): JSX.Element {
  const isEdit = !!asset;
  const fromExpense = !!asset?.expenseId;
  const create = useCreateFixedAsset();
  const update = useUpdateFixedAsset();
  const { data: accounts } = useAccountOptions();

  const [name, setName] = useState(asset?.name ?? '');
  const [category, setCategory] = useState<AssetCategory>(asset?.category ?? 'COMPUTERS_IT');
  const [purchaseValue, setPurchaseValue] = useState(asset ? String(asset.purchaseValue) : '');
  const [purchaseDate, setPurchaseDate] = useState(
    asset ? asset.purchaseDate.slice(0, 10) : format(new Date(), 'yyyy-MM-dd'),
  );
  const [usefulLifeMonths, setUsefulLifeMonths] = useState(asset ? String(asset.usefulLifeMonths) : '36');
  const [method, setMethod] = useState<DepreciationMethod>(asset?.depreciationMethod ?? 'STRAIGHT_LINE');
  const [salvageValue, setSalvageValue] = useState(asset ? String(asset.salvageValue) : '0');
  const [description, setDescription] = useState(asset?.description ?? '');
  const [fundingAccountId, setFundingAccountId] = useState(asset?.fundingAccountId ?? '');

  const saving = create.isPending || update.isPending;

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const cost = Number(purchaseValue);
    const life = Math.floor(Number(usefulLifeMonths));
    const salvage = Number(salvageValue) || 0;
    if (!name.trim()) return void toast.error('Name is required');
    if (!(cost > 0)) return void toast.error('Purchase value must be greater than zero');
    if (!(life >= 1 && life <= 600)) return void toast.error('Useful life must be 1–600 months');
    if (salvage > cost) return void toast.error('Salvage value cannot exceed purchase value');

    const payload: FixedAssetPayload = {
      name: name.trim(),
      category,
      purchaseValue: cost,
      purchaseDate,
      usefulLifeMonths: life,
      depreciationMethod: method,
      salvageValue: salvage,
      description: description.trim() || undefined,
      fundingAccountId: fundingAccountId || undefined,
    };
    try {
      if (asset) {
        const patch: Partial<FixedAssetPayload> = { ...payload };
        if (fromExpense) {
          delete patch.purchaseValue;
          delete patch.fundingAccountId;
        } else {
          // Empty string clears the funding account server-side.
          patch.fundingAccountId = fundingAccountId;
        }
        await update.mutateAsync({ id: asset.id, payload: patch });
        toast.success('Asset updated');
      } else {
        await create.mutateAsync(payload);
        toast.success('Asset registered');
      }
      onClose();
    } catch {
      /* interceptor */
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/50" onClick={onClose} role="presentation" />
      <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col bg-cdy-navy-light shadow-xl">
        <div className="flex items-center justify-between border-b border-cdy-navy-border px-6 py-4">
          <h2 className="text-lg font-semibold text-cdy-white">{isEdit ? 'Edit Asset' : 'Register Asset'}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-cdy-muted hover:bg-cdy-navy hover:text-cdy-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <form className="flex flex-1 flex-col overflow-hidden" onSubmit={(e) => void submit(e)}>
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {fromExpense && (
              <p className="rounded-md border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                This asset was bought through an expense — its cost and funding account come from the expense.
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="asset-name">Name</Label>
              <Input id="asset-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. MacBook Pro 14”" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="asset-cat">Category</Label>
                <select
                  id="asset-cat"
                  className={selectClass}
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AssetCategory)}
                >
                  {ASSET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {ASSET_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="asset-date">Purchase date</Label>
                <Input id="asset-date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="asset-cost">Purchase value (RWF)</Label>
                <Input
                  id="asset-cost"
                  type="number"
                  min={0}
                  step="0.01"
                  value={purchaseValue}
                  disabled={fromExpense}
                  onChange={(e) => setPurchaseValue(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="asset-salvage">Salvage value (RWF)</Label>
                <Input
                  id="asset-salvage"
                  type="number"
                  min={0}
                  step="0.01"
                  value={salvageValue}
                  onChange={(e) => setSalvageValue(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="asset-life">Useful life (months)</Label>
                <Input
                  id="asset-life"
                  type="number"
                  min={1}
                  max={600}
                  value={usefulLifeMonths}
                  onChange={(e) => setUsefulLifeMonths(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="asset-method">Depreciation method</Label>
                <select
                  id="asset-method"
                  className={selectClass}
                  value={method}
                  onChange={(e) => setMethod(e.target.value as DepreciationMethod)}
                >
                  {DEPRECIATION_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {DEPRECIATION_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {!fromExpense && (
              <div className="space-y-2">
                <Label htmlFor="asset-funding">Paid from (company account)</Label>
                <select
                  id="asset-funding"
                  className={selectClass}
                  value={fundingAccountId}
                  onChange={(e) => setFundingAccountId(e.target.value)}
                >
                  <option value="">Not paid through the system (asset already owned)</option>
                  {(accounts ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-cdy-dim">
                  Choosing an account records the cash outflow; leave empty for assets owned before the system.
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="asset-desc">Description</Label>
              <Input id="asset-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-cdy-navy-border px-6 py-4">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Register asset'}
            </Button>
          </div>
        </form>
      </div>
    </>
  );
}

// ─── Dispose modal ────────────────────────────────────────────────

function DisposeModal({ asset, onClose }: { asset: FixedAsset; onClose: () => void }): JSX.Element {
  const dispose = useDisposeFixedAsset();
  const { data: accounts } = useAccountOptions();
  const [disposedAt, setDisposedAt] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [disposalValue, setDisposalValue] = useState('0');
  const [disposalAccountId, setDisposalAccountId] = useState('');

  async function submit(): Promise<void> {
    try {
      await dispose.mutateAsync({
        id: asset.id,
        payload: {
          disposedAt,
          disposalValue: Number(disposalValue) || 0,
          disposalAccountId: disposalAccountId || undefined,
        },
      });
      toast.success('Asset disposed');
      onClose();
    } catch {
      /* interceptor */
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-6">
        <h2 className="text-lg font-semibold text-cdy-white">Dispose of {asset.name}</h2>
        <p className="mt-1 text-sm text-cdy-muted">
          Current book value {formatCurrency(asset.bookValue)}. Depreciation stops after the disposal month and any
          gain or loss is posted to the ledger.
        </p>
        <div className="mt-4 space-y-3">
          <div className="space-y-1">
            <Label htmlFor="disp-date">Disposal date</Label>
            <Input id="disp-date" type="date" value={disposedAt} onChange={(e) => setDisposedAt(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="disp-value">Sale proceeds (RWF)</Label>
            <Input id="disp-value" type="number" min={0} value={disposalValue} onChange={(e) => setDisposalValue(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="disp-acc">Proceeds received into</Label>
            <select
              id="disp-acc"
              className={selectClass}
              value={disposalAccountId}
              onChange={(e) => setDisposalAccountId(e.target.value)}
            >
              <option value="">— none / written off —</option>
              {(accounts ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={dispose.isPending}>
            {dispose.isPending ? 'Disposing…' : 'Dispose asset'}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Detail drawer ────────────────────────────────────────────────

function AssetDetailDrawer({
  id,
  onClose,
  onEdit,
  onDispose,
  onDelete,
}: {
  id: string;
  onClose: () => void;
  onEdit: (a: FixedAsset) => void;
  onDispose: (a: FixedAsset) => void;
  onDelete: (a: FixedAsset) => void;
}): JSX.Element {
  const { data, isLoading, isError, refetch } = useFixedAsset(id);
  const { canWrite } = usePermissions();
  const writable = canWrite('finance.expenses');

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50" onClick={onClose} role="presentation" />
      <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[640px] flex-col bg-cdy-navy-light shadow-xl">
        <div className="flex items-center justify-between border-b border-cdy-navy-border px-6 py-4">
          <h2 className="truncate text-lg font-semibold text-cdy-white">{data?.name ?? 'Asset'}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-cdy-muted hover:bg-cdy-navy hover:text-cdy-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {isLoading && <InvoiceTableSkeleton />}
          {isError && (
            <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
              <p className="text-sm text-[var(--cdy-danger)]">Failed to load asset.</p>
              <button onClick={() => void refetch()} className="text-sm text-cdy-muted underline hover:text-cdy-white">
                Retry
              </button>
            </div>
          )}
          {data && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-cdy-navy-border px-2 py-0.5 text-xs text-cdy-muted">
                  {data.categoryLabel}
                </span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs',
                    data.status === 'ACTIVE' ? 'bg-green-500/15 text-green-400' : 'bg-cdy-navy text-cdy-muted',
                  )}
                >
                  {data.status === 'ACTIVE' ? 'Active' : `Disposed ${fmtDate(data.disposedAt)}`}
                </span>
                <span className="text-xs text-cdy-dim">{SOURCE_LABELS[data.source]}</span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  { label: 'Cost', value: formatCurrency(data.purchaseValue) },
                  { label: 'Accumulated depreciation', value: formatCurrency(data.accumulatedDepreciation) },
                  { label: 'Net book value', value: formatCurrency(data.bookValue) },
                  { label: 'Purchase date', value: fmtDate(data.purchaseDate) },
                  { label: 'Useful life', value: lifeLabel(data.usefulLifeMonths) },
                  { label: 'Method', value: DEPRECIATION_METHOD_LABELS[data.depreciationMethod] },
                  { label: 'Salvage value', value: formatCurrency(data.salvageValue) },
                  {
                    label: 'Monthly charge',
                    value: data.monthlyCharge !== null ? formatCurrency(data.monthlyCharge) : 'Varies',
                  },
                  ...(data.status === 'DISPOSED'
                    ? [{ label: 'Disposal proceeds', value: formatCurrency(data.disposalValue ?? 0) }]
                    : []),
                ].map((f) => (
                  <div key={f.label} className="rounded-md bg-cdy-navy px-3 py-2">
                    <p className="text-[11px] text-cdy-dim">{f.label}</p>
                    <p className="text-sm text-cdy-white">{f.value}</p>
                  </div>
                ))}
              </div>
              {data.description && <p className="text-sm text-cdy-muted">{data.description}</p>}

              {writable && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => onEdit(data)}>
                    <Pencil className="h-4 w-4" /> Edit
                  </Button>
                  {data.status === 'ACTIVE' && (
                    <Button variant="outline" size="sm" onClick={() => onDispose(data)}>
                      <Archive className="h-4 w-4" /> Dispose
                    </Button>
                  )}
                  {!data.expenseId && (
                    <Button variant="ghost" size="sm" onClick={() => onDelete(data)}>
                      <Trash2 className="h-4 w-4" /> Delete
                    </Button>
                  )}
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-cdy-muted">
                  Depreciation schedule
                </h3>
                {data.schedule.length === 0 ? (
                  <p className="text-sm text-cdy-dim">
                    {data.depreciationMethod === 'NONE'
                      ? 'This asset is not depreciated.'
                      : 'No depreciation to schedule.'}
                  </p>
                ) : (
                  <div className="max-h-[420px] overflow-y-auto rounded-md border border-cdy-navy-border">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-cdy-navy text-left text-cdy-muted">
                        <tr>
                          <th className="px-3 py-2 font-medium">Month</th>
                          <th className="px-3 py-2 text-right font-medium">Charge</th>
                          <th className="px-3 py-2 text-right font-medium">Accumulated</th>
                          <th className="px-3 py-2 text-right font-medium">Book value</th>
                          <th className="px-3 py-2 text-right font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.schedule.map((p) => (
                          <tr key={p.month} className={cn('border-t border-cdy-navy-border/40', !p.posted && 'text-cdy-dim')}>
                            <td className="px-3 py-1.5">{format(new Date(`${p.month}-01T00:00:00`), 'MMM yyyy')}</td>
                            <td className="px-3 py-1.5 text-right font-mono">{formatCurrency(p.charge)}</td>
                            <td className="px-3 py-1.5 text-right font-mono">{formatCurrency(p.accumulated)}</td>
                            <td className="px-3 py-1.5 text-right font-mono">{formatCurrency(p.bookValue)}</td>
                            <td className="px-3 py-1.5 text-right">
                              {p.posted ? (
                                <span className="text-green-400">Posted</span>
                              ) : (
                                <span>Projected</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ─── Page ─────────────────────────────────────────────────────────

export default function AssetRegisterPage(): JSX.Element {
  const [category, setCategory] = useState<AssetCategory | ''>('');
  const [status, setStatus] = useState<AssetStatus | ''>('');
  const { data, isLoading, isError, refetch } = useFixedAssets({
    category: category || undefined,
    status: status || undefined,
  });
  const del = useDeleteFixedAsset();

  const [detailId, setDetailId] = useState<string | null>(null);
  const [formAsset, setFormAsset] = useState<FixedAsset | null | undefined>(undefined);
  const [disposeAsset, setDisposeAsset] = useState<FixedAsset | null>(null);
  const [deleteAsset, setDeleteAsset] = useState<FixedAsset | null>(null);

  async function confirmDelete(): Promise<void> {
    if (!deleteAsset) return;
    try {
      await del.mutateAsync(deleteAsset.id);
      toast.success('Asset deleted');
      if (detailId === deleteAsset.id) setDetailId(null);
      setDeleteAsset(null);
    } catch {
      /* interceptor */
    }
  }

  const categoryTotals = data?.totals.byCategory.filter((c) => c.count > 0) ?? [];

  return (
    <FeatureReadGate feature="finance.expenses" featureName="Asset Register">
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-cdy-white">Asset Register</h1>
            <p className="mt-1 text-sm text-cdy-muted">
              Fixed assets, depreciation and net book value. Asset purchases are capitalised, not expensed.
            </p>
          </div>
          <PermissionGate feature="finance.expenses" action="write">
            <Button onClick={() => setFormAsset(null)}>
              <Plus className="h-4 w-4" /> Register asset
            </Button>
          </PermissionGate>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'Assets', value: isLoading ? '—' : String(data?.totals.count ?? 0) },
            { label: 'Total cost (active)', value: isLoading ? '—' : formatCurrency(data?.totals.cost ?? 0) },
            {
              label: 'Accumulated depreciation',
              value: isLoading ? '—' : formatCurrency(data?.totals.accumulatedDepreciation ?? 0),
            },
            { label: 'Net book value', value: isLoading ? '—' : formatCurrency(data?.totals.bookValue ?? 0) },
          ].map((c) => (
            <div key={c.label} className="rounded-lg border border-cdy-navy-border bg-cdy-navy-light p-4">
              <p className="text-xs text-cdy-muted">{c.label}</p>
              <p className="mt-1 font-mono text-xl font-semibold text-cdy-white">{c.value}</p>
            </div>
          ))}
        </div>

        {categoryTotals.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {categoryTotals.map((c) => (
              <div key={c.category} className="rounded-md border border-cdy-navy-border bg-cdy-navy-light px-3 py-2 text-xs">
                <span className="text-cdy-muted">{c.label}</span>
                <span className="ml-2 text-cdy-dim">({c.count})</span>
                <span className="ml-2 font-mono text-cdy-white">{formatCurrency(c.bookValue)}</span>
                <span className="ml-1 text-cdy-dim">NBV</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <select
            className={cn(selectClass, 'w-auto')}
            value={category}
            onChange={(e) => setCategory(e.target.value as AssetCategory | '')}
          >
            <option value="">All categories</option>
            {ASSET_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {ASSET_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <select
            className={cn(selectClass, 'w-auto')}
            value={status}
            onChange={(e) => setStatus(e.target.value as AssetStatus | '')}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="DISPOSED">Disposed</option>
          </select>
        </div>

        {isLoading && <InvoiceTableSkeleton />}
        {isError && (
          <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
            <p className="text-sm text-[var(--cdy-danger)]">Failed to load assets.</p>
            <button onClick={() => void refetch()} className="text-sm text-cdy-muted underline hover:text-cdy-white">
              Retry
            </button>
          </div>
        )}

        {data && data.data.length === 0 && (
          <div className="flex flex-col items-center justify-center rounded-lg border border-cdy-navy-border bg-cdy-navy-light py-16 text-center">
            <Package className="mb-4 h-12 w-12 text-cdy-muted" />
            <h3 className="text-lg font-medium text-cdy-white">No assets registered</h3>
            <p className="mt-2 text-sm text-cdy-muted">
              Register equipment, computers, furniture or vehicles — or record an expense as an asset purchase.
            </p>
          </div>
        )}

        {data && data.data.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-cdy-navy-border">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-cdy-navy text-left text-xs uppercase text-cdy-muted">
                <tr>
                  <th className="px-4 py-3">Asset</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Purchased</th>
                  <th className="px-4 py-3">Life / method</th>
                  <th className="px-4 py-3 text-right">Cost</th>
                  <th className="px-4 py-3 text-right">Acc. dep.</th>
                  <th className="px-4 py-3 text-right">Book value</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cdy-navy-border bg-cdy-navy-light">
                {data.data.map((a) => (
                  <tr
                    key={a.id}
                    className="cursor-pointer hover:bg-cdy-navy/60"
                    onClick={() => setDetailId(a.id)}
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-cdy-white">{a.name}</p>
                      <p className="text-[11px] text-cdy-dim">{SOURCE_LABELS[a.source]}</p>
                    </td>
                    <td className="px-4 py-3 text-cdy-muted">{a.categoryLabel}</td>
                    <td className="px-4 py-3 text-cdy-muted">{fmtDate(a.purchaseDate)}</td>
                    <td className="px-4 py-3 text-cdy-muted">
                      {lifeLabel(a.usefulLifeMonths)} · {DEPRECIATION_METHOD_LABELS[a.depreciationMethod]}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-cdy-white">{formatCurrency(a.purchaseValue)}</td>
                    <td className="px-4 py-3 text-right font-mono text-cdy-muted">
                      {formatCurrency(a.accumulatedDepreciation)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-cdy-white">
                      {formatCurrency(a.bookValue)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-xs',
                          a.status === 'ACTIVE' ? 'bg-green-500/15 text-green-400' : 'bg-cdy-navy text-cdy-muted',
                        )}
                      >
                        {a.status === 'ACTIVE' ? 'Active' : 'Disposed'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {detailId && (
          <AssetDetailDrawer
            id={detailId}
            onClose={() => setDetailId(null)}
            onEdit={(a) => setFormAsset(a)}
            onDispose={(a) => setDisposeAsset(a)}
            onDelete={(a) => setDeleteAsset(a)}
          />
        )}
        {formAsset !== undefined && (
          <AssetFormDrawer
            key={formAsset?.id ?? 'new'}
            asset={formAsset}
            onClose={() => setFormAsset(undefined)}
          />
        )}
        {disposeAsset && <DisposeModal asset={disposeAsset} onClose={() => setDisposeAsset(null)} />}
        <ConfirmDialog
          open={deleteAsset !== null}
          title="Delete this asset?"
          description="The asset and its depreciation postings will be removed from the register and the ledger. Use Dispose instead if the asset was sold or scrapped."
          confirmLabel="Delete"
          isLoading={del.isPending}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleteAsset(null)}
        />
      </div>
    </FeatureReadGate>
  );
}
