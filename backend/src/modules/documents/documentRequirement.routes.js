import { Router } from 'express'
import { z } from 'zod'
import { withTransaction } from '../../config/db.js'
import { requireAdmin, requireUser } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { badRequest, notFound } from '../../utils/errors.js'
import { created, ok } from '../../utils/http.js'
import { audit, diff } from '../audit/audit.service.js'
import { DOC_APPLIES_TO, DocumentRequirement } from './documentRequirement.model.js'
import { ensureDefaultDocumentRequirements, getActiveDocumentsFor, toAdminDocumentRequirement } from './documentRequirement.service.js'

const idParam = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id') })

const slugify = (name) =>
  String(name ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'doc'

async function uniqueKey(base) {
  let k = slugify(base)
  let n = 1
  while (await DocumentRequirement.exists({ key: k })) {
    k = (slugify(base).slice(0, 44) + '-' + ++n).replace(/^-+/, '')
  }
  return k
}

const fields = {
  name: z.string().trim().min(2, 'Enter document name').max(80),
  description: z.string().trim().max(300),
  appliesTo: z.enum(DOC_APPLIES_TO),
  required: z.boolean(),
  active: z.boolean(),
}

const createSchema = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9-]{1,58}$/, 'Lowercase letters, digits and dashes, starting with a letter')
    .optional(),
  name: fields.name,
  description: fields.description.optional().default(''),
  appliesTo: fields.appliesTo.optional().default('both'),
  required: fields.required.optional().default(true),
  active: fields.active.optional().default(true),
})

/** Authenticated client/advocate route: fetches live active document requirements (no caching). */
function documentRoutesFor(role) {
  const r = Router()
  r.use(requireUser(role))

  r.get('/document-requirements', validate({ query: z.object({ service: z.enum(['gst', 'itr']).optional() }) }), async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const svc = req.valid.query.service
    if (svc) return ok(res, await getActiveDocumentsFor(svc))
    const [gst, itr] = await Promise.all([getActiveDocumentsFor('gst'), getActiveDocumentsFor('itr')])
    ok(res, { gst, itr })
  })

  return r
}

export const clientDocumentRoutes = () => documentRoutesFor('client')
export const advocateDocumentRoutes = () => documentRoutesFor('advocate')

/** Admin CRUD for shared GST/ITR document requirements. */
export function adminDocumentRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get('/', async (_req, res) => {
    await ensureDefaultDocumentRequirements()
    const list = await DocumentRequirement.find().sort({ order: 1, createdAt: 1 })
    ok(res, list.map(toAdminDocumentRequirement))
  })

  r.post('/', validate({ body: createSchema }), async (req, res) => {
    await ensureDefaultDocumentRequirements()
    const p = req.valid.body
    if (p.key && (await DocumentRequirement.exists({ key: p.key }))) throw badRequest('A document with this key already exists')
    const last = await DocumentRequirement.findOne().sort({ order: -1 }).select('order').lean()
    let d = null
    for (let attempt = 0; attempt < 6; attempt++) {
      const key = p.key ? p.key : await uniqueKey(p.name)
      try {
        d = await DocumentRequirement.create({
          key,
          name: p.name,
          description: p.description,
          appliesTo: p.appliesTo,
          required: p.required,
          active: p.active,
          order: (last?.order ?? -1) + 1,
          updatedBy: req.auth.id,
        })
        break
      } catch (err) {
        if (!p.key && err?.code === 11000 && attempt < 5) continue
        throw err
      }
    }
    await audit(req, { action: 'document.created', entityType: 'DocumentRequirement', entityId: d.id, after: toAdminDocumentRequirement(d) })
    created(res, toAdminDocumentRequirement(d))
  })

  r.patch('/:id', validate({ params: idParam, body: z.object(fields).partial().strict() }), async (req, res) => {
    const d = await DocumentRequirement.findById(req.valid.params.id)
    if (!d) throw notFound('Document requirement')
    const p = req.valid.body
    const before = toAdminDocumentRequirement(d)
    d.set({ ...p, updatedBy: req.auth.id })
    await d.save()
    const after = toAdminDocumentRequirement(d)
    const ch = diff(before, Object.fromEntries(Object.keys(p).map((k) => [k, after[k]])))
    if (ch.changed) await audit(req, { action: 'document.updated', entityType: 'DocumentRequirement', entityId: d.id, before: ch.before, after: ch.after })
    ok(res, after)
  })

  r.put('/order', validate({ body: z.object({ ids: z.array(idParam.shape.id).min(1).max(200) }) }), async (req, res) => {
    const { ids } = req.valid.body
    const all = await DocumentRequirement.find().select('_id').lean()
    const known = new Set(all.map((x) => String(x._id)))
    if (new Set(ids).size !== ids.length || ids.length !== known.size || ids.some((i) => !known.has(i))) {
      throw badRequest('Send every document id exactly once')
    }
    await withTransaction(async (session) => {
      await DocumentRequirement.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: i } } } })), { session })
      await audit(req, { action: 'document.reordered', entityType: 'DocumentRequirement', after: { ids } }, session)
    })
    const list = await DocumentRequirement.find().sort({ order: 1, createdAt: 1 })
    ok(res, list.map(toAdminDocumentRequirement))
  })

  return r
}
