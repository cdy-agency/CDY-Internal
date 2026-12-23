'use client';

import { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { X, Loader2, Upload, FileText } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  EXPENSE_CATEGORIES,
  ASSET_CATEGORIES,
  DEPRECIATION_METHODS,
  EXPENSE_CLASSIFICATION_LABELS,
  type ExpenseClassification,
} from '@/components/finance/expenses/ExpenseCategoryBadge';
import { CompanyAccountSelect } from '@/components/finance/accounts/CompanyAccountSelect';
import { useProjectLookup } from '@/hooks/useProjects';
import type { ApiResponse, ExpenseRecord } from '@cdy/shared';
import { ExpenseCategory } from '@cdy/shared';
import type { AxiosError } from 'axios';

interface ExpenseDrawerProps {
  open: boolean;
  onClose: () => void;
  expense?: ExpenseRecord | null;
}

const CURRENCIES = ['RWF'];

const SELECT_CLASS =
  'flex h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white';

/** Accounting fields the API returns on an expense (not yet in @cdy/shared). */
interface ExpenseAccountingFields {
  classification?: ExpenseClassification | null;
  accountId?: string | null;
  inputVatAmount?: number | string | null;
  inputVatEligible?: boolean | null;
  supplierInvoiceNumber?: string | null;
  supplierTin?: string | null;
  paymentMethod?: string | null;
  paymentReference?: string | null;
}

function todayString(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ExpenseDrawer({
  open,
  onClose,
  expense,
}: ExpenseDrawerProps): JSX.Element | null {
  const queryClient = useQueryClient();
  const { data: projects } = useProjectLookup();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const isEdit = Boolean(expense);
  const isReadOnly = isEdit && expense ? !expense.canEdit : false;

  const [vendorName, setVendorName] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>(
    ExpenseCategory.OTHER,
  );
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('RWF');
  const [date, setDate] = useState(todayString());
  const [projectId, setProjectId] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Accounting
  const [classification, setClassification] =
    useState<ExpenseClassification>('OPERATING_EXPENSE');
  const [accountId, setAccountId] = useState('');
  const [inputVatAmount, setInputVatAmount] = useState('');
  const [inputVatEligible, setInputVatEligible] = useState(false);
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [supplierTin, setSupplierTin] = useState('');
  // Asset purchase
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState(ASSET_CATEGORIES[0].value);
  const [usefulLifeMonths, setUsefulLifeMonths] = useState('36');
  const [depreciationMethod, setDepreciationMethod] = useState('STRAIGHT_LINE');
  const [salvageValue, setSalvageValue] = useState('');
  const [assetDescription, setAssetDescription] = useState('');

  const isAsset = classification === 'ASSET_PURCHASE';
  // Editing a running cost into an asset purchase: the asset details are new, so all are required.
  const savedClassification =
    (expense as (ExpenseRecord & ExpenseAccountingFields) | null | undefined)?.classification ?? 'OPERATING_EXPENSE';
  const changingToAsset = isEdit && isAsset && savedClassification !== 'ASSET_PURCHASE';
  const classificationChanged = isEdit && savedClassification !== classification;

  useEffect(() => {
    if (open && expense) {
      setVendorName(expense.vendorName);
      setCategory(expense.category);
      setAmount(String(expense.amount));
      setCurrency(expense.currency);
      setDate(expense.date.split('T')[0]);
      setProjectId(expense.projectId ?? '');
      setNotes(expense.notes ?? '');
      const acc = expense as ExpenseRecord & ExpenseAccountingFields;
      setPaymentMethod(acc.paymentMethod ?? '');
      setPaymentReference(acc.paymentReference ?? '');
      setReceiptFile(null);
      setPreviewUrl(null);
      setClassification(acc.classification ?? 'OPERATING_EXPENSE');
      setAccountId(acc.accountId ?? '');
      const vat = Number(acc.inputVatAmount ?? 0);
      setInputVatAmount(vat > 0 ? String(vat) : '');
      setInputVatEligible(Boolean(acc.inputVatEligible));
      setSupplierInvoiceNumber(acc.supplierInvoiceNumber ?? '');
      setSupplierTin(acc.supplierTin ?? '');
      // The expense payload does not include the linked fixed asset, so asset
      // fields start blank on edit and are only sent when filled in.
      setAssetName('');
      setAssetCategory(ASSET_CATEGORIES[0].value);
      setUsefulLifeMonths('');
      setDepreciationMethod('');
      setSalvageValue('');
      setAssetDescription('');
    } else if (open && !expense) {
      setVendorName('');
      setCategory(ExpenseCategory.OTHER);
      setAmount('');
      setCurrency('RWF');
      setDate(todayString());
      setProjectId('');
      setNotes('');
      setPaymentMethod('');
      setPaymentReference('');
      setReceiptFile(null);
      setPreviewUrl(null);
      setClassification('OPERATING_EXPENSE');
      setAccountId('');
      setInputVatAmount('');
      setInputVatEligible(false);
      setSupplierInvoiceNumber('');
      setSupplierTin('');
      setAssetName('');
      setAssetCategory(ASSET_CATEGORIES[0].value);
      setUsefulLifeMonths('36');
      setDepreciationMethod('STRAIGHT_LINE');
      setSalvageValue('');
      setAssetDescription('');
    }
  }, [open, expense]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function handleFileSelect(file: File): void {
    const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      toast.error('Allowed file types: JPEG, PNG, PDF');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must be under 5MB');
      return;
    }
    setReceiptFile(file);
    if (file.type.startsWith('image/')) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl(null);
    }
  }

  function handleDrop(e: React.DragEvent): void {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFileSelect(file);
  }

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (isReadOnly) return;

    const amountNum = parseFloat(amount);
    const vatNum = inputVatAmount ? parseFloat(inputVatAmount) : 0;
    if (!Number.isFinite(vatNum) || vatNum < 0 || (Number.isFinite(amountNum) && vatNum > amountNum)) {
      toast.error('Input VAT must be between 0 and the expense amount');
      return;
    }
    if (isAsset && (!isEdit || changingToAsset)) {
      if (!assetName.trim()) {
        toast.error('Asset name is required for an asset purchase');
        return;
      }
      const life = parseInt(usefulLifeMonths, 10);
      if (!Number.isInteger(life) || life < 1 || life > 600) {
        toast.error('Useful life must be between 1 and 600 months');
        return;
      }
      if (salvageValue && parseFloat(salvageValue) > amountNum) {
        toast.error('Salvage value cannot exceed the purchase value');
        return;
      }
    }

    setLoading(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      formData.append('vendorName', vendorName);
      formData.append('category', category);
      formData.append('amount', amount);
      formData.append('currency', currency);
      formData.append('date', date);
      if (projectId) formData.append('projectId', projectId);
      if (notes) formData.append('notes', notes);
      if (receiptFile) formData.append('receipt', receiptFile);

      if (paymentMethod) formData.append('paymentMethod', paymentMethod);
      if (paymentReference) formData.append('paymentReference', paymentReference);

      formData.append('classification', classification);
      if (accountId) formData.append('accountId', accountId);
      if (vatNum > 0) formData.append('inputVatAmount', String(vatNum));
      formData.append('inputVatEligible', vatNum > 0 && inputVatEligible ? 'true' : 'false');
      if (supplierInvoiceNumber.trim())
        formData.append('supplierInvoiceNumber', supplierInvoiceNumber.trim());
      if (supplierTin.trim()) formData.append('supplierTin', supplierTin.trim());
      if (isAsset) {
        formData.append('assetName', assetName.trim());
        formData.append('assetCategory', assetCategory);
        formData.append('usefulLifeMonths', String(parseInt(usefulLifeMonths, 10)));
        if (depreciationMethod) formData.append('depreciationMethod', depreciationMethod);
        if (salvageValue) formData.append('salvageValue', salvageValue);
        if (assetDescription.trim()) formData.append('assetDescription', assetDescription.trim());
      }

      if (isEdit && expense) {
        await api.patch<ApiResponse<ExpenseRecord>>(
          `/expenses/${expense.id}`,
          {
            vendorName,
            category,
            amount: parseFloat(amount),
            currency,
            date,
            projectId: projectId || undefined,
            notes: notes || undefined,
            paymentMethod: paymentMethod || undefined,
            paymentReference: paymentReference || undefined,
            accountId: accountId || undefined,
            inputVatAmount: vatNum,
            inputVatEligible: vatNum > 0 && inputVatEligible,
            supplierInvoiceNumber: supplierInvoiceNumber.trim() || undefined,
            supplierTin: supplierTin.trim() || undefined,
            ...(classificationChanged ? { classification } : {}),
            // Asset details: only the ones filled in (the API keeps the rest).
            ...(isAsset && assetName.trim() ? { assetName: assetName.trim(), assetCategory } : {}),
            ...(isAsset && usefulLifeMonths
              ? { usefulLifeMonths: parseInt(usefulLifeMonths, 10) }
              : {}),
            ...(isAsset && depreciationMethod ? { depreciationMethod } : {}),
            ...(isAsset && salvageValue ? { salvageValue: parseFloat(salvageValue) } : {}),
            ...(isAsset && assetDescription.trim()
              ? { assetDescription: assetDescription.trim() }
              : {}),
          },
        );
        toast.success('Expense updated');
      } else {
        await api.post<ApiResponse<ExpenseRecord>>('/expenses', formData, {
          onUploadProgress: (event) => {
            if (event.total) {
              setUploadProgress(Math.round((event.loaded / event.total) * 100));
            }
          },
        });
        toast.success('Expense logged');
      }

      await queryClient.invalidateQueries({ queryKey: ['expenses'] });
      await queryClient.invalidateQueries({ queryKey: ['finance', 'summary'] });
      await queryClient.invalidateQueries({ queryKey: ['accounting'] });
      onClose();
    } catch (err) {
      const axiosErr = err as AxiosError<{ message?: string }>;
      toast.error(axiosErr.response?.data?.message ?? 'Failed to save expense');
    } finally {
      setLoading(false);
      setUploadProgress(0);
    }
  }

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/50"
        onClick={onClose}
        role="presentation"
      />
      <div
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col bg-cdy-navy-light shadow-xl transition-transform duration-300 ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-cdy-navy-border px-6 py-4">
          <h2 className="text-lg font-semibold text-cdy-white">
            {isEdit ? 'Edit Expense' : 'Log Expense'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-cdy-muted hover:bg-cdy-navy hover:text-cdy-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isReadOnly && (
          <div className="border-b border-cdy-navy-border bg-amber-500/10 px-6 py-3 text-sm text-amber-400">
            This expense was logged more than 24 hours ago and can no longer be
            edited.
          </div>
        )}

        <form
          className="flex flex-1 flex-col overflow-hidden"
          onSubmit={handleSubmit}
        >
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="space-y-2">
              <Label>Expense Type</Label>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(EXPENSE_CLASSIFICATION_LABELS) as ExpenseClassification[]).map(
                  (c) => (
                    <button
                      key={c}
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => setClassification(c)}
                      className={`rounded-md border px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed ${
                        classification === c
                          ? 'border-cdy-red bg-cdy-red/20 text-cdy-red'
                          : 'border-cdy-navy-border bg-cdy-navy text-cdy-muted hover:border-cdy-red/50 hover:text-cdy-white'
                      }`}
                    >
                      {EXPENSE_CLASSIFICATION_LABELS[c]}
                    </button>
                  ),
                )}
              </div>
              <p className="text-xs text-cdy-muted">
                {isAsset
                  ? 'Asset purchases are capitalised to the fixed-asset register and depreciated over their useful life — they do not hit the P&L in full.'
                  : 'Day-to-day running costs, recorded straight to the P&L.'}
                {classificationChanged &&
                  (isAsset
                    ? ' Saving moves this expense into the asset register.'
                    : ' Saving removes this expense from the asset register and books it as a cost.')}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="vendorName">{isAsset ? 'Supplier' : 'Vendor Name'}</Label>
              <Input
                id="vendorName"
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                disabled={isReadOnly}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="category">Category</Label>
              <select
                id="category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as ExpenseCategory)
                }
                disabled={isReadOnly}
                className="flex h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white"
              >
                {EXPENSE_CATEGORIES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="amount">{isAsset ? 'Purchase Value' : 'Amount'}</Label>
                <Input
                  id="amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  disabled={isReadOnly}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="currency">Currency</Label>
                <select
                  id="currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  disabled={isReadOnly}
                  className="flex h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="date">{isAsset ? 'Purchase Date' : 'Date'}</Label>
              <Input
                id="date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={isReadOnly}
                required
              />
            </div>

            {isAsset && (
              <div className="space-y-4 rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-4">
                <p className="text-sm font-medium text-cdy-white">Asset details</p>
                {isEdit && !changingToAsset && (
                  <p className="text-xs text-cdy-muted">
                    Leave a field blank to keep the asset&apos;s current value; fill it in to change it.
                  </p>
                )}
                <div className="space-y-2">
                  <Label htmlFor="assetName">Asset Name</Label>
                  <Input
                    id="assetName"
                    value={assetName}
                    onChange={(e) => setAssetName(e.target.value)}
                    disabled={isReadOnly}
                    placeholder="e.g. Sony FX3 camera"
                    required={!isEdit || changingToAsset}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="assetCategory">Asset Category</Label>
                  <select
                    id="assetCategory"
                    value={assetCategory}
                    onChange={(e) => setAssetCategory(e.target.value)}
                    disabled={isReadOnly}
                    className={SELECT_CLASS}
                  >
                    {ASSET_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-xs text-cdy-muted">
                  Purchase value = the amount above
                  {amount ? ` (${amount} ${currency})` : ''}; purchase date = the date above.
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="usefulLifeMonths">Useful Life (months)</Label>
                    <Input
                      id="usefulLifeMonths"
                      type="number"
                      min="1"
                      max="600"
                      step="1"
                      value={usefulLifeMonths}
                      onChange={(e) => setUsefulLifeMonths(e.target.value)}
                      disabled={isReadOnly}
                      required={!isEdit || changingToAsset}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="depreciationMethod">Depreciation Method</Label>
                    <select
                      id="depreciationMethod"
                      value={depreciationMethod}
                      onChange={(e) => setDepreciationMethod(e.target.value)}
                      disabled={isReadOnly}
                      className={SELECT_CLASS}
                    >
                      {isEdit && !changingToAsset && <option value="">Keep current</option>}
                      {DEPRECIATION_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="salvageValue">Salvage Value (optional)</Label>
                  <Input
                    id="salvageValue"
                    type="number"
                    min="0"
                    step="0.01"
                    value={salvageValue}
                    onChange={(e) => setSalvageValue(e.target.value)}
                    disabled={isReadOnly}
                    placeholder="0"
                  />
                  <p className="text-xs text-cdy-muted">
                    Expected value at the end of its useful life.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="assetDescription">Description (optional)</Label>
                  <textarea
                    id="assetDescription"
                    rows={2}
                    value={assetDescription}
                    onChange={(e) => setAssetDescription(e.target.value)}
                    disabled={isReadOnly}
                    className="flex w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white placeholder:text-cdy-muted focus:outline-none focus:ring-2 focus:ring-cdy-red"
                  />
                </div>
              </div>
            )}

            <CompanyAccountSelect
              label="Paid From (optional)"
              value={accountId}
              onChange={setAccountId}
              disabled={isReadOnly}
              hint="The company bank / mobile-money / cash account the money left."
            />

            <div className="space-y-3 rounded-lg border border-cdy-navy-border p-4">
              <p className="text-sm font-medium text-cdy-white">Supplier &amp; VAT</p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="inputVatAmount">Input VAT Amount</Label>
                  <Input
                    id="inputVatAmount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={inputVatAmount}
                    onChange={(e) => setInputVatAmount(e.target.value)}
                    disabled={isReadOnly}
                    placeholder="0"
                  />
                  <p className="text-xs text-cdy-muted">VAT included in the amount above.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="supplierInvoiceNumber">Supplier Invoice No.</Label>
                  <Input
                    id="supplierInvoiceNumber"
                    value={supplierInvoiceNumber}
                    onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                    disabled={isReadOnly}
                    placeholder="Optional"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="supplierTin">Supplier TIN</Label>
                <Input
                  id="supplierTin"
                  value={supplierTin}
                  onChange={(e) => setSupplierTin(e.target.value)}
                  disabled={isReadOnly}
                  placeholder="Optional"
                />
              </div>
              <label className="flex items-start gap-2 text-sm text-cdy-white">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={inputVatEligible}
                  onChange={(e) => setInputVatEligible(e.target.checked)}
                  disabled={isReadOnly || !(parseFloat(inputVatAmount) > 0)}
                />
                <span>
                  VAT recoverable
                  <span className="block text-xs text-cdy-muted">
                    Tick only when a valid VAT (EBM) invoice from the supplier is on file.
                    Recoverable VAT is claimed back from RRA instead of being a cost.
                  </span>
                </span>
              </label>
            </div>

            <div className="space-y-2">
              <Label htmlFor="projectId">Project (optional)</Label>
              <select
                id="projectId"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                disabled={isReadOnly}
                className="flex h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white"
              >
                <option value="">No project</option>
                {projects?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            {!isEdit && (
              <div className="space-y-2">
                <Label>Receipt Upload</Label>
                <div
                  className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-cdy-navy-border bg-cdy-navy/30 px-4 py-8 transition-colors hover:border-cdy-red/50"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      fileInputRef.current?.click();
                    }
                  }}
                >
                  <Upload className="mb-2 h-8 w-8 text-cdy-muted" />
                  <p className="text-sm text-cdy-muted">
                    Drag & drop or click to browse
                  </p>
                  <p className="mt-1 text-xs text-cdy-muted">
                    PDF, JPG, PNG — max 5MB
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleFileSelect(file);
                    }}
                  />
                </div>
                {receiptFile && (
                  <div className="flex items-center gap-3 rounded-lg border border-cdy-navy-border bg-cdy-navy/50 p-3">
                    {previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={previewUrl}
                        alt="Receipt preview"
                        className="h-12 w-12 rounded object-cover"
                      />
                    ) : (
                      <FileText className="h-8 w-8 text-cdy-muted" />
                    )}
                    <div className="flex-1 text-sm">
                      <p className="text-cdy-white">{receiptFile.name}</p>
                      <p className="text-cdy-muted">
                        {formatFileSize(receiptFile.size)}
                      </p>
                    </div>
                  </div>
                )}
                {loading && uploadProgress > 0 && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-cdy-navy">
                    <div
                      className="h-full bg-cdy-red transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label>Payment Method (optional)</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(['BANK_TRANSFER', 'MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'CASH', 'OTHER'] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => setPaymentMethod(paymentMethod === method ? '' : method)}
                    className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
                      paymentMethod === method
                        ? 'border-cdy-red bg-cdy-red/20 text-cdy-red'
                        : 'border-cdy-navy-border bg-cdy-navy text-cdy-muted hover:border-cdy-red/50 hover:text-cdy-white'
                    }`}
                  >
                    {method.replace(/_/g, ' ')}
                  </button>
                ))}
              </div>
              {paymentMethod && (
                <Input
                  placeholder="Reference / transaction ID (optional)"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  disabled={isReadOnly}
                />
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes">Notes (optional)</Label>
              <textarea
                id="notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={isReadOnly}
                className="flex w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white placeholder:text-cdy-muted focus:outline-none focus:ring-2 focus:ring-cdy-red"
              />
            </div>
          </div>

          <div className="border-t border-cdy-navy-border px-6 py-4">
            {isReadOnly ? (
              <Button type="button" variant="outline" onClick={onClose} className="w-full">
                Close
              </Button>
            ) : (
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : isEdit ? (
                  'Update Expense'
                ) : (
                  'Log Expense'
                )}
              </Button>
            )}
          </div>
        </form>
      </div>
    </>
  );
}
