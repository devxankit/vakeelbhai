import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { validate } from '../../middleware/validate.js'
import { requireAdmin, requireUser } from '../../middleware/auth.js'
import { optionalImage, singleImage } from '../../middleware/upload.js'
import { withTransaction } from '../../config/db.js'
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js'
import { created, escapeRegex, ok, pageArgs, pageMeta } from '../../utils/http.js'
import { toPaise } from '../../utils/money.js'
import { removePrivate, savePrivate, sendPrivate } from '../../providers/storage/privateFiles.js'
import { toUser } from '../../realtime/io.js'
import { audit } from '../audit/audit.service.js'
import { nextSeq } from '../common/counter.model.js'
import { Category } from '../categories/category.model.js'
import { AdvocateProfile } from '../advocates/advocate.models.js'
import { activeMembership, hasMembershipFeature } from '../membership/membership.model.js'
import { getSettings } from '../settings/settings.service.js'
import { User } from '../users/user.model.js'
import { CASE_ENTRY_STAGES, CaseEntry, Message, ServiceRequest } from './request.models.js'
import { Payment } from '../payments/payment.models.js'
import { cancelOpenForRequest } from '../payments/payment.service.js'
import { post } from '../wallet/wallet.service.js'
import { CLOSED_CASE_STATUSES, addCaseEntry, getCaseFilePayload, updateCaseMeta } from './caseFile.service.js'
import {
  CHAT_OPEN,
  advocateCard,
  caseMetaView,
  caseView,
  chatSide,
  clientInfo,
  clientTabFilter,
  clientView,
  eligibleAdvocates,
  messageView,
  notifyChange,
  notifyMessage,
  requestFor,
  systemMessage,
  toClientStatus,
} from './request.service.js'
import { notifyAdmins, notifyUser } from '../notifications/notifications.js'

const numberParam = z.object({ number: z.string().regex(/^VB-\d{4,9}$/, 'Invalid request number') })
const entryParam = numberParam.extend({ eid: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid entry id') })
const MAX_ATTACHMENTS = 5
const ADVOCATE_STAGES = CASE_ENTRY_STAGES.filter((s) => s !== 'Admin note')

const dateInputSchema = z.string().trim().max(40).optional().or(z.literal(''))
const advocateCaseEntryBody = z.object({
  stage: z.enum(ADVOCATE_STAGES),
  eventDate: dateInputSchema,
  summary: z.string().trim().min(3, 'Describe what happened in this hearing/update').max(2000),
  nextHearingAt: dateInputSchema,
  courtName: z.string().trim().max(120).optional(),
  caseNumber: z.string().trim().max(60).optional(),
})
const adminCaseEntryBody = z.object({
  stage: z.enum(CASE_ENTRY_STAGES).default('Admin note'),
  eventDate: dateInputSchema,
  summary: z.string().trim().min(3, 'Enter a case update or note').max(2000),
  nextHearingAt: dateInputSchema,
  courtName: z.string().trim().max(120).optional(),
  caseNumber: z.string().trim().max(60).optional(),
})
const caseMetaBody = z.object({
  partyName: z.string().trim().max(140).optional(),
  courtName: z.string().trim().max(120).optional(),
  caseNumber: z.string().trim().max(60).optional(),
  prevHearingAt: z.union([z.null(), z.string().trim().max(40)]).optional(),
  nextHearingAt: z.union([z.null(), z.string().trim().max(40)]).optional(),
  caseStatus: z.string().trim().max(60).optional(),
})

/* ================================================================== client */

export function clientRequestRoutes() {
  const r = Router()
  r.use(requireUser('client'))

  r.post(
    '/',
    validate({
      body: z.object({
        category: z.string().trim().min(1).max(40),
        issue: z.string().trim().min(15, 'Write at least a sentence about your problem').max(1000),
        district: z.string().trim().min(2).max(60),
        language: z.string().trim().min(2).max(30),
      }),
    }),
    async (req, res) => {
      const b = req.valid.body
      if (!(await Category.exists({ key: b.category, active: true }))) throw badRequest('Choose a legal service')
      const reqDoc = await withTransaction(async (session) => {
        const number = 'VB-' + (await nextSeq('request', 1000, session))
        const [d] = await ServiceRequest.create([{ number, client: req.auth.id, ...b }], { session })
        await systemMessage(d, 'Request submitted. Our team will assign a verified advocate.', session)
        return d
      })
      notifyChange(reqDoc)
      notifyAdmins('New service request ' + reqDoc.number, b.district + ' · ' + b.category, { kind: 'request', id: reqDoc.number })
      created(res, await clientView(reqDoc))
    },
  )

  r.get('/', validate({ query: z.object({ tab: z.enum(['active', 'completed']).default('active'), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }), async (req, res) => {
    const pg = pageArgs({ limit: 100, ...req.valid.query })
    const filter = { client: req.auth.id, ...clientTabFilter(req.valid.query.tab) }
    const [list, total] = await Promise.all([
      ServiceRequest.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit),
      ServiceRequest.countDocuments(filter),
    ])
    ok(res, await Promise.all(list.map(clientView)), pageMeta(pg, total))
  })

  r.get('/:number', validate({ params: numberParam }), async (req, res) => ok(res, await clientView(await requestFor(req.valid.params.number, req.auth))))

  /** Optional documents (SCOPE-OF-WORK 4.4), up to 5 images, until the request is completed. */
  r.post('/:number/attachments', validate({ params: numberParam }), singleImage('file'), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    if (['completed', 'refunded', 'cancelled'].includes(doc.status)) throw conflict('This request is closed')
    const saved = await savePrivate(req.file.buffer, req.auth.id)
    const upd = await ServiceRequest.findOneAndUpdate(
      { _id: doc._id, [`attachments.${MAX_ATTACHMENTS - 1}`]: { $exists: false } },
      { $push: { attachments: { file: { ...saved, mime: req.file.mime, uploadedAt: new Date() } } } },
      { new: true },
    )
    if (!upd) {
      await removePrivate(saved.path)
      throw conflict('You can attach up to ' + MAX_ATTACHMENTS + ' documents')
    }
    notifyChange(upd)
    created(res, await clientView(upd))
  })

  r.get('/:number/attachments/:aid', validate({ params: numberParam.extend({ aid: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    const a = doc.attachments.id(req.valid.params.aid)
    if (!a) throw notFound('Document')
    await sendPrivate(res, a.file)
  })

  /** The assigned advocate's photo, once they have accepted. */
  r.get('/:number/advocate/photo', validate({ params: numberParam }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    const view = await clientView(doc)
    if (!view.advocate) throw notFound('Photo')
    const p = await AdvocateProfile.findOne({ user: doc.advocate }).lean()
    if (!p?.photo) throw notFound('Photo')
    await sendPrivate(res, p.photo)
  })

  r.get('/:number/case-file', validate({ params: numberParam }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    ok(res, await getCaseFilePayload(doc, 'client', req.auth.id))
  })

  r.patch('/:number/case-meta', validate({ params: numberParam, body: caseMetaBody }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    ok(res, await updateCaseMeta({ req, doc, actorRole: 'advocate', actorId: req.auth.id, body: req.valid.body }))
  })

  r.get('/:number/case-file/:eid/file', validate({ params: entryParam }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    const entry = await CaseEntry.findOne({ _id: req.valid.params.eid, request: doc._id, hiddenAt: null }).lean()
    if (!entry?.file) throw notFound('File')
    await sendPrivate(res, entry.file)
  })

  return r
}

/* ================================================================== advocate */

async function requireApproved(req) {
  const p = await AdvocateProfile.findOne({ user: req.auth.id }).select('verification.status').lean()
  if (p?.verification?.status !== 'approved') throw forbidden('Your profile is not verified yet', 'NOT_VERIFIED')
}

async function requireCaseFeature(req) {
  const m = await activeMembership(req.auth.id)
  if (!m) throw forbidden('You need an active membership to access client cases', 'NO_MEMBERSHIP')
  if (!hasMembershipFeature(m, 'receiveClientCases')) {
    throw forbidden('Your current membership plan does not include receiving client cases', 'FEATURE_NOT_INCLUDED')
  }
  return m
}

async function hasCommittedCases(me) {
  return !!(await ServiceRequest.exists({
    $or: [{ advocate: me, status: { $ne: 'assigned' } }, { assignments: { $elemMatch: { advocate: me, response: 'declined' } }, advocate: { $ne: me } }],
  }))
}

export function advocateCaseRoutes() {
  const r = Router()
  r.use(requireUser('advocate'), async (req, _res, next) => {
    await requireApproved(req)
    next()
  })

  /** Tabs as in the app: new · active · completed (completed includes declined). */
  r.get('/', validate({ query: z.object({ tab: z.enum(['new', 'active', 'completed', 'all']).default('all'), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(200).optional() }) }), async (req, res) => {
    const me = new mongoose.Types.ObjectId(req.auth.id)
    const q = { tab: req.valid.query.tab }
    const hasCasePerm = hasMembershipFeature(await activeMembership(req.auth.id), 'receiveClientCases')
    if (!hasCasePerm) {
      if (q.tab === 'new' || !(await hasCommittedCases(me))) await requireCaseFeature(req)
    }
    const pg = pageArgs({ limit: 200, ...req.valid.query }, 200)
    const baseFilter =
      q.tab === 'new'
        ? { advocate: me, status: 'assigned' }
        : q.tab === 'active'
          ? { advocate: me, status: { $in: ['accepted', 'quoted', 'paid', 'done', 'disputed'] } }
          : q.tab === 'completed'
            ? { $or: [{ advocate: me, status: { $in: ['completed', 'refunded'] } }, { assignments: { $elemMatch: { advocate: me, response: 'declined' } }, advocate: { $ne: me } }] }
            : { $or: [{ advocate: me, ...(hasCasePerm ? {} : { status: { $ne: 'assigned' } }) }, { assignments: { $elemMatch: { advocate: me, response: 'declined' } } }] }
    const [list, total, newCount, activeCount, completedCount, ratedAgg] = await Promise.all([
      ServiceRequest.find(baseFilter).sort({ updatedAt: -1 }).skip(pg.skip).limit(pg.limit),
      ServiceRequest.countDocuments(baseFilter),
      hasCasePerm ? ServiceRequest.countDocuments({ advocate: me, status: 'assigned' }) : Promise.resolve(0),
      ServiceRequest.countDocuments({ advocate: me, status: { $in: ['accepted', 'quoted', 'paid', 'done', 'disputed'] } }),
      ServiceRequest.countDocuments({ $or: [{ advocate: me, status: { $in: ['completed', 'refunded'] } }, { assignments: { $elemMatch: { advocate: me, response: 'declined' } }, advocate: { $ne: me } }] }),
      ServiceRequest.aggregate([
        { $match: { advocate: me, status: 'completed', rating: { $gt: 0 } } },
        { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]),
    ])
    const r0 = ratedAgg[0]
    ok(res, await Promise.all(list.map((d) => caseView(d, req.auth.id))), {
      counts: { new: newCount, active: activeCount, completed: completedCount },
      rating: r0 ? Number(r0.avg.toFixed(1)) : null,
      ratedCount: r0?.count ?? 0,
      ...pageMeta(pg, total),
    })
  })

  r.get('/:number', validate({ params: numberParam }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    if (doc.status === 'assigned') await requireCaseFeature(req)
    ok(res, await caseView(doc, req.auth.id))
  })

  r.get('/:number/attachments/:aid', validate({ params: numberParam.extend({ aid: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    if (doc.status === 'assigned') await requireCaseFeature(req)
    if (String(doc.advocate) !== req.auth.id) throw notFound('Document')
    const a = doc.attachments.id(req.valid.params.aid)
    if (!a) throw notFound('Document')
    await sendPrivate(res, a.file)
  })

  r.post('/:number/accept', validate({ params: numberParam }), async (req, res) => {
    await requireCaseFeature(req)
    const now = new Date()
    const doc = await withTransaction(async (session) => {
      const existing = await ServiceRequest.findOne({ number: req.valid.params.number, advocate: req.auth.id, status: 'assigned' }).session(session)
      if (!existing) throw conflict('This request is no longer waiting for you', 'NOT_ASSIGNED')
      const paidPay = existing.paidAt && existing.payment ? await Payment.findOne({ _id: existing.payment, status: 'paid' }).session(session) : null
      const targetStatus = paidPay ? 'paid' : 'accepted'
      const upd = await ServiceRequest.findOneAndUpdate(
        { _id: existing._id, advocate: req.auth.id, status: 'assigned' },
        { $set: { status: targetStatus, acceptedAt: now, 'assignments.$[a].response': 'accepted', 'assignments.$[a].respondedAt': now } },
        { new: true, session, arrayFilters: [{ 'a.advocate': new mongoose.Types.ObjectId(req.auth.id), 'a.response': 'pending' }] },
      )
      if (!upd) throw conflict('This request is no longer waiting for you', 'NOT_ASSIGNED')
      if (paidPay?.payout?.netPaise > 0) {
        await post(session, {
          userId: req.auth.id,
          role: 'advocate',
          type: 'hold',
          hold: paidPay.payout.netPaise,
          title: 'Case ' + upd.number + ' · on hold',
          sub: 'Transferred case · released when the client confirms the work',
          lines: [
            { k: 'Client paid (before GST)', paise: paidPay.amounts.basePaise },
            { k: 'Platform commission', paise: -paidPay.payout.commissionPaise },
            { k: 'GST on commission', paise: -paidPay.payout.gstOnCommissionPaise },
          ],
          ref: { kind: 'request', id: upd.number },
          status: 'On hold',
          key: 'tr:' + upd.number + ':hold:' + req.auth.id + ':' + (upd.assignments?.length ?? 1),
        })
      }
      return upd
    })
    const m = await systemMessage(doc, 'Adv. ' + req.auth.user.name + ' accepted your request')
    notifyChange(doc)
    notifyMessage(doc, m)
    notifyUser(doc.client, 'Advocate assigned', 'Adv. ' + req.auth.user.name + ' will help you with request ' + doc.number + '. Chat with them in the app.', { kind: 'request', id: doc.number })
    ok(res, await caseView(doc, req.auth.id))
  })

  /** Decline with a reason: the request goes back to the admin queue (SCOPE-OF-WORK 1.2). */
  r.post('/:number/decline', validate({ params: numberParam, body: z.object({ reason: z.string().trim().min(3).max(200) }) }), async (req, res) => {
    const now = new Date()
    const doc = await ServiceRequest.findOneAndUpdate(
      { number: req.valid.params.number, advocate: req.auth.id, status: 'assigned' },
      { $set: { status: 'submitted', advocate: null, 'assignments.$[a].response': 'declined', 'assignments.$[a].respondedAt': now, 'assignments.$[a].reason': req.valid.body.reason }, $unset: { assignedAt: 1 } },
      { new: true, arrayFilters: [{ 'a.advocate': new mongoose.Types.ObjectId(req.auth.id), 'a.response': 'pending' }] },
    )
    if (!doc) throw conflict('This request is no longer waiting for you', 'NOT_ASSIGNED')
    notifyChange(doc)
    ok(res, await caseView(doc, req.auth.id))
  })

  /**
   * Fee quote, sent as a chat card (SCOPE-OF-WORK 1.5). Allowed after accepting and until the
   * client pays; a new quote replaces the previous one (re-quote rules are an open business decision).
   */
  r.post(
    '/:number/quote',
    validate({ params: numberParam, body: z.object({ fee: z.number().int('Whole rupees').min(100, 'At least ₹100').max(10_000_000), scope: z.string().trim().min(10, 'Say what the fee covers').max(600) }) }),
    async (req, res) => {
      const { fee, scope } = req.valid.body
      const settings = await getSettings()
      const now = new Date()
      const quote = { feePaise: toPaise(fee), scope, validTill: new Date(now.getTime() + settings.quoteValidityDays * 86400000), sentAt: now }
      const { doc, m } = await withTransaction(async (session) => {
        const d = await ServiceRequest.findOneAndUpdate({ number: req.valid.params.number, advocate: req.auth.id, status: { $in: ['accepted', 'quoted'] } }, { $set: { status: 'quoted', quote } }, { new: true, session })
        if (!d) throw conflict('A quote can be sent after accepting and before the client pays', 'CANNOT_QUOTE')
        await cancelOpenForRequest(session, d._id, 'A new fee quote was sent')
        const [msg] = await Message.create([{ request: d._id, from: 'advocate', sender: req.auth.id, kind: 'quote', quote: { feePaise: quote.feePaise, scope, validTill: quote.validTill } }], { session })
        return { doc: d, m: msg }
      })
      notifyChange(doc)
      notifyMessage(doc, m)
      notifyUser(doc.client, 'Fee quote received', '₹' + fee.toLocaleString('en-IN') + ' for request ' + doc.number + '. Review and pay in the app.', { kind: 'request', id: doc.number })
      ok(res, await caseView(doc, req.auth.id))
    },
  )

  r.get('/:number/case-file', validate({ params: numberParam }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    if (doc.status === 'assigned') await requireCaseFeature(req)
    ok(res, await getCaseFilePayload(doc, 'advocate', req.auth.id))
  })

  r.post(
    '/:number/case-file',
    optionalImage('file'),
    validate({ params: numberParam, body: advocateCaseEntryBody }),
    async (req, res) => {
      const doc = await requestFor(req.valid.params.number, req.auth)
      const out = await addCaseEntry({
        req,
        r: doc,
        authorRole: 'advocate',
        authorId: req.auth.id,
        authorName: 'Adv. ' + (req.auth.user?.name || 'Advocate'),
        body: req.valid.body,
        file: req.file,
      })
      created(res, out)
    },
  )

  r.patch('/:number/case-meta', validate({ params: numberParam, body: caseMetaBody }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    ok(res, await updateCaseMeta({ req, doc, actorRole: 'advocate', actorId: req.auth.id, body: req.valid.body }))
  })

  r.get('/:number/case-file/:eid/file', validate({ params: entryParam }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    if (doc.status === 'assigned') await requireCaseFeature(req)
    if (String(doc.advocate) !== req.auth.id) throw notFound('File')
    const entry = await CaseEntry.findOne({ _id: req.valid.params.eid, request: doc._id, hiddenAt: null }).lean()
    if (!entry?.file) throw notFound('File')
    await sendPrivate(res, entry.file)
  })

  return r
}

/* ================================================================== chat (client + advocate) */

export function chatRoutes() {
  const r = Router({ mergeParams: true })
  r.use(requireUser())

  const load = async (req) => {
    const doc = await requestFor(req.params.number, req.auth)
    const side = chatSide(doc, req.auth)
    if (!side) throw forbidden('This chat opens when the advocate accepts the request', 'CHAT_CLOSED')
    return { doc, side }
  }

  r.get('/', validate({ params: numberParam, query: z.object({ after: z.string().datetime().optional() }) }), async (req, res) => {
    const { doc } = await load(req)
    const filter = { request: doc._id }
    if (req.valid.query.after) {
      filter.createdAt = { $gt: new Date(req.valid.query.after) }
      const list = await Message.find(filter).sort({ createdAt: 1, _id: 1 }).limit(500)
      return ok(res, list.map(messageView), { status: toClientStatus(doc.status), open: CHAT_OPEN.includes(doc.status) })
    }
    const list = (await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(500)).reverse()
    ok(res, list.map(messageView), { status: toClientStatus(doc.status), open: CHAT_OPEN.includes(doc.status) })
  })

  const canPost = (doc, side) => {
    if (!CHAT_OPEN.includes(doc.status)) throw conflict(side === 'client' && ['submitted', 'assigned'].includes(doc.status) ? 'You can chat once an advocate accepts your request' : 'This case is closed. Contact support if you need help.', 'CHAT_CLOSED')
  }

  r.post('/', validate({ params: numberParam, body: z.object({ text: z.string().trim().min(1).max(2000) }) }), async (req, res) => {
    const { doc, side } = await load(req)
    canPost(doc, side)
    const [m] = await Message.create([{ request: doc._id, from: side, sender: req.auth.id, kind: 'text', text: req.valid.body.text }])
    notifyMessage(doc, m)
    created(res, messageView(m))
  })

  r.post('/image', validate({ params: numberParam }), singleImage('file'), async (req, res) => {
    const { doc, side } = await load(req)
    canPost(doc, side)
    const saved = await savePrivate(req.file.buffer, String(doc._id))
    let m
    try {
      ;[m] = await Message.create([{ request: doc._id, from: side, sender: req.auth.id, kind: 'image', file: { ...saved, mime: req.file.mime, uploadedAt: new Date() } }])
    } catch (e) {
      await removePrivate(saved.path)
      throw e
    }
    notifyMessage(doc, m)
    created(res, messageView(m))
  })

  r.get('/:mid/file', validate({ params: numberParam.extend({ mid: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const { doc } = await load(req)
    const m = await Message.findOne({ _id: req.valid.params.mid, request: doc._id }).lean()
    if (!m?.file) throw notFound('File')
    await sendPrivate(res, m.file)
  })

  return r
}

/* ================================================================== admin queue */

/** Everything staff need about the payment on a request, in rupees. */
async function adminPaymentSummary(paymentId) {
  const p = await Payment.findById(paymentId).lean()
  if (!p) return null
  const r = (x) => (x ?? 0) / 100
  return {
    id: p.number,
    status: p.status,
    paidAt: p.paidAt ?? null,
    fee: r(p.amounts.feePaise),
    discount: r(p.amounts.discountPaise),
    gst: r(p.amounts.gstPaise),
    wallet: r(p.amounts.walletPaise),
    gateway: r(p.amounts.totalPaise),
    commission: r(p.payout?.commissionPaise),
    gstOnCommission: r(p.payout?.gstOnCommissionPaise),
    advocateNet: r(p.payout?.netPaise),
    commissionPercent: (p.rates?.commissionBp ?? 0) / 100,
    provider: p.provider,
    refund: p.refund?.status ? { status: p.refund.status, at: p.refund.at, error: p.refund.error ?? null } : null,
  }
}

const ADMIN_TABS = {
  unassigned: { status: 'submitted' },
  waiting: { status: 'assigned' },
  active: { status: { $in: ['accepted', 'quoted', 'paid', 'done'] } },
  disputed: { status: 'disputed' },
  completed: { status: 'completed' },
  refunded: { status: 'refunded' },
  all: {},
}

export function adminRequestRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get(
    '/',
    validate({ query: z.object({ tab: z.enum(Object.keys(ADMIN_TABS)).default('unassigned'), category: z.string().max(40).optional(), q: z.string().trim().max(40).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }),
    async (req, res) => {
      const q = req.valid.query
      const pg = pageArgs(q)
      const filter = { ...ADMIN_TABS[q.tab] }
      if (q.category) filter.category = q.category
      if (q.q) {
        const re = new RegExp(escapeRegex(q.q), 'i')
        const matchedUsers = await User.find({ $or: [{ name: re }, { phone: re }] }).distinct('_id')
        filter.$or = [
          { number: re },
          { district: re },
          ...(matchedUsers.length ? [{ client: { $in: matchedUsers } }, { advocate: { $in: matchedUsers } }] : []),
        ]
      }
      // The queue is first come, first served; other tabs show the latest first.
      const sort = q.tab === 'unassigned' || q.tab === 'waiting' ? { createdAt: 1 } : { updatedAt: -1 }
      const [items, total] = await Promise.all([ServiceRequest.find(filter).sort(sort).skip(pg.skip).limit(pg.limit).lean(), ServiceRequest.countDocuments(filter)])
      const userIds = [...new Set(items.flatMap((d) => [String(d.client), d.advocate ? String(d.advocate) : null]).filter(Boolean))]
      const users = new Map((await User.find({ _id: { $in: userIds } }).select('name phone').lean()).map((u) => [String(u._id), u]))
      ok(
        res,
        items.map((d) => ({
          id: d.number,
          category: d.category,
          issue: d.issue,
          district: d.district,
          lang: d.language,
          status: d.status,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
          client: users.get(String(d.client))?.name || 'Client',
          advocate: d.advocate ? users.get(String(d.advocate))?.name ?? null : null,
          declines: d.assignments.filter((a) => a.response === 'declined').length,
        })),
        pageMeta(pg, total),
      )
    },
  )

  r.get('/:number', validate({ params: numberParam }), async (req, res) => {
    const d = await requestFor(req.valid.params.number, req.auth)
    const ids = [...new Set(d.assignments.map((a) => String(a.advocate)))]
    const advs = new Map((await User.find({ _id: { $in: ids } }).select('name phone').lean()).map((u) => [String(u._id), u]))
    const messages = (await Message.find({ request: d._id }).sort({ createdAt: -1, _id: -1 }).limit(500)).reverse()
    ok(res, {
      id: d.number,
      category: d.category,
      issue: d.issue,
      district: d.district,
      lang: d.language,
      status: d.status,
      createdAt: d.createdAt,
      acceptedAt: d.acceptedAt ?? null,
      client: await clientInfo(d.client),
      advocate: d.advocate ? { ...(await advocateCard(d.advocate)), phone: advs.get(String(d.advocate))?.phone ?? null } : null,
      quote: d.quote ? { fee: d.quote.feePaise / 100, scope: d.quote.scope, validTill: d.quote.validTill, at: d.quote.sentAt } : null,
      docs: d.attachments.map((a) => ({ id: String(a._id), at: a.createdAt })),
      payment: d.payment ? await adminPaymentSummary(d.payment) : null,
      doneAt: d.doneAt ?? null,
      autoConfirmAt: d.autoConfirmAt ?? null,
      completedAt: d.completedAt ?? null,
      completedBy: d.completedBy ?? null,
      rating: d.rating ?? null,
      review: d.review ?? null,
      dispute: d.dispute ?? null,
      caseMeta: caseMetaView(d),
      assignments: d.assignments.map((a) => ({ advocateId: String(a.advocate), advocate: advs.get(String(a.advocate))?.name ?? '—', assignedAt: a.assignedAt, response: a.response, respondedAt: a.respondedAt ?? null, reason: a.reason ?? null })),
      messages: messages.map((m) => messageView(m)),
    })
  })

  r.get('/:number/eligible', validate({ params: numberParam }), async (req, res) => ok(res, await eligibleAdvocates(await requestFor(req.valid.params.number, req.auth))))

  /**
   * Assign (status submitted) or reassign before the advocate has answered (status assigned).
   * Once an advocate has accepted, the request can no longer be moved here.
   */
  r.post('/:number/assign', validate({ params: numberParam, body: z.object({ advocateId: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid advocate') }) }), async (req, res) => {
    const d = await requestFor(req.valid.params.number, req.auth)
    const { advocateId } = req.valid.body
    if (!['submitted', 'assigned'].includes(d.status)) throw conflict('Only unassigned requests, or ones still waiting for the advocate, can be assigned', 'CANNOT_ASSIGN')
    if (d.advocate && String(d.advocate) === advocateId) throw conflict('Already assigned to this advocate')
    const eligible = await eligibleAdvocates(d)
    if (!eligible.some((a) => a.id === advocateId)) throw badRequest('This advocate cannot take this request (practice area, verification, membership, block or an earlier decline)', { reason: 'NOT_ELIGIBLE' })
    const prev = d.advocate
    const now = new Date()
    const adv = new mongoose.Types.ObjectId(advocateId)
    const updated = await withTransaction(async (session) => {
      // Precondition on the status and current advocate: two admins assigning at once cannot both win.
      const u = await ServiceRequest.findOneAndUpdate(
        { _id: d._id, status: d.status, advocate: d.advocate ?? null },
        {
          $set: { status: 'assigned', advocate: adv, assignedAt: now, ...(prev ? { 'assignments.$[p].response': 'withdrawn', 'assignments.$[p].respondedAt': now } : {}) },
        },
        { new: true, session, ...(prev ? { arrayFilters: [{ 'p.advocate': prev, 'p.response': 'pending' }] } : {}) },
      )
      if (!u) throw conflict('Someone changed this request just now. Reload and try again.', 'STALE')
      u.assignments.push({ advocate: adv, assignedAt: now, assignedBy: req.auth.id })
      await u.save({ session })
      await audit(req, { action: prev ? 'request.reassigned' : 'request.assigned', entityType: 'ServiceRequest', entityId: u.number, before: prev ? { advocate: String(prev) } : undefined, after: { advocate: advocateId } }, session)
      return u
    })
    notifyChange(updated, prev ? [prev] : [])
    toUser(adv, 'case:new', { number: updated.number })
    notifyUser(adv, 'New client request', 'Request ' + updated.number + ' was assigned to you. Accept or decline it.', { kind: 'case', id: updated.number })
    ok(res, { id: updated.number, status: updated.status })
  })

  r.get('/:number/attachments/:aid', validate({ params: numberParam.extend({ aid: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const d = await requestFor(req.valid.params.number, req.auth)
    const a = d.attachments.id(req.valid.params.aid)
    if (!a) throw notFound('Document')
    await sendPrivate(res, a.file)
  })

  r.get('/:number/messages/:mid/file', validate({ params: numberParam.extend({ mid: z.string().regex(/^[a-f0-9]{24}$/) }) }), async (req, res) => {
    const d = await requestFor(req.valid.params.number, req.auth)
    const m = await Message.findOne({ _id: req.valid.params.mid, request: d._id }).lean()
    if (!m?.file) throw notFound('File')
    await sendPrivate(res, m.file)
  })

  r.get('/:number/case-file', validate({ params: numberParam }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    ok(res, await getCaseFilePayload(doc, 'admin', req.auth.id))
  })

  r.post(
    '/:number/case-file',
    optionalImage('file'),
    validate({ params: numberParam, body: adminCaseEntryBody }),
    async (req, res) => {
      const doc = await requestFor(req.valid.params.number, req.auth)
      const out = await addCaseEntry({
        req,
        r: doc,
        authorRole: 'admin',
        authorId: req.auth.id,
        authorName: req.auth.admin?.name || 'Vakeel Bhai Team',
        body: req.valid.body,
        file: req.file,
      })
      created(res, out)
    },
  )

  r.patch('/:number/case-meta', validate({ params: numberParam, body: caseMetaBody }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    ok(res, await updateCaseMeta({ req, doc, actorRole: 'admin', actorId: req.auth.id, body: req.valid.body }))
  })

  r.post(
    '/:number/case-file/:eid/visibility',
    validate({
      params: entryParam,
      body: z.object({ hidden: z.boolean(), reason: z.string().trim().min(5, 'Provide a reason (min 5 chars)').max(300) }),
    }),
    async (req, res) => {
      const doc = await requestFor(req.valid.params.number, req.auth)
      const { hidden, reason } = req.valid.body
      const entry = await CaseEntry.findOne({ _id: req.valid.params.eid, request: doc._id })
      if (!entry) throw notFound('Case entry')
      await withTransaction(async (session) => {
        entry.hiddenAt = hidden ? new Date() : null
        entry.hiddenReason = hidden ? reason : ''
        entry.hiddenBy = hidden ? req.auth.id : null
        await entry.save({ session })
        const visibleCount = await CaseEntry.countDocuments({ request: doc._id, hiddenAt: null }).session(session)
        await ServiceRequest.updateOne({ _id: doc._id }, { $set: { 'caseMeta.updateCount': visibleCount } }, { session })
        await audit(
          req,
          {
            action: hidden ? 'request.case_entry_hidden' : 'request.case_entry_unhidden',
            entityType: 'ServiceRequest',
            entityId: doc.number,
            after: { entryId: String(entry._id), hidden, reason },
          },
          session,
        )
      })
      notifyChange(doc)
      ok(res, await getCaseFilePayload(await ServiceRequest.findById(doc._id), 'admin', req.auth.id))
    },
  )

  r.patch('/:number/case-meta', validate({ params: numberParam, body: caseMetaBody }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    ok(res, await updateCaseMeta({ req, doc, actorRole: 'advocate', actorId: req.auth.id, body: req.valid.body }))
  })

  r.get('/:number/case-file/:eid/file', validate({ params: entryParam }), async (req, res) => {
    const doc = await requestFor(req.valid.params.number, req.auth)
    const entry = await CaseEntry.findOne({ _id: req.valid.params.eid, request: doc._id }).lean()
    if (!entry?.file) throw notFound('File')
    await sendPrivate(res, entry.file)
  })

  return r
}

const CASE_FILE_TABS = {
  ongoing: { status: { $in: ['accepted', 'quoted', 'paid', 'done', 'disputed'] } },
  upcoming: { status: { $in: ['accepted', 'quoted', 'paid', 'done', 'disputed'] }, 'caseMeta.nextHearingAt': { $ne: null } },
  completed: { status: { $in: ['completed', 'refunded'] } },
  disputed: { status: 'disputed' },
  all: { status: { $in: ['accepted', 'quoted', 'paid', 'done', 'completed', 'disputed', 'refunded'] } },
}

/** Admin Case Files index: all accepted/ongoing/completed cases with court/hearing progress. */
export function adminCaseFileRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get(
    '/',
    validate({
      query: z.object({
        tab: z.enum(Object.keys(CASE_FILE_TABS)).default('ongoing'),
        category: z.string().max(40).optional(),
        q: z.string().trim().max(40).optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    async (req, res) => {
      const q = req.valid.query
      const pg = pageArgs({ limit: 25, ...q })
      const filter = { ...CASE_FILE_TABS[q.tab] }
      if (q.category) filter.category = q.category
      if (q.q) {
        const re = new RegExp(escapeRegex(q.q), 'i')
        const matchedUsers = await User.find({ $or: [{ name: re }, { phone: re }] }).distinct('_id')
        filter.$or = [
          { number: re },
          { district: re },
          { 'caseMeta.partyName': re },
          { 'caseMeta.caseNumber': re },
          { 'caseMeta.courtName': re },
          ...(matchedUsers.length ? [{ client: { $in: matchedUsers } }, { advocate: { $in: matchedUsers } }] : []),
        ]
      }
      const sort = q.tab === 'upcoming' ? { 'caseMeta.nextHearingAt': 1, updatedAt: -1 } : { 'caseMeta.lastUpdateAt': -1, updatedAt: -1 }
      const [items, total] = await Promise.all([
        ServiceRequest.find(filter).sort(sort).skip(pg.skip).limit(pg.limit).lean(),
        ServiceRequest.countDocuments(filter),
      ])
      const userIds = [...new Set(items.flatMap((d) => [String(d.client), d.advocate ? String(d.advocate) : null]).filter(Boolean))]
      const users = new Map((await User.find({ _id: { $in: userIds } }).select('name phone').lean()).map((u) => [String(u._id), u]))
      ok(
        res,
        items.map((d) => ({
          id: d.number,
          category: d.category,
          issue: d.issue,
          district: d.district,
          status: d.status,
          client: users.get(String(d.client))?.name || 'Client',
          advocate: d.advocate ? users.get(String(d.advocate))?.name ?? null : null,
          caseMeta: caseMetaView(d),
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        })),
        pageMeta(pg, total),
      )
    },
  )

  return r
}
