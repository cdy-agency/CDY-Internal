'use client';

import { Label } from '@/components/ui/label';
import { useCompanyAccountLookup } from '@/hooks/useCompanyAccounts';

interface CompanyAccountSelectProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** Text of the empty option. */
  placeholder?: string;
  hint?: string;
  required?: boolean;
}

/**
 * Picker for the company's bank / mobile-money / cash accounts
 * (GET /company-accounts/lookup). Used wherever money moves in or out so the
 * ledger can post to the right cash account.
 */
export function CompanyAccountSelect({
  id = 'accountId',
  label,
  value,
  onChange,
  disabled,
  placeholder = '— Not specified —',
  hint,
  required,
}: CompanyAccountSelectProps): JSX.Element {
  const { data: accounts, isLoading, isError } = useCompanyAccountLookup();

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || isLoading}
        required={required}
        className="flex h-10 w-full rounded-md border border-cdy-navy-border bg-cdy-navy px-3 text-sm text-cdy-white"
      >
        <option value="">{isLoading ? 'Loading accounts…' : placeholder}</option>
        {accounts?.map((acc) => (
          <option key={acc.id} value={acc.id}>
            {acc.name}
            {acc.provider ? ` (${acc.provider})` : ''}
            {acc.currency ? ` · ${acc.currency}` : ''}
          </option>
        ))}
      </select>
      {isError && (
        <p className="text-xs text-[var(--cdy-danger)]">Could not load company accounts.</p>
      )}
      {!isLoading && !isError && accounts && accounts.length === 0 && (
        <p className="text-xs text-cdy-muted">
          No company accounts yet — add one under Finance → Settings → Accounts.
        </p>
      )}
      {hint && <p className="text-xs text-cdy-muted">{hint}</p>}
    </div>
  );
}
