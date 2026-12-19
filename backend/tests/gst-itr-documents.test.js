import fs from 'node:fs/promises'
import path from 'node:path'
import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PNG, bearer, clearDb, createAdmin, loginAdmin, loginUser, startTestServer } from './helpers.js'

let t
let admin
before(async () => (t = await startTestServer({ PAYMENT_PROVIDER: 'sandbox' })))
after(async () => t.stop())
beforeEach(async () => {
  await clearDb()
  await createAdmin()
  admin = (await loginAdmin(t)).token
})

const { AuditLog } = await import('../src/modules/audit/auditLog.model.js')
const { GstFiling } = await import('../src/modules/gstfiling/gstfiling.models.js')
const { ItrFiling } = await import('../src/modules/itrfiling/itrfiling.models.js')
const { Notification } = await import('../src/modules/notifications/notifications.js')
const { Payment, WebhookEvent } = await import('../src/modules/payments/payment.models.js')
const { sandbox } = await import('../src/providers/payments/sandbox.js')

async function client(phone = '9876511001', name = 'Asha Verma') {
  const s = await loginUser(t, phone, 'client')
  await t.api().patch('/api/client/profile').set(bearer(s.accessToken)).send({ name, email: phone + '@example.com', city: 'Indore', state: 'Madhya Pradesh' }).expect(200)
  return { id: s.user.id, tok: s.accessToken }
}

async function paySandbox(tok, co) {
  const g = (await t.api().post('/api/payments/' + co.payment.id + '/sandbox-pay').set(bearer(tok)).expect(200)).body.data
  return (await t.api().post('/api/payments/' + co.payment.id + '/verify').set(bearer(tok)).send(g).expect(200)).body.data
}

async function fulfillAndSubmit(tok, basePath, app) {
  for (const item of (app.docChecklist ?? []).filter((c) => c.required)) {
    await t
      .api()
      .post(basePath + '/' + app.id + '/documents')
      .set(bearer(tok))
      .field('name', item.name)
      .field('requirementKey', item.key)
      .attach('file', PNG, item.key + '.png')
      .expect(201)
  }
  if (app.status === 'draft') {
    return (await t.api().post(basePath + '/' + app.id + '/submit').set(bearer(tok)).expect(200)).body.data
  }
  return app
}

describe('Shared dynamic documents, enhanced GST, and complete ITR filing', () => {
  test('1-5. Dynamic document CRUD, GST/ITR/Both filtering, required/optional, dynamic appearance, and snapshot immutability', async () => {
    const initial = (await t.api().get('/api/admin/documents').set(bearer(admin)).expect(200)).body.data
    assert.deepEqual(
      initial.map((d) => d.name),
      ['Address Proof', 'Electricity Bill', 'Rent Agreement / NOC', 'PAN Card', 'Bank Passbook'],
    )
    const rent = initial.find((d) => d.key === 'rent-agreement-noc')
    assert.equal(rent.required, false)

    // Add Both, GST-only, and ITR-only dynamic requirements
    const brc = (
      await t
        .api()
        .post('/api/admin/documents')
        .set(bearer(admin))
        .send({ name: 'Business Registration Certificate', description: 'Shop Act or Udyam certificate', appliesTo: 'both', required: true, active: true })
        .expect(201)
    ).body.data
    assert.equal(brc.appliesTo, 'both')

    const itrOnly = (
      await t
        .api()
        .post('/api/admin/documents')
        .set(bearer(admin))
        .send({ name: 'Form 16', description: 'Employer TDS certificate', appliesTo: 'itr', required: false, active: true })
        .expect(201)
    ).body.data

    const gstOnly = (
      await t
        .api()
        .post('/api/admin/documents')
        .set(bearer(admin))
        .send({ name: 'Board Resolution', appliesTo: 'gst', required: true, active: true })
        .expect(201)
    ).body.data

    // Edit & reorder
    const edited = (
      await t
        .api()
        .patch('/api/admin/documents/' + itrOnly.id)
        .set(bearer(admin))
        .send({ name: 'Form 16 / Salary Slips', required: true })
        .expect(200)
    ).body.data
    assert.equal(edited.name, 'Form 16 / Salary Slips')
    assert.equal(edited.required, true)

    const allDocs = (await t.api().get('/api/admin/documents').set(bearer(admin)).expect(200)).body.data
    const reorderedIds = [...allDocs.slice(1).map((x) => x.id), allDocs[0].id]
    const reordered = (await t.api().put('/api/admin/documents/order').set(bearer(admin)).send({ ids: reorderedIds }).expect(200)).body.data
    assert.equal(reordered[reordered.length - 1].id, allDocs[0].id)

    // Client dynamic endpoint & /meta show service-filtered active lists and max count
    const c = await client()
    const meta = (await t.api().get('/api/meta').expect(200)).body.data
    assert.equal(meta.documentMaxCount, 15)
    const gstChecklist = (await t.api().get('/api/client/document-requirements?service=gst').set(bearer(c.tok)).expect(200)).body.data
    const itrChecklist = (await t.api().get('/api/client/document-requirements?service=itr').set(bearer(c.tok)).expect(200)).body.data
    assert.ok(gstChecklist.some((d) => d.key === brc.key))
    assert.ok(gstChecklist.some((d) => d.key === gstOnly.key))
    assert.ok(!gstChecklist.some((d) => d.key === itrOnly.key))
    assert.ok(itrChecklist.some((d) => d.key === brc.key))
    assert.ok(itrChecklist.some((d) => d.key === itrOnly.key))
    assert.ok(!itrChecklist.some((d) => d.key === gstOnly.key))

    // Create application BEFORE deactivating/editing BRC
    const itrApp1 = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Asha Verma',
          pan: 'ABCDE1234F',
          contactPhone: '9876511001',
          contactEmail: 'asha@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
          taxRegime: 'new',
        })
        .expect(201)
    ).body.data
    assert.ok(itrApp1.docChecklist.some((d) => d.key === brc.key && d.required === true))

    // Admin renames & deactivates BRC later -> existing snapshot stays unchanged, new application sees updated list
    await t.api().patch('/api/admin/documents/' + brc.id).set(bearer(admin)).send({ name: 'Renamed Cert', active: false }).expect(200)
    const oldFetched = (await t.api().get('/api/client/itr-filings/' + itrApp1.id).set(bearer(c.tok)).expect(200)).body.data
    assert.equal(oldFetched.docChecklist.find((d) => d.key === brc.key).name, 'Business Registration Certificate')

    const itrApp2 = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Asha Verma',
          pan: 'ABCDE1234F',
          contactPhone: '9876511001',
          contactEmail: 'asha@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data
    assert.ok(!itrApp2.docChecklist.some((d) => d.key === brc.key))
  })

  test('6-7. GST New Registration collects dynamic checklist & Rent/NOC variants; GST return workflows stay unaffected', async () => {
    const c = await client('9876511002', 'Raj Traders')

    // New GST registration starts as draft with snapshot & contact info
    const reg = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(c.tok))
        .send({
          returnType: 'New GST registration',
          businessName: 'Raj Electronics',
          contactPhone: '9876511002',
          contactEmail: 'raj@electronics.in',
        })
        .expect(201)
    ).body.data
    assert.equal(reg.status, 'draft')
    assert.equal(reg.contactPhone, '9876511002')
    assert.ok(reg.docChecklist.some((d) => d.key === 'electricity-bill' && d.required === true))
    assert.ok(reg.docChecklist.some((d) => d.key === 'rent-agreement-noc' && d.required === false))

    // Upload applicable Rent Agreement variant into rent-agreement-noc slot, then fulfill required & submit
    const up = (
      await t
        .api()
        .post('/api/client/gst-filings/' + reg.id + '/documents')
        .set(bearer(c.tok))
        .field('name', 'Rent Agreement')
        .field('requirementKey', 'rent-agreement-noc')
        .attach('file', PNG, 'rent.png')
        .expect(201)
    ).body.data
    assert.equal(up.docs[0].requirementKey, 'rent-agreement-noc')
    assert.equal(up.docs[0].name, 'Rent Agreement')

    const submittedReg = await fulfillAndSubmit(c.tok, '/api/client/gst-filings', reg)
    assert.equal(submittedReg.status, 'requested')
    assert.match(submittedReg.ticket, /^HD-\d+$/)

    // Normal GST return (GSTR-3B) does NOT attach registration checklist and starts directly as requested
    const gstr = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(c.tok))
        .send({ returnType: 'GSTR-3B', gstin: '23ABCDE1234F1Z5', period: 'November 2026' })
        .expect(201)
    ).body.data
    assert.equal(gstr.status, 'requested')
    assert.deepEqual(gstr.docChecklist, [])

    // Backward compatibility: legacy GstFiling without docChecklist renders cleanly
    await GstFiling.updateOne({ number: gstr.id }, { $unset: { docChecklist: 1 } })
    const legacyView = (await t.api().get('/api/client/gst-filings/' + gstr.id).set(bearer(c.tok)).expect(200)).body.data
    assert.deepEqual(legacyView.docChecklist, [])
  })

  test('8-14. Complete ITR lifecycle: draft/submit, secure files, cross-client auth, status & notifications, fee + payment, webhook idempotency, closed-payment safety, refund & reports', async () => {
    const c1 = await client('9876511003', 'Neha Sharma')
    const c2 = await client('9876511004', 'Other Client')
    const adv = await loginUser(t, '9876511099', 'advocate')

    await t.api().get('/api/client/itr-filings').expect(401)
    await t.api().get('/api/client/itr-filings').set(bearer(adv.accessToken)).expect(403)
    await t.api().get('/api/admin/documents').set(bearer(c1.tok)).expect(403)
    await t.api().post('/api/admin/documents').set(bearer(c1.tok)).send({ name: 'Hack' }).expect(403)

    // Create ITR draft
    const created = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c1.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Business / Profession (ITR-3)',
          applicantName: 'Neha Sharma',
          pan: 'PQRSX5678K',
          contactPhone: '9876511003',
          contactEmail: 'neha@example.com',
          incomeSources: ['Business / Profession', 'Capital Gains'],
          annualIncomeRange: '₹10 Lakh – ₹25 Lakh',
          taxRegime: 'old',
          note: 'Please check 80C and LTCG',
        })
        .expect(201)
    ).body.data
    assert.match(created.id, /^ITR-\d+$/)
    assert.equal(created.status, 'draft')

    // Invalid upload rejected (non-image pretending to be png)
    await t.api().post('/api/client/itr-filings/' + created.id + '/documents').set(bearer(c1.tok)).attach('file', Buffer.from('not-an-image'), 'fake.png').expect(415)

    // Fulfill required docs + submit
    const submitted = await fulfillAndSubmit(c1.tok, '/api/client/itr-filings', created)
    assert.equal(submitted.status, 'requested')
    assert.match(submitted.ticket, /^HD-\d+$/)

    const docId = submitted.docs[0].id
    await t.api().get('/api/client/itr-filings/' + created.id + '/documents/' + docId).set(bearer(c1.tok)).expect(200)
    await t.api().get('/api/client/itr-filings/' + created.id + '/documents/' + docId).set(bearer(c2.tok)).expect(404)
    await t.api().get('/api/client/itr-filings/' + created.id).set(bearer(c2.tok)).expect(404)
    await t.api().get('/api/client/itr-filings/' + created.id + '/documents/' + docId).expect(401)
    await t.api().get('/api/admin/itr-filings/' + created.id + '/documents/' + docId).set(bearer(admin)).expect(200)

    // Admin search by PAN, status updates, and client notifications
    const foundByPan = (await t.api().get('/api/admin/itr-filings?q=PQRSX5678K').set(bearer(admin)).expect(200)).body.data
    assert.equal(foundByPan.length, 1)
    assert.equal(foundByPan[0].id, created.id)

    await t.api().post('/api/admin/itr-filings/' + created.id + '/update').set(bearer(admin)).send({ status: 'fee_pending' }).expect(409)
    await t.api().post('/api/admin/itr-filings/' + created.id + '/update').set(bearer(admin)).send({ status: 'documents_needed', note: 'Upload clear Bank Passbook photo' }).expect(200)
    const notesAfterDocs = await Notification.find({ user: c1.id }).lean()
    assert.ok(notesAfterDocs.some((n) => n.link?.kind === 'itr' && n.link?.id === created.id && /Bank Passbook/.test(n.body)))

    await t.api().post('/api/admin/itr-filings/' + created.id + '/update').set(bearer(admin)).send({ status: 'fee_pending', fee: 1499 }).expect(200)
    await t.api().post('/api/admin/itr-filings/' + created.id + '/update').set(bearer(admin)).send({ status: 'processing' }).expect(409)

    // Checkout & webhook idempotency (duplicate webhook triggers payment & invoice exactly once)
    const co = (await t.api().post('/api/client/itr-filings/' + created.id + '/checkout').set(bearer(c1.tok)).expect(201)).body.data
    assert.equal(co.gateway.amount, Math.round(1499 * 118))

    const orig = { ...sandbox }
    try {
      Object.assign(sandbox, {
        name: 'razorpay',
        verifyWebhook: () => true,
        parseWebhook: (json) => ({
          eventId: json.eventId,
          kind: 'paid',
          orderId: json.orderId,
          paymentId: json.paymentId,
        }),
        confirm: async () => ({ ok: true, method: 'upi' }),
      })

      const wh1 = (
        await t
          .api()
          .post('/api/payments/webhook/razorpay')
          .set('Content-Type', 'application/json')
          .send(JSON.stringify({ eventId: 'evt_itr_1', orderId: co.gateway.orderId, paymentId: 'pay_itr_1' }))
          .expect(200)
      ).body.data
      assert.equal(wh1.received, true)

      const whDup = (
        await t
          .api()
          .post('/api/payments/webhook/razorpay')
          .set('Content-Type', 'application/json')
          .send(JSON.stringify({ eventId: 'evt_itr_1', orderId: co.gateway.orderId, paymentId: 'pay_itr_1' }))
          .expect(200)
      ).body.data
      assert.equal(whDup.duplicate, true)
      assert.equal(await WebhookEvent.countDocuments({ _id: 'evt_itr_1' }), 1)
    } finally {
      Object.assign(sandbox, orig)
    }

    const paidDetail = (await t.api().get('/api/client/itr-filings/' + created.id).set(bearer(c1.tok)).expect(200)).body.data
    assert.equal(paidDetail.status, 'paid')
    assert.equal(paidDetail.paid, true)
    const payDoc = await Payment.findOne({ number: co.payment.id }).lean()
    assert.ok(payDoc.invoiceNo)

    // Invoice PDF & Reports include ITR
    const pdf = await t
      .api()
      .get('/api/payments/' + co.payment.id + '/invoice')
      .set(bearer(c1.tok))
      .buffer(true)
      .parse((res, cb) => {
        const d = []
        res.on('data', (x) => d.push(x))
        res.on('end', () => cb(null, Buffer.concat(d)))
      })
      .expect(200)
    assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF')

    const summary = (await t.api().get('/api/admin/reports/summary').set(bearer(admin)).expect(200)).body.data.months[0]
    assert.equal(summary.itrFiling.count, 1)
    assert.equal(summary.itrFiling.fees, 1499)

    // Admin cannot change fee after paid, moves processing -> filed with ACK
    await t.api().post('/api/admin/itr-filings/' + created.id + '/update').set(bearer(admin)).send({ status: 'processing', fee: 1999 }).expect(409)
    await t.api().post('/api/admin/itr-filings/' + created.id + '/update').set(bearer(admin)).send({ status: 'processing' }).expect(200)
    await t.api().post('/api/admin/itr-filings/' + created.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ACK202699887766' }).expect(200)
    const filedDetail = (await t.api().get('/api/client/itr-filings/' + created.id).set(bearer(c1.tok)).expect(200)).body.data
    assert.equal(filedDetail.status, 'filed')
    assert.equal(filedDetail.filedRef, 'ACK202699887766')

    // Closed application safety
    const app2Draft = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c1.tok))
        .send({
          assessmentYear: '2025-26',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Neha Sharma',
          pan: 'PQRSX5678K',
          contactPhone: '9876511003',
          contactEmail: 'neha@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data
    const app2 = await fulfillAndSubmit(c1.tok, '/api/client/itr-filings', app2Draft)

    await t.api().post('/api/admin/itr-filings/' + app2.id + '/update').set(bearer(admin)).send({ status: 'fee_pending', fee: 500 }).expect(200)
    const coClosed = (await t.api().post('/api/client/itr-filings/' + app2.id + '/checkout').set(bearer(c1.tok)).expect(201)).body.data
    await t.api().post('/api/admin/itr-filings/' + app2.id + '/update').set(bearer(admin)).send({ status: 'closed', note: 'Duplicate application' }).expect(200)
    const orig2 = { ...sandbox }
    try {
      Object.assign(sandbox, {
        name: 'razorpay',
        verifyWebhook: () => true,
        parseWebhook: (json) => ({ eventId: json.eventId, kind: 'paid', orderId: json.orderId, paymentId: json.paymentId }),
        confirm: async () => ({ ok: true, method: 'card' }),
      })
      await t
        .api()
        .post('/api/payments/webhook/razorpay')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ eventId: 'evt_itr_closed', orderId: coClosed.gateway.orderId, paymentId: 'pay_itr_closed' }))
        .expect(200)
    } finally {
      Object.assign(sandbox, orig2)
    }
    const flagged = await Payment.findOne({ number: coClosed.payment.id }).lean()
    assert.ok(flagged.needsAttention)
    assert.equal((await ItrFiling.findOne({ number: app2.id }).lean()).paidAt, null)

    // Refund a paid ITR application closes it cleanly
    const app3Draft = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c1.tok))
        .send({
          assessmentYear: '2025-26',
          filingType: 'Presumptive Business / Freelancer (ITR-4)',
          applicantName: 'Neha Sharma',
          pan: 'PQRSX5678K',
          contactPhone: '9876511003',
          contactEmail: 'neha@example.com',
          incomeSources: ['Freelance / Consultancy'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data
    const app3 = await fulfillAndSubmit(c1.tok, '/api/client/itr-filings', app3Draft)
    await t.api().post('/api/admin/itr-filings/' + app3.id + '/update').set(bearer(admin)).send({ status: 'fee_pending', fee: 800 }).expect(200)
    const co3 = (await t.api().post('/api/client/itr-filings/' + app3.id + '/checkout').set(bearer(c1.tok)).expect(201)).body.data
    await paySandbox(c1.tok, co3)
    const refunded = (await t.api().post('/api/admin/itr-filings/' + app3.id + '/refund').set(bearer(admin)).send({ reason: 'Client requested cancellation' }).expect(200)).body.data
    assert.equal(refunded.status, 'closed')
    assert.equal(refunded.refunded, true)
    assert.equal((await Payment.findOne({ number: co3.payment.id }).lean()).status, 'refunded')
  })

  test('Regression Finding 1: blocks incomplete draft/missing-doc submission, payment & filing, distinguishes null vs 0 fee, and audits super-admin override', async () => {
    await createAdmin({ email: 'staff@test.local', role: 'staff' })
    const staffTok = (await loginAdmin(t, 'staff@test.local')).token
    const c = await client('9876511010', 'Bypass Guard Client')

    // ITR draft cannot be submitted, paid, or filed while required docs are missing
    const itrDraft = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Bypass Guard Client',
          pan: 'BBBBB1234B',
          contactPhone: '9876511010',
          contactEmail: 'bypass@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data
    assert.equal(itrDraft.status, 'draft')
    assert.ok(itrDraft.missingRequiredDocs.length >= 3)

    await t.api().post('/api/client/itr-filings/' + itrDraft.id + '/submit').set(bearer(c.tok)).expect(409)
    await t.api().post('/api/client/itr-filings/' + itrDraft.id + '/checkout').set(bearer(c.tok)).expect(409)
    await t.api().post('/api/admin/itr-filings/' + itrDraft.id + '/update').set(bearer(admin)).send({ status: 'fee_pending', fee: 500 }).expect(409)
    await t.api().post('/api/admin/itr-filings/' + itrDraft.id + '/update').set(bearer(admin)).send({ status: 'processing', fee: 0 }).expect(409)
    await t.api().post('/api/admin/itr-filings/' + itrDraft.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ACK12345', fee: 0 }).expect(409)

    // Staff cannot override missing docs; super admin requires valid reason and logs audit
    await t.api().post('/api/admin/itr-filings/' + itrDraft.id + '/update').set(bearer(staffTok)).send({ status: 'filed', filedRef: 'ACK12345', fee: 0, overrideMissingDocs: true, overrideReason: 'Verified offline' }).expect(403)
    await t.api().post('/api/admin/itr-filings/' + itrDraft.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ACK12345', fee: 0, overrideMissingDocs: true, overrideReason: 'no' }).expect(400)

    const overridden = (
      await t
        .api()
        .post('/api/admin/itr-filings/' + itrDraft.id + '/update')
        .set(bearer(admin))
        .send({ status: 'filed', filedRef: 'ACK12345', fee: 0, overrideMissingDocs: true, overrideReason: 'Physical documents verified by CA' })
        .expect(200)
    ).body.data
    assert.equal(overridden.status, 'filed')
    assert.ok(await AuditLog.exists({ action: 'itr.override_docs', entityId: itrDraft.id }))

    // Unquoted fee (null) cannot move to processing or filed even when docs are present
    const itrCompleteDraft = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Complete Docs Client',
          pan: 'CCCCC1234C',
          contactPhone: '9876511010',
          contactEmail: 'complete@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data
    const itrComplete = await fulfillAndSubmit(c.tok, '/api/client/itr-filings', itrCompleteDraft)
    await t.api().post('/api/admin/itr-filings/' + itrComplete.id + '/update').set(bearer(admin)).send({ status: 'processing' }).expect(409)
    await t.api().post('/api/admin/itr-filings/' + itrComplete.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ACK55555' }).expect(409)

    // New GST registration also enforces required checklist before submit/filing, while returns remain unaffected
    const gstDraft = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(c.tok))
        .send({ returnType: 'New GST registration', businessName: 'Guard Biz', contactPhone: '9876511010' })
        .expect(201)
    ).body.data
    assert.equal(gstDraft.status, 'draft')
    await t.api().post('/api/client/gst-filings/' + gstDraft.id + '/submit').set(bearer(c.tok)).expect(409)
    await t.api().post('/api/admin/gst-filings/' + gstDraft.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ARN00001', fee: 0 }).expect(409)
    await t.api().post('/api/admin/gst-filings/' + gstDraft.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ARN00001', fee: 0, overrideMissingDocs: true, overrideReason: 'Verified offline in office' }).expect(200)
    assert.ok(await AuditLog.exists({ action: 'gst.override_docs', entityId: gstDraft.id }))
  })

  test('Regression Findings 2, 3, 4, 7, 8, 9: doc replace/delete & safe file cleanup, fee=0 waived flow, concurrent checkout lock, search & concurrent doc create, max doc cap', async () => {
    const c = await client('9876511020', 'Kiran Joshi')
    const other = await client('9876511021', 'Stranger')

    // Finding 8: concurrent creation of same document requirement name produces distinct keys with 201
    const [d1, d2] = await Promise.all([
      t.api().post('/api/admin/documents').set(bearer(admin)).send({ name: 'Concurrent Cert', appliesTo: 'both', required: false }),
      t.api().post('/api/admin/documents').set(bearer(admin)).send({ name: 'Concurrent Cert', appliesTo: 'both', required: false }),
    ])
    assert.equal(d1.status, 201)
    assert.equal(d2.status, 201)
    assert.notEqual(d1.body.data.key, d2.body.data.key)

    // Create ITR draft & test Finding 2 (replaceDocId + DELETE + disk cleanup + cross-client block + locked guard)
    const itr = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Kiran Joshi',
          pan: 'KKKKK1234K',
          contactPhone: '9876511020',
          contactEmail: 'kiran@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data

    const up1 = (
      await t
        .api()
        .post('/api/client/itr-filings/' + itr.id + '/documents')
        .set(bearer(c.tok))
        .field('name', 'PAN Card')
        .field('requirementKey', 'pan-card')
        .attach('file', PNG, 'pan1.png')
        .expect(201)
    ).body.data
    const doc1Id = up1.docs[0].id
    const rawBefore = await ItrFiling.findOne({ number: itr.id }).lean()
    const oldDiskPath = path.resolve(t.uploadDir, 'private', rawBefore.docs[0].file.path)
    await fs.access(oldDiskPath) // exists on disk

    // Replace via replaceDocId
    const replaced = (
      await t
        .api()
        .post('/api/client/itr-filings/' + itr.id + '/documents')
        .set(bearer(c.tok))
        .field('name', 'PAN Card Clear')
        .field('requirementKey', 'pan-card')
        .field('replaceDocId', doc1Id)
        .attach('file', PNG, 'pan2.png')
        .expect(201)
    ).body.data
    assert.equal(replaced.docs.length, 1)
    assert.equal(replaced.docs[0].name, 'PAN Card Clear')
    await assert.rejects(() => fs.access(oldDiskPath)) // obsolete file deleted securely

    // Upload extra doc -> other client cannot delete -> owner deletes -> disk file removed
    const extraUp = (
      await t
        .api()
        .post('/api/client/itr-filings/' + itr.id + '/documents')
        .set(bearer(c.tok))
        .field('name', 'Wrong Extra')
        .attach('file', PNG, 'extra.png')
        .expect(201)
    ).body.data
    const extraId = extraUp.docs.find((d) => d.name === 'Wrong Extra').id
    const extraDiskPath = path.resolve(t.uploadDir, 'private', (await ItrFiling.findOne({ number: itr.id }).lean()).docs.find((d) => String(d._id) === extraId).file.path)
    await t.api().delete('/api/client/itr-filings/' + itr.id + '/documents/' + extraId).set(bearer(other.tok)).expect(404)
    const afterDel = (await t.api().delete('/api/client/itr-filings/' + itr.id + '/documents/' + extraId).set(bearer(c.tok)).expect(200)).body.data
    assert.ok(!afterDel.docs.some((d) => d.id === extraId))
    await assert.rejects(() => fs.access(extraDiskPath))

    // Fulfill remaining required docs & submit
    await fulfillAndSubmit(c.tok, '/api/client/itr-filings', afterDel)

    // Finding 7: Admin ITR search accepts both "AY 2026-27" and "2026-27"
    const sAyPrefix = (await t.api().get('/api/admin/itr-filings?status=all&q=' + encodeURIComponent('AY 2026-27')).set(bearer(admin)).expect(200)).body.data
    assert.equal(sAyPrefix.length, 1)
    assert.equal(sAyPrefix[0].id, itr.id)

    // Finding 3: Zero-fee waived flow works end-to-end without checkout
    const waived = (await t.api().post('/api/admin/itr-filings/' + itr.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 0 }).expect(200)).body.data
    assert.equal(waived.feeWaived, true)
    assert.equal(waived.fee.total, 0)
    await t.api().post('/api/admin/itr-filings/' + itr.id + '/update').set(bearer(admin)).send({ status: 'fee_pending' }).expect(409)
    await t.api().post('/api/client/itr-filings/' + itr.id + '/checkout').set(bearer(c.tok)).expect(409)
    await t.api().post('/api/admin/itr-filings/' + itr.id + '/update').set(bearer(admin)).send({ status: 'processing' }).expect(200)
    const filedWaived = (await t.api().post('/api/admin/itr-filings/' + itr.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ACKWAIVED01' }).expect(200)).body.data
    assert.equal(filedWaived.status, 'filed')
    assert.equal(await Payment.countDocuments({ purpose: 'itr' }), 0)

    // Locked after filed: cannot upload or delete
    await t.api().post('/api/client/itr-filings/' + itr.id + '/documents').set(bearer(c.tok)).attach('file', PNG, 'late.png').expect(409)
    await t.api().delete('/api/client/itr-filings/' + itr.id + '/documents/' + filedWaived.docs[0].id).set(bearer(c.tok)).expect(409)

    // Finding 4 & 9: Concurrent checkout creates single open Payment + Finding 9 max 15 doc cap + GST business/client search
    const gstDraft = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(c.tok))
        .send({ returnType: 'New GST registration', businessName: 'Kiran Unique Traders', contactPhone: '9876511020' })
        .expect(201)
    ).body.data
    const gstSub = await fulfillAndSubmit(c.tok, '/api/client/gst-filings', gstDraft)

    // Fill up to 15 docs, verify 16th returns 409
    let curCount = gstSub.docs.length
    while (curCount < 15) {
      const u = (await t.api().post('/api/client/gst-filings/' + gstSub.id + '/documents').set(bearer(c.tok)).field('name', 'Extra ' + curCount).attach('file', PNG, 'x.png').expect(201)).body.data
      curCount = u.docs.length
    }
    await t.api().post('/api/client/gst-filings/' + gstSub.id + '/documents').set(bearer(c.tok)).field('name', 'Extra 16').attach('file', PNG, 'x16.png').expect(409)

    // Admin GST search finds by businessName and client name
    const gstSearchBiz = (await t.api().get('/api/admin/gst-filings?status=all&q=' + encodeURIComponent('Unique Traders')).set(bearer(admin)).expect(200)).body.data
    assert.equal(gstSearchBiz.length, 1)
    const gstSearchClient = (await t.api().get('/api/admin/gst-filings?status=all&q=' + encodeURIComponent('Kiran Joshi')).set(bearer(admin)).expect(200)).body.data
    assert.equal(gstSearchClient.length, 1)

    // Concurrent checkout on GST & ITR produces exactly ONE open Payment and reuses orderId
    await t.api().post('/api/admin/gst-filings/' + gstSub.id + '/update').set(bearer(admin)).send({ status: 'in_review', fee: 750 }).expect(200)
    const gstObj = await GstFiling.findOne({ number: gstSub.id }).lean()
    const [co1, co2, co3] = await Promise.all([
      t.api().post('/api/client/gst-filings/' + gstSub.id + '/checkout').set(bearer(c.tok)),
      t.api().post('/api/client/gst-filings/' + gstSub.id + '/checkout').set(bearer(c.tok)),
      t.api().post('/api/client/gst-filings/' + gstSub.id + '/checkout').set(bearer(c.tok)),
    ])
    for (const r of [co1, co2, co3]) assert.ok([200, 201].includes(r.status))
    assert.equal(co1.body.data.payment.id, co2.body.data.payment.id)
    assert.equal(co2.body.data.payment.id, co3.body.data.payment.id)
    assert.equal(await Payment.countDocuments({ gstFiling: gstObj._id, status: 'created' }), 1)

    // Expired order is transitioned cleanly and replaced by a new Payment
    await Payment.updateOne({ number: co1.body.data.payment.id }, { $set: { expiresAt: new Date(Date.now() - 60000) } })
    const renewed = (await t.api().post('/api/client/gst-filings/' + gstSub.id + '/checkout').set(bearer(c.tok)).expect(201)).body.data
    assert.notEqual(renewed.payment.id, co1.body.data.payment.id)
    assert.equal((await Payment.findOne({ number: co1.body.data.payment.id }).lean()).status, 'expired')
  })

  test('Regression Audit Fixes: draft protection, persistent super-admin docOverride across checkout/filing, and atomic replace/delete concurrency', async () => {
    await createAdmin({ email: 'staff2@test.local', role: 'staff' })
    const staffTok = (await loginAdmin(t, 'staff2@test.local')).token
    const c = await client('9876511030', 'Audit Fix Client')

    // 1. Draft protection: admin/staff cannot move draft to in_review or documents_needed without override; closing draft is allowed
    const draft1 = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Audit Fix Client',
          pan: 'DDDDD1234D',
          contactPhone: '9876511030',
          contactEmail: 'auditfix@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data
    await t.api().post('/api/admin/itr-filings/' + draft1.id + '/update').set(bearer(staffTok)).send({ status: 'in_review' }).expect(409)
    await t.api().post('/api/admin/itr-filings/' + draft1.id + '/update').set(bearer(admin)).send({ status: 'documents_needed' }).expect(409)
    const closedDraft = (await t.api().post('/api/admin/itr-filings/' + draft1.id + '/update').set(bearer(staffTok)).send({ status: 'closed', note: 'Abandoned draft' }).expect(200)).body.data
    assert.equal(closedDraft.status, 'closed')

    // 2. Super-admin override on incomplete ITR (fee > 0) auto-creates SupportTicket, persists docOverride, unlocks /checkout and subsequent filing
    const draft2 = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Audit Fix Client',
          pan: 'EEEEE1234E',
          contactPhone: '9876511030',
          contactEmail: 'auditfix@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data
    const ovItr = (
      await t
        .api()
        .post('/api/admin/itr-filings/' + draft2.id + '/update')
        .set(bearer(admin))
        .send({ status: 'fee_pending', fee: 1000, overrideMissingDocs: true, overrideReason: 'Client shared papers in branch' })
        .expect(200)
    ).body.data
    assert.match(ovItr.ticket, /^HD-\d+$/)
    assert.equal(ovItr.docOverride.reason, 'Client shared papers in branch')
    assert.ok(ovItr.missingRequiredDocs.length > 0, 'override must not mark missing docs as uploaded')

    const coItr = (await t.api().post('/api/client/itr-filings/' + draft2.id + '/checkout').set(bearer(c.tok)).expect(201)).body.data
    await paySandbox(c.tok, coItr)
    // Post-payment document deletion is blocked cleanly
    const extraPaid = (await t.api().post('/api/client/itr-filings/' + draft2.id + '/documents').set(bearer(c.tok)).field('name', 'Extra').attach('file', PNG, 'ex.png').expect(201)).body.data
    await t.api().delete('/api/client/itr-filings/' + draft2.id + '/documents/' + extraPaid.docs[0].id).set(bearer(c.tok)).expect(409)
    await t.api().post('/api/admin/itr-filings/' + draft2.id + '/update').set(bearer(admin)).send({ status: 'processing' }).expect(200)
    const filedOvItr = (await t.api().post('/api/admin/itr-filings/' + draft2.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ACKOV2026' }).expect(200)).body.data
    assert.equal(filedOvItr.status, 'filed')

    // 3. Super-admin override on GST New Registration with fee > 0 also unlocks /checkout -> pay -> filed
    const gstDraft2 = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(c.tok))
        .send({ returnType: 'New GST registration', businessName: 'Override GST Biz', contactPhone: '9876511030' })
        .expect(201)
    ).body.data
    await t.api().post('/api/admin/gst-filings/' + gstDraft2.id + '/update').set(bearer(admin)).send({ status: 'in_review' }).expect(409)
    const ovGst = (
      await t
        .api()
        .post('/api/admin/gst-filings/' + gstDraft2.id + '/update')
        .set(bearer(admin))
        .send({ status: 'in_review', fee: 600, overrideMissingDocs: true, overrideReason: 'Verified physical docs' })
        .expect(200)
    ).body.data
    assert.match(ovGst.ticket, /^HD-\d+$/)
    assert.equal(ovGst.docOverride.reason, 'Verified physical docs')
    const coGst = (await t.api().post('/api/client/gst-filings/' + gstDraft2.id + '/checkout').set(bearer(c.tok)).expect(201)).body.data
    await paySandbox(c.tok, coGst)
    const filedGst = (await t.api().post('/api/admin/gst-filings/' + gstDraft2.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ARNOV0001' }).expect(200)).body.data
    assert.equal(filedGst.status, 'filed')

    // 4. Concurrent replaceDocId vs DELETE never resurrects/duplicates, and concurrent replace=true never exceeds 15 docs
    const gstRace = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(c.tok))
        .send({ returnType: 'GSTR-3B', gstin: '23AAAAA1111A1Z5', period: 'Dec 2026' })
        .expect(201)
    ).body.data
    const up0 = (await t.api().post('/api/client/gst-filings/' + gstRace.id + '/documents').set(bearer(c.tok)).field('name', 'Doc 0').attach('file', PNG, 'd0.png').expect(201)).body.data
    const targetId = up0.docs[0].id
    const [repRes, delRes] = await Promise.all([
      t.api().post('/api/client/gst-filings/' + gstRace.id + '/documents').set(bearer(c.tok)).field('name', 'Replaced').field('replaceDocId', targetId).attach('file', PNG, 'rep.png'),
      t.api().delete('/api/client/gst-filings/' + gstRace.id + '/documents/' + targetId).set(bearer(c.tok)),
    ])
    // Whichever committed second must see the mutation conflict or missing doc rather than duplicating/resurrecting
    assert.ok((repRes.status === 201 && delRes.status !== 200) || (delRes.status === 200 && repRes.status !== 201))
    const afterRace = (await t.api().get('/api/client/gst-filings/' + gstRace.id).set(bearer(c.tok)).expect(200)).body.data
    assert.equal(afterRace.docs.length, delRes.status === 200 ? 0 : 1)

    // Fill up to 14 docs and race 2 parallel replace=true uploads for different new requirementKeys
    let cnt = afterRace.docs.length
    while (cnt < 14) {
      const u = (await t.api().post('/api/client/gst-filings/' + gstRace.id + '/documents').set(bearer(c.tok)).field('name', 'Pad ' + cnt).attach('file', PNG, 'p.png').expect(201)).body.data
      cnt = u.docs.length
    }
    const [p1, p2] = await Promise.all([
      t.api().post('/api/client/gst-filings/' + gstRace.id + '/documents').set(bearer(c.tok)).field('name', 'Key A').field('requirementKey', 'key-a').field('replace', 'true').attach('file', PNG, 'a.png'),
      t.api().post('/api/client/gst-filings/' + gstRace.id + '/documents').set(bearer(c.tok)).field('name', 'Key B').field('requirementKey', 'key-b').field('replace', 'true').attach('file', PNG, 'b.png'),
    ])
    assert.equal([p1.status, p2.status].filter((s) => s === 201).length, 1)
    assert.equal((await t.api().get('/api/client/gst-filings/' + gstRace.id).set(bearer(c.tok)).expect(200)).body.data.docs.length, 15)
  })

  test('Per-feature pricing & platform charges: settings, meta, GST & ITR defaults snapshot, checkout, invoice, and checkMoney', async () => {
    await t
      .api()
      .patch('/api/admin/settings')
      .set(bearer(admin))
      .send({
        gstPlatformFee: 50,
        gstFees: { 'GSTR-3B': 500, 'New GST registration': 1400 },
        itrPlatformFee: 99,
        itrFees: { 'Salaried / Pension (ITR-1)': 499 },
      })
      .expect(200)

    const meta = (await t.api().get('/api/meta').expect(200)).body.data
    assert.equal(meta.gstPricing.platformFee, 50)
    assert.equal(meta.gstPricing.fees['GSTR-3B'], 500)
    assert.equal(meta.itrPricing.platformFee, 99)
    assert.equal(meta.itrPricing.fees['Salaried / Pension (ITR-1)'], 499)

    const c = await client('9876511044', 'Pricing Client')

    // 1. GSTR-3B picks up default 500 + platform 50 = 550; 18% GST = 99 -> total 649
    const gst = (
      await t
        .api()
        .post('/api/client/gst-filings')
        .set(bearer(c.tok))
        .send({ returnType: 'GSTR-3B', gstin: '23BBBBB1111B1Z5', period: 'Jan 2027' })
        .expect(201)
    ).body.data
    assert.deepEqual(gst.fee, { fee: 500, platformFee: 50, gst: 99, total: 649, gstPercent: 18 })

    // 2. ITR-1 picks up default 499 + platform 99 = 598; 18% GST = 107.64 -> total 705.64
    const itrDraft = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send({
          assessmentYear: '2026-27',
          filingType: 'Salaried / Pension (ITR-1)',
          applicantName: 'Pricing Client',
          pan: 'PQRST1234Z',
          contactPhone: '9876511044',
          contactEmail: 'pricing@example.com',
          incomeSources: ['Salary'],
          annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
        })
        .expect(201)
    ).body.data
    assert.deepEqual(itrDraft.fee, { fee: 499, platformFee: 99, gst: 107.64, total: 705.64, gstPercent: 18 })

    // Changing settings later does not mutate existing application snapshots
    await t
      .api()
      .patch('/api/admin/settings')
      .set(bearer(admin))
      .send({ gstPlatformFee: 200, itrPlatformFee: 300, itrFees: { 'Salaried / Pension (ITR-1)': 999 } })
      .expect(200)

    const itrFetched = (await t.api().get('/api/client/itr-filings/' + itrDraft.id).set(bearer(c.tok)).expect(200)).body.data
    assert.deepEqual(itrFetched.fee, { fee: 499, platformFee: 99, gst: 107.64, total: 705.64, gstPercent: 18 })

    // Submit ITR with required docs and pay
    const itrSub = await fulfillAndSubmit(c.tok, '/api/client/itr-filings', itrDraft)
    const coItr = (await t.api().post('/api/client/itr-filings/' + itrSub.id + '/checkout').set(bearer(c.tok)).expect(201)).body.data
    assert.equal(coItr.gateway.amount, 70564)
    await paySandbox(c.tok, coItr)

    // Pay GST as well
    const coGst = (await t.api().post('/api/client/gst-filings/' + gst.id + '/checkout').set(bearer(c.tok)).expect(201)).body.data
    assert.equal(coGst.gateway.amount, 64900)
    await paySandbox(c.tok, coGst)

    // Invoice PDF generates cleanly for both
    const invLink = (await t.api().get('/api/payments/' + coItr.payment.id + '/invoice-link').set(bearer(c.tok)).expect(200)).body.data
    const pdfRes = await t.api().get(invLink.path).expect(200)
    assert.equal(pdfRes.headers['content-type'], 'application/pdf')

    // Money ledger check passes with zero discrepancies
    const { checkMoney } = await import('../src/modules/payments/moneyCheck.js')
    assert.deepEqual((await checkMoney()).problems, [])
  })
})
