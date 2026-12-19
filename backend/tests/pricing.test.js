import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { advocatePayout, challanBill, clientBill, filingTotal, membershipTotal, ratesFor } from '../src/modules/pricing/pricing.js'

/** The same cases as mobile-app/__tests__/money.test.ts, in paise. The app and the server must agree. */
const R = (x) => Math.round(x * 100)
const DEFAULT = { commissionBp: 2000, gstBp: 1800 }

describe('pricing engine (parity with the app)', () => {
  test('client bill: GST after discount, then wallet (₹5,000 − ₹500, wallet ₹150 → ₹5,160)', () => {
    const b = clientBill({ feePaise: R(5000), discountPaise: R(500), gstBp: 1800, walletAvailablePaise: R(150), useWallet: true })
    assert.equal(b.basePaise, R(4500))
    assert.equal(b.gstPaise, R(810))
    assert.equal(b.totalPaise, R(5160))
  })

  test('no GST on the service when the category does not charge it', () => {
    assert.equal(clientBill({ feePaise: R(1000), gstOnService: false, gstBp: 1800 }).totalPaise, R(1000))
  })

  test('wallet never exceeds the bill', () => {
    const b = clientBill({ feePaise: R(100), gstOnService: false, gstBp: 1800, walletAvailablePaise: R(500), useWallet: true })
    assert.equal(b.walletPaise, R(100))
    assert.equal(b.totalPaise, 0)
  })

  test('wallet is ignored unless the client chooses it', () => {
    assert.equal(clientBill({ feePaise: R(100), gstBp: 1800, walletAvailablePaise: R(500) }).walletPaise, 0)
  })

  test('admin wallet cap limits the share of the order', () => {
    const b = clientBill({ feePaise: R(1000), gstOnService: false, gstBp: 1800, walletAvailablePaise: R(900), useWallet: true, walletMaxUseBp: 1000 })
    assert.equal(b.walletPaise, R(100))
    assert.equal(b.totalPaise, R(900))
  })

  test('advocate payout: 20% commission plus 18% GST on it (₹4,500 → ₹3,438)', () => {
    const p = advocatePayout(R(4500), DEFAULT)
    assert.equal(p.commissionPaise, R(900))
    assert.equal(p.gstOnCommissionPaise, R(162))
    assert.equal(p.netPaise, R(3438))
  })

  test('custom commission rate from the admin (15% of ₹10,000 → ₹8,230)', () => {
    assert.equal(advocatePayout(R(10000), { commissionBp: 1500, gstBp: 1800 }).netPaise, R(8230))
  })

  test('membership GST (₹1,000 → ₹1,180; with ₹200 discount → ₹944)', () => {
    assert.equal(membershipTotal(R(1000), 1800).totalPaise, R(1180))
    const discounted = membershipTotal(R(1000), 1800, R(200))
    assert.equal(discounted.basePaise, R(800))
    assert.equal(discounted.gstPaise, R(144))
    assert.equal(discounted.totalPaise, R(944))
  })

  test('e-Challan bill discounts only legal + platform charges, never government challan fines', () => {
    // 2 challans totalling ₹1,500 + ₹199 fee + ₹50 platform = charges ₹249; ₹500 coupon capped at ₹249
    const b = challanBill({ challanPaise: [R(1000), R(500)], feePerChallanPaise: R(99.5), platformFeePaise: R(50), discountPaise: R(500), gstBp: 1800 })
    assert.equal(b.challanPaise, R(1500))
    assert.equal(b.discountPaise, R(249))
    assert.equal(b.taxableChargesPaise, 0)
    assert.equal(b.gstPaise, 0)
    assert.equal(b.basePaise, R(1500))
    assert.equal(b.totalPaise, R(1500))

    // Partial discount: ₹100 off ₹249 charges -> ₹149 taxable charges -> 18% GST = ₹26.82 -> total ₹1,675.82
    const p = challanBill({ challanPaise: [R(1000), R(500)], feePerChallanPaise: R(99.5), platformFeePaise: R(50), discountPaise: R(100), gstBp: 1800 })
    assert.equal(p.discountPaise, R(100))
    assert.equal(p.taxableChargesPaise, R(149))
    assert.equal(p.gstPaise, 2682)
    assert.equal(p.totalPaise, 167582)
  })

  test('filingTotal calculates GST after discount on service + platform fee', () => {
    const f = filingTotal({ feePaise: R(1000), platformFeePaise: R(200), discountPaise: R(300), gstBp: 1800 })
    assert.equal(f.discountPaise, R(300))
    assert.equal(f.basePaise, R(900))
    assert.equal(f.gstPaise, R(162))
    assert.equal(f.totalPaise, R(1062))

    const free = filingTotal({ feePaise: R(1000), platformFeePaise: R(200), discountPaise: R(1500), gstBp: 1800 })
    assert.equal(free.discountPaise, R(1200))
    assert.equal(free.basePaise, 0)
    assert.equal(free.gstPaise, 0)
    assert.equal(free.totalPaise, 0)
  })

  test('category override beats the global rate', () => {
    assert.deepEqual(ratesFor({ commissionBp: 1500 }, { commissionBp: 2000, gstBp: 1800 }), { commissionBp: 1500, gstBp: 1800 })
    assert.deepEqual(ratesFor({ commissionBp: null }, { commissionBp: 2000, gstBp: 1800 }), { commissionBp: 2000, gstBp: 1800 })
  })

  test('amounts always add up, to the paisa, for awkward fees', () => {
    for (const fee of [101, 333, 999, 1234.56, 7777.77, 12345]) {
      const b = clientBill({ feePaise: R(fee), discountPaise: R(fee / 7), gstBp: 1800 })
      assert.equal(b.basePaise + b.gstPaise, b.totalPaise)
      const p = advocatePayout(b.basePaise, DEFAULT)
      assert.equal(p.commissionPaise + p.gstOnCommissionPaise + p.netPaise, b.basePaise)
      assert.ok(Number.isInteger(p.netPaise))
    }
  })
})
