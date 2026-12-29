'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Loader2, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ASSET_CATEGORIES, DEPRECIATION_METHODS } from '@/components/finance/expenses/ExpenseCategoryBadge';
import { formatCurrency } from '@/lib/utils';
import type { ExpenseRecord } from '@cdy/shared';

const SELECT_CLASS =
  'flex h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white';

/**
 * Moves an expense into the asset register (equipment booked as a running
 * cost by mistake), or back to running costs. Works at any time: only the
 * classification changes, never the amount, date or supplier.
 */
export function MoveToAssetsDialog({
  expense,
  direction,
  onClose,
}: {
  expense: ExpenseRecord | null;
  direction: 'to_asset' | 'to_cost';
  onClose: () => void;
}): JSX.Element | null {
  const queryClient = useQueryClient();
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState(ASSET_CATEGORIES[0].value);
  const [usefulLifeMonths, setUsefulLifeMonths] = useState('36');
  const [depreciationMethod, setDepreciationMethod] = useState(DEPRECIATION_METHODS[0].value);
  const [salvageValue, setSalvageValue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (expense) {
      setAssetName(expense.notes?.trim() || expense.vendorName);
      setAssetCategory(ASSET_CATEGORIES[0].value);
      setUsefulLifeMonths('36');
      setDepreciationMethod(DEPRECIATION_METHODS[0].value);
      setSalvageValue('');
    }
  }, [expense]);

  if (!expense) return null;
  const toAsset = direction === 'to_asset';

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!expense) return;
    setSaving(true);
    try {
      await api.patch(`/expenses/${expense.id}/classification`, {
        classification: toAsset ? 'ASSET_PURCHASE' : 'OPERATING_EXPENSE',
        ...(toAsset && {
          assetName: assetName.trim(),
          assetCategory,
          usefulLifeMonths: Number(usefulLifeMonths),
          depreciationMethod,
          ...(salvageValue ? { salvageValue: Number(salvageValue) } : {}),
        }),
      });
      toast.success(toAsset ? 'Moved to the asset register' : 'Moved back to running costs');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expenses'] }),
        queryClient.invalidateQueries({ queryKey: ['finance'] }),
        queryClient.invalidateQueries({ queryKey: ['accounting'] }),
        queryClient.invalidateQueries({ queryKey: ['assets'] }),
      ]);
      onClose();
    } catch {
      /* error toast shown by the api interceptor */
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="move-asset-title">
      <form
        onSubmit={submit}
        className="w-full max-w-lg space-y-4 rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="move-asset-title" className="text-lg font-semibold text-cdy-white">
              {toAsset ? 'Move to assets' : 'Move back to running costs'}
            </h2>
            <p className="mt-1 text-sm text-cdy-muted">
              {expense.vendorName} · {formatCurrency(expense.amount, expense.currency)} ·{' '}
              {format(new Date(expense.date), 'd MMM yyyy')}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-cdy-muted hover:text-cdy-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-xs leading-relaxed text-cdy-muted">
          {toAsset
            ? 'The expense leaves running costs and joins the asset register. Instead of the full amount hitting profit now, it is spread over the asset’s useful life as depreciation. The amount, date and supplier do not change.'
            : 'The asset is removed from the register and the full amount is booked as a running cost again, on the expense date.'}
        </p>

        {toAsset && (
          <>
            <div className="space-y-2">
              <Label htmlFor="mta-name">Asset name</Label>
              <Input id="mta-name" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="e.g. Sony FX3 camera" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mta-category">Asset category</Label>
              <select id="mta-category" value={assetCategory} onChange={(e) => setAssetCategory(e.target.value)} className={SELECT_CLASS}>
                {ASSET_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="mta-life">Useful life (months)</Label>
                <Input id="mta-life" type="number" min="1" max="600" step="1" value={usefulLifeMonths} onChange={(e) => setUsefulLifeMonths(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="mta-method">Depreciation method</Label>
                <select id="mta-method" value={depreciationMethod} onChange={(e) => setDepreciationMethod(e.target.value)} className={SELECT_CLASS}>
                  {DEPRECIATION_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="mta-salvage">Value left at the end (optional)</Label>
              <Input id="mta-salvage" type="number" min="0" step="0.01" value={salvageValue} onChange={(e) => setSalvageValue(e.target.value)} placeholder="0" />
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || (toAsset && !assetName.trim())}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {toAsset ? 'Move to assets' : 'Move to running costs'}
          </Button>
        </div>
      </form>
    </div>
  );
}
