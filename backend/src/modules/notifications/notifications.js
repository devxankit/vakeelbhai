import mongoose from 'mongoose'
import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin, requireUser } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { ok, pageArgs, pageMeta } from '../../utils/http.js'
import { logger } from '../../utils/logger.js'
import { toAdmins, toUser } from '../../realtime/io.js'
import { sendPushToUser } from '../../providers/push/firebase.js'

/**
 * In-app notifications for clients and advocates (the bell in the app and on the website).
 * Written when something happens that the user should know about; pushed live as
 * "notification". Phone push (FCM) can later send the same rows.
 *
 * `link` tells the app where to go: { kind: 'request' | 'case' | 'ticket' | 'challan' | 'verification' | 'wallet' | 'membership', id? }
 */
const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, required: true, maxlength: 400 },
    link: { kind: String, id: String },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)
notificationSchema.index({ user: 1, createdAt: -1 })
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600 })
export const Notification = mongoose.model('Notification', notificationSchema)

const view = (n) => ({ id: String(n._id), title: n.title, body: n.body, link: n.link?.kind ? { kind: n.link.kind, id: n.link.id ?? null } : null, read: !!n.readAt, at: n.createdAt })

/**
 * Tell a user something. Never throws: a failed notification must not undo the action
 * that caused it (call it after the transaction has committed).
 */
export async function notifyUser(userId, title, body, link) {
  if (!userId) return
  try {
    const n = await Notification.create({ user: userId, title, body, link })
    toUser(userId, 'notification', view(n))
    await sendPushToUser(userId, { title, body, link })
  } catch (err) {
    logger.error({ err }, 'Notification failed')
  }
}

export function notificationRoutes() {
  const r = Router()
  r.use(requireUser())

  r.get('/', validate({ query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }), async (req, res) => {
    const pg = pageArgs({ limit: 100, ...req.valid.query })
    const filter = { user: req.auth.id }
    const [list, total, unread] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ user: req.auth.id, readAt: null }),
    ])
    ok(res, list.map(view), { unread, ...pageMeta(pg, total) })
  })

  /** Mark all (or the given ones) as read. */
  r.post('/read', validate({ body: z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(100).optional() }) }), async (req, res) => {
    const f = { user: req.auth.id, readAt: null }
    if (req.valid.body.ids) f._id = { $in: req.valid.body.ids }
    await Notification.updateMany(f, { $set: { readAt: new Date() } })
    ok(res, { unread: await Notification.countDocuments({ user: req.auth.id, readAt: null }) })
  })

  return r
}

/* ================================================================== admin notifications */

const adminNotificationSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, required: true, maxlength: 400 },
    link: { kind: String, id: String },
    readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' }],
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)
adminNotificationSchema.index({ createdAt: -1 })
adminNotificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600 })
export const AdminNotification = mongoose.model('AdminNotification', adminNotificationSchema)

const adminView = (n, adminId) => ({
  id: String(n._id),
  title: n.title,
  body: n.body,
  link: n.link?.kind ? { kind: n.link.kind, id: n.link.id ?? null } : null,
  read: adminId ? (n.readBy ?? []).some((id) => String(id) === String(adminId)) : false,
  at: n.createdAt,
})

/** Record an in-app notification for the admin panel and emit it live. Never throws. */
export async function notifyAdmins(title, body, link) {
  try {
    const n = await AdminNotification.create({ title, body, link })
    toAdmins('admin:notification', adminView(n, null))
  } catch (err) {
    logger.error({ err }, 'Admin notification failed')
  }
}

export function adminNotificationRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get('/', validate({ query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }), async (req, res) => {
    const pg = pageArgs({ limit: 50, ...req.valid.query })
    const [list, total, unread] = await Promise.all([
      AdminNotification.find({}).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
      AdminNotification.countDocuments({}),
      AdminNotification.countDocuments({ readBy: { $ne: req.auth.id } }),
    ])
    ok(res, list.map((n) => adminView(n, req.auth.id)), { unread, ...pageMeta(pg, total) })
  })

  r.post('/read', validate({ body: z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(100).optional() }) }), async (req, res) => {
    const f = { readBy: { $ne: req.auth.id } }
    if (req.valid.body.ids) f._id = { $in: req.valid.body.ids }
    await AdminNotification.updateMany(f, { $addToSet: { readBy: req.auth.id } })
    ok(res, { unread: await AdminNotification.countDocuments({ readBy: { $ne: req.auth.id } }) })
  })

  return r
}
