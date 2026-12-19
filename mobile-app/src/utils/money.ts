/**
 * Money rules from SCOPE-OF-WORK.md section 5. Pure functions so they can be unit-tested
 * and later mirrored exactly by the backend. Rates are admin-editable; these are defaults.
 */
export const DEFAULT_RATES = { commission: 0.2, gst: 0.18 };

export type Rates = { commission: number; gst: number };

const r2 = (n: number) => {
  if (!Number.isFinite(n)) return 0;
  const s = n < 0 ? -1 : 1;
  const v = (s * Math.round((Math.abs(n) + Number.EPSILON) * 100)) / 100;
  return v === 0 ? 0 : v;
};

/** Discount from an offer: percent of the fee, capped at `max` (both optional). */
export function offerDiscount(fee: number, offer?: { percent?: number; flat?: number; max?: number }) {
  if (!offer || !Number.isFinite(fee) || fee <= 0) return 0;
  let d = offer.flat ?? (offer.percent ? (fee * offer.percent) / 100 : 0);
  if (offer.max != null) d = Math.min(d, offer.max);
  return r2(Math.max(0, Math.min(d, fee)));
}

/** What the client pays at checkout. GST applies after the discount, and only where the category charges it. */
export function clientBill(fee: number, opts: { discount?: number; gstOnService?: boolean; wallet?: number; rates?: Rates } = {}) {
  const rates = opts.rates ?? DEFAULT_RATES;
  const discount = Math.max(0, Math.min(opts.discount ?? 0, fee));
  const base = r2(Math.max(0, fee - discount));
  const gst = opts.gstOnService === false ? 0 : r2(base * rates.gst);
  const beforeWallet = r2(base + gst);
  const wallet = r2(Math.max(0, Math.min(opts.wallet ?? 0, beforeWallet)));
  return { fee, discount, base, gst, wallet, total: r2(Math.max(0, beforeWallet - wallet)) };
}

/** What the advocate receives on completion, from the (discounted) fee the client paid. */
export function advocatePayout(base: number, rates: Rates = DEFAULT_RATES) {
  const commission = r2(base * rates.commission);
  const gstOnCommission = r2(commission * rates.gst);
  return { base, commission, gstOnCommission, net: r2(base - commission - gstOnCommission) };
}

/** Membership fee after discount, plus GST. */
export function membershipTotal(price: number, opts: Rates | { discount?: number; rates?: Rates } = DEFAULT_RATES) {
  const asOpts = opts as { discount?: number; rates?: Rates; gst?: number };
  const rates = asOpts.rates ?? (asOpts.gst != null ? (asOpts as Rates) : DEFAULT_RATES);
  const discount = r2(Math.max(0, Math.min(asOpts.discount ?? 0, price)));
  const base = r2(Math.max(0, price - discount));
  const gst = r2(base * rates.gst);
  return { price, discount, base, gst, total: r2(base + gst) };
}

/** e-Challan bill: coupon discounts apply only to legal + platform charges, never govt challan fines. */
export function challanBill({ challans = 0, fee = 0, platformFee = 0, discount = 0, rates = DEFAULT_RATES }: { challans?: number; fee?: number; platformFee?: number; discount?: number; rates?: Rates } = {}) {
  const charges = r2(Math.max(0, fee) + Math.max(0, platformFee));
  const disc = r2(Math.max(0, Math.min(discount, charges)));
  const taxableCharges = r2(Math.max(0, charges - disc));
  const gst = r2(taxableCharges * rates.gst);
  const base = r2(Math.max(0, challans) + taxableCharges);
  return { challans, fee, platformFee, discount: disc, taxableCharges, base, gst, total: r2(base + gst) };
}

/** GST / ITR filing bill: fee + platform charges minus discount, then GST. */
export function filingTotal({ fee = 0, platformFee = 0, discount = 0, rates = DEFAULT_RATES }: { fee?: number; platformFee?: number; discount?: number; rates?: Rates } = {}) {
  const subtotal = r2(Math.max(0, fee) + Math.max(0, platformFee));
  const disc = r2(Math.max(0, Math.min(discount, subtotal)));
  const base = r2(Math.max(0, subtotal - disc));
  const gst = r2(base * rates.gst);
  return { fee, platformFee, discount: disc, base, gst, total: r2(base + gst) };
}

/** Indian-style rupees: ₹1,23,456 (paise only when present). */
export function inr(n: number) {
  if (!Number.isFinite(n)) return '—';
  const totalPaise = Math.round(Math.abs(n) * 100);
  const neg = n < 0 && totalPaise > 0;
  const whole = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  const s = whole.toString();
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  const body = rest ? rest + ',' + last3 : last3;
  return (neg ? '−' : '') + '₹' + body + (paise ? '.' + String(paise).padStart(2, '0') : '');
}
