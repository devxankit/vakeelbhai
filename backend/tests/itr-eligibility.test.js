import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PNG, bearer, clearDb, createAdmin, loginAdmin, loginUser, startTestServer } from './helpers.js'

let t
let admin
before(async () => (t = await startTestServer({ PAYMENT_PROVIDER: 'sandbox' })))
after(async () => t?.stop())
beforeEach(async () => {
  await clearDb()
  await createAdmin()
  admin = (await loginAdmin(t)).token
})

const { ItrFiling } = await import('../src/modules/itrfiling/itrfiling.models.js')
const { SupportTicket } = await import('../src/modules/support/support.models.js')
const { evaluateItrEligibility } = await import('../src/modules/itrfiling/itrEligibility.js')
const { evaluateItrEligibility: evaluateFrontendEligibility } = await import('../../frontend/src/lib/itrEligibility.js')

async function client(phone = '9876522001', name = 'Rohan Mehta') {
  const s = await loginUser(t, phone, 'client')
  await t.api().patch('/api/client/profile').set(bearer(s.accessToken)).send({ name, email: phone + '@example.com', city: 'Indore', state: 'Madhya Pradesh' }).expect(200)
  return { id: s.user.id, tok: s.accessToken }
}

const basePayload = (overrides = {}) => ({
  assessmentYear: '2026-27',
  filingType: 'Salaried / Pension (ITR-1)',
  applicantName: 'Rohan Mehta',
  pan: 'ABCDE1234F',
  contactPhone: '9876522001',
  contactEmail: 'rohan@example.com',
  incomeSources: ['Salary'],
  annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
  taxRegime: 'unsure',
  note: '',
  ...overrides,
})

describe('ITR income source multi-selection & AY-aware eligibility validation', () => {
  test('1. Rejects empty incomeSources array (no selection)', async () => {
    const c = await client()
    const res = await t.api().post('/api/client/itr-filings').set(bearer(c.tok)).send(basePayload({ incomeSources: [] })).expect(422)
    assert.equal(res.body.success, false)
  })

  test('2. Salary-only and Salary + House Property + Other Income on ITR-1 succeed and show appropriate checks', async () => {
    const c = await client()
    const salaryOnly = (await t.api().post('/api/client/itr-filings').set(bearer(c.tok)).send(basePayload()).expect(201)).body.data
    assert.deepEqual(salaryOnly.incomeSources, ['Salary'])
    assert.equal(salaryOnly.eligibility.eligible, true)
    assert.equal(salaryOnly.eligibility.requiresAdditionalChecks, false)

    const salaryHouse = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send(basePayload({ incomeSources: ['Salary', 'House Property', 'Other Income'] }))
        .expect(201)
    ).body.data
    assert.deepEqual(salaryHouse.incomeSources, ['Salary', 'House Property', 'Other Income'])
    assert.equal(salaryHouse.eligibility.eligible, true)
    assert.equal(salaryHouse.eligibility.requiresAdditionalChecks, true)
    assert.ok(salaryHouse.eligibility.additionalChecks.some((x) => /two house properties/i.test(x)))

    // Admin detail & search also show all selected income sources
    const adminDetail = (await t.api().get('/api/admin/itr-filings/' + salaryHouse.id).set(bearer(admin)).expect(200)).body.data
    assert.deepEqual(adminDetail.incomeSources, ['Salary', 'House Property', 'Other Income'])
  })

  test('3. Salary + Capital Gains respects AY 2026-27 Sec 112A <= 1.25L exception and rejects STCG/above-1.25L and pre-2025 AY', async () => {
    const c = await client('9876522002', 'Priya Nair')

    // Confirmed Section 112A LTCG <= 1.25L in AY 2026-27 is ELIGIBLE for ITR-1
    const eligibleCg = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send(basePayload({ contactPhone: '9876522002', incomeSources: ['Salary', 'Capital Gains'], capitalGainsType: 'ltcg_112a_upto_125k' }))
        .expect(201)
    ).body.data
    assert.equal(eligibleCg.capitalGainsType, 'ltcg_112a_upto_125k')
    assert.equal(eligibleCg.eligibility.eligible, true)
    assert.ok(eligibleCg.eligibility.additionalChecks.some((x) => /112A/i.test(x)))

    // STCG / property / crypto / > 1.25L LTCG with ITR-1 is REJECTED (guides to ITR-2)
    const badCg = await t
      .api()
      .post('/api/client/itr-filings')
      .set(bearer(c.tok))
      .send(basePayload({ contactPhone: '9876522002', incomeSources: ['Salary', 'Capital Gains'], capitalGainsType: 'other_or_above_125k' }))
      .expect(400)
    assert.equal(badCg.body.error.code, 'INCOMPATIBLE_INCOME_SOURCES')
    assert.ok(badCg.body.error.details.recommendedFilingTypes.includes('Capital Gains / Multiple Properties (ITR-2)'))

    // AY 2024-25 had no 112A exception in ITR-1 -> REJECTED regardless
    const oldAyCg = await t
      .api()
      .post('/api/client/itr-filings')
      .set(bearer(c.tok))
      .send(basePayload({ contactPhone: '9876522002', assessmentYear: '2024-25', incomeSources: ['Salary', 'Capital Gains'], capitalGainsType: 'ltcg_112a_upto_125k' }))
      .expect(400)
    assert.equal(oldAyCg.body.error.code, 'INCOMPATIBLE_INCOME_SOURCES')

    // Same income sources on ITR-2 succeed cleanly
    const itr2Cg = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send(
          basePayload({
            contactPhone: '9876522002',
            filingType: 'Capital Gains / Multiple Properties (ITR-2)',
            incomeSources: ['Salary', 'Capital Gains'],
            capitalGainsType: 'other_or_above_125k',
          }),
        )
        .expect(201)
    ).body.data
    assert.deepEqual(itr2Cg.incomeSources, ['Salary', 'Capital Gains'])

    // Admin search matches income source too
    const foundCg = (await t.api().get('/api/admin/itr-filings?status=all&q=' + encodeURIComponent('Capital Gains')).set(bearer(admin)).expect(200)).body.data
    assert.ok(foundCg.some((x) => x.id === eligibleCg.id))
    assert.ok(foundCg.some((x) => x.id === itr2Cg.id))
  })

  test('4. Rejects Business / Profession and Freelance / Consultancy with ITR-1 and ITR-2, and non-business with ITR-3/ITR-4', async () => {
    const c = await client('9876522003', 'Vikram Joshi')

    // Business / Profession + ITR-1 -> 400
    const bizItr1 = await t.api().post('/api/client/itr-filings').set(bearer(c.tok)).send(basePayload({ incomeSources: ['Business / Profession'] })).expect(400)
    assert.equal(bizItr1.body.error.code, 'INCOMPATIBLE_INCOME_SOURCES')

    // Freelance / Consultancy + ITR-1 -> 400
    const freeItr1 = await t
      .api()
      .post('/api/client/itr-filings')
      .set(bearer(c.tok))
      .send(basePayload({ incomeSources: ['Salary', 'Freelance / Consultancy'] }))
      .expect(400)
    assert.equal(freeItr1.body.error.code, 'INCOMPATIBLE_INCOME_SOURCES')

    // Business / Profession + ITR-2 -> 400
    const bizItr2 = await t
      .api()
      .post('/api/client/itr-filings')
      .set(bearer(c.tok))
      .send(basePayload({ filingType: 'Capital Gains / Multiple Properties (ITR-2)', incomeSources: ['Salary', 'Business / Profession'] }))
      .expect(400)
    assert.equal(bizItr2.body.error.code, 'INCOMPATIBLE_INCOME_SOURCES')

    // Salary-only + ITR-4 -> 400
    const salItr4 = await t
      .api()
      .post('/api/client/itr-filings')
      .set(bearer(c.tok))
      .send(basePayload({ filingType: 'Presumptive Business / Freelancer (ITR-4)', incomeSources: ['Salary'] }))
      .expect(400)
    assert.equal(salItr4.body.error.code, 'INCOMPATIBLE_INCOME_SOURCES')

    // Salary-only + ITR-3 -> 400
    const salItr3 = await t
      .api()
      .post('/api/client/itr-filings')
      .set(bearer(c.tok))
      .send(basePayload({ filingType: 'Business / Profession (ITR-3)', incomeSources: ['Salary'] }))
      .expect(400)
    assert.equal(salItr3.body.error.code, 'INCOMPATIBLE_INCOME_SOURCES')

    // "Other / Not sure" permits combined sources for CA review
    const otherCat = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send(basePayload({ filingType: 'Other / Not sure', incomeSources: ['Salary', 'Freelance / Consultancy', 'Capital Gains'] }))
        .expect(201)
    ).body.data
    assert.deepEqual(otherCat.incomeSources, ['Salary', 'Freelance / Consultancy', 'Capital Gains'])
    assert.equal(otherCat.eligibility.requiresAdditionalChecks, true)
  })

  test('5. Draft save, reopen, multi-select edit/deselect, and submit-time revalidation', async () => {
    const c = await client('9876522004', 'Kavita Sharma')
    const draft = (
      await t
        .api()
        .post('/api/client/itr-filings')
        .set(bearer(c.tok))
        .send(
          basePayload({
            contactPhone: '9876522004',
            filingType: 'Business / Profession (ITR-3)',
            incomeSources: ['Salary', 'Business / Profession', 'House Property'],
          }),
        )
        .expect(201)
    ).body.data
    assert.equal(draft.status, 'draft')

    // Reopen draft: all selected sources are preserved
    const reopened = (await t.api().get('/api/client/itr-filings/' + draft.id).set(bearer(c.tok)).expect(200)).body.data
    assert.deepEqual(reopened.incomeSources, ['Salary', 'Business / Profession', 'House Property'])

    // Invalid draft edit (deselecting to empty or setting incompatible ITR-1 with Business) is rejected
    await t.api().patch('/api/client/itr-filings/' + draft.id).set(bearer(c.tok)).send({ incomeSources: [] }).expect(422)
    await t.api().patch('/api/client/itr-filings/' + draft.id).set(bearer(c.tok)).send({ filingType: 'Salaried / Pension (ITR-1)' }).expect(400)

    // Valid draft edit: deselect Salary, keep Business / Profession + House Property, switch to ITR-4
    const updated = (
      await t
        .api()
        .patch('/api/client/itr-filings/' + draft.id)
        .set(bearer(c.tok))
        .send({
          filingType: 'Presumptive Business / Freelancer (ITR-4)',
          incomeSources: ['Business / Profession', 'House Property'],
        })
        .expect(200)
    ).body.data
    assert.deepEqual(updated.incomeSources, ['Business / Profession', 'House Property'])
    assert.equal(updated.filingType, 'Presumptive Business / Freelancer (ITR-4)')

    // Re-fetching confirms persisted update
    const afterReopen = (await t.api().get('/api/client/itr-filings/' + draft.id).set(bearer(c.tok)).expect(200)).body.data
    assert.deepEqual(afterReopen.incomeSources, ['Business / Profession', 'House Property'])

    // Even if a legacy/corrupted draft in MongoDB has an incompatible combination, /submit blocks it
    await ItrFiling.updateOne({ number: draft.id }, { $set: { filingType: 'Salaried / Pension (ITR-1)' } })
    const badSubmit = await t.api().post('/api/client/itr-filings/' + draft.id + '/submit').set(bearer(c.tok)).expect(400)
    assert.equal(badSubmit.body.error.code, 'INCOMPATIBLE_INCOME_SOURCES')
  })

  test('6. Backend and frontend eligibility helpers produce identical decisions', () => {
    const matrix = [
      { assessmentYear: '2026-27', filingType: 'Salaried / Pension (ITR-1)', incomeSources: [], annualIncomeRange: '₹5 Lakh – ₹10 Lakh' },
      { assessmentYear: '2026-27', filingType: 'Salaried / Pension (ITR-1)', incomeSources: ['Salary'], annualIncomeRange: '₹5 Lakh – ₹10 Lakh' },
      { assessmentYear: '2026-27', filingType: 'Salaried / Pension (ITR-1)', incomeSources: ['Salary', 'House Property'], annualIncomeRange: 'Above ₹25 Lakh' },
      { assessmentYear: '2026-27', filingType: 'Salaried / Pension (ITR-1)', incomeSources: ['Salary', 'Capital Gains'], capitalGainsType: 'ltcg_112a_upto_125k' },
      { assessmentYear: '2026-27', filingType: 'Salaried / Pension (ITR-1)', incomeSources: ['Salary', 'Capital Gains'], capitalGainsType: 'other_or_above_125k' },
      { assessmentYear: '2024-25', filingType: 'Salaried / Pension (ITR-1)', incomeSources: ['Salary', 'Capital Gains'], capitalGainsType: 'ltcg_112a_upto_125k' },
      { assessmentYear: '2026-27', filingType: 'Salaried / Pension (ITR-1)', incomeSources: ['Freelance / Consultancy'] },
      { assessmentYear: '2026-27', filingType: 'Capital Gains / Multiple Properties (ITR-2)', incomeSources: ['Business / Profession'] },
      { assessmentYear: '2026-27', filingType: 'Presumptive Business / Freelancer (ITR-4)', incomeSources: ['Freelance / Consultancy', 'Capital Gains'], capitalGainsType: 'ltcg_112a_upto_125k' },
      { assessmentYear: '2026-27', filingType: 'Other / Not sure', incomeSources: ['Salary', 'Business / Profession', 'Capital Gains'] },
    ]
    for (const input of matrix) {
      assert.deepEqual(evaluateFrontendEligibility(input), evaluateItrEligibility(input))
    }
  })

  test('7. Advocate can file, upload docs, pay, invoice and track ITR using advocate endpoints with role isolation', async () => {
    const c = await client('9876522005', 'Client User')
    const advLogin = await loginUser(t, '9876522006', 'advocate')
    const advTok = advLogin.accessToken

    // Role isolation
    await t.api().get('/api/advocate/itr-filings').set(bearer(c.tok)).expect(403)
    await t.api().get('/api/advocate/document-requirements?service=itr').set(bearer(c.tok)).expect(403)
    await t.api().get('/api/client/itr-filings').set(bearer(advTok)).expect(403)

    // Advocate fetches dynamic ITR document requirements
    const docsReq = (await t.api().get('/api/advocate/document-requirements?service=itr').set(bearer(advTok)).expect(200)).body.data
    assert.ok(docsReq.length >= 1)

    // Incompatible advocate filing (Freelance + ITR-1) rejected
    await t
      .api()
      .post('/api/advocate/itr-filings')
      .set(bearer(advTok))
      .send(basePayload({ contactPhone: '9876522006', incomeSources: ['Freelance / Consultancy'] }))
      .expect(400)

    // Advocate creates valid ITR-4 draft
    const advDraft = (
      await t
        .api()
        .post('/api/advocate/itr-filings')
        .set(bearer(advTok))
        .send(
          basePayload({
            applicantName: 'Adv. Priya Sharma',
            contactPhone: '9876522006',
            contactEmail: 'priya@example.com',
            filingType: 'Presumptive Business / Freelancer (ITR-4)',
            incomeSources: ['Freelance / Consultancy', 'House Property'],
          }),
        )
        .expect(201)
    ).body.data
    assert.equal(advDraft.status, 'draft')

    // Fulfill required docs + submit via advocate endpoints
    for (const item of (advDraft.docChecklist ?? []).filter((d) => d.required)) {
      await t
        .api()
        .post('/api/advocate/itr-filings/' + advDraft.id + '/documents')
        .set(bearer(advTok))
        .field('name', item.name)
        .field('requirementKey', item.key)
        .attach('file', PNG, item.key + '.png')
        .expect(201)
    }
    const advSub = (await t.api().post('/api/advocate/itr-filings/' + advDraft.id + '/submit').set(bearer(advTok)).expect(200)).body.data
    assert.equal(advSub.status, 'requested')
    assert.match(advSub.ticket, /^HD-\d+$/)

    const ticketDoc = await SupportTicket.findOne({ number: advSub.ticket }).lean()
    assert.equal(ticketDoc.role, 'advocate')

    // Advocate can open own help desk ticket and list own ITRs; client cannot read advocate's ITR
    await t.api().get('/api/support/tickets/' + advSub.ticket).set(bearer(advTok)).expect(200)
    await t.api().get('/api/client/itr-filings/' + advDraft.id).set(bearer(c.tok)).expect(404)
    const advList = (await t.api().get('/api/advocate/itr-filings').set(bearer(advTok)).expect(200)).body.data
    assert.equal(advList.length, 1)

    // Admin quotes fee, advocate pays checkout & gets GST invoice, admin files
    await t.api().post('/api/admin/itr-filings/' + advDraft.id + '/update').set(bearer(admin)).send({ status: 'fee_pending', fee: 1200 }).expect(200)
    const co = (await t.api().post('/api/advocate/itr-filings/' + advDraft.id + '/checkout').set(bearer(advTok)).expect(201)).body.data
    const sg = (await t.api().post('/api/payments/' + co.payment.id + '/sandbox-pay').set(bearer(advTok)).expect(200)).body.data
    await t.api().post('/api/payments/' + co.payment.id + '/verify').set(bearer(advTok)).send(sg).expect(200)

    await t.api().get('/api/payments/' + co.payment.id + '/invoice').set(bearer(advTok)).expect(200)
    const filed = (await t.api().post('/api/admin/itr-filings/' + advDraft.id + '/update').set(bearer(admin)).send({ status: 'filed', filedRef: 'ACKADV2026' }).expect(200)).body.data
    assert.equal(filed.status, 'filed')
    assert.equal(filed.filedRef, 'ACKADV2026')
  })
})
