import { DepreciationMethod } from '@prisma/client';

export interface DepreciableAsset {
  purchaseValue: number;
  salvageValue: number;
  purchaseDate: Date;
  usefulLifeMonths: number;
  depreciationMethod: DepreciationMethod;
  /** Depreciation stops after the month of disposal. */
  disposedAt?: Date | null;
}

export interface DepreciationPeriod {
  /** yyyy-MM */
  month: string;
  /** Last instant of the month (UTC) — the posting date. */
  periodEnd: Date;
  charge: number;
  accumulated: number;
  bookValue: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthEndUtc(year: number, monthIndex: number): Date {
  return new Date(Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999));
}

/**
 * Monthly depreciation schedule, full-month convention (the purchase month
 * carries a full charge). Generated up to and including `throughMonth`
 * (default: the current month), never past the end of useful life or the
 * disposal month.
 *
 * - STRAIGHT_LINE: (cost − salvage) / life, last month absorbs rounding.
 * - DECLINING_BALANCE: double-declining (rate = 2 / life per month) on the
 *   opening book value, never depreciating below salvage; the final month of
 *   useful life writes the remainder down to salvage.
 * - NONE: no charge (e.g. land).
 */
export function depreciationSchedule(
  asset: DepreciableAsset,
  throughMonth: Date = new Date(),
): DepreciationPeriod[] {
  const cost = Number(asset.purchaseValue);
  const salvage = Math.min(Number(asset.salvageValue) || 0, cost);
  const life = Math.max(1, Math.floor(asset.usefulLifeMonths));
  const depreciable = round2(cost - salvage);
  if (asset.depreciationMethod === DepreciationMethod.NONE || depreciable <= 0) return [];

  const start = asset.purchaseDate;
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();

  const stop = asset.disposedAt && asset.disposedAt < throughMonth ? asset.disposedAt : throughMonth;
  const stopKey = stop.getUTCFullYear() * 12 + stop.getUTCMonth();

  const out: DepreciationPeriod[] = [];
  let accumulated = 0;
  const straight = round2(depreciable / life);
  const ddbRate = 2 / life;

  for (let i = 0; i < life; i++) {
    if (year * 12 + month > stopKey) break;
    const bookBefore = round2(cost - accumulated);
    let charge: number;
    if (i === life - 1) {
      charge = round2(bookBefore - salvage);
    } else if (asset.depreciationMethod === DepreciationMethod.DECLINING_BALANCE) {
      charge = round2(Math.min(bookBefore * ddbRate, bookBefore - salvage));
    } else {
      charge = Math.min(straight, round2(bookBefore - salvage));
    }
    if (charge < 0) charge = 0;
    accumulated = round2(accumulated + charge);
    const periodEnd = monthEndUtc(year, month);
    out.push({
      month: monthKey(new Date(Date.UTC(year, month, 1))),
      periodEnd,
      charge,
      accumulated,
      bookValue: round2(cost - accumulated),
    });
    if (round2(cost - accumulated) <= salvage) break;
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  return out.filter((p) => p.charge > 0);
}

/** Accumulated depreciation and book value at a given date. */
export function bookValueAt(asset: DepreciableAsset, at: Date = new Date()) {
  const schedule = depreciationSchedule(asset, at).filter((p) => p.periodEnd <= endOfUtcMonth(at));
  const accumulated = schedule.length ? schedule[schedule.length - 1].accumulated : 0;
  return {
    accumulated,
    bookValue: round2(Number(asset.purchaseValue) - accumulated),
  };
}

function endOfUtcMonth(d: Date): Date {
  return monthEndUtc(d.getUTCFullYear(), d.getUTCMonth());
}
