import crypto from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { withTransaction } from '../../config/db.js'
import { validate } from '../../middleware/validate.js'
import { requireAdmin, requireUser } from '../../middleware/auth.js'
import { singleImage } from '../../middleware/upload.js'
import { AppError, badRequest, conflict, forbidden, notFound } from '../../utils/errors.js'
import { created, escapeRegex, ok, pageArgs, pageMeta } from '../../utils/http.js'
import { toPaise, toRupees, twoDp } from '../../utils/money.js'
import { sendPrivate } from '../../providers/storage/privateFiles.js'
import { gateway, paymentsEnabled } from '../../providers/payments/index.js'
import { toAdmins, toUser } from '../../realtime/io.js'
import { audit } from '../audit/audit.service.js'
import { nextSeq } from '../common/counter.model.js'
import { defaultServiceFeePaise, getSettings } from '../settings/settings.service.js'
import { filingTotal } from '../pricing/pricing.js'
import { offerAmounts, pickOffer } from '../offers/offer.service.js'
import { User } from '../users/user.model.js'
import { Payment } from '../payments/payment.models.js'
import { cancelOpenForItr, paymentView, refundPayment } from '../payments/payment.service.js'
import { SupportMessage, SupportTicket } from '../support/support.models.js'
import { notifyAdmins, notifyUser } from '../notifications/notifications.js'
import { snapshotChecklistFor } from '../documents/documentRequirement.service.js'
import { FILING_MAX_DOCS, deleteFilingDoc, hasDocOverride, missingRequiredDocs, replaceOrAddFilingDoc, startLockedFilingCheckout } from '../documents/filingHelpers.js'
import { ITR_CAPITAL_GAINS_TYPES, ITR_FILING_TYPES, ITR_INCOME_RANGES, ITR_INCOME_SOURCES, ITR_STATUS, ITR_TAX_REGIMES, ItrFiling } from './itrfiling.models.js'
import { evaluateItrEligibility } from './itrEligibility.js'

const numberParam = z.object({ number: z.string().regex(/^ITR-\d{4,9}$/, 'Invalid ITR request') })
const MAX_DOCS = FILING_MAX_DOCS
const iso = (d) => (d ? new Date(d).toISOString() : null)
const STATUS_TEXT = {
  draft: 'Draft',
  requested: 'Requested',
  in_review: 'In review',
  documents_needed: 'Documents needed',
  fee_pending: 'Fee pending',
  paid: 'Paid',
  processing: 'Processing',
  filed: 'Filed',
  closed: 'Closed',
}

export function itrView(g, settings) {
  const gstBp = settings?.gstBp ?? 1800
  const paidAmt = g.paidAt && g.paidPayment?.amounts
  const feePaise = paidAmt ? paidAmt.feePaise : g.feePaise
  const platformFeePaise = paidAmt ? (paidAmt.platformFeePaise ?? 0) : (g.platformFeePaise ?? 0)
  const discountPaise = paidAmt ? (paidAmt.discountPaise ?? 0) : 0
  const effectiveGstBp = paidAmt ? (g.paidPayment.rates?.gstBp ?? gstBp) : gstBp
  const t = feePaise != null ? filingTotal({ feePaise, platformFeePaise, discountPaise, gstBp: effectiveGstBp }) : null
  const refunded = g.paidPayment?.status === 'refunded'
  const missing = missingRequiredDocs(g)
  return {
    id: g.number,
    assessmentYear: g.assessmentYear,
    filingType: g.filingType,
    applicantName: g.applicantName,
    pan: g.pan,
    contactPhone: g.contactPhone,
    contactEmail: g.contactEmail,
    incomeSources: g.incomeSources ?? [],
    capitalGainsType: g.capitalGainsType ?? 'unsure',
    eligibility: evaluateItrEligibility({
      assessmentYear: g.assessmentYear,
      filingType: g.filingType,
      incomeSources: g.incomeSources ?? [],
      annualIncomeRange: g.annualIncomeRange,
      capitalGainsType: g.capitalGainsType,
    }),
    annualIncomeRange: g.annualIncomeRange,
    taxRegime: g.taxRegime ?? 'unsure',
    note: g.note ?? '',
    docChecklist: (g.docChecklist ?? []).map((c) => ({
      key: c.key,
      name: c.name,
      description: c.description ?? '',
      required: !!c.required,
      order: c.order ?? 0,
    })),
    missingRequiredDocs: missing,
    docOverride: g.docOverride?.at ? { reason: g.docOverride.reason || '', at: iso(g.docOverride.at) } : null,
    docs: (g.docs ?? []).map((d) => ({
      id: String(d._id),
      name: d.name ?? '',
      requirementKey: d.requirementKey || null,
      at: iso(d.createdAt),
    })),
    status: g.status,
    fee: t
      ? {
          fee: toRupees(t.feePaise),
          platformFee: toRupees(t.platformFeePaise),
          ...(discountPaise > 0 ? { discount: toRupees(discountPaise) } : {}),
          gst: toRupees(t.gstPaise),
          total: toRupees(t.totalPaise),
          gstPercent: effectiveGstBp / 100,
        }
      : null,
    offer: paidAmt && g.paidPayment?.offer?.title ? { title: g.paidPayment.offer.title, code: g.paidPayment.offer.code ?? null, kind: g.paidPayment.offer.kind } : null,
    feeWaived: g.feePaise === 0 && (g.platformFeePaise ?? 0) === 0 && !g.paidAt,
    paid: !!g.paidAt && !refunded,
    refunded,
    paidAt: iso(g.paidAt),
    filedRef: g.filedRef || null,
    ticket: g.ticketNumber ?? null,
    events: (g.events ?? []).map((e) => ({ status: e.status, at: iso(e.at), note: e.note ?? null })),
    createdAt: iso(g.createdAt),
  }
}

function notify(g) {
  toUser(g.user, 'itr:update', { number: g.number })
  toAdmins('itr:update', { number: g.number })
}

async function withTicket(g) {
  const [t, p] = await Promise.all([
    g.ticket ? SupportTicket.findById(g.ticket).select('number').lean() : null,
    g.payment ? Payment.findById(g.payment).select('status amounts rates offer').lean() : null,
  ])
  return Object.assign(g, { ticketNumber: t?.number ?? null, paidPayment: p })
}

/* ================================================================== client & advocate */

function itrRoutesFor(role) {
  const r = Router()
  r.use(requireUser(role))

  const own = async (req) => {
    const g = await ItrFiling.findOne({ number: req.valid.params.number, user: req.auth.id })
    if (!g) throw notFound('ITR application')
    return g
  }

  r.get(
    '/',
    validate({ query: z.object({ status: z.enum([...ITR_STATUS, 'all']).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }),
    async (req, res) => {
      const q = req.valid.query
      const pg = pageArgs({ limit: 100, ...q })
      const filter = { user: req.auth.id, ...(q.status && q.status !== 'all' ? { status: q.status } : {}) }
      const [list, total, settings] = await Promise.all([
        ItrFiling.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit),
        ItrFiling.countDocuments(filter),
        getSettings(),
      ])
      ok(res, await Promise.all(list.map(async (g) => itrView(await withTicket(g), settings))), pageMeta(pg, total))
    },
  )

  r.post(
    '/',
    validate({
      body: z.object({
        assessmentYear: z.string().trim().regex(/^\d{4}-\d{2}$/, 'Choose a valid assessment year (e.g. 2026-27)'),
        filingType: z.enum(ITR_FILING_TYPES).default('Salaried / Pension (ITR-1)'),
        applicantName: z.string().trim().min(2, 'Enter applicant full name').max(120),
        pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid 10-character PAN (e.g. ABCDE1234F)'),
        contactPhone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'),
        contactEmail: z.string().trim().toLowerCase().email('Enter a valid email address').max(120),
        incomeSources: z.array(z.enum(ITR_INCOME_SOURCES)).min(1, 'Select at least one income source').max(ITR_INCOME_SOURCES.length),
        capitalGainsType: z.enum(ITR_CAPITAL_GAINS_TYPES).default('unsure'),
        annualIncomeRange: z.enum(ITR_INCOME_RANGES),
        taxRegime: z.enum(ITR_TAX_REGIMES).default('unsure'),
        note: z.string().trim().max(1000).default(''),
      }),
    }),
    async (req, res) => {
      const b = req.valid.body
      const incomeSources = [...new Set(b.incomeSources)]
      const capitalGainsType = incomeSources.includes('Capital Gains') ? b.capitalGainsType : 'unsure'
      const elig = evaluateItrEligibility({ ...b, incomeSources, capitalGainsType })
      if (!elig.eligible) throw new AppError(400, elig.code || 'INCOMPATIBLE_INCOME_SOURCES', elig.error, { recommendedFilingTypes: elig.recommendedFilingTypes })
      const [docChecklist, settings] = await Promise.all([snapshotChecklistFor('itr'), getSettings()])
      const defaultFee = defaultServiceFeePaise(settings.itrTypeFees, b.filingType)
      const defaultPlatform = settings.itrPlatformFeePaise ?? 0
      const needsDocs = docChecklist.some((c) => c.required)
      const g = await withTransaction(async (session) => {
        const number = 'ITR-' + (await nextSeq('itrFiling', 1000, session))
        let ticketId = undefined
        if (!needsDocs) {
          const tnum = 'HD-' + (await nextSeq('supportTicket', 1000, session))
          const [t] = await SupportTicket.create(
            [{ number: tnum, user: req.auth.id, role, topic: 'itr', subject: 'ITR AY ' + b.assessmentYear + ' · ' + b.pan + ' (' + number + ')', ref: number }],
            { session },
          )
          await SupportMessage.create(
            [{ ticket: t._id, from: 'system', kind: 'text', text: 'ITR application ' + number + ' (AY ' + b.assessmentYear + ') received. Our team reviews your details, sets the fee, and replies here.' }],
            { session },
          )
          ticketId = t._id
        }
        const initialStatus = needsDocs ? 'draft' : 'requested'
        const [doc] = await ItrFiling.create(
          [
            {
              number,
              user: req.auth.id,
              ...b,
              incomeSources,
              capitalGainsType,
              docChecklist,
              feePaise: defaultFee,
              platformFeePaise: defaultPlatform,
              status: initialStatus,
              ticket: ticketId,
              events: [{ status: initialStatus, at: new Date(), ...(needsDocs ? { note: 'Draft created; upload required documents to submit' } : {}) }],
            },
          ],
          { session },
        )
        return doc
      })
      if (!needsDocs) {
        notify(g)
        notifyAdmins('New ITR application ' + g.number, 'AY ' + b.assessmentYear + ' · ' + b.filingType, { kind: 'itr', id: g.number })
      }
      created(res, itrView(await withTicket(g), settings))
    },
  )

  r.patch(
    '/:number',
    validate({
      params: numberParam,
      body: z.object({
        assessmentYear: z.string().trim().regex(/^\d{4}-\d{2}$/, 'Choose a valid assessment year (e.g. 2026-27)').optional(),
        filingType: z.enum(ITR_FILING_TYPES).optional(),
        applicantName: z.string().trim().min(2, 'Enter applicant full name').max(120).optional(),
        pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid 10-character PAN (e.g. ABCDE1234F)').optional(),
        contactPhone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number').optional(),
        contactEmail: z.string().trim().toLowerCase().email('Enter a valid email address').max(120).optional(),
        incomeSources: z.array(z.enum(ITR_INCOME_SOURCES)).min(1, 'Select at least one income source').max(ITR_INCOME_SOURCES.length).optional(),
        capitalGainsType: z.enum(ITR_CAPITAL_GAINS_TYPES).optional(),
        annualIncomeRange: z.enum(ITR_INCOME_RANGES).optional(),
        taxRegime: z.enum(ITR_TAX_REGIMES).optional(),
        note: z.string().trim().max(1000).optional(),
      }),
    }),
    async (req, res) => {
      const g = await own(req)
      if (g.status !== 'draft') throw conflict('Only draft applications can be edited', 'ALREADY_SUBMITTED')
      const b = req.valid.body
      const incomeSources = b.incomeSources ? [...new Set(b.incomeSources)] : [...(g.incomeSources ?? [])]
      const assessmentYear = b.assessmentYear ?? g.assessmentYear
      const filingType = b.filingType ?? g.filingType
      const annualIncomeRange = b.annualIncomeRange ?? g.annualIncomeRange
      const capitalGainsType = incomeSources.includes('Capital Gains') ? (b.capitalGainsType ?? g.capitalGainsType ?? 'unsure') : 'unsure'
      const elig = evaluateItrEligibility({ assessmentYear, filingType, incomeSources, annualIncomeRange, capitalGainsType })
      if (!elig.eligible) throw new AppError(400, elig.code || 'INCOMPATIBLE_INCOME_SOURCES', elig.error, { recommendedFilingTypes: elig.recommendedFilingTypes })
      const settings = await getSettings()
      const set = {
        ...(b.assessmentYear !== undefined ? { assessmentYear } : {}),
        ...(b.filingType !== undefined ? { filingType } : {}),
        ...(b.applicantName !== undefined ? { applicantName: b.applicantName } : {}),
        ...(b.pan !== undefined ? { pan: b.pan } : {}),
        ...(b.contactPhone !== undefined ? { contactPhone: b.contactPhone } : {}),
        ...(b.contactEmail !== undefined ? { contactEmail: b.contactEmail } : {}),
        ...(b.incomeSources !== undefined ? { incomeSources } : {}),
        capitalGainsType,
        ...(b.annualIncomeRange !== undefined ? { annualIncomeRange } : {}),
        ...(b.taxRegime !== undefined ? { taxRegime: b.taxRegime } : {}),
        ...(b.note !== undefined ? { note: b.note } : {}),
      }
      if (b.filingType !== undefined && b.filingType !== g.filingType && !g.paidAt && !g.docOverride) {
        set.feePaise = defaultServiceFeePaise(settings.itrTypeFees, filingType)
        set.platformFeePaise = settings.itrPlatformFeePaise ?? 0
      }
      const upd = await ItrFiling.findOneAndUpdate({ _id: g._id, status: 'draft' }, { $set: set }, { new: true })
      if (!upd) throw conflict('Only draft applications can be edited', 'ALREADY_SUBMITTED')
      notify(upd)
      ok(res, itrView(await withTicket(upd), settings))
    },
  )

  r.post('/:number/submit', validate({ params: numberParam }), async (req, res) => {
    const g = await own(req)
    if (g.status !== 'draft') throw conflict('This application has already been submitted', 'ALREADY_SUBMITTED')
    const elig = evaluateItrEligibility({
      assessmentYear: g.assessmentYear,
      filingType: g.filingType,
      incomeSources: g.incomeSources,
      annualIncomeRange: g.annualIncomeRange,
      capitalGainsType: g.capitalGainsType,
    })
    if (!elig.eligible) throw new AppError(400, elig.code || 'INCOMPATIBLE_INCOME_SOURCES', elig.error, { recommendedFilingTypes: elig.recommendedFilingTypes })
    const missing = missingRequiredDocs(g)
    if (missing.length) throw conflict('Upload required documents before submitting: ' + missing.map((m) => m.name).join(', '), 'INCOMPLETE_DOCUMENTS')
    const upd = await withTransaction(async (session) => {
      const fresh = await ItrFiling.findOne({ _id: g._id, status: 'draft' }).session(session)
      if (!fresh) throw conflict('This application has already been submitted', 'ALREADY_SUBMITTED')
      const freshMissing = missingRequiredDocs(fresh)
      if (freshMissing.length) throw conflict('Upload required documents before submitting: ' + freshMissing.map((m) => m.name).join(', '), 'INCOMPLETE_DOCUMENTS')
      let ticketId = fresh.ticket
      if (!ticketId) {
        const tnum = 'HD-' + (await nextSeq('supportTicket', 1000, session))
        const [t] = await SupportTicket.create(
          [{ number: tnum, user: req.auth.id, role, topic: 'itr', subject: 'ITR AY ' + fresh.assessmentYear + ' · ' + fresh.pan + ' (' + fresh.number + ')', ref: fresh.number }],
          { session },
        )
        await SupportMessage.create(
          [{ ticket: t._id, from: 'system', kind: 'text', text: 'ITR application ' + fresh.number + ' (AY ' + fresh.assessmentYear + ') received. Our team reviews your details, sets the fee, and replies here.' }],
          { session },
        )
        ticketId = t._id
      }
      return ItrFiling.findByIdAndUpdate(
        fresh._id,
        { $set: { status: 'requested', ticket: ticketId }, $push: { events: { status: 'requested', at: new Date(), note: 'Submitted for review' } } },
        { new: true, session },
      )
    })
    notify(upd)
    notifyAdmins('New ITR application ' + upd.number, 'AY ' + upd.assessmentYear + ' · ' + upd.filingType, { kind: 'itr', id: upd.number })
    ok(res, itrView(await withTicket(upd), await getSettings()))
  })

  r.get('/:number', validate({ params: numberParam }), async (req, res) => ok(res, itrView(await withTicket(await own(req)), await getSettings())))

  r.post('/:number/documents', validate({ params: numberParam }), singleImage('file'), async (req, res) => {
    const g = await own(req)
    if (['filed', 'closed'].includes(g.status)) throw conflict('This application is closed')
    const name = String(req.body?.name ?? '').trim().slice(0, 80)
    const requirementKey = String(req.body?.requirementKey ?? '').trim().slice(0, 60)
    const replaceDocId = String(req.body?.replaceDocId ?? '').trim()
    const replaceReq = req.body?.replace === 'true' || req.body?.replace === true
    if (replaceDocId && !/^[a-f0-9]{24}$/.test(replaceDocId)) throw badRequest('Invalid document id')

    const upd = await replaceOrAddFilingDoc({
      Model: ItrFiling,
      filingId: g._id,
      userId: req.auth.id,
      file: req.file,
      name,
      requirementKey,
      replaceDocId,
      replaceReq,
      maxDocs: MAX_DOCS,
      entityLabel: 'ITR application',
    })
    notify(upd)
    created(res, itrView(await withTicket(upd), await getSettings()))
  })

  r.delete('/:number/documents/:did', validate({ params: numberParam.extend({ did: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const g = await own(req)
    const upd = await deleteFilingDoc({
      Model: ItrFiling,
      filingId: g._id,
      userId: req.auth.id,
      docId: req.valid.params.did,
      entityLabel: 'ITR application',
    })
    notify(upd)
    notifyAdmins('New ITR application ' + upd.number, 'AY ' + upd.assessmentYear + ' · ' + upd.filingType, { kind: 'itr', id: upd.number })
    ok(res, itrView(await withTicket(upd), await getSettings()))
  })

  r.get('/:number/documents/:did', validate({ params: numberParam.extend({ did: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const g = await own(req)
    const d = g.docs.id(req.valid.params.did)
    if (!d) throw notFound('Document')
    await sendPrivate(res, d.file)
  })

  /** Preview ITR fee totals with an optional coupon (or best auto-offer). */
  r.get('/:number/checkout', validate({ params: numberParam, query: z.object({ code: z.string().trim().max(20).optional() }) }), async (req, res) => {
    const g = await own(req)
    if (g.status === 'draft') throw conflict('Submit your application before paying', 'DRAFT_APPLICATION')
    if (missingRequiredDocs(g).length && !hasDocOverride(g)) throw conflict('Required documents are missing', 'INCOMPLETE_DOCUMENTS')
    if (g.feePaise == null) throw conflict('Our team has not set the fee yet', 'NO_FEE')
    if (g.feePaise === 0 && (g.platformFeePaise ?? 0) === 0) throw conflict('Fee is waived; no payment required', 'FEE_WAIVED')
    if (g.paidAt) throw conflict('Already paid', 'ALREADY_PAID')
    if (g.status === 'closed') throw conflict('This application is closed')
    const settings = await getSettings()
    const eligiblePaise = g.feePaise + (g.platformFeePaise ?? 0)
    const openIds = await Payment.find({ itrFiling: g._id, status: 'created' }).distinct('_id')
    const offer = await pickOffer({ code: req.valid.query.code || undefined, userId: req.auth.id, role, scope: 'itr', category: g.filingType, feePaise: eligiblePaise, ignorePaymentIds: openIds })
    const oa = offer ? offerAmounts(offer, eligiblePaise) : { discountPaise: 0 }
    const t = filingTotal({ feePaise: g.feePaise, platformFeePaise: g.platformFeePaise ?? 0, discountPaise: oa.discountPaise, gstBp: settings.gstBp })
    ok(res, {
      bill: {
        fee: toRupees(t.feePaise),
        platformFee: toRupees(t.platformFeePaise),
        discount: toRupees(t.discountPaise),
        base: toRupees(t.basePaise),
        gst: toRupees(t.gstPaise),
        total: toRupees(t.totalPaise),
        gstPercent: settings.gstBp / 100,
      },
      offer: offer ? { title: offer.title, code: offer.code ?? null, kind: offer.kind, auto: !!offer.autoApply } : null,
    })
  })

  /** Pay the fee set by the admin (service charge + platform charge - discount + GST). */
  r.post('/:number/checkout', validate({ params: numberParam, body: z.object({ code: z.string().trim().max(20).optional() }).optional().default({}) }), async (req, res) => {
    const g = await own(req)
    if (g.status === 'draft') throw conflict('Submit your application before paying', 'DRAFT_APPLICATION')
    if (missingRequiredDocs(g).length && !hasDocOverride(g)) throw conflict('Required documents are missing', 'INCOMPLETE_DOCUMENTS')
    if (g.feePaise == null) throw conflict('Our team has not set the fee yet', 'NO_FEE')
    if (g.feePaise === 0 && (g.platformFeePaise ?? 0) === 0) throw conflict('Fee is waived; no payment required', 'FEE_WAIVED')
    if (g.paidAt) throw conflict('Already paid', 'ALREADY_PAID')
    if (g.status === 'closed') throw conflict('This application is closed')
    const settings = await getSettings()
    const baseCheck = filingTotal({ feePaise: g.feePaise, platformFeePaise: g.platformFeePaise ?? 0, gstBp: settings.gstBp })
    if (baseCheck.totalPaise <= 0) throw conflict('Fee is waived; no payment required', 'FEE_WAIVED')
    const provider = paymentsEnabled() ? gateway() : null
    const { payment, reused, zeroPay } = await startLockedFilingCheckout({
      Model: ItrFiling,
      filingId: g._id,
      userId: req.auth.id,
      role,
      purpose: 'itr',
      category: g.filingType,
      filingField: 'itrFiling',
      filingNumber: g.number,
      feePaise: g.feePaise,
      platformFeePaise: g.platformFeePaise ?? 0,
      gstBp: settings.gstBp,
      code: req.valid.body?.code || undefined,
      provider,
      createPaymentNumber: () => 'PAY-' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase(),
    })
    const pc = !zeroPay && provider ? provider.publicConfig() : null
    res.status(reused ? 200 : 201).json({
      success: true,
      data: {
        payment: paymentView(payment),
        gateway: pc ? { provider: pc.provider, keyId: pc.keyId ?? null, orderId: payment.orderId, amount: payment.amounts.totalPaise, currency: 'INR' } : null,
      },
    })
  })

  return r
}

export const clientItrRoutes = () => itrRoutesFor('client')
export const advocateItrRoutes = () => itrRoutesFor('advocate')

/* ================================================================== admin */

export function adminItrRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get(
    '/',
    validate({ query: z.object({ status: z.enum([...ITR_STATUS, 'open', 'all']).default('open'), q: z.string().trim().max(40).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }),
    async (req, res) => {
      const q = req.valid.query
      const pg = pageArgs({ limit: 25, ...q })
      const f =
        q.status === 'all'
          ? {}
          : q.status === 'open'
            ? { status: { $in: ['requested', 'in_review', 'documents_needed', 'fee_pending', 'paid', 'processing'] } }
            : { status: q.status }
      if (q.q) {
        const re = new RegExp(escapeRegex(q.q), 'i')
        const ayNorm = q.q.replace(/^ay\s+/i, '').trim()
        const ayRe = ayNorm ? new RegExp(escapeRegex(ayNorm), 'i') : re
        const matchingUsers = await User.find({ $or: [{ name: re }, { phone: re }] }).distinct('_id')
        f.$or = [
          { number: re },
          { pan: new RegExp(escapeRegex(q.q.toUpperCase()), 'i') },
          { assessmentYear: ayRe },
          { applicantName: re },
          { incomeSources: re },
          ...(matchingUsers.length ? [{ user: { $in: matchingUsers } }] : []),
        ]
      }
      const [items, total, settings] = await Promise.all([
        ItrFiling.find(f).sort({ updatedAt: q.status === 'open' ? 1 : -1 }).skip(pg.skip).limit(pg.limit).populate('user', 'name phone'),
        ItrFiling.countDocuments(f),
        getSettings(),
      ])
      ok(
        res,
        await Promise.all(
          items.map(async (g) => ({
            ...itrView(await withTicket(g), settings),
            client: g.user?.name || g.applicantName || 'Client',
            clientPhone: g.user?.phone ?? null,
          })),
        ),
        pageMeta(pg, total),
      )
    },
  )

  r.get('/:number', validate({ params: numberParam }), async (req, res) => {
    const g = await ItrFiling.findOne({ number: req.valid.params.number })
    if (!g) throw notFound('ITR application')
    const [u, p, settings] = await Promise.all([
      User.findById(g.user).select('name phone email').lean(),
      g.payment ? Payment.findById(g.payment).lean() : null,
      getSettings(),
    ])
    ok(res, {
      ...itrView(await withTicket(g), settings),
      client: { id: String(g.user), name: u?.name || g.applicantName || '', phone: u?.phone || g.contactPhone || '', email: u?.email || g.contactEmail || '' },
      payment: p ? paymentView(p) : null,
    })
  })

  r.get('/:number/documents/:did', validate({ params: numberParam.extend({ did: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const g = await ItrFiling.findOne({ number: req.valid.params.number })
    const d = g?.docs.id(req.valid.params.did)
    if (!d) throw notFound('Document')
    await sendPrivate(res, d.file)
  })

  /** Move the application forward: set the fee, request documents, start processing, mark filed (with ARN), or close. */
  r.post(
    '/:number/update',
    validate({
      params: numberParam,
      body: z
        .object({
          status: z.enum(ITR_STATUS),
          fee: z.number().min(0).max(1_000_000).refine(twoDp, 'Use at most two decimal places').optional(),
          platformFee: z.number().min(0).max(1_000_000).refine(twoDp, 'Use at most two decimal places').optional(),
          filedRef: z.string().trim().max(40).optional(),
          note: z.string().trim().max(500).optional(),
          overrideMissingDocs: z.boolean().optional(),
          overrideReason: z.string().trim().max(300).optional(),
        })
        .refine((b) => b.status !== 'filed' || (b.filedRef && b.filedRef.length >= 5), { message: 'Enter the filing acknowledgement number', path: ['filedRef'] }),
    }),
    async (req, res) => {
      const b = req.valid.body
      if (b.status === 'draft') throw badRequest('Cannot move an application back to draft')
      const upd = await withTransaction(async (session) => {
        const g = await ItrFiling.findOne({ number: req.valid.params.number }).session(session)
        if (!g) throw notFound('ITR application')
        if (g.status === 'closed') throw conflict('This application is closed')
        const missing = missingRequiredDocs(g)
        const docBlocked = missing.length > 0 && !hasDocOverride(g)
        const needsGate = ['fee_pending', 'paid', 'processing', 'filed'].includes(b.status)
        let didOverride = false
        if ((g.status === 'draft' && b.status !== 'closed') || (docBlocked && needsGate)) {
          if (b.overrideMissingDocs) {
            if (req.auth.role !== 'super_admin') throw forbidden('Only a super admin can override missing documents')
            if (!b.overrideReason || b.overrideReason.length < 5) throw badRequest('Provide an override reason (at least 5 characters)')
            didOverride = true
          } else {
            throw conflict(
              g.status === 'draft' ? 'Client has not submitted this draft yet' : 'Required documents are missing: ' + missing.map((m) => m.name).join(', '),
              g.status === 'draft' ? 'DRAFT_APPLICATION' : 'INCOMPLETE_DOCUMENTS',
            )
          }
        }
        const feeInputChanged = b.fee !== undefined || b.platformFee !== undefined
        const effectiveFee = b.fee !== undefined ? toPaise(b.fee) : g.feePaise
        const effectivePlatform = b.platformFee !== undefined ? toPaise(b.platformFee) : (b.fee === 0 ? 0 : (g.platformFeePaise ?? 0))
        const effectiveTotal = effectiveFee == null ? null : effectiveFee + effectivePlatform
        if (feeInputChanged && g.paidAt) throw conflict('The fee is already paid and cannot change', 'ALREADY_PAID')
        if (effectiveTotal == null && ['fee_pending', 'paid', 'processing', 'filed'].includes(b.status)) {
          throw conflict('Set a fee (or 0 to waive) before proceeding', 'NO_FEE')
        }
        if (b.status === 'fee_pending' && effectiveTotal <= 0) throw conflict('Fee is waived (₹0); move to processing or filed instead', 'FEE_WAIVED')
        if (b.status === 'paid' && !g.paidAt) throw conflict('Wait for the client payment to complete', 'NOT_PAID')
        if ((b.status === 'processing' || b.status === 'filed') && effectiveTotal > 0 && !g.paidAt) {
          throw conflict('The client has not paid the fee yet', 'NOT_PAID')
        }
        if (feeInputChanged || b.status === 'closed' || b.status === 'filed') {
          await cancelOpenForItr(session, g._id, 'ITR application updated by admin')
        }
        let ticketId = g.ticket
        if (g.status === 'draft' && didOverride && !ticketId) {
          const tnum = 'HD-' + (await nextSeq('supportTicket', 1000, session))
          const [t] = await SupportTicket.create(
            [{ number: tnum, user: g.user, role: 'client', topic: 'itr', subject: 'ITR AY ' + g.assessmentYear + ' · ' + g.pan + ' (' + g.number + ')', ref: g.number }],
            { session },
          )
          await SupportMessage.create(
            [{ ticket: t._id, from: 'system', kind: 'text', text: 'ITR application ' + g.number + ' (AY ' + g.assessmentYear + ') opened by admin override.' }],
            { session },
          )
          ticketId = t._id
        }
        const set = { status: b.status }
        if (ticketId && !g.ticket) set.ticket = ticketId
        if (didOverride) set.docOverride = { reason: b.overrideReason, by: req.auth.id, at: new Date() }
        if (b.fee !== undefined) set.feePaise = toPaise(b.fee)
        if (b.platformFee !== undefined || b.fee === 0) set.platformFeePaise = effectivePlatform
        if (b.filedRef) set.filedRef = b.filedRef
        const feeText = feeInputChanged
          ? effectiveTotal === 0
            ? 'Fee waived (₹0)'
            : effectivePlatform > 0 && effectiveFee != null
              ? 'Fee set: ₹' + toRupees(effectiveFee) + ' + platform ₹' + toRupees(effectivePlatform)
              : 'Fee set: ₹' + toRupees(effectiveFee ?? 0)
          : undefined
        const pushEvents = [{ status: b.status, at: new Date(), note: b.note ?? feeText }]
        if (didOverride) pushEvents.unshift({ status: 'override', at: new Date(), note: 'Document override: ' + b.overrideReason })
        const doc = await ItrFiling.findByIdAndUpdate(
          g._id,
          { $set: set, $push: { events: { $each: pushEvents } } },
          { new: true, session },
        )
        if (ticketId) {
          const feeMsg = feeInputChanged
            ? effectiveTotal === 0
              ? ' · Fee waived (₹0)'
              : ' · Fee ₹' + toRupees(effectiveTotal ?? 0) + ' + GST. Pay it in the app to proceed.'
            : ''
          const text =
            'Status: ' +
            STATUS_TEXT[b.status] +
            feeMsg +
            (b.filedRef ? ' · Acknowledgement ' + b.filedRef : '') +
            (b.note ? ' · ' + b.note : '')
          await SupportMessage.create([{ ticket: ticketId, from: 'system', kind: 'text', text }], { session })
          await SupportTicket.updateOne({ _id: ticketId }, { $set: { status: b.status === 'closed' ? 'closed' : 'answered', userUnread: true, lastMessageAt: new Date() } }, { session })
        }
        if (didOverride) {
          await audit(req, { action: 'itr.override_docs', entityType: 'ItrFiling', entityId: g.number, after: { missing: missing.map((m) => m.key), reason: b.overrideReason } }, session)
        }
        await audit(req, { action: 'itr.' + b.status, entityType: 'ItrFiling', entityId: g.number, after: b }, session)
        return { doc, feeChanged: feeInputChanged, effectiveTotal }
      })
      notify(upd.doc)
      const feeNote = upd.feeChanged ? (upd.effectiveTotal === 0 ? '. Fee waived.' : '. Fee: ₹' + toRupees(upd.effectiveTotal ?? 0) + ' + GST.') : ''
      notifyUser(
        upd.doc.user,
        'ITR application ' + upd.doc.number,
        STATUS_TEXT[b.status] + feeNote + (b.note ? ' ' + b.note : ''),
        { kind: 'itr', id: upd.doc.number },
      )
      ok(res, itrView(await withTicket(upd.doc), await getSettings()))
    },
  )

  /** Refund a paid ITR fee and close the application. Super admin; audited. */
  r.post('/:number/refund', requireAdmin('super_admin'), validate({ params: numberParam, body: z.object({ reason: z.string().trim().min(5).max(300) }) }), async (req, res) => {
    const g = await ItrFiling.findOne({ number: req.valid.params.number })
    if (!g?.payment) throw conflict('Nothing was paid on this application', 'NOT_PAID')
    if (g.status === 'closed') throw conflict('This application is already closed', 'BAD_STATE')
    const p = await Payment.findById(g.payment)
    if (!p) throw notFound('Payment')
    await refundPayment(p, {
      adminId: req.auth.id,
      reason: req.valid.body.reason,
      onBeforeGateway: async (session) => {
        await ItrFiling.updateOne(
          { _id: g._id, status: { $ne: 'closed' } },
          { $set: { status: 'closed' }, $push: { events: { status: 'closed', at: new Date(), note: 'Fee refunded: ' + req.valid.body.reason } } },
          { session },
        )
      },
    })
    const upd = await ItrFiling.findById(g._id)
    await audit(req, { action: 'itr.refunded', entityType: 'ItrFiling', entityId: g.number, after: { reason: req.valid.body.reason } })
    notify(upd)
    notifyUser(g.user, 'ITR fee refunded', 'The fee for ' + g.number + ' is being refunded: ' + req.valid.body.reason, { kind: 'itr', id: g.number })
    ok(res, itrView(await withTicket(upd), await getSettings()))
  })

  return r
}
