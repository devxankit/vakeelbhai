import crypto from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { withTransaction } from '../../config/db.js'
import { validate } from '../../middleware/validate.js'
import { requireAdmin, requireUser } from '../../middleware/auth.js'
import { singleImage } from '../../middleware/upload.js'
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js'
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
import { cancelOpenForGst, paymentView, refundPayment } from '../payments/payment.service.js'
import { SupportMessage, SupportTicket } from '../support/support.models.js'
import { notifyAdmins, notifyUser } from '../notifications/notifications.js'
import { snapshotChecklistFor } from '../documents/documentRequirement.service.js'
import { FILING_MAX_DOCS, deleteFilingDoc, hasDocOverride, missingRequiredDocs, replaceOrAddFilingDoc, startLockedFilingCheckout } from '../documents/filingHelpers.js'
import { GST_RETURN_TYPES, GST_STATUS, GstFiling } from './gstfiling.models.js'

const numberParam = z.object({ number: z.string().regex(/^GST-\d{4,9}$/, 'Invalid request') })
const MAX_DOCS = FILING_MAX_DOCS
const iso = (d) => (d ? new Date(d).toISOString() : null)
const STATUS_TEXT = { draft: 'Draft', requested: 'Requested', in_review: 'In review', documents_needed: 'Documents needed', filed: 'Filed', closed: 'Closed' }

export function gstView(g, settings) {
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
    returnType: g.returnType,
    gstin: g.gstin,
    businessName: g.businessName,
    period: g.period,
    contactPhone: g.contactPhone ?? '',
    contactEmail: g.contactEmail ?? '',
    note: g.note,
    docChecklist: (g.docChecklist ?? []).map((c) => ({
      key: c.key,
      name: c.name,
      description: c.description ?? '',
      required: !!c.required,
      order: c.order ?? 0,
    })),
    missingRequiredDocs: missing,
    docOverride: g.docOverride?.at ? { reason: g.docOverride.reason || '', at: iso(g.docOverride.at) } : null,
    docs: g.docs.map((d) => ({ id: String(d._id), name: d.name ?? '', requirementKey: d.requirementKey || null, at: iso(d.createdAt) })),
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
    events: g.events.map((e) => ({ status: e.status, at: iso(e.at), note: e.note ?? null })),
    createdAt: iso(g.createdAt),
  }
}

function notify(g) {
  toUser(g.user, 'gst:update', { number: g.number })
  toAdmins('gst:update', { number: g.number })
}

async function withTicket(g) {
  const [t, p] = await Promise.all([
    g.ticket ? SupportTicket.findById(g.ticket).select('number').lean() : null,
    g.payment ? Payment.findById(g.payment).select('status amounts rates offer').lean() : null,
  ])
  return Object.assign(g, { ticketNumber: t?.number ?? null, paidPayment: p })
}

/* ================================================================== client */

export function clientGstRoutes() {
  const r = Router()
  r.use(requireUser('client'))

  const own = async (req) => {
    const g = await GstFiling.findOne({ number: req.valid.params.number, user: req.auth.id })
    if (!g) throw notFound('GST request')
    return g
  }

  r.get('/', validate({ query: z.object({ status: z.enum([...GST_STATUS, 'all']).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }), async (req, res) => {
    const q = req.valid.query
    const pg = pageArgs({ limit: 100, ...q })
    const filter = { user: req.auth.id, ...(q.status && q.status !== 'all' ? { status: q.status } : {}) }
    const [list, total, settings] = await Promise.all([
      GstFiling.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit),
      GstFiling.countDocuments(filter),
      getSettings(),
    ])
    ok(res, await Promise.all(list.map(async (g) => gstView(await withTicket(g), settings))), pageMeta(pg, total))
  })

  r.post(
    '/',
    validate({
      body: z
        .object({
          returnType: z.enum(GST_RETURN_TYPES),
          gstin: z.union([z.literal(''), z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z0-9]{13}$/, 'Enter a valid 15-character GSTIN')]).default(''),
          businessName: z.string().trim().max(120).default(''),
          period: z.string().trim().max(40).default(''),
          contactPhone: z.union([z.literal(''), z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number')]).default(''),
          contactEmail: z.union([z.literal(''), z.string().trim().email('Enter a valid email address').max(120)]).default(''),
          note: z.string().trim().max(1000).default(''),
        })
        .refine((b) => b.returnType === 'New GST registration' || b.gstin, { message: 'Enter your GSTIN', path: ['gstin'] })
        .refine((b) => b.returnType !== 'New GST registration' || b.businessName.length >= 2, { message: 'Enter the business name', path: ['businessName'] })
        .refine((b) => b.returnType === 'New GST registration' || b.period.length >= 3, { message: 'Enter the return period, e.g. October 2026', path: ['period'] }),
    }),
    async (req, res) => {
      const b = req.valid.body
      const [docChecklist, settings] = await Promise.all([
        b.returnType === 'New GST registration' ? snapshotChecklistFor('gst') : Promise.resolve([]),
        getSettings(),
      ])
      const defaultFee = defaultServiceFeePaise(settings.gstTypeFees, b.returnType)
      const defaultPlatform = settings.gstPlatformFeePaise ?? 0
      const needsDocs = docChecklist.some((c) => c.required)
      const g = await withTransaction(async (session) => {
        const number = 'GST-' + (await nextSeq('gstFiling', 1000, session))
        let ticketId = undefined
        if (!needsDocs) {
          const tnum = 'HD-' + (await nextSeq('supportTicket', 1000, session))
          const [t] = await SupportTicket.create([{ number: tnum, user: req.auth.id, role: 'client', topic: 'gst', subject: b.returnType + (b.period ? ' · ' + b.period : '') + ' (' + number + ')', ref: number }], { session })
          await SupportMessage.create([{ ticket: t._id, from: 'system', kind: 'text', text: 'GST request ' + number + ' received. Our team reviews it, tells you the fee, and replies here.' }], { session })
          ticketId = t._id
        }
        const initialStatus = needsDocs ? 'draft' : 'requested'
        const [doc] = await GstFiling.create(
          [
            {
              number,
              user: req.auth.id,
              ...b,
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
        notifyAdmins('New GST request ' + g.number, b.returnType + (b.period ? ' · ' + b.period : ''), { kind: 'gst', id: g.number })
      }
      created(res, gstView(await withTicket(g), settings))
    },
  )

  r.post('/:number/submit', validate({ params: numberParam }), async (req, res) => {
    const g = await own(req)
    if (g.status !== 'draft') throw conflict('This request has already been submitted', 'ALREADY_SUBMITTED')
    const missing = missingRequiredDocs(g)
    if (missing.length) throw conflict('Upload required documents before submitting: ' + missing.map((m) => m.name).join(', '), 'INCOMPLETE_DOCUMENTS')
    const upd = await withTransaction(async (session) => {
      const fresh = await GstFiling.findOne({ _id: g._id, status: 'draft' }).session(session)
      if (!fresh) throw conflict('This request has already been submitted', 'ALREADY_SUBMITTED')
      const freshMissing = missingRequiredDocs(fresh)
      if (freshMissing.length) throw conflict('Upload required documents before submitting: ' + freshMissing.map((m) => m.name).join(', '), 'INCOMPLETE_DOCUMENTS')
      let ticketId = fresh.ticket
      if (!ticketId) {
        const tnum = 'HD-' + (await nextSeq('supportTicket', 1000, session))
        const [t] = await SupportTicket.create([{ number: tnum, user: req.auth.id, role: 'client', topic: 'gst', subject: fresh.returnType + (fresh.period ? ' · ' + fresh.period : '') + ' (' + fresh.number + ')', ref: fresh.number }], { session })
        await SupportMessage.create([{ ticket: t._id, from: 'system', kind: 'text', text: 'GST request ' + fresh.number + ' received. Our team reviews it, tells you the fee, and replies here.' }], { session })
        ticketId = t._id
      }
      return GstFiling.findByIdAndUpdate(
        fresh._id,
        { $set: { status: 'requested', ticket: ticketId }, $push: { events: { status: 'requested', at: new Date(), note: 'Submitted for review' } } },
        { new: true, session },
      )
    })
    notify(upd)
    notifyAdmins('New GST request ' + upd.number, upd.returnType + (upd.period ? ' · ' + upd.period : ''), { kind: 'gst', id: upd.number })
    ok(res, gstView(await withTicket(upd), await getSettings()))
  })

  r.get('/:number', validate({ params: numberParam }), async (req, res) => ok(res, gstView(await withTicket(await own(req)), await getSettings())))

  r.post('/:number/documents', validate({ params: numberParam }), singleImage('file'), async (req, res) => {
    const g = await own(req)
    if (['filed', 'closed'].includes(g.status)) throw conflict('This request is closed')
    const name = String(req.body?.name ?? '').trim().slice(0, 80)
    const requirementKey = String(req.body?.requirementKey ?? '').trim().slice(0, 60)
    const replaceDocId = String(req.body?.replaceDocId ?? '').trim()
    const replaceReq = req.body?.replace === 'true' || req.body?.replace === true
    if (replaceDocId && !/^[a-f0-9]{24}$/.test(replaceDocId)) throw badRequest('Invalid document id')

    const upd = await replaceOrAddFilingDoc({
      Model: GstFiling,
      filingId: g._id,
      userId: req.auth.id,
      file: req.file,
      name,
      requirementKey,
      replaceDocId,
      replaceReq,
      maxDocs: MAX_DOCS,
      entityLabel: 'GST request',
    })
    notify(upd)
    created(res, gstView(await withTicket(upd), await getSettings()))
  })

  r.delete('/:number/documents/:did', validate({ params: numberParam.extend({ did: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const g = await own(req)
    const upd = await deleteFilingDoc({
      Model: GstFiling,
      filingId: g._id,
      userId: req.auth.id,
      docId: req.valid.params.did,
      entityLabel: 'GST request',
    })
    notify(upd)
    notifyAdmins('New GST request ' + upd.number, upd.returnType + (upd.period ? ' · ' + upd.period : ''), { kind: 'gst', id: upd.number })
    ok(res, gstView(await withTicket(upd), await getSettings()))
  })

  r.get('/:number/documents/:did', validate({ params: numberParam.extend({ did: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const g = await own(req)
    const d = g.docs.id(req.valid.params.did)
    if (!d) throw notFound('Document')
    await sendPrivate(res, d.file)
  })

  /** Preview GST fee totals with an optional coupon (or best auto-offer). */
  r.get('/:number/checkout', validate({ params: numberParam, query: z.object({ code: z.string().trim().max(20).optional() }) }), async (req, res) => {
    const g = await own(req)
    if (g.status === 'draft') throw conflict('Submit your application before paying', 'DRAFT_APPLICATION')
    if (missingRequiredDocs(g).length && !hasDocOverride(g)) throw conflict('Required documents are missing', 'INCOMPLETE_DOCUMENTS')
    if (g.feePaise == null) throw conflict('Our team has not set the fee yet', 'NO_FEE')
    if (g.feePaise === 0 && (g.platformFeePaise ?? 0) === 0) throw conflict('Fee is waived; no payment required', 'FEE_WAIVED')
    if (g.paidAt) throw conflict('Already paid', 'ALREADY_PAID')
    if (g.status === 'closed') throw conflict('This request is closed')
    const settings = await getSettings()
    const eligiblePaise = g.feePaise + (g.platformFeePaise ?? 0)
    const openIds = await Payment.find({ gstFiling: g._id, status: 'created' }).distinct('_id')
    const offer = await pickOffer({ code: req.valid.query.code || undefined, userId: req.auth.id, role: 'client', scope: 'gst', category: g.returnType, feePaise: eligiblePaise, ignorePaymentIds: openIds })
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

  /** Pay the fee the team set (service charge + platform charge - discount + GST). */
  r.post('/:number/checkout', validate({ params: numberParam, body: z.object({ code: z.string().trim().max(20).optional() }).optional().default({}) }), async (req, res) => {
    const g = await own(req)
    if (g.status === 'draft') throw conflict('Submit your application before paying', 'DRAFT_APPLICATION')
    if (missingRequiredDocs(g).length && !hasDocOverride(g)) throw conflict('Required documents are missing', 'INCOMPLETE_DOCUMENTS')
    if (g.feePaise == null) throw conflict('Our team has not set the fee yet', 'NO_FEE')
    if (g.feePaise === 0 && (g.platformFeePaise ?? 0) === 0) throw conflict('Fee is waived; no payment required', 'FEE_WAIVED')
    if (g.paidAt) throw conflict('Already paid', 'ALREADY_PAID')
    if (g.status === 'closed') throw conflict('This request is closed')
    const settings = await getSettings()
    const baseCheck = filingTotal({ feePaise: g.feePaise, platformFeePaise: g.platformFeePaise ?? 0, gstBp: settings.gstBp })
    if (baseCheck.totalPaise <= 0) throw conflict('Fee is waived; no payment required', 'FEE_WAIVED')
    const provider = paymentsEnabled() ? gateway() : null
    const { payment, reused, zeroPay } = await startLockedFilingCheckout({
      Model: GstFiling,
      filingId: g._id,
      userId: req.auth.id,
      role: 'client',
      purpose: 'gst',
      category: g.returnType,
      filingField: 'gstFiling',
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

/* ================================================================== admin */

export function adminGstRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get('/', validate({ query: z.object({ status: z.enum([...GST_STATUS, 'open', 'all']).default('open'), q: z.string().trim().max(40).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }), async (req, res) => {
    const q = req.valid.query
    const pg = pageArgs({ limit: 25, ...q })
    const f = q.status === 'all' ? {} : q.status === 'open' ? { status: { $in: ['requested', 'in_review', 'documents_needed'] } } : { status: q.status }
    if (q.q) {
      const re = new RegExp(escapeRegex(q.q), 'i')
      const matchingUsers = await User.find({ $or: [{ name: re }, { phone: re }] }).distinct('_id')
      f.$or = [
        { number: re },
        { gstin: new RegExp(escapeRegex(q.q.toUpperCase()), 'i') },
        { businessName: re },
        ...(matchingUsers.length ? [{ user: { $in: matchingUsers } }] : []),
      ]
    }
    const [items, total, settings] = await Promise.all([GstFiling.find(f).sort({ updatedAt: q.status === 'open' ? 1 : -1 }).skip(pg.skip).limit(pg.limit).populate('user', 'name phone'), GstFiling.countDocuments(f), getSettings()])
    ok(res, await Promise.all(items.map(async (g) => ({ ...gstView(await withTicket(g), settings), client: g.user?.name || 'Client', clientPhone: g.user?.phone ?? null }))), pageMeta(pg, total))
  })

  r.get('/:number', validate({ params: numberParam }), async (req, res) => {
    const g = await GstFiling.findOne({ number: req.valid.params.number })
    if (!g) throw notFound('GST request')
    const u = await User.findById(g.user).select('name phone email').lean()
    const p = g.payment ? await Payment.findById(g.payment).lean() : null
    ok(res, { ...gstView(await withTicket(g), await getSettings()), client: { id: String(g.user), name: u?.name ?? '', phone: u?.phone ?? '', email: u?.email ?? '' }, payment: p ? paymentView(p) : null })
  })

  r.get('/:number/documents/:did', validate({ params: numberParam.extend({ did: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const g = await GstFiling.findOne({ number: req.valid.params.number })
    const d = g?.docs.id(req.valid.params.did)
    if (!d) throw notFound('Document')
    await sendPrivate(res, d.file)
  })

  /** Move the request on: set the fee, ask for documents, mark it filed (with the ARN), close it. */
  r.post(
    '/:number/update',
    validate({
      params: numberParam,
      body: z
        .object({
          status: z.enum(GST_STATUS),
          fee: z.number().min(0).max(1_000_000).refine(twoDp, 'Use at most two decimal places').optional(),
          platformFee: z.number().min(0).max(1_000_000).refine(twoDp, 'Use at most two decimal places').optional(),
          filedRef: z.string().trim().max(40).optional(),
          note: z.string().trim().max(500).optional(),
          overrideMissingDocs: z.boolean().optional(),
          overrideReason: z.string().trim().max(300).optional(),
        })
        .refine((b) => b.status !== 'filed' || (b.filedRef && b.filedRef.length >= 5), { message: 'Enter the acknowledgement number (ARN)', path: ['filedRef'] }),
    }),
    async (req, res) => {
      const b = req.valid.body
      if (b.status === 'draft') throw badRequest('Cannot move a request back to draft')
      const upd = await withTransaction(async (session) => {
        const g = await GstFiling.findOne({ number: req.valid.params.number }).session(session)
        if (!g) throw notFound('GST request')
        if (g.status === 'closed') throw conflict('This request is closed')
        const missing = missingRequiredDocs(g)
        const docBlocked = missing.length > 0 && !hasDocOverride(g)
        const needsGate = b.status === 'filed' || (b.status === 'in_review' && b.fee !== undefined)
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
        if (b.status === 'filed' && effectiveTotal == null) throw conflict('Set a fee (or 0 to waive) before marking filed', 'NO_FEE')
        if (b.status === 'filed' && effectiveTotal > 0 && !g.paidAt) throw conflict('The client has not paid the fee yet', 'NOT_PAID')
        if (feeInputChanged || b.status === 'closed' || b.status === 'filed') {
          await cancelOpenForGst(session, g._id, 'GST filing updated by admin')
        }
        let ticketId = g.ticket
        if (g.status === 'draft' && didOverride && !ticketId) {
          const tnum = 'HD-' + (await nextSeq('supportTicket', 1000, session))
          const [t] = await SupportTicket.create([{ number: tnum, user: g.user, role: 'client', topic: 'gst', subject: g.returnType + (g.period ? ' · ' + g.period : '') + ' (' + g.number + ')', ref: g.number }], { session })
          await SupportMessage.create([{ ticket: t._id, from: 'system', kind: 'text', text: 'GST request ' + g.number + ' opened by admin override.' }], { session })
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
        const doc = await GstFiling.findByIdAndUpdate(
          g._id,
          { $set: set, $push: { events: { $each: pushEvents } } },
          { new: true, session },
        )
        if (ticketId) {
          const feeMsg = feeInputChanged
            ? effectiveTotal === 0
              ? ' · Fee waived (₹0)'
              : ' · Fee ₹' + toRupees(effectiveTotal ?? 0) + ' + GST. Pay it in the app to start.'
            : ''
          const text = 'Status: ' + STATUS_TEXT[b.status] + feeMsg + (b.filedRef ? ' · ARN ' + b.filedRef : '') + (b.note ? ' · ' + b.note : '')
          await SupportMessage.create([{ ticket: ticketId, from: 'system', kind: 'text', text }], { session })
          await SupportTicket.updateOne({ _id: ticketId }, { $set: { status: b.status === 'closed' ? 'closed' : 'answered', userUnread: true, lastMessageAt: new Date() } }, { session })
        }
        if (didOverride) {
          await audit(req, { action: 'gst.override_docs', entityType: 'GstFiling', entityId: g.number, after: { missing: missing.map((m) => m.key), reason: b.overrideReason } }, session)
        }
        await audit(req, { action: 'gst.' + b.status, entityType: 'GstFiling', entityId: g.number, after: b }, session)
        return { doc, feeChanged: feeInputChanged, effectiveTotal }
      })
      notify(upd.doc)
      const feeNote = upd.feeChanged ? (upd.effectiveTotal === 0 ? '. Fee waived.' : '. Fee: ₹' + toRupees(upd.effectiveTotal ?? 0) + ' + GST.') : ''
      notifyUser(upd.doc.user, 'GST request ' + upd.doc.number, STATUS_TEXT[b.status] + feeNote + (b.note ? ' ' + b.note : ''), { kind: 'gst', id: upd.doc.number })
      ok(res, gstView(await withTicket(upd.doc), await getSettings()))
    },
  )

  /** Refund a paid fee (the filing will not go ahead). Super admin; audited. */
  r.post('/:number/refund', requireAdmin('super_admin'), validate({ params: numberParam, body: z.object({ reason: z.string().trim().min(5).max(300) }) }), async (req, res) => {
    const g = await GstFiling.findOne({ number: req.valid.params.number })
    if (!g?.payment) throw conflict('Nothing was paid on this request', 'NOT_PAID')
    if (g.status === 'closed') throw conflict('This request is already closed', 'BAD_STATE')
    const p = await Payment.findById(g.payment)
    if (!p) throw notFound('Payment')
    await refundPayment(p, {
      adminId: req.auth.id,
      reason: req.valid.body.reason,
      onBeforeGateway: async (session) => {
        await GstFiling.updateOne(
          { _id: g._id, status: { $ne: 'closed' } },
          { $set: { status: 'closed' }, $push: { events: { status: 'closed', at: new Date(), note: 'Fee refunded: ' + req.valid.body.reason } } },
          { session },
        )
      },
    })
    const upd = await GstFiling.findById(g._id)
    await audit(req, { action: 'gst.refunded', entityType: 'GstFiling', entityId: g.number, after: { reason: req.valid.body.reason } })
    notify(upd)
    notifyUser(g.user, 'GST fee refunded', 'The fee for ' + g.number + ' is being refunded: ' + req.valid.body.reason, { kind: 'gst', id: g.number })
    ok(res, gstView(await withTicket(upd), await getSettings()))
  })

  return r
}
