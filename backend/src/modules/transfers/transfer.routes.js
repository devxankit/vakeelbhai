import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin, requireUser } from '../../middleware/auth.js'
import { singleImage } from '../../middleware/upload.js'
import { validate } from '../../middleware/validate.js'
import { removePrivate, savePrivate, sendPrivate } from '../../providers/storage/privateFiles.js'
import { toAdmins } from '../../realtime/io.js'
import { conflict, forbidden, notFound } from '../../utils/errors.js'
import { created, escapeRegex, ok, pageArgs, pageMeta } from '../../utils/http.js'
import { AdvocateProfile } from '../advocates/advocate.models.js'
import { ServiceRequest } from '../requests/request.models.js'
import { eligibleAdvocates } from '../requests/request.service.js'
import { User } from '../users/user.model.js'
import { CaseTransfer, TRANSFER_KIND, TRANSFER_STATUS } from './transfer.models.js'
import { approveTransfer, createTransfer, hydrateTransfers, rejectTransfer } from './transfer.service.js'

const numberParam = z.object({ number: z.string().regex(/^CT-\d{4,9}$/, 'Invalid transfer number') })
const attParam = numberParam.extend({ aid: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid attachment id') })
const MAX_ATTACHMENTS = 5

const createTransferBody = z
  .object({
    kind: z.enum(TRANSFER_KIND).default('external'),
    sourceRequestNumber: z.string().trim().regex(/^VB-\d{4,9}$/).optional(),
    clientName: z.string().trim().max(80).optional(),
    clientPhone: z.union([z.literal(''), z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number')]).optional(),
    clientEmail: z.union([z.literal(''), z.string().trim().toLowerCase().email().max(120)]).optional(),
    category: z.string().trim().min(1).max(40).optional(),
    district: z.string().trim().min(2).max(60).optional(),
    language: z.string().trim().min(2).max(30).optional(),
    courtName: z.string().trim().max(120).optional(),
    caseNumber: z.string().trim().max(60).optional(),
    currentStage: z.string().trim().max(80).optional(),
    summary: z.string().trim().max(1500).optional(),
    transferReason: z.string().trim().min(5, 'Explain why this case should be transferred').max(500),
  })
  .superRefine((b, ctx) => {
    if (b.kind === 'existing') {
      if (!b.sourceRequestNumber) ctx.addIssue({ code: 'custom', path: ['sourceRequestNumber'], message: 'Select the case to transfer' })
    } else {
      if (!b.category) ctx.addIssue({ code: 'custom', path: ['category'], message: 'Choose a legal service category' })
      if (!b.district) ctx.addIssue({ code: 'custom', path: ['district'], message: 'Choose district' })
      if (!b.language) ctx.addIssue({ code: 'custom', path: ['language'], message: 'Choose language' })
      if (!b.summary || b.summary.length < 15) ctx.addIssue({ code: 'custom', path: ['summary'], message: 'Describe the case details (at least 15 characters)' })
    }
  })

async function attachPhoto(t, userId, file) {
  if (t.status !== 'pending_review') throw conflict('Documents can only be added while pending review')
  const saved = await savePrivate(file.buffer, userId)
  const upd = await CaseTransfer.findOneAndUpdate(
    { _id: t._id, status: 'pending_review', [`attachments.${MAX_ATTACHMENTS - 1}`]: { $exists: false } },
    { $push: { attachments: { file: { ...saved, mime: file.mime, uploadedAt: new Date() } } } },
    { new: true },
  )
  if (!upd) {
    await removePrivate(saved.path)
    throw conflict('You can attach up to ' + MAX_ATTACHMENTS + ' documents')
  }
  toAdmins('transfer:update', { number: upd.number })
  return upd
}

async function cancelOwnTransfer(t) {
  const upd = await CaseTransfer.findOneAndUpdate(
    { _id: t._id, status: 'pending_review' },
    { $set: { status: 'cancelled' } },
    { new: true },
  )
  if (!upd) throw conflict('Only pending transfer requests can be cancelled', 'CANNOT_CANCEL')
  toAdmins('transfer:update', { number: upd.number })
  return upd
}

/* ================================================================== client */

export function clientTransferRoutes() {
  const r = Router()
  r.use(requireUser('client'))

  const ownForRead = async (req) => {
    const t = await CaseTransfer.findOne({
      number: req.valid.params.number,
      $or: [{ initiatedBy: req.auth.id }, { clientUser: req.auth.id, status: 'approved' }],
    })
    if (!t) throw notFound('Case transfer')
    return t
  }

  r.get('/', validate({ query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }), async (req, res) => {
    const pg = pageArgs({ limit: 50, ...req.valid.query })
    const filter = { $or: [{ initiatedBy: req.auth.id }, { clientUser: req.auth.id, status: 'approved' }] }
    const [list, total] = await Promise.all([CaseTransfer.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(), CaseTransfer.countDocuments(filter)])
    ok(res, await hydrateTransfers(list, 'client'), pageMeta(pg, total))
  })

  r.post('/', validate({ body: createTransferBody }), async (req, res) => {
    const doc = await createTransfer({ req, role: 'client', body: req.valid.body })
    created(res, (await hydrateTransfers([doc.toObject()], 'client'))[0])
  })

  r.get('/:number', validate({ params: numberParam }), async (req, res) => {
    const t = await ownForRead(req)
    ok(res, (await hydrateTransfers([t.toObject()], 'client'))[0])
  })

  r.post('/:number/attachments', validate({ params: numberParam }), singleImage('file'), async (req, res) => {
    const t = await CaseTransfer.findOne({ number: req.valid.params.number, initiatedBy: req.auth.id })
    if (!t) throw notFound('Case transfer')
    const upd = await attachPhoto(t, req.auth.id, req.file)
    created(res, (await hydrateTransfers([upd.toObject()], 'client'))[0])
  })

  r.get('/:number/attachments/:aid', validate({ params: attParam }), async (req, res) => {
    const t = await ownForRead(req)
    const a = t.attachments.id(req.valid.params.aid)
    if (!a) throw notFound('Document')
    await sendPrivate(res, a.file)
  })

  r.post('/:number/cancel', validate({ params: numberParam }), async (req, res) => {
    const t = await CaseTransfer.findOne({ number: req.valid.params.number, initiatedBy: req.auth.id })
    if (!t) throw notFound('Case transfer')
    const upd = await cancelOwnTransfer(t)
    ok(res, (await hydrateTransfers([upd.toObject()], 'client'))[0])
  })

  return r
}

/* ================================================================== advocate */

export function advocateTransferRoutes() {
  const r = Router()
  r.use(requireUser('advocate'), async (req, _res, next) => {
    const p = await AdvocateProfile.findOne({ user: req.auth.id }).select('verification.status').lean()
    if (p?.verification?.status !== 'approved') throw forbidden('Your profile must be verified before transferring cases', 'NOT_VERIFIED')
    next()
  })

  const ownAdv = async (req) => {
    const t = await CaseTransfer.findOne({ number: req.valid.params.number, initiatedBy: req.auth.id })
    if (!t) throw notFound('Case transfer')
    return t
  }

  r.get('/', validate({ query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }), async (req, res) => {
    const pg = pageArgs({ limit: 50, ...req.valid.query })
    const filter = { initiatedBy: req.auth.id }
    const [list, total] = await Promise.all([CaseTransfer.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(), CaseTransfer.countDocuments(filter)])
    ok(res, await hydrateTransfers(list, 'advocate'), pageMeta(pg, total))
  })

  r.post('/', validate({ body: createTransferBody }), async (req, res) => {
    const doc = await createTransfer({ req, role: 'advocate', body: req.valid.body })
    created(res, (await hydrateTransfers([doc.toObject()], 'advocate'))[0])
  })

  r.get('/:number', validate({ params: numberParam }), async (req, res) => {
    const t = await ownAdv(req)
    ok(res, (await hydrateTransfers([t.toObject()], 'advocate'))[0])
  })

  r.post('/:number/attachments', validate({ params: numberParam }), singleImage('file'), async (req, res) => {
    const t = await ownAdv(req)
    const upd = await attachPhoto(t, req.auth.id, req.file)
    created(res, (await hydrateTransfers([upd.toObject()], 'advocate'))[0])
  })

  r.get('/:number/attachments/:aid', validate({ params: attParam }), async (req, res) => {
    const t = await ownAdv(req)
    const a = t.attachments.id(req.valid.params.aid)
    if (!a) throw notFound('Document')
    await sendPrivate(res, a.file)
  })

  r.post('/:number/cancel', validate({ params: numberParam }), async (req, res) => {
    const t = await ownAdv(req)
    const upd = await cancelOwnTransfer(t)
    ok(res, (await hydrateTransfers([upd.toObject()], 'advocate'))[0])
  })

  return r
}

/* ================================================================== admin */

export function adminTransferRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get(
    '/',
    validate({
      query: z.object({
        status: z.enum([...TRANSFER_STATUS, 'all']).default('pending_review'),
        kind: z.enum([...TRANSFER_KIND, 'all']).optional(),
        q: z.string().trim().max(40).optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    async (req, res) => {
      const q = req.valid.query
      const pg = pageArgs({ limit: 25, ...q })
      const f = {}
      if (q.status !== 'all') f.status = q.status
      if (q.kind && q.kind !== 'all') f.kind = q.kind
      if (q.q) {
        const re = new RegExp(escapeRegex(q.q), 'i')
        const matchedUsers = await User.find({ $or: [{ name: re }, { phone: re }] }).distinct('_id')
        f.$or = [
          { number: re },
          { clientName: re },
          { clientPhone: re },
          { caseNumber: re },
          { courtName: re },
          { district: re },
          ...(matchedUsers.length ? [{ initiatedBy: { $in: matchedUsers } }] : []),
        ]
      }
      const sort = q.status === 'pending_review' ? { createdAt: 1 } : { updatedAt: -1 }
      const [list, total] = await Promise.all([CaseTransfer.find(f).sort(sort).skip(pg.skip).limit(pg.limit).lean(), CaseTransfer.countDocuments(f)])
      ok(res, await hydrateTransfers(list, 'admin'), pageMeta(pg, total))
    },
  )

  r.get('/:number', validate({ params: numberParam }), async (req, res) => {
    const t = await CaseTransfer.findOne({ number: req.valid.params.number }).lean()
    if (!t) throw notFound('Case transfer')
    const hydrated = (await hydrateTransfers([t], 'admin'))[0]
    let eligible = []
    if (t.status === 'pending_review') {
      if (t.kind === 'existing' && t.sourceRequest) {
        const src = await ServiceRequest.findById(t.sourceRequest).lean()
        if (src) eligible = (await eligibleAdvocates(src)).filter((a) => !t.fromAdvocate || a.id !== String(t.fromAdvocate))
      } else {
        eligible = await eligibleAdvocates({ category: t.category, district: t.district, assignments: [] })
      }
    }
    ok(res, { ...hydrated, eligible })
  })

  r.get('/:number/attachments/:aid', validate({ params: attParam }), async (req, res) => {
    const t = await CaseTransfer.findOne({ number: req.valid.params.number })
    const a = t?.attachments.id(req.valid.params.aid)
    if (!a) throw notFound('Document')
    await sendPrivate(res, a.file)
  })

  r.post(
    '/:number/approve',
    validate({
      params: numberParam,
      body: z.object({
        advocateId: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid advocate').optional(),
        adminNote: z.string().trim().max(500).optional(),
      }),
    }),
    async (req, res) => {
      const t = await CaseTransfer.findOne({ number: req.valid.params.number })
      if (!t) throw notFound('Case transfer')
      const upd = await approveTransfer({ req, transfer: t, ...req.valid.body })
      ok(res, (await hydrateTransfers([upd.toObject()], 'admin'))[0])
    },
  )

  r.post(
    '/:number/reject',
    validate({
      params: numberParam,
      body: z.object({ reason: z.string().trim().min(5, 'Provide a rejection reason (min 5 chars)').max(300) }),
    }),
    async (req, res) => {
      const t = await CaseTransfer.findOne({ number: req.valid.params.number })
      if (!t) throw notFound('Case transfer')
      const upd = await rejectTransfer({ req, transfer: t, reason: req.valid.body.reason })
      ok(res, (await hydrateTransfers([upd.toObject()], 'admin'))[0])
    },
  )

  return r
}
