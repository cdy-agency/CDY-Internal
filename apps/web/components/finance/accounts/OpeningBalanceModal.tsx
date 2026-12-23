'use client';

import { useEffect, useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ApiResponse } from '@cdy/shared';
import type { AxiosError } from 'axios';

export interface OpeningBalanceTarget {
  id: string;
  name: string;
  currency: string | null;
  openingBalance?: number | null;
  openingBalanceDate?: string | null;
}

interface OpeningBalanceModalProps {
  account: OpeningBalanceTarget | null;
  onClose: () => void;
}

/** PATCH /company-accounts/:id/opening-balance — the ledger re-posts the opening balance. */
export function OpeningBalanceModal({
  account,
  onClose,
}: OpeningBalanceModalProps): JSX.Element | null {
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');

  useEffect(() => {
    if (account) {
      setAmount(
        account.openingBalance !== undefined && account.openingBalance !== null
          ? String(account.openingBalance)
          : '',
      );
      setDate(account.openingBalanceDate ? account.openingBalanceDate.split('T')[0]! : '');
    }
  }, [account]);

  if (!account) return null;

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!account) return;
    const value = Number(amount);
    if (!amount.trim() || !Number.isFinite(value)) {
      toast.error('Enter the opening balance');
      return;
    }
    setLoading(true);
    try {
      await api.patch<ApiResponse<unknown>>(`/company-accounts/${account.id}/opening-balance`, {
        openingBalance: value,
        ...(date ? { openingBalanceDate: date } : {}),
      });
      toast.success('Opening balance saved');
      await queryClient.invalidateQueries({ queryKey: ['company-accounts'] });
      await queryClient.invalidateQueries({ queryKey: ['accounting'] });
      await queryClient.invalidateQueries({ queryKey: ['finance', 'reserve'] });
      onClose();
    } catch (err) {
      const axiosErr = err as AxiosError<{ message?: string }>;
      toast.error(axiosErr.response?.data?.message ?? 'Failed to save opening balance');
    } finally {
      setLoading(false);
    }
  }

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
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-cdy-white">Opening Balance</h2>
              <p className="text-sm text-cdy-muted">{account.name}</p>
            </div>
            <button type="button" onClick={onClose} className="text-cdy-muted hover:text-cdy-white" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ob-amount">
                Opening balance{account.currency ? ` (${account.currency})` : ''}
              </Label>
              <Input
                id="ob-amount"
                type="number"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ob-date">As of date</Label>
              <Input id="ob-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              <p className="text-xs text-cdy-muted">
                Leave blank to keep the current date. Changing the opening balance reverses the
                previous ledger posting and posts the new amount.
              </p>
            </div>
            <div className="flex gap-3 pt-2">
              <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" className="flex-1 bg-cdy-red hover:bg-cdy-red/90" disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
