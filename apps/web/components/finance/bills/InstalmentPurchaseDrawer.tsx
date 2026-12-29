'use client';

import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Info, Loader2, RefreshCw, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import type { AxiosError } from 'axios';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/utils';
import { PaymentMethod } from '@cdy/shared';
import {
  ASSET_CATEGORIES,
  DEPRECIATION_METHODS,
  FINANCE_CATEGORIES,
} from '@/components/finance/expenses/ExpenseCategoryBadge';
import { CompanyAccountSelect } from '@/components/finance/accounts/CompanyAccountSelect';
import { buildSchedule } from './billInstalments';

const SELECT_CLASS =
  'flex h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white';

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: PaymentMethod.BANK_TRANSFER, label: 'Bank Transfer' },
  { value: PaymentMethod.MTN_MOMO, label: 'MTN MoMo' },
  { value: PaymentMethod.AIRTEL_MONEY, label: 'Airtel Money' },
  { value: PaymentMethod.MOBILE_MONEY, label: 'Mobile Money' },
  { value: PaymentMethod.CASH, label: 'Cash' },
  { value: PaymentMethod.CARD, label: 'Card' },
  { value: PaymentMethod.OTHER, label: 'Other' },
];

const today = (): string => format(new Date(), 'yyyy-MM-dd');
const nextMonth = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m, 1));
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d, last));
  return dt.toISOString().slice(0, 10);
};
const num = (s: string): number => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Record equipment (or anything else) bought from a supplier and paid in
 * instalments. The full price is owed from the purchase date; equipment goes
 * to the asset register at its full price. Each payment only reduces the debt.
 */
export function InstalmentPurchaseDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): JSX.Element | null {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);

  const [vendorName, setVendorName] = useState('');
  const [category, setCategory] = useState('');
  const [isAsset, setIsAsset] = useState(true);
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState(ASSET_CATEGORIES[0].value);
  const [usefulLifeMonths, setUsefulLifeMonths] = useState('36');
  const [depreciationMethod, setDepreciationMethod] = useState(DEPRECIATION_METHODS[0].value);
  const [salvageValue, setSalvageValue] = useState('');
  const [price, setPrice] = useState('');
  const [vatAmount, setVatAmount] = useState('');
  const [vatEligible, setVatEligible] = useState(false);
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(today());
  const [deposit, setDeposit] = useState('');
  const [method, setMethod] = useState<PaymentMethod>(PaymentMethod.BANK_TRANSFER);
  const [accountId, setAccountId] = useState('');
  const [reference, setReference] = useState('');
  const [count, setCount] = useState('3');
  const [firstDue, setFirstDue] = useState(nextMonth(today()));
  const [everyMonths, setEveryMonths] = useState('1');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<{ amount: string; dueDate: string }[]>([]);

  useEffect(() => {
    if (!open) return;
    setVendorName('');
    setCategory('');
    setIsAsset(true);
    setAssetName('');
    setAssetCategory(ASSET_CATEGORIES[0].value);
    setUsefulLifeMonths('36');
    setDepreciationMethod(DEPRECIATION_METHODS[0].value);
    setSalvageValue('');
    setPrice('');
    setVatAmount('');
    setVatEligible(false);
    setSupplierInvoiceNumber('');
    setPurchaseDate(today());
    setDeposit('');
    setMethod(PaymentMethod.BANK_TRANSFER);
    setAccountId('');
    setReference('');
    setCount('3');
    setFirstDue(nextMonth(today()));
    setEveryMonths('1');
    setNotes('');
    setRows([]);
  }, [open]);

  const total = num(price);
  const depositNum = num(deposit);

  function recalculate(): void {
    if (total <= 0) {
      setRows([]);
      return;
    }
    setRows(
      buildSchedule({
        total,
        deposit: depositNum,
        depositDate: purchaseDate,
        count: Math.max(1, Math.floor(num(count))),
        firstDueDate: firstDue,
        everyMonths: Math.max(1, Math.floor(num(everyMonths))),
      }).map((r) => ({ amount: String(r.amount), dueDate: r.dueDate })),
    );
  }

  // Rebuild the schedule whenever its inputs change.
  useEffect(() => {
    if (open) recalculate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, price, deposit, purchaseDate, count, firstDue, everyMonths]);

  const scheduled = useMemo(() => rows.reduce((s, r) => s + num(r.amount), 0), [rows]);
  const diff = Math.round((total - scheduled) * 100) / 100;
  const recoverableVat = vatEligible ? Math.min(num(vatAmount), total) : 0;
  const assetValue = total - recoverableVat;
  const life = Math.max(1, Math.floor(num(usefulLifeMonths)));
  const monthlyDep =
    depreciationMethod === 'STRAIGHT_LINE' ? Math.max(0, assetValue - num(salvageValue)) / life : null;

  if (!open) return null;

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (total <= 0) return void toast.error('Enter the full price');
    if (!rows.length) return void toast.error('Add at least one instalment');
    if (Math.abs(diff) > 0.5) {
      return void toast.error(`The instalments must add up to the price (difference ${formatCurrency(diff)})`);
    }
    if (depositNum > total) return void toast.error('The deposit cannot be more than the price');
    if (num(vatAmount) > total) return void toast.error('VAT cannot be more than the price');
    if (isAsset && !assetName.trim()) return void toast.error('Give the asset a name');
    setSaving(true);
    try {
      await api.post('/bills/instalment-purchase', {
        vendorName: vendorName.trim(),
        category: category || (isAsset ? 'EQUIPMENT' : 'OTHER'),
        amount: total,
        currency: 'RWF',
        purchaseDate,
        instalments: rows.map((r) => ({ amount: num(r.amount), dueDate: r.dueDate })),
        ...(isAsset && {
          asset: {
            name: assetName.trim(),
            category: assetCategory,
            usefulLifeMonths: life,
            depreciationMethod,
            ...(num(salvageValue) > 0 && { salvageValue: num(salvageValue) }),
          },
        }),
        ...(depositNum > 0 && {
          paidNow: {
            amount: depositNum,
            paidAt: purchaseDate,
            method,
            accountId: accountId || undefined,
            reference: reference.trim() || undefined,
          },
        }),
        vatAmount: num(vatAmount),
        vatEligible: num(vatAmount) > 0 && vatEligible,
        supplierInvoiceNumber: supplierInvoiceNumber.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      toast.success(isAsset ? 'Purchase recorded and added to the asset register' : 'Purchase recorded');
      for (const key of [['bills'], ['finance'], ['accounting'], ['expenses'], ['assets']]) {
        await queryClient.invalidateQueries({ queryKey: key });
      }
      onClose();
    } catch (err) {
      const ax = err as AxiosError<{ message?: string | string[] }>;
      const msg = ax.response?.data?.message;
      toast.error((Array.isArray(msg) ? msg.join(', ') : msg) ?? 'Failed to record the purchase');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/50" onClick={onClose} role="presentation" />
      <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[640px] flex-col bg-cdy-navy-light shadow-xl">
        <div className="flex items-center justify-between border-b border-cdy-navy-border px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-cdy-white">Buy on instalments</h2>
            <p className="text-sm text-cdy-muted">A purchase paid to the supplier in several payments</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-cdy-muted hover:text-cdy-white" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={submit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="ip-vendor">Supplier</Label>
                <Input id="ip-vendor" value={vendorName} onChange={(e) => setVendorName(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ip-date">Purchase date</Label>
                <Input id="ip-date" type="date" value={purchaseDate} max={today()} onChange={(e) => setPurchaseDate(e.target.value)} required />
                <p className="text-xs text-cdy-muted">The day you received it. The debt starts here.</p>
              </div>
            </div>

            <label className="flex items-start gap-2 rounded-lg border border-cdy-navy-border p-3 text-sm text-cdy-white">
              <input type="checkbox" className="mt-0.5" checked={isAsset} onChange={(e) => setIsAsset(e.target.checked)} />
              <span>
                This is equipment or another company asset
                <span className="block text-xs text-cdy-muted">
                  It goes to the asset register at its full price and its cost is spread over its useful life. Untick
                  for a service or other cost paid in parts: then it counts as a running cost on the purchase date.
                </span>
              </span>
            </label>

            {isAsset ? (
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-cdy-navy-border p-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="ip-asset-name">Asset name</Label>
                  <Input id="ip-asset-name" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="e.g. Printing machine" required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ip-asset-cat">Asset category</Label>
                  <select id="ip-asset-cat" value={assetCategory} onChange={(e) => setAssetCategory(e.target.value)} className={SELECT_CLASS}>
                    {ASSET_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ip-life">Useful life (months)</Label>
                  <Input id="ip-life" type="number" min="1" max="600" value={usefulLifeMonths} onChange={(e) => setUsefulLifeMonths(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ip-method">Depreciation</Label>
                  <select id="ip-method" value={depreciationMethod} onChange={(e) => setDepreciationMethod(e.target.value)} className={SELECT_CLASS}>
                    {DEPRECIATION_METHODS.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ip-salvage">Value left at the end (optional)</Label>
                  <Input id="ip-salvage" type="number" min="0" value={salvageValue} onChange={(e) => setSalvageValue(e.target.value)} placeholder="0" />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="ip-category">Category</Label>
                <select id="ip-category" value={category} onChange={(e) => setCategory(e.target.value)} className={SELECT_CLASS} required>
                  <option value="">— Select category —</option>
                  {FINANCE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="ip-price">Full price (RWF)</Label>
                <Input id="ip-price" type="number" min="1" step="1" value={price} onChange={(e) => setPrice(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ip-vat">VAT in the price</Label>
                <Input id="ip-vat" type="number" min="0" value={vatAmount} onChange={(e) => setVatAmount(e.target.value)} placeholder="0" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ip-inv">Supplier invoice no.</Label>
                <Input id="ip-inv" value={supplierInvoiceNumber} onChange={(e) => setSupplierInvoiceNumber(e.target.value)} placeholder="Optional" />
              </div>
            </div>
            {num(vatAmount) > 0 && (
              <label className="flex items-start gap-2 text-sm text-cdy-white">
                <input type="checkbox" className="mt-0.5" checked={vatEligible} onChange={(e) => setVatEligible(e.target.checked)} />
                <span>
                  VAT recoverable
                  <span className="block text-xs text-cdy-muted">Tick only with a valid VAT (EBM) invoice from the supplier.</span>
                </span>
              </label>
            )}

            <div className="space-y-4 rounded-lg border border-cdy-navy-border p-4">
              <p className="text-sm font-medium text-cdy-white">Payments</p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="ip-deposit">Deposit paid on the purchase date</Label>
                  <Input id="ip-deposit" type="number" min="0" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0 = no deposit" />
                </div>
                {depositNum > 0 && (
                  <div className="space-y-2">
                    <Label htmlFor="ip-pay-method">Deposit paid by</Label>
                    <select id="ip-pay-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={SELECT_CLASS}>
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              {depositNum > 0 && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <CompanyAccountSelect
                    id="ip-account"
                    label="Deposit paid from (optional)"
                    value={accountId}
                    onChange={setAccountId}
                    hint="The company account the deposit left from."
                  />
                  <div className="space-y-2">
                    <Label htmlFor="ip-ref">Reference (optional)</Label>
                    <Input id="ip-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="ip-count">Instalments after the deposit</Label>
                  <Input id="ip-count" type="number" min="1" max="119" value={count} onChange={(e) => setCount(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ip-first">First one due</Label>
                  <Input id="ip-first" type="date" value={firstDue} min={purchaseDate} onChange={(e) => setFirstDue(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ip-every">Every (months)</Label>
                  <Input id="ip-every" type="number" min="1" max="12" value={everyMonths} onChange={(e) => setEveryMonths(e.target.value)} />
                </div>
              </div>

              {rows.length > 0 && (
                <div className="overflow-hidden rounded-md border border-cdy-navy-border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-cdy-navy text-left text-cdy-muted">
                        <th className="px-3 py-2 font-medium">#</th>
                        <th className="px-3 py-2 font-medium">Due</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i} className="border-t border-cdy-navy-border/60">
                          <td className="px-3 py-1.5 text-cdy-muted">
                            {i + 1}
                            {i === 0 && depositNum > 0 ? ' · deposit' : ''}
                          </td>
                          <td className="px-3 py-1.5">
                            <Input
                              type="date"
                              value={r.dueDate}
                              min={purchaseDate}
                              onChange={(e) => setRows((xs) => xs.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))}
                              className="h-8"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <Input
                              type="number"
                              min="1"
                              value={r.amount}
                              onChange={(e) => setRows((xs) => xs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                              className="h-8 text-right"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="flex items-center justify-between border-t border-cdy-navy-border bg-cdy-navy px-3 py-2 text-xs">
                    <span className={Math.abs(diff) > 0.5 ? 'text-[var(--cdy-danger)]' : 'text-cdy-muted'}>
                      Total {formatCurrency(scheduled)}
                      {Math.abs(diff) > 0.5 && ` · ${formatCurrency(Math.abs(diff))} ${diff > 0 ? 'missing' : 'too much'}`}
                    </span>
                    <button type="button" onClick={recalculate} className="inline-flex items-center gap-1 text-cdy-muted hover:text-cdy-white">
                      <RefreshCw className="h-3 w-3" /> Split evenly again
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="ip-notes">Notes (optional)</Label>
              <textarea
                id="ip-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="flex w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white placeholder:text-cdy-muted focus:outline-none"
              />
            </div>

            {total > 0 && (
              <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 text-sm text-blue-200">
                <div className="flex gap-2">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  <ul className="list-disc space-y-1 pl-4">
                    {isAsset ? (
                      <li>
                        Asset register: <strong>+{formatCurrency(assetValue)}</strong> on {purchaseDate}.
                      </li>
                    ) : (
                      <li>
                        Running cost: <strong>{formatCurrency(total - recoverableVat)}</strong> on {purchaseDate}.
                      </li>
                    )}
                    <li>
                      Owed to the supplier after the deposit: <strong>{formatCurrency(Math.max(0, total - depositNum))}</strong>,
                      shown under &ldquo;We owe suppliers&rdquo;.
                    </li>
                    <li>Each payment only reduces that debt. It is not counted as a cost again.</li>
                    {isAsset && monthlyDep !== null && (
                      <li>
                        Profit is reduced by depreciation of about <strong>{formatCurrency(Math.round(monthlyDep))}</strong> a month for {life} months.
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-cdy-navy-border px-6 py-4">
            <Button type="submit" className="w-full" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Record purchase'}
            </Button>
          </div>
        </form>
      </div>
    </>
  );
}
