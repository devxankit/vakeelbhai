import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PNG, bearer, clearDb, createAdmin, loginAdmin, loginUser, startTestServer } from './helpers.js'

let t
let admin
let planId

before(async () => (t = await startTestServer({ PAYMENT_PROVIDER: 'sandbox' })))
after(async () => t.stop())
beforeEach(async () => {
  await clearDb()
  await Category.insertMany(SOW_CATEGORIES.map((c, i) => ({ ...c, order: i })))
  await createAdmin()
  admin = (await loginAdmin(t)).token
  planId = (await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Gold', durationMonths: 12, price: 999 }).expect(201)).body.data.id
})

const { AuditLog } = await import('../src/modules/audit/auditLog.model.js')
const { Category } = await import('../src/modules/categories/category.model.js')
const { SOW_CATEGORIES } = await import('../src/modules/categories/sowCategories.js')
const { Notification } = await import('../src/modules/notifications/notifications.js')
const { checkMoney } = await import('../src/modules/payments/moneyCheck.js')
const { Wallet } = await import('../src/modules/wallet/wallet.models.js')

const DOCS = ['districtBar', 'stateBar', 'enrolment', 'cop', 'aadhaarFront', 'aadhaarBack']

async function advocate(phone, { name = 'Advocate', practice = ['criminal', 'civil'], district = 'Indore', member = true } = {}) {
  const s = await loginUser(t, phone, 'advocate')
  const tok = s.accessToken
  await t.api().patch('/api/advocate/profile').set(bearer(tok)).send({ name, email: phone + '@example.com', address: '1 Court Rd', state: 'Madhya Pradesh', district, practice, experienceYears: 8, courts: district + ' District Court', enrolmentNumber: 'MP/' + phone.slice(-4) + '/2015', copNumber: 'COP/' + phone.slice(-4) + '/2020' }).expect(200)
  await t.api().put('/api/advocate/photo').set(bearer(tok)).attach('file', PNG, 'p.png').expect(200)
  for (const k of DOCS) await t.api().put('/api/advocate/documents/' + k).set(bearer(tok)).attach('file', PNG, 'd.png').expect(200)
  await t.api().post('/api/advocate/verification/submit').set(bearer(tok)).expect(200)
  await t.api().post('/api/admin/advocates/' + s.user.id + '/review').set(bearer(admin)).send({ decision: 'approve' }).expect(200)
  if (member) await t.api().post('/api/admin/advocates/' + s.user.id + '/membership').set(bearer(admin)).send({ planId, reason: 'Active pilot' }).expect(200)
  return { tok, id: s.user.id }
}

async function client(phone = '9876520100', name = 'Rajesh Verma') {
  const s = await loginUser(t, phone, 'client')
  await t.api().patch('/api/client/profile').set(bearer(s.accessToken)).send({ name, city: 'Indore', state: 'Madhya Pradesh' }).expect(200)
  return { tok: s.accessToken, id: s.user.id }
}

async function paySandbox(tok, co) {
  const g = (await t.api().post('/api/payments/' + co.payment.id + '/sandbox-pay').set(bearer(tok)).expect(200)).body.data
  return (await t.api().post('/api/payments/' + co.payment.id + '/verify').set(bearer(tok)).send(g).expect(200)).body.data
}

describe('Case Transfer flow (Advocate, Client & Admin)', () => {
  test('1. Advocate external case transfer: hidden from client until admin verifies & approves; creates VB request, Case File & assigns advocate', async () => {
    const unverified = await loginUser(t, '9876520001', 'advocate')
    await t.api().post('/api/advocate/transfers').set(bearer(unverified.accessToken)).send({ kind: 'external', transferReason: 'Unverified' }).expect(403)

    const senderAdv = await advocate('9876520002', { name: 'Karan Mehta', member: false })
    const receiverAdv = await advocate('9876520003', { name: 'Priya Nair', member: true })
    const c = await client('9876520100', 'Rajesh Verma')

    // Advocate submits an external client case for transfer + attachment
    const tr = (
      await t
        .api()
        .post('/api/advocate/transfers')
        .set(bearer(senderAdv.tok))
        .send({
          kind: 'external',
          clientName: 'Rajesh Verma',
          clientPhone: '9876520100',
          category: 'criminal',
          district: 'Indore',
          language: 'Hindi',
          courtName: 'Indore District Court',
          caseNumber: 'CR/991/2026',
          currentStage: 'Bail pending',
          summary: 'Client bail application pending before Sessions Court; needs local advocate representation.',
          transferReason: 'Conflict of interest with opposite counsel',
        })
        .expect(201)
    ).body.data
    assert.match(tr.id, /^CT-\d+$/)
    assert.equal(tr.status, 'pending_review')

    const trWithDoc = (
      await t.api().post('/api/advocate/transfers/' + tr.id + '/attachments').set(bearer(senderAdv.tok)).attach('file', PNG, 'order.png').expect(201)
    ).body.data
    assert.equal(trWithDoc.docs.length, 1)

    // Client does NOT see the advocate-submitted transfer before admin approval
    const preClientList = (await t.api().get('/api/client/transfers').set(bearer(c.tok)).expect(200)).body.data
    assert.equal(preClientList.length, 0)
    await t.api().get('/api/client/transfers/' + tr.id).set(bearer(c.tok)).expect(404)

    // Admin views detail, sees eligible advocate, and approves with immediate assignment to receiverAdv
    const adminDetail = (await t.api().get('/api/admin/transfers/' + tr.id).set(bearer(admin)).expect(200)).body.data
    assert.ok(adminDetail.eligible.some((e) => e.id === receiverAdv.id))
    assert.ok(!adminDetail.eligible.some((e) => e.id === senderAdv.id), 'non-member sender advocate is not eligible')

    const approved = (
      await t
        .api()
        .post('/api/admin/transfers/' + tr.id + '/approve')
        .set(bearer(admin))
        .send({ advocateId: receiverAdv.id, adminNote: 'Verified with client on call' })
        .expect(200)
    ).body.data
    assert.equal(approved.status, 'approved')
    assert.match(approved.convertedRequestNumber, /^VB-\d+$/)
    assert.ok(await AuditLog.exists({ action: 'transfer.approved', entityId: tr.id }))

    // Client now sees the approved transfer AND the live ServiceRequest + Case File + attachment
    const postClientList = (await t.api().get('/api/client/transfers').set(bearer(c.tok)).expect(200)).body.data
    assert.equal(postClientList.length, 1)
    assert.equal(postClientList[0].convertedRequestNumber, approved.convertedRequestNumber)

    const reqDetail = (await t.api().get('/api/client/requests/' + approved.convertedRequestNumber).set(bearer(c.tok)).expect(200)).body.data
    assert.equal(reqDetail.docs.length, 1)
    assert.equal(reqDetail.caseMeta.caseNumber, 'CR/991/2026')
    const cf = (await t.api().get('/api/client/requests/' + approved.convertedRequestNumber + '/case-file').set(bearer(c.tok)).expect(200)).body.data
    assert.equal(cf.entries.length, 1)

    // Receiver advocate accepts the assigned transferred case
    const accepted = (await t.api().post('/api/advocate/cases/' + approved.convertedRequestNumber + '/accept').set(bearer(receiverAdv.tok)).expect(200)).body.data
    assert.equal(accepted.status, 'accepted')
  })

  test('2. Client external court-case transfer, self-cancel, and admin rejection', async () => {
    const c = await client('9876520102', 'Anita Joshi')
    const adv = await advocate('9876520004', { name: 'Rohan Sharma', member: true })

    // Client submits ongoing outside case & cancels it
    const tr1 = (
      await t
        .api()
        .post('/api/client/transfers')
        .set(bearer(c.tok))
        .send({
          kind: 'external',
          category: 'civil',
          district: 'Indore',
          language: 'Hindi',
          courtName: 'Civil Court Indore',
          caseNumber: 'CS/44/2025',
          summary: 'Property partition suit pending at evidence stage; looking for a new advocate on Vakeel Bhai.',
          transferReason: 'Need an advocate closer to district court',
        })
        .expect(201)
    ).body.data
    const cancelled = (await t.api().post('/api/client/transfers/' + tr1.id + '/cancel').set(bearer(c.tok)).expect(200)).body.data
    assert.equal(cancelled.status, 'cancelled')
    await t.api().post('/api/admin/transfers/' + tr1.id + '/approve').set(bearer(admin)).send({}).expect(409)

    // Client submits another and admin rejects with reason; then another and admin approves into queue
    const tr2 = (
      await t
        .api()
        .post('/api/client/transfers')
        .set(bearer(c.tok))
        .send({
          kind: 'external',
          category: 'civil',
          district: 'Indore',
          language: 'English',
          summary: 'Ongoing civil recovery suit in Indore court seeking transfer to Vakeel Bhai.',
          transferReason: 'Want fresh representation',
        })
        .expect(201)
    ).body.data
    const rej = (await t.api().post('/api/admin/transfers/' + tr2.id + '/reject').set(bearer(admin)).send({ reason: 'Incomplete case details' }).expect(200)).body.data
    assert.equal(rej.status, 'rejected')
    assert.ok(await AuditLog.exists({ action: 'transfer.rejected', entityId: tr2.id }))

    const tr3 = (
      await t
        .api()
        .post('/api/client/transfers')
        .set(bearer(c.tok))
        .send({
          kind: 'external',
          category: 'civil',
          district: 'Indore',
          language: 'Hindi',
          courtName: 'High Court Indore Bench',
          caseNumber: 'FA/120/2025',
          summary: 'First appeal pending admission before High Court; full case file ready.',
          transferReason: 'Previous counsel relocated',
        })
        .expect(201)
    ).body.data
    const app3 = (await t.api().post('/api/admin/transfers/' + tr3.id + '/approve').set(bearer(admin)).send({ advocateId: adv.id }).expect(200)).body.data
    assert.equal(app3.status, 'approved')
    const notes = await Notification.find({ user: c.id }).lean()
    assert.ok(notes.some((n) => n.link?.kind === 'request' && n.link?.id === app3.convertedRequestNumber))
  })

  test('3. Existing paid Vakeel Bhai case transfer releases old advocate hold, preserves paid status, credits new advocate hold on accept, and passes checkMoney', async () => {
    const c = await client('9876520105', 'Vikram Patel')
    const advA = await advocate('9876520005', { name: 'Advocate A', member: true })
    const advB = await advocate('9876520006', { name: 'Advocate B', member: true })

    // Create, assign to AdvA, accept, quote, and pay
    const req = (
      await t
        .api()
        .post('/api/client/requests')
        .set(bearer(c.tok))
        .send({ category: 'criminal', issue: 'Bail matter registered in Indore; need immediate court representation.', district: 'Indore', language: 'Hindi' })
        .expect(201)
    ).body.data
    await t.api().post('/api/admin/requests/' + req.id + '/assign').set(bearer(admin)).send({ advocateId: advA.id }).expect(200)
    await t.api().post('/api/advocate/cases/' + req.id + '/accept').set(bearer(advA.tok)).expect(200)
    await t.api().post('/api/advocate/cases/' + req.id + '/quote').set(bearer(advA.tok)).send({ fee: 5000, scope: 'Bail hearing representation' }).expect(200)
    const co = (await t.api().post('/api/client/requests/' + req.id + '/checkout').set(bearer(c.tok)).send({ useWallet: false }).expect(201)).body.data
    await paySandbox(c.tok, co)

    const wABefore = await Wallet.findOne({ user: advA.id }).lean()
    assert.ok(wABefore.holdPaise > 0)

    // AdvA requests transfer of the paid case; duplicate request blocked with 409
    const tr = (
      await t
        .api()
        .post('/api/advocate/transfers')
        .set(bearer(advA.tok))
        .send({ kind: 'existing', sourceRequestNumber: req.id, transferReason: 'Unable to travel for next hearing' })
        .expect(201)
    ).body.data
    await t
      .api()
      .post('/api/client/transfers')
      .set(bearer(c.tok))
      .send({ kind: 'existing', sourceRequestNumber: req.id, transferReason: 'Duplicate pending' })
      .expect(409)

    // Cannot transfer back to AdvA
    await t.api().post('/api/admin/transfers/' + tr.id + '/approve').set(bearer(admin)).send({ advocateId: advA.id }).expect(400)

    // Approve & assign to AdvB -> AdvA hold released immediately
    await t.api().post('/api/admin/transfers/' + tr.id + '/approve').set(bearer(admin)).send({ advocateId: advB.id }).expect(200)
    const wAAfter = await Wallet.findOne({ user: advA.id }).lean()
    assert.equal(wAAfter.holdPaise, 0)

    // AdvB accepts -> status restores cleanly to 'paid' and AdvB receives the hold
    const acceptedB = (await t.api().post('/api/advocate/cases/' + req.id + '/accept').set(bearer(advB.tok)).expect(200)).body.data
    assert.equal(acceptedB.status, 'paid')
    const wBAfterAccept = await Wallet.findOne({ user: advB.id }).lean()
    assert.equal(wBAfterAccept.holdPaise, wABefore.holdPaise)

    // Work done -> client confirms -> AdvB receives spendable payout; ledger checkMoney passes with 0 problems
    await t.api().post('/api/advocate/cases/' + req.id + '/done').set(bearer(advB.tok)).expect(200)
    await t.api().post('/api/client/requests/' + req.id + '/confirm').set(bearer(c.tok)).send({ rating: 5 }).expect(200)
    const wBFinal = await Wallet.findOne({ user: advB.id }).lean()
    assert.equal(wBFinal.holdPaise, 0)
    assert.equal(wBFinal.balancePaise, wABefore.holdPaise)

    const money = await checkMoney()
    assert.deepEqual(money.problems, [])
  })
})
