import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PNG, bearer, clearDb, createAdmin, loginAdmin, loginUser, startTestServer } from './helpers.js'

let t
let admin
before(async () => (t = await startTestServer({ PAYMENT_PROVIDER: 'sandbox', CHALLAN_PROVIDER: 'sandbox' })))
after(async () => t.stop())

const { Category } = await import('../src/modules/categories/category.model.js')
const { SOW_CATEGORIES } = await import('../src/modules/categories/sowCategories.js')
const { Offer, OfferRedemption } = await import('../src/modules/offers/offer.models.js')
const { ChallanOrder } = await import('../src/modules/challans/challan.models.js')
const { Payment } = await import('../src/modules/payments/payment.models.js')
const { MembershipPlan } = await import('../src/modules/membership/plan.model.js')
const { checkMoney } = await import('../src/modules/payments/moneyCheck.js')
const { invoiceData } = await import('../src/modules/invoices/invoices.js')

beforeEach(async () => {
  await clearDb()
  await Category.insertMany(SOW_CATEGORIES.map((c, i) => ({ ...c, order: i })))
  await createAdmin()
  admin = (await loginAdmin(t)).token
})

const future = (days = 10) => new Date(Date.now() + days * 86400000).toISOString()
const past = (days = 1) => new Date(Date.now() - days * 86400000).toISOString()

async function makeClient(phone = '9876540001', name = 'Priya Client') {
  const s = await loginUser(t, phone, 'client')
  await t.api().patch('/api/client/profile').set(bearer(s.accessToken)).send({ name, email: phone + '@example.com', city: 'Indore', state: 'Madhya Pradesh' }).expect(200)
  return { id: s.user.id, tok: s.accessToken }
}

async function makeVerifiedAdvocate(phone = '9876540002', name = 'Arjun Advocate') {
  const s = await loginUser(t, phone, 'advocate')
  await t
    .api()
    .patch('/api/advocate/profile')
    .set(bearer(s.accessToken))
    .send({
      name,
      email: phone + '@example.com',
      address: '1 Court Road',
      state: 'Madhya Pradesh',
      district: 'Indore',
      practice: ['civil'],
      experienceYears: 5,
      courtList: [{ level: 'district', state: 'Madhya Pradesh', district: 'Indore' }],
      enrolmentNumber: 'MP/1111/2020',
      copNumber: 'COP/1111/2022',
    })
    .expect(200)
  await t.api().put('/api/advocate/photo').set(bearer(s.accessToken)).attach('file', PNG, 'photo.png').expect(200)
  for (const kind of ['districtBar', 'stateBar', 'enrolment', 'cop', 'aadhaarFront', 'aadhaarBack']) {
    await t.api().put('/api/advocate/documents/' + kind).set(bearer(s.accessToken)).attach('file', PNG, kind + '.png').expect(200)
  }
  await t.api().post('/api/advocate/verification/submit').set(bearer(s.accessToken)).expect(200)
  await t.api().post('/api/admin/advocates/' + s.user.id + '/review').set(bearer(admin)).send({ decision: 'approve' }).expect(200)
  return { id: s.user.id, tok: s.accessToken }
}

async function paySandbox(tok, paymentId) {
  const g = (await t.api().post('/api/payments/' + paymentId + '/sandbox-pay').set(bearer(tok)).expect(200)).body.data
  return (await t.api().post('/api/payments/' + paymentId + '/verify').set(bearer(tok)).send(g).expect(200)).body.data
}

describe('Category-wise and subcategory-wise coupons (Service, Membership, e-Challan, GST, ITR)', () => {
  test('1. Admin multi-scope & subcategory CRUD, validation, and role offer feeds', async () => {
    const planA = (await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Silver', price: 500, durationValue: 1, durationUnit: 'months', listedInExplore: true, receiveClientCases: true }).expect(201)).body.data
    const planB = (await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', price: 1000, durationValue: 3, durationUnit: 'months', listedInExplore: true, receiveClientCases: true }).expect(201)).body.data

    // Cashback disallowed outside Legal Services only
    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({
        title: 'Bad cashback on GST',
        code: 'BADCB',
        kind: 'cashback',
        valueType: 'flat',
        value: 50,
        scopes: ['gst'],
        startAt: past(1),
        endAt: future(5),
      })
      .expect(422)

    // Multi-scope coupon: Legal Services (civil) + GST (New GST Registration) + ITR (ITR-1) + e-Challan
    const multi = (
      await t
        .api()
        .post('/api/admin/offers')
        .set(bearer(admin))
        .send({
          title: 'Multi Category Saver',
          code: 'MULTI10',
          kind: 'discount',
          valueType: 'percent',
          value: 10,
          scopes: ['service', 'gst', 'itr', 'challan'],
          subcategories: {
            service: ['civil'],
            gst: ['New GST registration'],
            itr: ['Salaried / Pension (ITR-1)'],
          },
          startAt: past(1),
          endAt: future(10),
        })
        .expect(201)
    ).body.data

    assert.deepEqual(multi.scopes, ['service', 'gst', 'itr', 'challan'])
    assert.deepEqual(multi.subcategories.gst, ['New GST registration'])
    assert.deepEqual(multi.subcategories.itr, ['Salaried / Pension (ITR-1)'])

    // Advocate-only membership coupon targeting planA only
    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({
        title: 'Silver Plan 20% Off',
        code: 'SILVER20',
        kind: 'discount',
        valueType: 'percent',
        value: 20,
        scopes: ['membership'],
        subcategories: { membership: [planA.id] },
        startAt: past(1),
        endAt: future(10),
      })
      .expect(201)

    // Client-only GST coupon
    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({
        title: 'GST All Returns',
        code: 'GSTALL',
        kind: 'discount',
        valueType: 'flat',
        value: 100,
        scopes: ['gst'],
        startAt: past(1),
        endAt: future(10),
      })
      .expect(201)

    const cl = await makeClient()
    const adv = await makeVerifiedAdvocate()

    // Client offer feed sees MULTI10 & GSTALL, never SILVER20
    const clOffers = (await t.api().get('/api/client/offers').set(bearer(cl.tok)).expect(200)).body.data
    assert.ok(clOffers.some((o) => o.code === 'MULTI10'))
    assert.ok(clOffers.some((o) => o.code === 'GSTALL'))
    assert.ok(!clOffers.some((o) => o.code === 'SILVER20'))

    // Advocate offer feed sees SILVER20 and MULTI10 (because MULTI10 includes challan/itr), never client-only GSTALL
    const advOffers = (await t.api().get('/api/advocate/offers').set(bearer(adv.tok)).expect(200)).body.data
    assert.ok(advOffers.some((o) => o.code === 'SILVER20'))
    assert.ok(advOffers.some((o) => o.code === 'MULTI10'))
    assert.ok(!advOffers.some((o) => o.code === 'GSTALL'))

    // Membership subcategory validation: SILVER20 works on planA, rejected on planB
    const prevA = (await t.api().get('/api/advocate/membership/checkout?planId=' + planA.id + '&code=SILVER20').set(bearer(adv.tok)).expect(200)).body.data
    assert.equal(prevA.bill.discount, 100) // 20% of ₹500 = ₹100
    assert.equal(prevA.bill.base, 400)
    assert.equal(prevA.bill.gst, 72)
    assert.equal(prevA.bill.total, 472)

    await t.api().get('/api/advocate/membership/checkout?planId=' + planB.id + '&code=SILVER20').set(bearer(adv.tok)).expect(400)

    // Client cannot use advocate-only SILVER20 on GST
    const gst1 = (await t.api().post('/api/client/gst-filings').set(bearer(cl.tok)).send({ returnType: 'GSTR-1', gstin: '23ABCDE1234F1Z5', businessName: 'Acme', period: 'Jan 2027' }).expect(201)).body.data
    await t.api().post('/api/admin/gst-filings/' + gst1.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 500 }).expect(200)
    await t.api().get('/api/client/gst-filings/' + gst1.id + '/checkout?code=SILVER20').set(bearer(cl.tok)).expect(400)

    assert.ok(await MembershipPlan.findById(planB.id))
  })

  test('2. e-Challan coupon: never discounts govt fines, works for both client and advocate, updates order, invoice, reports & checkMoney', async () => {
    await t.api().patch('/api/admin/settings').set(bearer(admin)).send({ challanFee: 99, challanPlatformFee: 50 }).expect(200)

    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({
        title: 'Challan ₹500 Off Charges',
        code: 'CHALLAN500',
        kind: 'discount',
        valueType: 'flat',
        value: 500,
        scopes: ['challan'],
        startAt: past(1),
        endAt: future(5),
      })
      .expect(201)

    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({
        title: 'GST Only Offer',
        code: 'GSTONLY',
        kind: 'discount',
        valueType: 'flat',
        value: 50,
        scopes: ['gst'],
        startAt: past(1),
        endAt: future(5),
      })
      .expect(201)

    const cl = await makeClient('9876540010')
    const adv = await makeVerifiedAdvocate('9876540011')

    const vCl = (await t.api().post('/api/client/vehicles').set(bearer(cl.tok)).send({ plate: 'MP09AB1234', type: 'car' }).expect(201)).body.data
    const chCl = (await t.api().get('/api/client/vehicles/' + vCl.id + '/challans').set(bearer(cl.tok)).expect(200)).body.data.challans
    const first = chCl[0]
    assert.ok(first.amount > 0)

    // Wrong category coupon rejected
    await t
      .api()
      .get('/api/client/challans/checkout?vehicleId=' + vCl.id + '&challans=' + first.id + '&code=GSTONLY')
      .set(bearer(cl.tok))
      .expect(400)

    // Preview CHALLAN500: discount is capped strictly at legal charge (₹99) + platform charge (₹50) = ₹149; govt fine NEVER discounted
    const prev = (
      await t
        .api()
        .get('/api/client/challans/checkout?vehicleId=' + vCl.id + '&challans=' + first.id + '&code=CHALLAN500')
        .set(bearer(cl.tok))
        .expect(200)
    ).body.data
    assert.equal(prev.bill.challans, first.amount)
    assert.equal(prev.bill.fee, 99)
    assert.equal(prev.bill.platformFee, 50)
    assert.equal(prev.bill.discount, 149)
    assert.equal(prev.bill.taxableCharges, 0)
    assert.equal(prev.bill.gst, 0)
    assert.equal(prev.bill.total, first.amount)

    // Client completes checkout & payment
    const co = (
      await t
        .api()
        .post('/api/client/challans/checkout')
        .set(bearer(cl.tok))
        .send({ vehicleId: vCl.id, challans: [first.id], code: 'CHALLAN500' })
        .expect(201)
    ).body.data
    assert.equal(co.order.amounts.discount, 149)
    assert.equal(co.order.amounts.total, first.amount)
    assert.equal(co.order.offer.code, 'CHALLAN500')

    await paySandbox(cl.tok, co.payment.id)

    // Order receipt, Invoice PDF breakdown & Reports match
    const receipt = (await t.api().get('/api/client/challans/orders/' + co.order.id).set(bearer(cl.tok)).expect(200)).body.data
    assert.equal(receipt.amounts.discount, 149)
    assert.equal(receipt.offer.code, 'CHALLAN500')

    const paidDoc = await Payment.findOne({ number: co.payment.id }).lean()
    const inv = await invoiceData(paidDoc)
    assert.ok(inv.lines.some(([lbl, amt]) => lbl.includes('CHALLAN500') && amt === -14900))

    const sum = (await t.api().get('/api/admin/reports/summary').set(bearer(admin)).expect(200)).body.data.months[0]
    assert.equal(sum.challans.discounts, 149)
    assert.equal(sum.challans.charges, 0)
    assert.equal(sum.challans.passedOn, first.amount)

    const gstCsv = (await t.api().get('/api/admin/reports/gst.csv').set(bearer(admin)).expect(200)).text
    assert.ok(gstCsv.includes('e-Challan service charges,1,0.00,0.00'))

    // Advocate e-Challan with partial discount (e.g. ₹49 off ₹149 -> taxable ₹100 -> GST ₹18)
    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({ title: '₹49 off challan', code: 'CH49', kind: 'discount', valueType: 'flat', value: 49, scopes: ['challan'], startAt: past(1), endAt: future(5) })
      .expect(201)
    const vAdv = (await t.api().post('/api/advocate/vehicles').set(bearer(adv.tok)).send({ plate: 'MP09CD9999', type: 'bike' }).expect(201)).body.data
    const chAdv = (await t.api().get('/api/advocate/vehicles/' + vAdv.id + '/challans').set(bearer(adv.tok)).expect(200)).body.data.challans[0]
    const advCo = (
      await t
        .api()
        .post('/api/advocate/challans/checkout')
        .set(bearer(adv.tok))
        .send({ vehicleId: vAdv.id, challans: [chAdv.id], code: 'CH49' })
        .expect(201)
    ).body.data
    assert.equal(advCo.order.amounts.discount, 49)
    assert.equal(advCo.order.amounts.gst, 18)
    assert.equal(advCo.order.amounts.total, chAdv.amount + 100 + 18)
    await paySandbox(adv.tok, advCo.payment.id)

    const dbOrder = await ChallanOrder.findOne({ number: advCo.order.id }).lean()
    assert.equal(dbOrder.amounts.discountPaise, 4900)
    assert.deepEqual((await checkMoney()).problems, [])
  })

  test('3. GST and ITR coupons: subcategory matching, 100% free completion without gateway, invoice, and role enforcement', async () => {
    const cl = await makeClient('9876540020')
    const adv = await makeVerifiedAdvocate('9876540021')

    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({
        title: 'GST GSTR-1 25% Off',
        code: 'GSTR125',
        kind: 'discount',
        valueType: 'percent',
        value: 25,
        scopes: ['gst'],
        subcategories: { gst: ['GSTR-1'] },
        startAt: past(1),
        endAt: future(5),
      })
      .expect(201)

    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({
        title: '100% Free ITR-1',
        code: 'ITRFREE',
        kind: 'discount',
        valueType: 'percent',
        value: 100,
        scopes: ['itr'],
        subcategories: { itr: ['Salaried / Pension (ITR-1)'] },
        startAt: past(1),
        endAt: future(5),
      })
      .expect(201)

    // Create GST GSTR-1 request, admin quotes ₹800 + ₹200 platform = ₹1000
    const gst1 = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(cl.tok))
        .send({ returnType: 'GSTR-1', gstin: '23ABCDE1234F1Z5', businessName: 'Acme Traders', period: 'Jan 2027' })
        .expect(201)
    ).body.data
    await t.api().post('/api/admin/gst-filings/' + gst1.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 800, platformFee: 200 }).expect(200)

    // ITRFREE rejected on GST
    await t.api().get('/api/client/gst-filings/' + gst1.id + '/checkout?code=ITRFREE').set(bearer(cl.tok)).expect(400)

    // GSTR125 preview: 25% of ₹1000 = ₹250 -> taxable ₹750 -> GST ₹135 -> total ₹885
    const gPrev = (await t.api().get('/api/client/gst-filings/' + gst1.id + '/checkout?code=GSTR125').set(bearer(cl.tok)).expect(200)).body.data
    assert.equal(gPrev.bill.discount, 250)
    assert.equal(gPrev.bill.base, 750)
    assert.equal(gPrev.bill.gst, 135)
    assert.equal(gPrev.bill.total, 885)

    // Wrong GST returnType rejected
    const gst3b = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(cl.tok))
        .send({ returnType: 'GSTR-3B', gstin: '23ABCDE1234F1Z5', businessName: 'Acme Traders', period: 'Jan 2027' })
        .expect(201)
    ).body.data
    await t.api().post('/api/admin/gst-filings/' + gst3b.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 800, platformFee: 200 }).expect(200)
    await t.api().get('/api/client/gst-filings/' + gst3b.id + '/checkout?code=GSTR125').set(bearer(cl.tok)).expect(400)

    const gCo = (await t.api().post('/api/client/gst-filings/' + gst1.id + '/checkout').set(bearer(cl.tok)).send({ code: 'GSTR125' }).expect(201)).body.data
    await paySandbox(cl.tok, gCo.payment.id)
    const gstAfter = (await t.api().get('/api/client/gst-filings/' + gst1.id).set(bearer(cl.tok)).expect(200)).body.data
    assert.equal(gstAfter.paid, true)
    assert.equal(gstAfter.fee.discount, 250)
    assert.equal(gstAfter.fee.total, 885)
    assert.equal(gstAfter.offer.code, 'GSTR125')

    const gstPaidDoc = await Payment.findOne({ number: gCo.payment.id }).lean()
    const gstInv = await invoiceData(gstPaidDoc)
    assert.ok(gstInv.lines.some(([lbl, amt]) => lbl.includes('GSTR125') && amt === -25000))

    // Advocate creates ITR-1 application, uploads checklist docs, admin quotes ₹500 + ₹100 platform, 100% coupon completes with ₹0 (no gateway)
    const checklist = (await t.api().get('/api/meta').expect(200)).body.data.documentRequirements.itr
    const itrApp = (
      await t
        .api()
        .post('/api/advocate/itr-filings')
        .set(bearer(adv.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Arjun Advocate',
          pan: 'ABCDE1234F',
          contactPhone: '9876540021',
          contactEmail: 'arjun@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
          taxRegime: 'new',
        })
        .expect(201)
    ).body.data
    for (const item of (checklist ?? []).filter((c) => c.required)) {
      await t.api().post('/api/advocate/itr-filings/' + itrApp.id + '/documents').set(bearer(adv.tok)).field('name', item.name).field('requirementKey', item.key).attach('file', PNG, item.key + '.png').expect(201)
    }
    await t.api().post('/api/advocate/itr-filings/' + itrApp.id + '/submit').set(bearer(adv.tok)).expect(200)
    await t.api().post('/api/admin/itr-filings/' + itrApp.id + '/update').set(bearer(admin)).send({ fee: 500, platformFee: 100, status: 'fee_pending' }).expect(200)

    const itrCo = (await t.api().post('/api/advocate/itr-filings/' + itrApp.id + '/checkout').set(bearer(adv.tok)).send({ code: 'ITRFREE' }).expect(201)).body.data
    assert.equal(itrCo.gateway, null)
    assert.equal(itrCo.payment.status, 'paid')
    assert.equal(itrCo.payment.discount, 600)
    assert.equal(itrCo.payment.total, 0)

    const itrPaid = (await t.api().get('/api/advocate/itr-filings/' + itrApp.id).set(bearer(adv.tok)).expect(200)).body.data
    assert.equal(itrPaid.paid, true)
    assert.equal(itrPaid.status, 'paid')
    assert.equal(itrPaid.fee.discount, 600)
    assert.equal(itrPaid.fee.total, 0)

    assert.deepEqual((await checkMoney()).problems, [])
  })

  test('4. Coupon removal/change on pending checkout, cancel/fail/refund reservation release, expired/exhausted, and concurrency', async () => {
    const cl = await makeClient('9876540030')

    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({ title: 'Single Use GST', code: 'ONEUSE', kind: 'discount', valueType: 'flat', value: 100, scopes: ['gst'], usageLimit: 1, perUserLimit: 1, startAt: past(1), endAt: future(5) })
      .expect(201)

    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({ title: 'Backup GST', code: 'TWO50', kind: 'discount', valueType: 'flat', value: 50, scopes: ['gst'], startAt: past(1), endAt: future(5) })
      .expect(201)

    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({ title: 'Expired Offer', code: 'EXPIRED', kind: 'discount', valueType: 'flat', value: 50, scopes: ['gst'], startAt: past(5), endAt: past(1) })
      .expect(201)

    const g1 = (await t.api().post('/api/client/gst-filings').set(bearer(cl.tok)).send({ returnType: 'GSTR-1', gstin: '23AAAAA1111A1Z1', businessName: 'One Co', period: 'Feb 2027' }).expect(201)).body.data
    await t.api().post('/api/admin/gst-filings/' + g1.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 500 }).expect(200)

    // Expired rejected
    await t.api().post('/api/client/gst-filings/' + g1.id + '/checkout').set(bearer(cl.tok)).send({ code: 'EXPIRED' }).expect(400)

    // Start with ONEUSE -> reserves usageLimit: 1
    const c1 = (await t.api().post('/api/client/gst-filings/' + g1.id + '/checkout').set(bearer(cl.tok)).send({ code: 'ONEUSE' }).expect(201)).body.data
    assert.equal(c1.payment.discount, 100)
    assert.equal((await Offer.findOne({ code: 'ONEUSE' }).lean()).usedCount, 1)

    // Previewing same filing with ONEUSE still works while checkout is only pending on itself
    const prevSelf = (await t.api().get('/api/client/gst-filings/' + g1.id + '/checkout?code=ONEUSE').set(bearer(cl.tok)).expect(200)).body.data
    assert.equal(prevSelf.bill.discount, 100)

    // Change coupon on pending checkout to TWO50 -> must release ONEUSE and reserve TWO50 (no stale order reuse)
    const c2 = (await t.api().post('/api/client/gst-filings/' + g1.id + '/checkout').set(bearer(cl.tok)).send({ code: 'TWO50' }).expect(201)).body.data
    assert.notEqual(c2.payment.id, c1.payment.id)
    assert.equal(c2.payment.discount, 50)
    assert.equal((await Offer.findOne({ code: 'ONEUSE' }).lean()).usedCount, 0)

    // Cancel c2 -> releases TWO50
    await t.api().post('/api/payments/' + c2.payment.id + '/cancel').set(bearer(cl.tok)).expect(200)
    assert.equal((await Offer.findOne({ code: 'TWO50' }).lean()).usedCount, 0)

    // Concurrent checkouts on different users competing for usageLimit: 1 on ONEUSE -> strictly one succeeds
    const cl2 = await makeClient('9876540031')
    const g2 = (await t.api().post('/api/client/gst-filings').set(bearer(cl2.tok)).send({ returnType: 'GSTR-1', gstin: '23BBBBB2222B1Z2', businessName: 'Two Co', period: 'Feb 2027' }).expect(201)).body.data
    await t.api().post('/api/admin/gst-filings/' + g2.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 500 }).expect(200)

    const [rA, rB] = await Promise.all([
      t.api().post('/api/client/gst-filings/' + g1.id + '/checkout').set(bearer(cl.tok)).send({ code: 'ONEUSE' }),
      t.api().post('/api/client/gst-filings/' + g2.id + '/checkout').set(bearer(cl2.tok)).send({ code: 'ONEUSE' }),
    ])
    const statuses = [rA.status, rB.status].sort()
    assert.deepEqual(statuses, [201, 400])
    assert.equal((await Offer.findOne({ code: 'ONEUSE' }).lean()).usedCount, 1)
    const winner = rA.status === 201 ? { cl: cl.tok, co: rA.body.data, g: g1.id } : { cl: cl2.tok, co: rB.body.data, g: g2.id }

    // Pay winner and then refund via admin -> releases ONEUSE redemption & usage count
    await paySandbox(winner.cl, winner.co.payment.id)
    assert.equal((await OfferRedemption.findOne({ payment: (await Payment.findOne({ number: winner.co.payment.id }).lean())._id }).lean()).status, 'used')

    await t.api().post('/api/admin/gst-filings/' + winner.g + '/refund').set(bearer(admin)).send({ reason: 'Client requested refund' }).expect(200)
    assert.equal((await Offer.findOne({ code: 'ONEUSE' }).lean()).usedCount, 0)
    assert.deepEqual((await checkMoney()).problems, [])
  })

  test('5. Regressions: abandoned single-use coupon preview/retry on Service, Membership & Challan; autoApply open-order reuse on GST', async () => {
    await t.api().patch('/api/admin/settings').set(bearer(admin)).send({ challanFee: 99, challanPlatformFee: 50 }).expect(200)
    const cl = await makeClient('9876540040')
    const adv = await makeVerifiedAdvocate('9876540041')
    const plan = (await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Pro', price: 1000, durationValue: 1, durationUnit: 'months', listedInExplore: true, receiveClientCases: true }).expect(201)).body.data
    await t.api().post('/api/admin/advocates/' + adv.id + '/membership').set(bearer(admin)).send({ planId: plan.id, reason: 'Enable cases' }).expect(200)

    // Service request + quote
    const reqDoc = (await t.api().post('/api/client/requests').set(bearer(cl.tok)).send({ category: 'civil', issue: 'Need civil suit advice for property boundary issue in Indore court.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + reqDoc.id + '/assign').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)
    await t.api().post('/api/advocate/cases/' + reqDoc.id + '/accept').set(bearer(adv.tok)).expect(200)
    await t.api().post('/api/advocate/cases/' + reqDoc.id + '/quote').set(bearer(adv.tok)).send({ fee: 2000, scope: 'Suit drafting and first appearance.' }).expect(200)

    await t.api().post('/api/admin/offers').set(bearer(admin)).send({ title: 'Single Service', code: 'SERV1', kind: 'discount', valueType: 'flat', value: 200, scopes: ['service'], usageLimit: 1, perUserLimit: 1, startAt: past(1), endAt: future(5) }).expect(201)
    await t.api().post('/api/admin/offers').set(bearer(admin)).send({ title: 'Single Member', code: 'MEM1', kind: 'discount', valueType: 'flat', value: 200, scopes: ['membership'], usageLimit: 1, perUserLimit: 1, startAt: past(1), endAt: future(5) }).expect(201)
    await t.api().post('/api/admin/offers').set(bearer(admin)).send({ title: 'Single Challan', code: 'CHL1', kind: 'discount', valueType: 'flat', value: 50, scopes: ['challan'], usageLimit: 1, perUserLimit: 1, startAt: past(1), endAt: future(5) }).expect(201)

    // Start checkout on Service (without cancelling), then preview & retry with same SERV1
    const s1 = (await t.api().post('/api/client/requests/' + reqDoc.id + '/checkout').set(bearer(cl.tok)).send({ useWallet: false, code: 'SERV1' }).expect(201)).body.data
    const sPrev = (await t.api().get('/api/client/requests/' + reqDoc.id + '/checkout?useWallet=0&code=SERV1').set(bearer(cl.tok)).expect(200)).body.data
    assert.equal(sPrev.discount, 200)
    const s2 = (await t.api().post('/api/client/requests/' + reqDoc.id + '/checkout').set(bearer(cl.tok)).send({ useWallet: false, code: 'SERV1' }).expect(201)).body.data
    assert.notEqual(s2.payment.id, s1.payment.id)
    assert.equal((await Offer.findOne({ code: 'SERV1' }).lean()).usedCount, 1)

    // Membership abandoned checkout -> preview & retry with MEM1
    const m1 = (await t.api().post('/api/advocate/membership/checkout').set(bearer(adv.tok)).send({ planId: plan.id, code: 'MEM1' }).expect(201)).body.data
    const mPrev = (await t.api().get('/api/advocate/membership/checkout?planId=' + plan.id + '&code=MEM1').set(bearer(adv.tok)).expect(200)).body.data
    assert.equal(mPrev.bill.discount, 200)
    const m2 = (await t.api().post('/api/advocate/membership/checkout').set(bearer(adv.tok)).send({ planId: plan.id, code: 'MEM1' }).expect(201)).body.data
    assert.notEqual(m2.payment.id, m1.payment.id)
    assert.equal((await Offer.findOne({ code: 'MEM1' }).lean()).usedCount, 1)

    // e-Challan abandoned checkout -> preview & retry with CHL1
    const veh = (await t.api().post('/api/client/vehicles').set(bearer(cl.tok)).send({ plate: 'MP09XY1122', type: 'car' }).expect(201)).body.data
    const chId = (await t.api().get('/api/client/vehicles/' + veh.id + '/challans').set(bearer(cl.tok)).expect(200)).body.data.challans[0].id
    const e1 = (await t.api().post('/api/client/challans/checkout').set(bearer(cl.tok)).send({ vehicleId: veh.id, challans: [chId], code: 'CHL1' }).expect(201)).body.data
    const ePrev = (await t.api().get('/api/client/challans/checkout?vehicleId=' + veh.id + '&challans=' + chId + '&code=CHL1').set(bearer(cl.tok)).expect(200)).body.data
    assert.equal(ePrev.bill.discount, 50)
    const e2 = (await t.api().post('/api/client/challans/checkout').set(bearer(cl.tok)).send({ vehicleId: veh.id, challans: [chId], code: 'CHL1' }).expect(201)).body.data
    assert.notEqual(e2.payment.id, e1.payment.id)
    assert.equal((await Offer.findOne({ code: 'CHL1' }).lean()).usedCount, 1)

    // Bug 2 regression: autoApply offer on GST reuses the valid open order without creating duplicates
    const autoOffer = (
      await t
        .api()
        .post('/api/admin/offers')
        .set(bearer(admin))
        .send({ title: 'Auto GST 50', autoApply: true, kind: 'discount', valueType: 'flat', value: 50, scopes: ['gst'], startAt: past(1), endAt: future(5) })
        .expect(201)
    ).body.data
    const gst = (await t.api().post('/api/client/gst-filings').set(bearer(cl.tok)).send({ returnType: 'GSTR-1', gstin: '23CCCCC3333C1Z3', businessName: 'Auto Co', period: 'Mar 2027' }).expect(201)).body.data
    await t.api().post('/api/admin/gst-filings/' + gst.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 500 }).expect(200)

    const a1 = (await t.api().post('/api/client/gst-filings/' + gst.id + '/checkout').set(bearer(cl.tok)).send({}).expect(201)).body.data
    assert.equal(a1.payment.discount, 50)
    const a2 = (await t.api().post('/api/client/gst-filings/' + gst.id + '/checkout').set(bearer(cl.tok)).send({}).expect(200)).body.data
    assert.equal(a2.payment.id, a1.payment.id)

    // If admin turns off auto-offer, retrying checkout creates a fresh non-discounted order
    await t.api().put('/api/admin/offers/' + autoOffer.id).set(bearer(admin)).send({ title: 'Auto GST 50', autoApply: true, kind: 'discount', valueType: 'flat', value: 50, scopes: ['gst'], startAt: past(1), endAt: future(5), active: false }).expect(200)
    const a3 = (await t.api().post('/api/client/gst-filings/' + gst.id + '/checkout').set(bearer(cl.tok)).send({}).expect(201)).body.data
    assert.notEqual(a3.payment.id, a1.payment.id)
    assert.equal(a3.payment.discount, 0)
  })
})
