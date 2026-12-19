/**
 * Money rules from docs/SCOPE-OF-WORK.md section 5. Same as mobile-app/src/utils/money.ts,
 * so the app, the website and (later) the backend agree on every rupee.
 * Rates come from the admin settings; these are the defaults.
 */
export const DEFAULT_RATES = { commission: 0.2, gst: 0.18 }

const r2 = (n) => Math.sign(n) * (Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100) || 0

export function offerDiscount(fee, offer) {
  if (!offer || !(fee > 0)) return 0
  let d = offer.flat ?? (offer.percent ? (fee * offer.percent) / 100 : 0)
  if (offer.max != null) d = Math.min(d, offer.max)
  return r2(Math.max(0, Math.min(d, fee)))
}

export function clientBill(fee, { discount = 0, gstOnService = true, wallet = 0, rates = DEFAULT_RATES } = {}) {
  const base = r2(Math.max(0, fee - Math.max(0, discount)))
  const gst = gstOnService ? r2(base * rates.gst) : 0
  const before = r2(base + gst)
  const w = r2(Math.max(0, Math.min(Math.max(0, wallet), before)))
  return { fee, discount, base, gst, wallet: w, total: r2(Math.max(0, before - w)) }
}

export function advocatePayout(base, rates = DEFAULT_RATES) {
  const commission = r2(base * rates.commission)
  const gstOnCommission = r2(commission * rates.gst)
  return { base, commission, gstOnCommission, net: r2(base - commission - gstOnCommission) }
}

export function membershipTotal(price, opts = DEFAULT_RATES) {
  const rates = opts?.rates ?? (opts?.gst != null ? opts : DEFAULT_RATES)
  const discount = r2(Math.max(0, Math.min(opts?.discount ?? 0, price)))
  const base = r2(Math.max(0, price - discount))
  const gst = r2(base * rates.gst)
  return { price, discount, base, gst, total: r2(base + gst) }
}

export function challanBill({ challans = 0, fee = 0, platformFee = 0, discount = 0, rates = DEFAULT_RATES } = {}) {
  const charges = r2(Math.max(0, fee) + Math.max(0, platformFee))
  const disc = r2(Math.max(0, Math.min(discount, charges)))
  const taxableCharges = r2(Math.max(0, charges - disc))
  const gst = r2(taxableCharges * rates.gst)
  const base = r2(Math.max(0, challans) + taxableCharges)
  return { challans, fee, platformFee, discount: disc, taxableCharges, base, gst, total: r2(base + gst) }
}

export function filingTotal({ fee = 0, platformFee = 0, discount = 0, rates = DEFAULT_RATES } = {}) {
  const subtotal = r2(Math.max(0, fee) + Math.max(0, platformFee))
  const disc = r2(Math.max(0, Math.min(discount, subtotal)))
  const base = r2(Math.max(0, subtotal - disc))
  const gst = r2(base * rates.gst)
  return { fee, platformFee, discount: disc, base, gst, total: r2(base + gst) }
}

/** ₹1,23,456 */
export function inr(n) {
  if (n == null || n === '') return '—'
  const num = Number(n)
  if (!Number.isFinite(num)) return '—'
  const totalPaise = Math.round(Math.abs(num) * 100)
  const neg = num < 0 && totalPaise > 0
  const whole = Math.floor(totalPaise / 100)
  const paise = totalPaise % 100
  const s = String(whole)
  const last3 = s.slice(-3)
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return (neg ? '−' : '') + '₹' + (rest ? rest + ',' + last3 : last3) + (paise ? '.' + String(paise).padStart(2, '0') : '')
}
