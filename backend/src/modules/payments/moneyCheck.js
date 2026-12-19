import { applyBp } from '../../utils/money.js'
import { Payment } from './payment.models.js'
import { ChallanOrder } from '../challans/challan.models.js'
import { ServiceRequest } from '../requests/request.models.js'
import { Wallet, WalletTransaction } from '../wallet/wallet.models.js'
import { Category } from '../categories/category.model.js'

/**
 * Read-only money check (scripts/check-money.js, and after every payments test). Re-calculates every
 * paid payment with the pricing rules and checks the ledger against it. Returns the problems found.
 *
 *   payments  base = fee − discount · paid (gateway + wallet) = base + GST · GST at the stored rate or 0
 *             · every paid payment has an invoice number
 *   service   commission = rate × base · GST on commission · advocate net = base − both
 *             the advocate's hold = net · on completion the credit = net · on refund the hold is released
 *   wallets   balance and hold = the sum of their ledger rows, never negative
 *             an advocate's hold = the nets of their paid, unfinished cases
 */
const rs = (p) => '₹' + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })

export async function checkMoney() {
  const problems = []
  const bad = (where, what) => problems.push(where + ': ' + what)
  const expect = (where, label, got, want) => got !== want && bad(where, label + ' is ' + rs(got) + ', expected ' + rs(want))
  const gstFree = new Set((await Category.find({ gstOnService: false }).select('key').lean()).map((c) => c.key))
  const payments = await Payment.find({ status: { $in: ['paid', 'refunded'] } }).lean()
  const requests = new Map((await ServiceRequest.find({ payment: { $in: payments.map((p) => p._id) } }).select('number status category advocate payment').lean()).map((r) => [String(r.payment), r]))
  const challanOrders = new Map((await ChallanOrder.find({ payment: { $in: payments.filter((p) => p.purpose === 'challan').map((p) => p._id) } }).select('number amounts payment').lean()).map((o) => [String(o.payment), o]))
  // Only the ledger rows these payments need (not the whole ledger).
  const keys = payments.flatMap((p) => {
    const r = p.purpose === 'service' ? requests.get(String(p._id)) : null
    return r ? ['pay:' + p.number + ':hold', 'pay:' + p.number + ':hold-release', 'req:' + r.number + ':earn'] : []
  })
  const txByKey = new Map()
  for (let i = 0; i < keys.length; i += 5000) {
    for (const t of await WalletTransaction.find({ key: { $in: keys.slice(i, i + 5000) } }).select('key amountPaise holdPaise').lean()) txByKey.set(t.key, t)
  }

  const heldFor = new Map() // advocate id → paise that should be on hold
  let checked = 0
  for (const p of payments) {
    checked++
    const w = p.number + ' (' + p.purpose + ')'
    const a = p.amounts
    // A refunded late capture was never a completed sale: it has no paidAt and no invoice.
    if (!p.invoiceNo && (p.status === 'paid' || p.paidAt)) bad(w, 'paid but has no invoice number')
    if (p.purpose === 'service' || p.purpose === 'membership') {
      expect(w, 'taxable value', a.basePaise, a.feePaise - (a.discountPaise ?? 0))
    } else if (p.purpose === 'gst' || p.purpose === 'itr' || p.purpose === 'challan') {
      expect(w, 'taxable value', a.basePaise, a.feePaise + (a.platformFeePaise ?? 0) - (a.discountPaise ?? 0))
    }
    if (p.purpose === 'challan') {
      const co = challanOrders.get(String(p._id))
      if (co && (a.discountPaise ?? 0) > co.amounts.feePaise + (co.amounts.platformFeePaise ?? 0)) {
        bad(w, 'challan discount exceeds eligible legal + platform charges')
      }
    }
    expect(w, 'amount paid (gateway + wallet)', a.totalPaise + (a.walletPaise ?? 0), a.basePaise + (a.gstPaise ?? 0))
    if (a.totalPaise < 0 || (a.walletPaise ?? 0) < 0) bad(w, 'negative amount')

    if (p.purpose !== 'service') continue
    const r = requests.get(String(p._id))
    if (!r) {
      if (!p.needsAttention) bad(w, 'no request points to this payment')
      continue
    }
    const wr = w + ' / ' + r.number
    const gstBp = p.rates?.gstBp
    if (a.gstPaise !== 0 && a.gstPaise !== applyBp(a.basePaise, gstBp)) bad(wr, 'GST ' + rs(a.gstPaise) + ' is not ' + gstBp / 100 + '% of ' + rs(a.basePaise))
    if (gstFree.has(r.category) && a.gstPaise !== 0) bad(wr, 'GST charged on a category without GST on the fee')
    const c = applyBp(a.basePaise, p.rates.commissionBp)
    const gc = applyBp(c, gstBp)
    expect(wr, 'commission', p.payout.commissionPaise, c)
    expect(wr, 'GST on commission', p.payout.gstOnCommissionPaise, gc)
    expect(wr, 'advocate net', p.payout.netPaise, a.basePaise - c - gc)

    const net = p.payout.netPaise
    const hold = txByKey.get('pay:' + p.number + ':hold')
    if (!p.needsAttention) {
      if (!hold) bad(wr, 'no hold row for the advocate')
      else expect(wr, "advocate's hold", hold.holdPaise, net)
    }
    if (r.status === 'completed') {
      const earn = txByKey.get('req:' + r.number + ':earn')
      if (!earn) bad(wr, 'completed but the advocate was never credited')
      else {
        expect(wr, 'credit to advocate', earn.amountPaise, net)
        expect(wr, 'hold released on credit', -earn.holdPaise, net)
      }
    } else if (r.status === 'refunded') {
      const rel = txByKey.get('pay:' + p.number + ':hold-release')
      if (!rel) bad(wr, 'refunded but the advocate hold was not released')
      else expect(wr, 'hold released on refund', -rel.holdPaise, net)
      if (p.status !== 'refunded') bad(wr, 'request refunded but payment is ' + p.status)
    } else if (['paid', 'done', 'disputed'].includes(r.status)) {
      heldFor.set(String(r.advocate), (heldFor.get(String(r.advocate)) ?? 0) + net)
    }
  }

  // Every wallet equals its ledger.
  const sums = new Map(
    (await WalletTransaction.aggregate([{ $group: { _id: '$wallet', amount: { $sum: '$amountPaise' }, hold: { $sum: '$holdPaise' }, rows: { $sum: 1 } } }])).map((s) => [String(s._id), s]),
  )
  const wallets = await Wallet.find({}).lean()
  for (const wl of wallets) {
    const w = 'wallet of ' + String(wl.user) + ' (' + (wl.role ?? '') + ')'
    const s = sums.get(String(wl._id)) ?? { amount: 0, hold: 0 }
    expect(w, 'balance', wl.balancePaise, s.amount)
    expect(w, 'hold', wl.holdPaise, s.hold)
    if (wl.balancePaise < 0) bad(w, 'negative balance')
    if (wl.holdPaise < 0) bad(w, 'negative hold')
    if (wl.role === 'advocate') expect(w, 'hold vs. open paid cases', wl.holdPaise, heldFor.get(String(wl.user)) ?? 0)
  }

  return { payments: checked, wallets: wallets.length, problems }
}
