import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PNG, bearer, clearDb, createAdmin, loginAdmin, loginUser, startTestServer } from './helpers.js'

let t
let admin
before(async () => (t = await startTestServer({ PAYMENT_PROVIDER: 'sandbox' })))
after(async () => t.stop())
beforeEach(async () => {
  await clearDb()
  await Category.insertMany(SOW_CATEGORIES.map((c, i) => ({ ...c, order: i })))
  await createAdmin()
  admin = (await loginAdmin(t)).token
})

const { Category } = await import('../src/modules/categories/category.model.js')
const { SOW_CATEGORIES } = await import('../src/modules/categories/sowCategories.js')
const { Membership, addMonths, membershipDuration } = await import('../src/modules/membership/membership.model.js')
const { MembershipPlan } = await import('../src/modules/membership/plan.model.js')
const { Payment, PendingWebhookEvent, WebhookEvent } = await import('../src/modules/payments/payment.models.js')
const { Otp } = await import('../src/modules/auth/otp.model.js')
const { sandbox } = await import('../src/providers/payments/sandbox.js')

const DOCS = ['districtBar', 'stateBar', 'enrolment', 'cop', 'aadhaarFront', 'aadhaarBack']
const up = (tok, url) => t.api().put(url).set(bearer(tok)).attach('file', PNG, 'doc.png')

async function verifiedAdvocate(phone, name = 'Rohan Malhotra') {
  const s = await loginUser(t, phone, 'advocate')
  await t
    .api()
    .patch('/api/advocate/profile')
    .set(bearer(s.accessToken))
    .send({
      name,
      email: phone + '@example.com',
      address: '12 MG Road, Indore',
      state: 'Madhya Pradesh',
      district: 'Indore',
      practice: ['criminal'],
      experienceYears: 5,
      courts: [{ level: 'district', state: 'Madhya Pradesh', district: 'Indore' }],
      enrolmentNumber: 'MP/100/' + phone.slice(-4),
      copNumber: 'COP/' + phone.slice(-4),
    })
    .expect(200)
  await up(s.accessToken, '/api/advocate/photo').expect(200)
  for (const k of DOCS) await up(s.accessToken, '/api/advocate/documents/' + k).expect(200)
  await t.api().post('/api/advocate/verification/submit').set(bearer(s.accessToken)).expect(200)
  await t.api().post('/api/admin/advocates/' + s.user.id + '/review').set(bearer(admin)).send({ decision: 'approve' }).expect(200)
  return { id: s.user.id, tok: s.accessToken }
}

async function verifiedClient(phone = '9876599001') {
  const s = await loginUser(t, phone, 'client')
  await t
    .api()
    .patch('/api/client/profile')
    .set(bearer(s.accessToken))
    .send({ name: 'Ananya Verma', email: 'ananya@example.com', city: 'Indore', state: 'Madhya Pradesh' })
    .expect(200)
  return { id: s.user.id, tok: s.accessToken }
}

async function payMembership(tok, planId) {
  const co = (await t.api().post('/api/advocate/membership/checkout').set(bearer(tok)).send({ planId }).expect(201)).body.data
  const g = (await t.api().post('/api/payments/' + co.payment.id + '/sandbox-pay').set(bearer(tok)).expect(200)).body.data
  await t.api().post('/api/payments/' + co.payment.id + '/verify').set(bearer(tok)).send(g).expect(200)
  return co.payment.id
}

describe('feature-based advocate membership plans', () => {
  test('1-2. admin creates and edits plans with days/months validity and structured features', async () => {
    const basic = (
      await t
        .api()
        .post('/api/admin/plans')
        .set(bearer(admin))
        .send({
          name: 'Trial Basic',
          durationValue: 7,
          durationUnit: 'days',
          price: 199,
          features: { listedInExplore: true, receiveClientCases: false },
          benefits: ['Explore directory profile'],
        })
        .expect(201)
    ).body.data

    assert.equal(basic.durationValue, 7)
    assert.equal(basic.durationUnit, 'days')
    assert.equal(basic.durationLabel, '7 days')
    assert.equal(basic.durationMonths, null)
    assert.deepEqual(basic.features, { listedInExplore: true, receiveClientCases: false })

    // Switch validity to months and flip features
    const updated = (
      await t
        .api()
        .patch('/api/admin/plans/' + basic.id)
        .set(bearer(admin))
        .send({
          durationValue: 3,
          durationUnit: 'months',
          features: { listedInExplore: false, receiveClientCases: true },
        })
        .expect(200)
    ).body.data

    assert.equal(updated.durationMonths, 3)
    assert.equal(updated.durationLabel, '3 months')
    assert.deepEqual(updated.features, { listedInExplore: false, receiveClientCases: true })

    // Switch back to days and confirm durationMonths is cleared
    const backToDays = (
      await t
        .api()
        .patch('/api/admin/plans/' + basic.id)
        .set(bearer(admin))
        .send({ durationValue: 14, durationUnit: 'days' })
        .expect(200)
    ).body.data
    assert.equal(backToDays.durationMonths, null)
    assert.equal(backToDays.durationLabel, '14 days')
  })

  test('3-5. purchasing Basic (Explore only) activates Explore and blocks case APIs & assignment; Gold (Explore + Cases) allows both; Cases-only excludes Explore', async () => {
    const basic = (
      await t
        .api()
        .post('/api/admin/plans')
        .set(bearer(admin))
        .send({
          name: 'Basic Explore',
          durationValue: 7,
          durationUnit: 'days',
          price: 100,
          features: { listedInExplore: true, receiveClientCases: false },
        })
        .expect(201)
    ).body.data

    const casesOnly = (
      await t
        .api()
        .post('/api/admin/plans')
        .set(bearer(admin))
        .send({
          name: 'Cases Only',
          durationValue: 1,
          durationUnit: 'months',
          price: 500,
          features: { listedInExplore: false, receiveClientCases: true },
        })
        .expect(201)
    ).body.data

    const gold = (
      await t
        .api()
        .post('/api/admin/plans')
        .set(bearer(admin))
        .send({
          name: 'Gold',
          durationValue: 1,
          durationUnit: 'months',
          price: 999,
          features: { listedInExplore: true, receiveClientCases: true },
        })
        .expect(201)
    ).body.data

    const advBasic = await verifiedAdvocate('9876501001', 'Basic Advocate')
    const advCases = await verifiedAdvocate('9876501002', 'Cases Advocate')
    const advGold = await verifiedAdvocate('9876501003', 'Gold Advocate')
    const client = await verifiedClient()

    await payMembership(advBasic.tok, basic.id)
    await payMembership(advCases.tok, casesOnly.id)
    await payMembership(advGold.tok, gold.id)

    // Verify snapshot features returned in profile
    const basicMe = (await t.api().get('/api/advocate/profile').set(bearer(advBasic.tok)).expect(200)).body.data
    assert.equal(basicMe.membership.active, true)
    assert.equal(basicMe.membership.durationLabel, '7 days')
    assert.deepEqual(basicMe.membership.features, { listedInExplore: true, receiveClientCases: false })

    // Explore directory: advBasic + advGold appear, advCases does NOT appear
    const explore = (await t.api().get('/api/client/advocates').set(bearer(client.tok)).expect(200)).body.data
    const exploreIds = explore.map((x) => x.id)
    assert.ok(exploreIds.includes(advBasic.id))
    assert.ok(exploreIds.includes(advGold.id))
    assert.equal(exploreIds.includes(advCases.id), false)
    await t.api().get('/api/client/advocates/' + advCases.id + '/photo').set(bearer(client.tok)).expect(404)

    // Direct API check on /api/advocate/cases for Basic advocate -> 403 FEATURE_NOT_INCLUDED
    const denied = await t.api().get('/api/advocate/cases').set(bearer(advBasic.tok)).expect(403)
    assert.equal(denied.body.error.code, 'FEATURE_NOT_INCLUDED')

    // Client submits request: admin eligibility must include advCases + advGold, exclude advBasic
    const reqDoc = (await t.api().post('/api/client/requests').set(bearer(client.tok)).send({ category: 'criminal', issue: 'Need urgent bail help in Indore.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    const eligible = (await t.api().get('/api/admin/requests/' + reqDoc.id + '/eligible').set(bearer(admin)).expect(200)).body.data
    const eligibleIds = eligible.map((x) => x.id)
    assert.equal(eligibleIds.includes(advBasic.id), false)
    assert.ok(eligibleIds.includes(advCases.id))
    assert.ok(eligibleIds.includes(advGold.id))

    // Admin cannot assign to advBasic directly either
    await t.api().post('/api/admin/requests/' + reqDoc.id + '/assign').set(bearer(admin)).send({ advocateId: advBasic.id }).expect(400)

    // Editing Basic later does NOT change advBasic's existing membership snapshot
    await t
      .api()
      .patch('/api/admin/plans/' + basic.id)
      .set(bearer(admin))
      .send({ features: { listedInExplore: false, receiveClientCases: true } })
      .expect(200)
    const afterPlanEdit = (await t.api().get('/api/advocate/profile').set(bearer(advBasic.tok)).expect(200)).body.data
    assert.deepEqual(afterPlanEdit.membership.features, { listedInExplore: true, receiveClientCases: false })
  })

  test('6-9. expiry, early-renewal stacking, admin grant, revoke, and payment refund stop permissions', async () => {
    const dayPlan = (
      await t
        .api()
        .post('/api/admin/plans')
        .set(bearer(admin))
        .send({ name: 'Week Pass', durationValue: 7, durationUnit: 'days', price: 200, features: { listedInExplore: true, receiveClientCases: true } })
        .expect(201)
    ).body.data

    const adv = await verifiedAdvocate('9876502001', 'Stacked Advocate')
    const client = await verifiedClient()
    const payId = await payMembership(adv.tok, dayPlan.id)

    const first = (await t.api().get('/api/advocate/profile').set(bearer(adv.tok)).expect(200)).body.data.membership
    const diffDays = Math.round((new Date(first.endAt).getTime() - new Date(first.startAt).getTime()) / 86400000)
    assert.equal(diffDays, 7)

    // Admin grants another 7 days: stacks on top of first.endAt and preserves memberId
    const stacked = (
      await t
        .api()
        .post('/api/admin/advocates/' + adv.id + '/membership')
        .set(bearer(admin))
        .send({ planId: dayPlan.id, reason: 'Goodwill 7-day extension' })
        .expect(200)
    ).body.data
    assert.equal(stacked.memberId, first.memberId)
    assert.equal(new Date(stacked.endAt).getTime(), new Date(first.endAt).getTime())
    assert.equal(Math.round((new Date(stacked.totalEndAt).getTime() - new Date(first.endAt).getTime()) / 86400000), 7)
    assert.equal(stacked.upcoming.length, 1)

    // Admin revokes membership -> Explore & Cases stop immediately
    const revoked = (
      await t
        .api()
        .post('/api/admin/advocates/' + adv.id + '/membership/revoke')
        .set(bearer(admin))
        .send({ reason: 'Violation of terms during pilot' })
        .expect(200)
    ).body.data
    assert.equal(revoked.active, false)
    assert.equal(revoked.revoked, true)
    assert.deepEqual(revoked.features, { listedInExplore: false, receiveClientCases: false })
    assert.deepEqual((await t.api().get('/api/client/advocates').set(bearer(client.tok)).expect(200)).body.data, [])
    await t.api().get('/api/advocate/cases').set(bearer(adv.tok)).expect(403)

    // Test expiry on a newly granted membership
    await t.api().post('/api/admin/advocates/' + adv.id + '/membership').set(bearer(admin)).send({ planId: dayPlan.id, reason: 'Re-granted for expiry test' }).expect(200)
    await Membership.updateMany({ user: adv.id, revokedAt: null }, { $set: { endAt: new Date(Date.now() - 1000) } })
    const expired = (await t.api().get('/api/advocate/profile').set(bearer(adv.tok)).expect(200)).body.data.membership
    assert.equal(expired.active, false)
    assert.deepEqual(expired.features, { listedInExplore: false, receiveClientCases: false })
    await t.api().get('/api/advocate/cases').set(bearer(adv.tok)).expect(403)

    // Test refund of a paid membership revokes its Membership record
    const adv2 = await verifiedAdvocate('9876502002', 'Refunded Advocate')
    const p2 = await payMembership(adv2.tok, dayPlan.id)
    assert.equal((await t.api().get('/api/client/advocates').set(bearer(client.tok)).expect(200)).body.data.length, 1)
    await t.api().post('/api/admin/payments/' + p2 + '/refund').set(bearer(admin)).send({ reason: 'Duplicate charge requested back' }).expect(200)
    const adv2After = (await t.api().get('/api/advocate/profile').set(bearer(adv2.tok)).expect(200)).body.data.membership
    assert.equal(adv2After.active, false)
    assert.equal(adv2After.revoked, true)
    assert.deepEqual((await t.api().get('/api/client/advocates').set(bearer(client.tok)).expect(200)).body.data, [])
    assert.ok(payId)
  })

  test('10. legacy plans & memberships without durationUnit or features stay active and compatible', async () => {
    const legacyPlan = await MembershipPlan.create({ name: 'Legacy Yearly', durationMonths: 12, pricePaise: 100000, active: true })
    // Remove new fields directly in MongoDB to simulate pre-migration records
    await MembershipPlan.updateOne({ _id: legacyPlan._id }, { $unset: { durationUnit: '', features: '' } })

    const adv = await verifiedAdvocate('9876503001', 'Legacy Advocate')
    await Membership.create({
      user: adv.id,
      plan: legacyPlan._id,
      planName: 'Legacy Yearly',
      memberId: 'VB-AD-00099',
      startAt: new Date(Date.now() - 86400000),
      endAt: new Date(Date.now() + 30 * 86400000),
      source: 'admin_grant',
      reason: 'Legacy record',
    })
    await Membership.updateOne({ user: adv.id }, { $unset: { durationUnit: '', durationValue: '', features: '' } })

    const me = (await t.api().get('/api/advocate/profile').set(bearer(adv.tok)).expect(200)).body.data
    assert.equal(me.membership.active, true)
    assert.deepEqual(me.membership.features, { listedInExplore: true, receiveClientCases: true })

    const client = await verifiedClient()
    const explore = (await t.api().get('/api/client/advocates').set(bearer(client.tok)).expect(200)).body.data
    assert.equal(explore.length, 1)
    assert.equal(explore[0].id, adv.id)

    await t.api().get('/api/advocate/cases').set(bearer(adv.tok)).expect(200)
  })

  test('Phase 1: existing accepted/paid cases remain accessible and completable after expiry and Basic downgrade, while new leads stay blocked', async () => {
    const gold = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', durationMonths: 1, price: 999, features: { listedInExplore: true, receiveClientCases: true } }).expect(201)
    ).body.data
    const basic = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Basic', durationValue: 7, durationUnit: 'days', price: 199, features: { listedInExplore: true, receiveClientCases: false } }).expect(201)
    ).body.data

    const adv = await verifiedAdvocate('9876504001', 'Committed Advocate')
    const client = await verifiedClient('9876599010')
    await payMembership(adv.tok, gold.id)

    // Case 1: accepted, quoted & paid while on Gold
    const req1 = (await t.api().post('/api/client/requests').set(bearer(client.tok)).send({ category: 'criminal', issue: 'Bail petition needed urgently in Indore.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + req1.id + '/assign').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)
    await t.api().post('/api/advocate/cases/' + req1.id + '/accept').set(bearer(adv.tok)).expect(200)
    await t.api().post('/api/advocate/cases/' + req1.id + '/quote').set(bearer(adv.tok)).send({ fee: 5000, scope: 'Bail hearing' }).expect(200)
    const sco = (await t.api().post('/api/client/requests/' + req1.id + '/checkout').set(bearer(client.tok)).send({ useWallet: false }).expect(201)).body.data
    const sg = (await t.api().post('/api/payments/' + sco.payment.id + '/sandbox-pay').set(bearer(client.tok)).expect(200)).body.data
    await t.api().post('/api/payments/' + sco.payment.id + '/verify').set(bearer(client.tok)).send(sg).expect(200)

    // Case 2: assigned while on Gold, NOT yet accepted
    const req2 = (await t.api().post('/api/client/requests').set(bearer(client.tok)).send({ category: 'criminal', issue: 'Second FIR matter in Indore.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + req2.id + '/assign').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)

    // Expire membership!
    await Membership.updateMany({ user: adv.id, revokedAt: null }, { $set: { endAt: new Date(Date.now() - 1000) } })

    const meExp = (await t.api().get('/api/advocate/profile').set(bearer(adv.tok)).expect(200)).body.data
    assert.equal(meExp.hasCommittedCases, true)

    // Existing paid case visible in Active & All, unaccepted assigned req2 hidden and blocked!
    const allAfterExp = (await t.api().get('/api/advocate/cases?tab=all').set(bearer(adv.tok)).expect(200)).body.data
    assert.deepEqual(allAfterExp.map((c) => c.id), [req1.id])
    await t.api().get('/api/advocate/cases?tab=new').set(bearer(adv.tok)).expect(403)
    await t.api().get('/api/advocate/cases/' + req2.id).set(bearer(adv.tok)).expect(403)
    await t.api().post('/api/advocate/cases/' + req2.id + '/accept').set(bearer(adv.tok)).expect(403)

    // Existing paid case detail + mark done still succeed!
    await t.api().get('/api/advocate/cases/' + req1.id).set(bearer(adv.tok)).expect(200)
    await t.api().post('/api/advocate/cases/' + req1.id + '/done').set(bearer(adv.tok)).expect(200)

    // Switch onto Basic (receiveClientCases: false) -> req2 still blocked, done req1 still visible in Active & after client confirms in Completed!
    await payMembership(adv.tok, basic.id)
    const activeBasic = (await t.api().get('/api/advocate/cases?tab=active').set(bearer(adv.tok)).expect(200)).body.data
    assert.equal(activeBasic[0].id, req1.id)
    await t.api().post('/api/client/requests/' + req1.id + '/confirm').set(bearer(client.tok)).send({ rating: 5 }).expect(200)
    const afterBasic = (await t.api().get('/api/advocate/cases?tab=completed').set(bearer(adv.tok)).expect(200)).body.data
    assert.equal(afterBasic[0].id, req1.id)
    await t.api().post('/api/advocate/cases/' + req2.id + '/accept').set(bearer(adv.tok)).expect(403)
  })

  test('Phase 2 & 3: single-use coupon retry after abandoned checkout; concurrent verify + admin grant assign 1 memberId and serialize periods', async () => {
    const plan = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', durationMonths: 1, price: 1000, features: { listedInExplore: true, receiveClientCases: true } }).expect(201)
    ).body.data

    await t
      .api()
      .post('/api/admin/offers')
      .set(bearer(admin))
      .send({
        title: 'Half off',
        code: 'RETRY50',
        scope: 'membership',
        kind: 'discount',
        valueType: 'percent',
        value: 50,
        perUserLimit: 1,
        startAt: new Date(Date.now() - 86400000).toISOString(),
        endAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      })
      .expect(201)

    const adv = await verifiedAdvocate('9876504002', 'Coupon Retry')
    // Start checkout 1 (do not pay or cancel)
    const co1 = (await t.api().post('/api/advocate/membership/checkout').set(bearer(adv.tok)).send({ planId: plan.id, code: 'RETRY50' }).expect(201)).body.data
    assert.equal(co1.payment.discount, 500)

    // Retry immediately with same single-use coupon -> must succeed!
    const co2 = (await t.api().post('/api/advocate/membership/checkout').set(bearer(adv.tok)).send({ planId: plan.id, code: 'RETRY50' }).expect(201)).body.data
    const g2 = (await t.api().post('/api/payments/' + co2.payment.id + '/sandbox-pay').set(bearer(adv.tok)).expect(200)).body.data
    await t.api().post('/api/payments/' + co2.payment.id + '/verify').set(bearer(adv.tok)).send(g2).expect(200)

    // Now that co2 is PAID, coupon cannot be reused
    await t.api().post('/api/advocate/membership/checkout').set(bearer(adv.tok)).send({ planId: plan.id, code: 'RETRY50' }).expect(400)

    // Concurrent activation: sandbox checkout verify + admin grant simultaneously on fresh advocate
    const advConc = await verifiedAdvocate('9876504003', 'Concurrent Advocate')
    const coConc = (await t.api().post('/api/advocate/membership/checkout').set(bearer(advConc.tok)).send({ planId: plan.id }).expect(201)).body.data
    const gConc = (await t.api().post('/api/payments/' + coConc.payment.id + '/sandbox-pay').set(bearer(advConc.tok)).expect(200)).body.data

    const [rVerify, rGrant] = await Promise.all([
      t.api().post('/api/payments/' + coConc.payment.id + '/verify').set(bearer(advConc.tok)).send(gConc),
      t.api().post('/api/admin/advocates/' + advConc.id + '/membership').set(bearer(admin)).send({ planId: plan.id, reason: 'Concurrent admin grant' }),
    ])
    assert.equal(rVerify.status, 200)
    assert.equal(rGrant.status, 200)

    const docs = await Membership.find({ user: advConc.id, revokedAt: null }).sort({ startAt: 1 }).lean()
    assert.equal(docs.length, 2)
    assert.equal(docs[0].memberId, docs[1].memberId)
    assert.equal(docs[1].startAt.getTime(), docs[0].endAt.getTime())
  })

  test('Phase 4 & 6: summary separates active vs upcoming plans; refunding first, middle, or latest period recalculates cleanly', async () => {
    const basic = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Basic', durationValue: 7, durationUnit: 'days', price: 100, features: { listedInExplore: true, receiveClientCases: false } }).expect(201)
    ).body.data
    const gold = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', durationValue: 1, durationUnit: 'months', price: 500, features: { listedInExplore: true, receiveClientCases: true } }).expect(201)
    ).body.data
    const plus = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Plus', durationValue: 10, durationUnit: 'days', price: 250, features: { listedInExplore: true, receiveClientCases: true } }).expect(201)
    ).body.data

    // Advocate A: stack Basic (P1) -> Gold (P2) -> Plus (P3), then refund middle (P2)
    const advA = await verifiedAdvocate('9876504011', 'Middle Refund')
    const advOther = await verifiedAdvocate('9876504099', 'Unrelated Advocate')
    await payMembership(advOther.tok, gold.id)

    await payMembership(advA.tok, basic.id)
    const p2 = await payMembership(advA.tok, gold.id)
    await payMembership(advA.tok, plus.id)

    // Check summary shows active Basic end date (7 days) separately from upcoming Gold + Plus!
    const sum = (await t.api().get('/api/advocate/profile').set(bearer(advA.tok)).expect(200)).body.data.membership
    assert.equal(sum.planName, 'Basic')
    assert.equal(sum.durationLabel, '7 days')
    assert.equal(Math.round((new Date(sum.endAt) - new Date(sum.startAt)) / 86400000), 7)
    assert.equal(sum.upcoming.length, 2)
    assert.equal(sum.upcoming[0].planName, 'Gold')
    assert.equal(sum.upcoming[1].planName, 'Plus')
    assert.deepEqual(sum.features, { listedInExplore: true, receiveClientCases: false })
    assert.deepEqual(sum.upcoming[0].features, { listedInExplore: true, receiveClientCases: true })

    // Refund MIDDLE (Gold p2): Basic untouched, Plus shifts to start at Basic.endAt for 10 days!
    await t.api().post('/api/admin/payments/' + p2 + '/refund').set(bearer(admin)).send({ reason: 'Refunding middle stacked period' }).expect(200)
    const afterMid = await Membership.find({ user: advA.id, revokedAt: null }).sort({ startAt: 1 }).lean()
    assert.equal(afterMid.length, 2)
    assert.equal(afterMid[0].planName, 'Basic')
    assert.equal(afterMid[1].planName, 'Plus')
    assert.equal(afterMid[1].startAt.getTime(), afterMid[0].endAt.getTime())
    assert.equal(Math.round((afterMid[1].endAt.getTime() - afterMid[1].startAt.getTime()) / 86400000), 10)

    // Unrelated advocate untouched
    const otherAfter = (await t.api().get('/api/advocate/profile').set(bearer(advOther.tok)).expect(200)).body.data.membership
    assert.equal(otherAfter.active, true)

    // Advocate B: stack P1 -> P2 -> P3, refund FIRST (P1) -> P2 starts at now, P3 chains onto P2!
    const advB = await verifiedAdvocate('9876504012', 'First Refund')
    const b1 = await payMembership(advB.tok, basic.id)
    await payMembership(advB.tok, plus.id)
    const b3 = await payMembership(advB.tok, gold.id)

    await t.api().post('/api/admin/payments/' + b1 + '/refund').set(bearer(admin)).send({ reason: 'Refunding first period' }).expect(200)
    const afterFirst = await Membership.find({ user: advB.id, revokedAt: null }).sort({ startAt: 1 }).lean()
    assert.equal(afterFirst.length, 2)
    assert.equal(afterFirst[0].planName, 'Plus')
    assert.equal(afterFirst[1].planName, 'Gold')
    assert.ok(afterFirst[0].startAt <= new Date() && afterFirst[0].endAt > new Date())
    assert.equal(Math.round((afterFirst[0].endAt.getTime() - afterFirst[0].startAt.getTime()) / 86400000), 10)
    assert.equal(afterFirst[1].startAt.getTime(), afterFirst[0].endAt.getTime())

    // Refund LATEST (b3): Plus stays intact!
    await t.api().post('/api/admin/payments/' + b3 + '/refund').set(bearer(admin)).send({ reason: 'Refunding latest period' }).expect(200)
    const afterLast = await Membership.find({ user: advB.id, revokedAt: null }).lean()
    assert.equal(afterLast.length, 1)
    assert.equal(afterLast[0].planName, 'Plus')
  })

  test('Phase 7 & 8: zero-feature published plan rejected; addMonths EOM clamping & odd legacy duration label', async () => {
    await t
      .api()
      .post('/api/admin/plans')
      .set(bearer(admin))
      .send({ name: 'Empty Plan', durationMonths: 1, price: 500, active: true, features: { listedInExplore: false, receiveClientCases: false } })
      .expect(400)

    // Draft (price: null) or hidden (active: false) allowed
    const hidden = (
      await t
        .api()
        .post('/api/admin/plans')
        .set(bearer(admin))
        .send({ name: 'Hidden Draft', durationMonths: 1, price: 500, active: false, features: { listedInExplore: false, receiveClientCases: false } })
        .expect(201)
    ).body.data
    await t.api().patch('/api/admin/plans/' + hidden.id).set(bearer(admin)).send({ active: true }).expect(400)

    // End-of-month clamping
    const jan31 = new Date('2026-01-31T10:00:00.000Z')
    const feb = addMonths(jan31, 1)
    assert.equal(feb.toISOString().slice(0, 10), '2026-02-28')

    const leapJan31 = new Date('2024-01-31T10:00:00.000Z')
    assert.equal(addMonths(leapJan31, 1).toISOString().slice(0, 10), '2024-02-29')

    // Odd 45-day legacy duration stays 45 days instead of rounding to 2 months
    const oddStart = new Date('2026-03-01T00:00:00.000Z')
    const oddEnd = new Date(oddStart.getTime() + 45 * 86400000)
    assert.equal(membershipDuration({ startAt: oddStart, endAt: oddEnd }).label, '45 days')
  })

  test('Fix 1 (accepted case quoting after expiry): advocate can still send/update quote on already accepted case after expiry', async () => {
    const gold = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', durationMonths: 1, price: 999, features: { listedInExplore: true, receiveClientCases: true } }).expect(201)
    ).body.data
    const adv = await verifiedAdvocate('9876505001', 'Quote After Expiry')
    const client = await verifiedClient('9876599020')
    await payMembership(adv.tok, gold.id)

    const req1 = (await t.api().post('/api/client/requests').set(bearer(client.tok)).send({ category: 'criminal', issue: 'Property dispute petition in Indore.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + req1.id + '/assign').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)
    await t.api().post('/api/advocate/cases/' + req1.id + '/accept').set(bearer(adv.tok)).expect(200)

    // Unaccepted second request assigned before expiry
    const req2 = (await t.api().post('/api/client/requests').set(bearer(client.tok)).send({ category: 'criminal', issue: 'Another complaint before expiry.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + req2.id + '/assign').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)

    // Expire membership before sending initial quote
    await Membership.updateMany({ user: adv.id, revokedAt: null }, { $set: { endAt: new Date(Date.now() - 1000) } })

    // Previously accepted case remains quotable after expiry; unaccepted case remains blocked
    const quoted = (await t.api().post('/api/advocate/cases/' + req1.id + '/quote').set(bearer(adv.tok)).send({ fee: 6000, scope: 'Drafting and filing petition' }).expect(200)).body.data
    assert.equal(quoted.quote.fee, 6000)
    await t.api().post('/api/advocate/cases/' + req2.id + '/accept').set(bearer(adv.tok)).expect(403)
  })

  test('Fix 2 (account deletion + revoke isolation + memberId recovery): fresh draft profile hides old revocation while preserving audit & VB-AD ID', async () => {
    const plan = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', durationMonths: 1, price: 999, features: { listedInExplore: true, receiveClientCases: true } }).expect(201)
    ).body.data

    // Case A: normal deletion -> re-registration -> new purchase recovers original VB-AD ID
    const phoneA = '9876506001'
    const advA = await verifiedAdvocate(phoneA, 'Normal Delete')
    await payMembership(advA.tok, plan.id)
    const firstMemberId = (await t.api().get('/api/advocate/profile').set(bearer(advA.tok)).expect(200)).body.data.membership.memberId
    assert.match(firstMemberId, /^VB-AD-\d{5}$/)

    await t.api().delete('/api/auth/account').set(bearer(advA.tok)).expect(200)
    await Otp.deleteMany({})
    const reA = await verifiedAdvocate(phoneA, 'Normal Delete Returned')
    assert.equal((await t.api().get('/api/advocate/profile').set(bearer(reA.tok)).expect(200)).body.data.membership, null)
    await payMembership(reA.tok, plan.id)
    const recoveredA = (await t.api().get('/api/advocate/profile').set(bearer(reA.tok)).expect(200)).body.data.membership
    assert.equal(recoveredA.memberId, firstMemberId)
    assert.equal(await Membership.countDocuments({ user: advA.id }), 2)

    // Case B: admin revokes membership -> advocate deletes account -> re-registers same phone
    const phoneB = '9876506002'
    const advB = await verifiedAdvocate(phoneB, 'Revoked Then Deleted')
    await payMembership(advB.tok, plan.id)
    const origMemberIdB = (await t.api().get('/api/advocate/profile').set(bearer(advB.tok)).expect(200)).body.data.membership.memberId

    const revRes = (await t.api().post('/api/admin/advocates/' + advB.id + '/membership/revoke').set(bearer(admin)).send({ reason: 'Audit revocation before delete' }).expect(200)).body.data
    assert.equal(revRes.revoked, true)
    assert.equal((await t.api().get('/api/advocate/profile').set(bearer(advB.tok)).expect(200)).body.data.membership.revoked, true)

    await t.api().delete('/api/auth/account').set(bearer(advB.tok)).expect(200)
    // Historical revoked record with revokeReason & revokedBy stays intact for audit
    const auditHistory = await Membership.find({ user: advB.id }).lean()
    assert.equal(auditHistory.length, 1)
    assert.equal(auditHistory[0].revokeReason, 'Audit revocation before delete')

    await Otp.deleteMany({})
    const reLoginB = await loginUser(t, phoneB, 'advocate')
    const freshDraft = (await t.api().get('/api/advocate/profile').set(bearer(reLoginB.accessToken)).expect(200)).body.data
    assert.equal(freshDraft.verification.status, 'draft')
    assert.equal(freshDraft.membership, null, 'fresh re-registered profile must NOT show pre-deletion revocation')

    // Re-verify and buy membership again -> recovers original VB-AD ID cleanly
    await Otp.deleteMany({})
    const reVerifiedB = await verifiedAdvocate(phoneB, 'Revoked Returned')
    await payMembership(reVerifiedB.tok, plan.id)
    const newMemB = (await t.api().get('/api/advocate/profile').set(bearer(reVerifiedB.tok)).expect(200)).body.data.membership
    assert.equal(newMemB.active, true)
    assert.equal(newMemB.revoked, false)
    assert.equal(newMemB.memberId, origMemberIdB)
  })

  test('Fix 3 (webhook before orderId persistence): queues pending event, reconciles on orderId save, rejects duplicate webhooks, and supports retry', async () => {
    const plan = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', durationMonths: 1, price: 999, features: { listedInExplore: true, receiveClientCases: true } }).expect(201)
    ).body.data

    const adv1 = await verifiedAdvocate('9876507001', 'Early Webhook')
    const adv2 = await verifiedAdvocate('9876507002', 'Retry Webhook')

    const orig = { ...sandbox }
    try {
      // Scenario A: Razorpay webhook arrives INSIDE createOrder BEFORE Payment.orderId is saved locally -> auto-reconciled
      Object.assign(sandbox, {
        name: 'razorpay',
        verifyWebhook: () => true,
        parseWebhook: (json) => ({
          eventId: json.eventId,
          kind: 'paid',
          orderId: json.orderId,
          paymentId: json.paymentId,
          paymentNumber: json.paymentNumber,
        }),
        createOrder: async ({ receipt }) => {
          const orderId = 'order_race_' + receipt
          const wh = (
            await t
              .api()
              .post('/api/payments/webhook/razorpay')
              .set('Content-Type', 'application/json')
              .send(JSON.stringify({ eventId: 'evt_race_1', orderId, paymentId: 'pay_race_1' }))
              .expect(200)
          ).body.data
          assert.equal(wh.confirmed, false)
          assert.equal(wh.pending, true)
          assert.equal(await WebhookEvent.exists({ _id: 'evt_race_1' }), null, 'must NOT mark unmatched webhook as processed')
          return { orderId }
        },
        confirm: async ({ paymentId }) => ({ ok: true, method: paymentId === 'pay_race_1' ? 'upi' : 'card' }),
      })

      const co1 = (await t.api().post('/api/advocate/membership/checkout').set(bearer(adv1.tok)).send({ planId: plan.id }).expect(201)).body.data
      assert.equal(co1.payment.status, 'paid')
      assert.ok(co1.payment.invoiceNo)
      assert.equal(await PendingWebhookEvent.countDocuments({ _id: 'evt_race_1' }), 0)
      assert.ok(await WebhookEvent.exists({ _id: 'evt_race_1' }))

      const mem1 = (await t.api().get('/api/advocate/profile').set(bearer(adv1.tok)).expect(200)).body.data.membership
      assert.equal(mem1.active, true)

      // Duplicate delivery of same webhook returns duplicate: true with no second membership/invoice
      const dup = (
        await t
          .api()
          .post('/api/payments/webhook/razorpay')
          .set('Content-Type', 'application/json')
          .send(JSON.stringify({ eventId: 'evt_race_1', orderId: co1.gateway.orderId, paymentId: 'pay_race_1' }))
          .expect(200)
      ).body.data
      assert.equal(dup.duplicate, true)
      assert.equal(await Membership.countDocuments({ user: adv1.id }), 1)
      assert.equal(await Payment.countDocuments({ user: adv1.id, status: 'paid' }), 1)

      // Scenario B: Early webhook failed confirm() initially, then orderId saved, then retry webhook activates once
      let confirmReady = false
      Object.assign(sandbox, {
        createOrder: async ({ receipt }) => {
          const orderId = 'order_retry_' + receipt
          await t
            .api()
            .post('/api/payments/webhook/razorpay')
            .set('Content-Type', 'application/json')
            .send(JSON.stringify({ eventId: 'evt_retry_order', orderId, paymentId: 'pay_retry_2' }))
            .expect(200)
          return { orderId }
        },
        confirm: async () => (confirmReady ? { ok: true, method: 'upi' } : { ok: false, reason: 'pending_capture' }),
      })

      const co2 = (await t.api().post('/api/advocate/membership/checkout').set(bearer(adv2.tok)).send({ planId: plan.id }).expect(201)).body.data
      assert.equal(co2.payment.status, 'created')
      assert.equal(await WebhookEvent.exists({ _id: 'evt_retry_order' }), null)

      confirmReady = true
      const retryRes = (
        await t
          .api()
          .post('/api/payments/webhook/razorpay')
          .set('Content-Type', 'application/json')
          .send(JSON.stringify({ eventId: 'evt_retry_order', orderId: co2.gateway.orderId, paymentId: 'pay_retry_2' }))
          .expect(200)
      ).body.data
      assert.equal(retryRes.received, true)
      assert.equal(await PendingWebhookEvent.countDocuments({ _id: 'evt_retry_order' }), 0)
      assert.equal((await t.api().get('/api/advocate/profile').set(bearer(adv2.tok)).expect(200)).body.data.membership.active, true)
      assert.equal(await Membership.countDocuments({ user: adv2.id }), 1)
    } finally {
      Object.assign(sandbox, orig)
    }
  })

  test('Audit fixes: completed cases keep hasCommittedCases after expiry; zero-feature plans cannot be granted; queued membership revocable', async () => {
    const gold = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', durationMonths: 1, price: 999, features: { listedInExplore: true, receiveClientCases: true } }).expect(201)
    ).body.data
    const emptyDraft = (
      await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Empty Draft', durationMonths: 1, price: null, active: false, features: { listedInExplore: false, receiveClientCases: false } }).expect(201)
    ).body.data

    const adv = await verifiedAdvocate('9876507001', 'Completed Work Adv')
    const client = await verifiedClient('9876599070')

    // Zero-feature plan cannot be granted by admin
    const noFeatGrant = await t
      .api()
      .post('/api/admin/advocates/' + adv.id + '/membership')
      .set(bearer(admin))
      .send({ planId: emptyDraft.id, reason: 'Testing grant guard' })
      .expect(400)
    assert.equal(noFeatGrant.body.error.code, 'BAD_REQUEST')
    assert.equal(noFeatGrant.body.error.details, 'NO_FEATURES')

    await payMembership(adv.tok, gold.id)
    const req1 = (await t.api().post('/api/client/requests').set(bearer(client.tok)).send({ category: 'criminal', issue: 'Need bail consultation in Indore.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + req1.id + '/assign').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)
    await t.api().post('/api/advocate/cases/' + req1.id + '/accept').set(bearer(adv.tok)).expect(200)
    await t.api().post('/api/advocate/cases/' + req1.id + '/quote').set(bearer(adv.tok)).send({ fee: 4000, scope: 'Consultation & filing' }).expect(200)
    const sco = (await t.api().post('/api/client/requests/' + req1.id + '/checkout').set(bearer(client.tok)).send({ useWallet: false }).expect(201)).body.data
    const sg = (await t.api().post('/api/payments/' + sco.payment.id + '/sandbox-pay').set(bearer(client.tok)).expect(200)).body.data
    await t.api().post('/api/payments/' + sco.payment.id + '/verify').set(bearer(client.tok)).send(sg).expect(200)
    await t.api().post('/api/advocate/cases/' + req1.id + '/done').set(bearer(adv.tok)).expect(200)
    await t.api().post('/api/client/requests/' + req1.id + '/confirm').set(bearer(client.tok)).send({ rating: 5 }).expect(200)

    // Expire membership after the case has completed
    await Membership.updateMany({ user: adv.id, revokedAt: null }, { $set: { endAt: new Date(Date.now() - 1000) } })
    const meExp = (await t.api().get('/api/advocate/profile').set(bearer(adv.tok)).expect(200)).body.data
    assert.equal(meExp.membership.active, false)
    assert.equal(meExp.hasCommittedCases, true)
    const doneCases = (await t.api().get('/api/advocate/cases?tab=completed').set(bearer(adv.tok)).expect(200)).body.data
    assert.deepEqual(doneCases.map((c) => c.id), [req1.id])

    // Queued future membership (active: false, upcoming: [future]) can still be inspected and revoked by admin
    await Membership.create({
      user: adv.id,
      plan: gold.id,
      planName: gold.name,
      memberId: meExp.membership.memberId,
      durationValue: 1,
      durationUnit: 'months',
      features: gold.features,
      startAt: new Date(Date.now() + 86400000),
      endAt: new Date(Date.now() + 31 * 86400000),
      source: 'admin_grant',
      reason: 'Future queued period',
    })
    const queuedSum = (await t.api().get('/api/advocate/profile').set(bearer(adv.tok)).expect(200)).body.data.membership
    assert.equal(queuedSum.active, false)
    assert.equal(queuedSum.upcoming.length, 1)
    const revokedQueued = (
      await t.api().post('/api/admin/advocates/' + adv.id + '/membership/revoke').set(bearer(admin)).send({ reason: 'Cancel queued period' }).expect(200)
    ).body.data
    assert.equal(revokedQueued.active, false)
    assert.equal(revokedQueued.upcoming.length, 0)

    // Standalone queued period (without an earlier expired period) reports revoked: true when revoked
    const adv2 = await verifiedAdvocate('9876507002', 'Queued Only Adv')
    await Membership.create({
      user: adv2.id,
      plan: gold.id,
      planName: gold.name,
      memberId: 'VB-AD-9901',
      durationValue: 1,
      durationUnit: 'months',
      features: gold.features,
      startAt: new Date(Date.now() + 86400000),
      endAt: new Date(Date.now() + 31 * 86400000),
      source: 'admin_grant',
      reason: 'Standalone queued period',
    })
    const queuedOnly = (await t.api().get('/api/advocate/profile').set(bearer(adv2.tok)).expect(200)).body.data.membership
    assert.equal(queuedOnly.active, false)
    assert.equal(queuedOnly.upcoming.length, 1)
    const revStandalone = (
      await t.api().post('/api/admin/advocates/' + adv2.id + '/membership/revoke').set(bearer(admin)).send({ reason: 'Cancel standalone queued' }).expect(200)
    ).body.data
    assert.equal(revStandalone.revoked, true)
    assert.equal(revStandalone.upcoming.length, 0)
  })
})
