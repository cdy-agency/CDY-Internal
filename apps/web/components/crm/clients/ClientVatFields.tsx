'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** Rwanda standard VAT rate. */
export const DEFAULT_CLIENT_VAT_RATE = 18;

export type VatPricingMode = 'EXCLUSIVE' | 'INCLUSIVE';

export interface ClientVatForm {
  vatApplicable: boolean;
  vatRate: string;
  vatPricing: VatPricingMode;
  taxId: string;
}

/** VAT fields as returned by the clients API (vatRate is a Decimal → may be a string). */
export interface ClientVatRecord {
  vatApplicable?: boolean | null;
  vatRate?: number | string | null;
  vatPricing?: VatPricingMode | null;
  taxId?: string | null;
}

export const EMPTY_CLIENT_VAT: ClientVatForm = {
  vatApplicable: false,
  vatRate: String(DEFAULT_CLIENT_VAT_RATE),
  vatPricing: 'EXCLUSIVE',
  taxId: '',
};

export function clientVatFormFrom(record: ClientVatRecord | null | undefined): ClientVatForm {
  if (!record) return { ...EMPTY_CLIENT_VAT };
  const rate = record.vatRate === null || record.vatRate === undefined ? NaN : Number(record.vatRate);
  return {
    vatApplicable: Boolean(record.vatApplicable),
    vatRate: String(Number.isFinite(rate) ? rate : DEFAULT_CLIENT_VAT_RATE),
    vatPricing: record.vatPricing === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE',
    taxId: record.taxId ?? '',
  };
}

/** Returns an error message, or null when valid. */
export function validateClientVat(form: ClientVatForm): string | null {
  if (!form.vatApplicable) return null;
  const rate = Number(form.vatRate);
  if (!form.vatRate.trim() || !Number.isFinite(rate) || rate < 0 || rate > 100) {
    return 'VAT rate must be between 0 and 100';
  }
  if (form.taxId.trim().length > 50) return 'TIN must be 50 characters or fewer';
  return null;
}

/** Payload fields accepted by CreateClientDto / CreateDirectClientDto / UpdateClientDto. */
export function clientVatPayload(
  form: ClientVatForm,
  /** On update an empty TIN is sent so it can be cleared. */
  forUpdate = false,
): {
  vatApplicable: boolean;
  vatRate?: number;
  vatPricing?: VatPricingMode;
  taxId?: string;
} {
  return {
    vatApplicable: form.vatApplicable,
    ...(form.vatApplicable
      ? { vatRate: Number(form.vatRate), vatPricing: form.vatPricing }
      : {}),
    ...(form.taxId.trim() || forUpdate ? { taxId: form.taxId.trim() } : {}),
  };
}

export function describeClientVat(record: ClientVatRecord | null | undefined): string {
  if (!record?.vatApplicable) return 'Does not pay VAT';
  const rate = Number(record.vatRate ?? DEFAULT_CLIENT_VAT_RATE);
  return `Pays VAT · ${Number.isFinite(rate) ? rate : DEFAULT_CLIENT_VAT_RATE}% · ${
    record.vatPricing === 'INCLUSIVE' ? 'VAT-inclusive pricing' : 'VAT-exclusive pricing'
  }`;
}

interface ClientVatFieldsProps {
  value: ClientVatForm;
  onChange: (next: ClientVatForm) => void;
}

export function ClientVatFields({ value, onChange }: ClientVatFieldsProps): JSX.Element {
  const update = <K extends keyof ClientVatForm>(key: K, v: ClientVatForm[K]): void =>
    onChange({ ...value, [key]: v });

  return (
    <div className="space-y-3 rounded-lg border border-cdy-navy-border p-4">
      <p className="text-sm font-medium text-cdy-white">VAT</p>

      <div>
        <Label className="text-cdy-muted">Does this client pay VAT?</Label>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[
            { v: true, label: 'Yes' },
            { v: false, label: 'No' },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => update('vatApplicable', opt.v)}
              className={`rounded-lg border p-2 text-sm font-medium transition-colors ${
                value.vatApplicable === opt.v
                  ? 'border-cdy-red bg-cdy-red/10 text-cdy-white'
                  : 'border-cdy-navy-border text-cdy-muted hover:border-cdy-muted'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {value.vatApplicable && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label className="text-cdy-muted">VAT rate (%)</Label>
            <Input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={value.vatRate}
              onChange={(e) => update('vatRate', e.target.value)}
              className="mt-1"
            />
            <p className="mt-1 text-xs text-cdy-muted">Rwanda standard rate is 18%.</p>
          </div>
          <div>
            <Label className="text-cdy-muted">VAT-inclusive or VAT-exclusive pricing</Label>
            <select
              value={value.vatPricing}
              onChange={(e) => update('vatPricing', e.target.value as VatPricingMode)}
              className="mt-1 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 py-2 text-sm text-cdy-white"
            >
              <option value="EXCLUSIVE">VAT-exclusive (VAT added on top)</option>
              <option value="INCLUSIVE">VAT-inclusive (prices include VAT)</option>
            </select>
          </div>
        </div>
      )}

      <div>
        <Label className="text-cdy-muted">Client TIN</Label>
        <Input
          value={value.taxId}
          onChange={(e) => update('taxId', e.target.value)}
          placeholder="Tax identification number (optional)"
          maxLength={50}
          className="mt-1"
        />
      </div>
    </div>
  );
}
