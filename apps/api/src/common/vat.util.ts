/** Standard Rwanda VAT rate (percent). */
export const RWANDA_STANDARD_VAT_RATE = 18;

export interface VatBreakdown {
  /** Service amount before VAT. */
  net: number;
  /** VAT rate in percent (e.g. 18). */
  rate: number;
  vat: number;
  /** Total amount including VAT. */
  gross: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Split an amount into net / VAT / gross.
 *
 * - `inclusive = false` (VAT-exclusive): `amount` is the service amount and
 *   VAT is added on top — 500,000 @ 18% → VAT 90,000, total 590,000.
 * - `inclusive = true` (VAT-inclusive): `amount` already contains VAT and is
 *   backed out — 590,000 @ 18% → net 500,000, VAT 90,000. VAT is never
 *   charged twice.
 *
 * VAT is derived as gross − net so the three figures always reconcile to
 * the cent.
 */
export function computeVat(amount: number, ratePercent: number, inclusive: boolean): VatBreakdown {
  const rate = Number(ratePercent) || 0;
  const value = Number(amount) || 0;
  if (rate <= 0) {
    const v = round2(value);
    return { net: v, rate: 0, vat: 0, gross: v };
  }
  if (inclusive) {
    const gross = round2(value);
    const net = round2(gross / (1 + rate / 100));
    return { net, rate, vat: round2(gross - net), gross };
  }
  const net = round2(value);
  const vat = round2((net * rate) / 100);
  return { net, rate, vat, gross: round2(net + vat) };
}
