import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { sandbox } from '../src/providers/payments/sandbox.js'
import { PNG, bearer, clearDb, createAdmin, loginAdmin, loginUser, startTestServer } from './helpers.js'

let t
let admin
before(async () => (t = await startTestServer({ PAYMENT_PROVIDER: 'sandbox' })))
after(async () => t?.stop())
beforeEach(async () => {
  await clearDb()
  await Category.insertMany(SOW_CATEGORIES.map((c, i) => ({ ...c, order: i })))
  await createAdmin()
  admin = (await loginAdmin(t)).token
})

const { Category } = await import('../src/modules/categories/category.model.js')
const { SOW_CATEGORIES } = await import('../src/modules/categories/sowCategories.js')
const { Settings } = await import('../src/modules/settings/settings.model.js')
const { Otp } = await import('../src/modules/auth/otp.model.js')
const { checkMoney } = await import('../src/modules/payments/moneyCheck.js')
const { ChallanOrder } = await import('../src/modules/challans/challan.models.js')
const DOCS = ['districtBar', 'stateBar', 'enrolment', 'cop', 'aadhaarFront', 'aadhaarBack']

async function setupAdvocate(phone = '9876511001', name = 'Rohan Malhotra', approve = true) {
  const s = await loginUser(t, phone, 'advocate')
  const tok = s.accessToken
  await t
    .api()
    .patch('/api/advocate/profile')
    .set(bearer(tok))
    .send({ name, email: phone + '@example.com', address: '1 Court Road', state: 'Madhya Pradesh', district: 'Indore', practice: ['criminal'], experienceYears: 10, courts: 'Indore District Court', enrolmentNumber: 'MP/' + phone.slice(-4) + '/2014', copNumber: 'COP/' + phone.slice(-4) + '/2020' })
    .expect(200)
  await t.api().put('/api/advocate/photo').set(bearer(tok)).attach('file', PNG, 'p.png').expect(200)
  for (const k of DOCS) await t.api().put('/api/advocate/documents/' + k).set(bearer(tok)).attach('file', PNG, 'd.png').expect(200)
  await t.api().post('/api/advocate/verification/submit').set(bearer(tok)).expect(200)
  if (approve) await t.api().post('/api/admin/advocates/' + s.user.id + '/review').set(bearer(admin)).send({ decision: 'approve' }).expect(200)
  return { tok, id: s.user.id }
}

async function setupClient(phone = '9876522001', city = 'Indore', name = 'Priya Sharma') {
  const s = await loginUser(t, phone, 'client')
  await t.api().patch('/api/client/profile').set(bearer(s.accessToken)).send({ name, city, state: 'Madhya Pradesh' }).expect(200)
  return { tok: s.accessToken, id: s.user.id }
}

async function payOrder(tok, checkoutData) {
  if (!checkoutData.gateway) return checkoutData.payment
  const g = (await t.api().post('/api/payments/' + checkoutData.payment.id + '/sandbox-pay').set(bearer(tok)).expect(200)).body.data
  const r = await t.api().post('/api/payments/' + checkoutData.payment.id + '/verify').set(bearer(tok)).send(g).expect(200)
  return r.body.data
}

async function quotedCase(fee = 3000) {
  const adv = await setupAdvocate('9876511010', 'Adv Tester', true)
  const planId = (await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Yearly', durationMonths: 12, price: 1000 }).expect(201)).body.data.id
  await t.api().post('/api/admin/advocates/' + adv.id + '/membership').set(bearer(admin)).send({ planId, reason: 'Grant' }).expect(200)
  const c = await setupClient('9876522010')
  const r = (await t.api().post('/api/client/requests').set(bearer(c.tok)).send({ category: 'criminal', issue: 'Need urgent help with bail application today.', district: 'Indore', language: 'English' }).expect(201)).body.data
  await t.api().post('/api/admin/requests/' + r.id + '/assign').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)
  await t.api().post('/api/advocate/cases/' + r.id + '/accept').set(bearer(adv.tok)).expect(200)
  await t.api().post('/api/advocate/cases/' + r.id + '/quote').set(bearer(adv.tok)).send({ fee, scope: 'Bail hearing and filing.' }).expect(200)
  return { adv, c, id: r.id }
}

describe('Regression fixes', () => {
  test('withdrawals accept every amount with paise (19.99, 4126.15) and refuse three decimals', async () => {
    const adv = await setupAdvocate('9876511011')
    await t.api().post('/api/admin/wallets/' + adv.id + '/adjust').set(bearer(admin)).send({ amount: 4146.14, reason: 'Test credit' }).expect(200)
    await t.api().put('/api/advocate/payout-account').set(bearer(adv.tok)).send({ holder: 'Rohan Malhotra', upi: 'rohan@okhdfc' }).expect(200)
    const withdraw = (amount) => t.api().post('/api/advocate/withdrawals').set(bearer(adv.tok)).send({ amount })
    await withdraw(10.005).expect(422)
    await withdraw(19.99).expect(201)
    await withdraw(4126.15).expect(201)
    assert.equal((await t.api().get('/api/advocate/wallet').set(bearer(adv.tok)).expect(200)).body.data.balance, 0)
    assert.deepEqual((await checkMoney()).problems, [])
  })

  test('saving a UPI ID keeps the saved bank account', async () => {
    const adv = await setupAdvocate('9876511012')
    const save = (b) => t.api().put('/api/advocate/payout-account').set(bearer(adv.tok)).send({ holder: 'Rohan Malhotra', ...b })
    await save({}).expect(400)
    await save({ account: '50100234567890' }).expect(422)
    await save({ account: '50100234567890', ifsc: 'HDFC0001234' }).expect(200)
    const both = (await save({ account: '', ifsc: '', upi: 'rohan@okhdfc' }).expect(200)).body.data
    assert.deepEqual(both, { holder: 'Rohan Malhotra', accountLast4: '7890', ifsc: 'HDFC0001234', upi: 'rohan@okhdfc' })
    const bankOnly = (await save({ upi: '' }).expect(200)).body.data
    assert.deepEqual([bankOnly.accountLast4, bankOnly.upi], ['7890', ''])
  })

  test('money captured after a wallet checkout closed is listed and refunded (gateway part only)', async () => {
    const { c, id } = await quotedCase()
    await t.api().post('/api/admin/wallets/' + c.id + '/adjust').set(bearer(admin)).send({ amount: 500, reason: 'Test credit' }).expect(200)
    const balance = async () => (await t.api().get('/api/client/wallet').set(bearer(c.tok)).expect(200)).body.data.balance
    const co = (await t.api().post('/api/client/requests/' + id + '/checkout').set(bearer(c.tok)).send({ useWallet: true }).expect(201)).body.data
    const paid = (await t.api().post('/api/payments/' + co.payment.id + '/sandbox-pay').set(bearer(c.tok)).expect(200)).body.data
    await t.api().post('/api/payments/' + co.payment.id + '/cancel').set(bearer(c.tok)).expect(200)
    assert.equal(await balance(), 500)

    const real = { ...sandbox }
    let n = 0
    const hook = () => t.api().post('/api/payments/webhook/razorpay').set('Content-Type', 'application/json').send('{}').expect(200)
    Object.assign(sandbox, { name: 'razorpay', verifyWebhook: () => true, parseWebhook: () => ({ eventId: 'late-' + ++n, kind: 'paid', orderId: paid.orderId, paymentId: paid.paymentId }) })
    try {
      await hook()
      const list = (await t.api().get('/api/admin/payments?attention=1').set(bearer(admin)).expect(200)).body.data
      assert.deepEqual(list.map((p) => [p.id, p.status]), [[co.payment.id, 'failed']])
      await t.api().post('/api/admin/payments/' + co.payment.id + '/refund').set(bearer(admin)).send({ reason: 'Paid after cancelling' }).expect(200)
      await hook() // a second gateway event must not reopen the refunded payment
    } finally {
      Object.assign(sandbox, real)
    }
    const p = (await t.api().get('/api/admin/payments').set(bearer(admin)).expect(200)).body.data.find((x) => x.id === co.payment.id)
    assert.deepEqual([p.status, p.refund.status], ['refunded', 'processed'])
    assert.equal(await balance(), 500)
    assert.equal((await t.api().get('/api/admin/payments?attention=1').set(bearer(admin)).expect(200)).body.data.length, 0)
    await t.api().post('/api/admin/payments/' + co.payment.id + '/refund').set(bearer(admin)).send({ reason: 'Trying it twice' }).expect(409)
    assert.deepEqual((await checkMoney()).problems, [])
  })

  test('admin edits districts, states, decline reasons and withdrawal amounts; the apps get them from meta', async () => {
    const meta = async () => (await t.api().get('/api/meta').expect(200)).body.data
    const before = await meta()
    assert.ok(before.districts.includes('Indore') && before.states.includes('Delhi') && before.declineReasons.length === 4)
    assert.deepEqual(before.withdrawalAmounts, [1000, 5000, 10000])
    await t.api().patch('/api/admin/settings').set(bearer(admin)).send({ districts: ['Indore', 'Rewa', 'Rewa'], withdrawalAmounts: [2000, 500] }).expect(200)
    const after = await meta()
    assert.deepEqual([after.districts, after.withdrawalAmounts, after.states], [['Indore', 'Rewa'], [500, 2000], before.states])
    await t.api().patch('/api/admin/settings').set(bearer(admin)).send({ districts: [] }).expect(422)
  })

  test('dashboard and people filters exclude deleted/blocked properly and support district/status filters', async () => {
    const a1 = await setupAdvocate('9876511001', 'Active Advocate', true)
    const a2 = await setupAdvocate('9876511002', 'Blocked Advocate', true)
    const a3 = await setupAdvocate('9876511003', 'Deleted Advocate', false)

    await t.api().patch('/api/admin/advocates/' + a2.id + '/status').set(bearer(admin)).send({ status: 'blocked', reason: 'Compliance hold' }).expect(200)
    await t.api().delete('/api/auth/account').set(bearer(a3.tok)).expect(200)

    const dash = (await t.api().get('/api/admin/dashboard').set(bearer(admin)).expect(200)).body.data
    assert.equal(dash.verification.pending, 0)
    // Blocked advocates are counted separately, so the total matches the list below.
    assert.equal(dash.verification.approved, 1)
    assert.equal(dash.advocates.blocked, 1)

    const approvedList = (await t.api().get('/api/admin/advocates?status=approved').set(bearer(admin)).expect(200)).body.data
    assert.equal(approvedList.length, 1)
    assert.equal(approvedList[0].id, a1.id)

    const activeList = (await t.api().get('/api/admin/advocates?status=active').set(bearer(admin)).expect(200)).body.data
    assert.ok(activeList.every((a) => a.status === 'active'))

    await setupClient('9876522001', 'Indore', 'Client Indore')
    await setupClient('9876522002', 'Bhopal', 'Client Bhopal')
    const bhopal = (await t.api().get('/api/admin/clients?district=Bhopal').set(bearer(admin)).expect(200)).body.data
    assert.equal(bhopal.length, 1)
    assert.equal(bhopal[0].name, 'Client Bhopal')
  })

  test('advocate delete wipes profile & revokes membership; waEnabled preference persists', async () => {
    const planId = (await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Yearly', durationMonths: 12, price: 1000 }).expect(201)).body.data.id
    const adv = await setupAdvocate('9876511004', 'Rohan', true)
    await t.api().post('/api/admin/advocates/' + adv.id + '/membership').set(bearer(admin)).send({ planId, reason: 'Grant' }).expect(200)

    await t.api().delete('/api/auth/account').set(bearer(adv.tok)).expect(200)
    await Otp.deleteMany({})
    const reLogin = await loginUser(t, '9876511004', 'advocate')
    const profile = (await t.api().get('/api/advocate/profile').set(bearer(reLogin.accessToken)).expect(200)).body.data
    assert.equal(profile.verification.status, 'draft')
    assert.equal(profile.membership, null)

    const c = await setupClient('9876522003')
    await t.api().patch('/api/auth/preferences').set(bearer(c.tok)).send({ waEnabled: false }).expect(200)
    const me = (await t.api().get('/api/auth/me').set(bearer(c.tok)).expect(200)).body.data
    assert.equal(me.waEnabled, false)
  })

  test('settings validates referral switch with rewardType change and exposes minWithdrawal in meta', async () => {
    await t.api().patch('/api/admin/settings').set(bearer(admin)).send({ minWithdrawal: 500, referral: { enabled: true, rewardType: 'flat', rewardValue: 100 } }).expect(200)
    await t.api().patch('/api/admin/settings').set(bearer(admin)).send({ referral: { rewardType: 'percent' } }).expect(400)
    const meta = (await t.api().get('/api/meta').expect(200)).body.data
    assert.equal(meta.minWithdrawal, 500)
  })

  test('GST filing blocks setting unpaid fee with filed status, locks paid GST rate, and marks refund', async () => {
    const c = await setupClient('9876522004')
    const g = (await t.api().post('/api/client/gst-filings').set(bearer(c.tok)).send({ returnType: 'GSTR-1', gstin: '23ABCDE1234F1Z5', period: 'Oct 2026' }).expect(201)).body.data

    await t.api().post('/api/admin/gst-filings/' + g.id + '/update').set(bearer(admin)).send({ status: 'filed', fee: 500, filedRef: 'ARN123456' }).expect(409)
    await t.api().post('/api/admin/gst-filings/' + g.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 500 }).expect(200)

    const co = (await t.api().post('/api/client/gst-filings/' + g.id + '/checkout').set(bearer(c.tok)).expect(201)).body.data
    await payOrder(c.tok, co)

    await Settings.updateOne({ _id: 'global' }, { $set: { gstBp: 500 } })
    const paidView = (await t.api().get('/api/client/gst-filings/' + g.id).set(bearer(c.tok)).expect(200)).body.data
    assert.equal(paidView.paid, true)
    assert.equal(paidView.fee.gstPercent, 18)

    await t.api().post('/api/admin/gst-filings/' + g.id + '/refund').set(bearer(admin)).send({ reason: 'Client cancelled before filing' }).expect(200)
    const refundedView = (await t.api().get('/api/client/gst-filings/' + g.id).set(bearer(c.tok)).expect(200)).body.data
    assert.equal(refundedView.paid, false)
    assert.equal(refundedView.refunded, true)
    assert.deepEqual((await checkMoney()).problems, [])
  })

  test('100% membership coupon activates directly; advocate cases meta rating & firstServiceOnly offer filtering', async () => {
    const planId = (await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Starter', durationMonths: 3, price: 1000 }).expect(201)).body.data.id
    await t.api().post('/api/admin/offers').set(bearer(admin)).send({
      title: 'Free Starter',
      code: 'FREESTART',
      kind: 'discount',
      valueType: 'percent',
      value: 100,
      scope: 'membership',
      startAt: new Date(Date.now() - 86400000),
      endAt: new Date(Date.now() + 86400000),
    }).expect(201)

    const adv = await setupAdvocate('9876511005', 'Adv Tester', true)
    const memCo = (await t.api().post('/api/advocate/membership/checkout').set(bearer(adv.tok)).send({ planId, code: 'FREESTART' }).expect(201)).body.data
    assert.equal(memCo.gateway, null)
    assert.equal(memCo.payment.status, 'paid')

    const offerId = (await t.api().post('/api/admin/offers').set(bearer(admin)).send({
      title: 'First Case Off',
      code: 'FIRST20',
      kind: 'discount',
      valueType: 'percent',
      value: 20,
      max: 500,
      scope: 'service',
      firstServiceOnly: true,
      startAt: new Date(Date.now() - 86400000),
      endAt: new Date(Date.now() + 86400000),
    }).expect(201)).body.data.id

    const c = await setupClient('9876522005')
    assert.equal((await t.api().get('/api/client/offers').set(bearer(c.tok)).expect(200)).body.data.length, 1)

    const reqDoc = (await t.api().post('/api/client/requests').set(bearer(c.tok)).send({ category: 'criminal', issue: 'Need urgent help with bail application today.', district: 'Indore', language: 'English' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + reqDoc.id + '/assign').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)
    await t.api().post('/api/advocate/cases/' + reqDoc.id + '/accept').set(bearer(adv.tok)).expect(200)
    await t.api().post('/api/advocate/cases/' + reqDoc.id + '/quote').set(bearer(adv.tok)).send({ fee: 3000, scope: 'Bail hearing and filing.' }).expect(200)
    const svcCo = (await t.api().post('/api/client/requests/' + reqDoc.id + '/checkout').set(bearer(c.tok)).send({ useWallet: false, code: 'FIRST20' }).expect(201)).body.data
    await payOrder(c.tok, svcCo)

    await t.api().post('/api/advocate/cases/' + reqDoc.id + '/done').set(bearer(adv.tok)).expect(200)
    await t.api().post('/api/client/requests/' + reqDoc.id + '/confirm').set(bearer(c.tok)).send({ rating: 5 }).expect(200)

    const offersAfter = (await t.api().get('/api/client/offers').set(bearer(c.tok)).expect(200)).body.data
    assert.equal(offersAfter.length, 0)

    await t.api().put('/api/admin/offers/' + offerId).set(bearer(admin)).send({
      title: 'First Case Off',
      code: 'FIRST20',
      kind: 'discount',
      valueType: 'percent',
      value: 20,
      max: 100,
      scope: 'service',
      firstServiceOnly: true,
      startAt: new Date(Date.now() - 86400000),
      endAt: new Date(Date.now() + 86400000),
    }).expect(409)

    const casesRes = (await t.api().get('/api/advocate/cases?tab=all').set(bearer(adv.tok)).expect(200)).body
    assert.equal(casesRes.meta.rating, 5)
    assert.equal(casesRes.meta.ratedCount, 1)
    assert.equal(casesRes.meta.counts.completed, 1)
    assert.deepEqual((await checkMoney()).problems, [])
  })

  test('audit fixes: webhook retry after unconfirmed confirm, membership cashback rejected, GST update cancels open checkout, admin payments status=all & challan punctuation search', async () => {
    // 1. Membership cashback rejected
    await t.api().post('/api/admin/offers').set(bearer(admin)).send({
      title: 'Bad Mem Cashback',
      code: 'MEMCB',
      kind: 'cashback',
      valueType: 'flat',
      value: 100,
      scope: 'membership',
      startAt: new Date(Date.now() - 86400000),
      endAt: new Date(Date.now() + 86400000),
    }).expect(422)

    // 2. GST fee update cancels open checkout
    const c = await setupClient('9876522006')
    const g = (await t.api().post('/api/client/gst-filings').set(bearer(c.tok)).send({ returnType: 'GSTR-1', gstin: '23ABCDE1234F1Z5', period: 'Nov 2026' }).expect(201)).body.data
    await t.api().post('/api/admin/gst-filings/' + g.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 500 }).expect(200)
    const co1 = (await t.api().post('/api/client/gst-filings/' + g.id + '/checkout').set(bearer(c.tok)).expect(201)).body.data
    await t.api().post('/api/admin/gst-filings/' + g.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 750 }).expect(200)
    await t.api().post('/api/payments/' + co1.payment.id + '/verify').set(bearer(c.tok)).send({ orderId: co1.gateway.orderId, paymentId: 'pay_old', signature: 'sig_1234567890' }).expect(409)

    // 3. Webhook confirm=false allows retry with same eventId
    const co2 = (await t.api().post('/api/client/gst-filings/' + g.id + '/checkout').set(bearer(c.tok)).expect(201)).body.data
    const orig = { ...sandbox }
    try {
      Object.assign(sandbox, {
        name: 'razorpay',
        verifyWebhook: () => true,
        parseWebhook: () => ({ eventId: 'evt-retry-1', kind: 'paid', orderId: co2.gateway.orderId, paymentId: 'pay_retry_1' }),
        confirm: async () => ({ ok: false, reason: 'authorized_only' }),
      })
      const r1 = (await t.api().post('/api/payments/webhook/razorpay').set('Content-Type', 'application/json').send('{}').expect(200)).body.data
      assert.equal(r1.confirmed, false)

      Object.assign(sandbox, {
        confirm: async () => ({ ok: true, method: 'upi' }),
      })
      const r2 = (await t.api().post('/api/payments/webhook/razorpay').set('Content-Type', 'application/json').send('{}').expect(200)).body.data
      assert.equal(r2.received, true)

      const gPaid = (await t.api().get('/api/client/gst-filings/' + g.id).set(bearer(c.tok)).expect(200)).body.data
      assert.equal(gPaid.paid, true)
    } finally {
      Object.assign(sandbox, orig)
    }

    // 4. Admin payments status=all & challan punctuation search does not match everything
    const allPays = (await t.api().get('/api/admin/payments?status=all&limit=5').set(bearer(admin)).expect(200)).body
    assert.ok(allPays.data.length >= 1)
    assert.equal(allPays.meta.limit, 5)

    await ChallanOrder.create({
      number: 'EC-90001',
      user: c.id,
      vehicle: { plate: 'MP09AB1234', type: 'car' },
      items: [{ challanNo: 'CH123456', offence: 'Speed', amountPaise: 50000 }],
      amounts: { challanPaise: 50000, feePaise: 10000, gstPaise: 1800, totalPaise: 61800 },
      status: 'processing',
    })

    const punctSearch = (await t.api().get('/api/admin/challans?status=all&q=---').set(bearer(admin)).expect(200)).body.data
    assert.equal(punctSearch.length, 0)
    const normalSearch = (await t.api().get('/api/admin/challans?status=all&q=MP09').set(bearer(admin)).expect(200)).body.data
    assert.equal(normalSearch.length, 1)

    // 5. Staff admins cannot resolve disputes or update public legal content / FAQs
    await createAdmin({ email: 'staff2@test.local', role: 'staff' })
    const staffTok = (await loginAdmin(t, 'staff2@test.local')).token
    await t.api().put('/api/admin/content/faqs').set(bearer(staffTok)).send({ faqs: [{ q: 'Valid question?', a: 'Valid answer here.', audience: 'all' }] }).expect(403)
    await t.api().put('/api/admin/content/terms').set(bearer(staffTok)).send({ title: 'Terms', body: ['Line 1'] }).expect(403)
    await t.api().post('/api/admin/requests/VB-9999/resolve').set(bearer(staffTok)).send({ outcome: 'refund', note: 'Trying without super_admin role' }).expect(403)
    assert.deepEqual((await checkMoney()).problems, [])
  })
})
