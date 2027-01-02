import fs from 'node:fs'
import path from 'node:path'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getMessaging } from 'firebase-admin/messaging'
import { env } from '../../config/env.js'
import { logger } from '../../utils/logger.js'
import { User } from '../../modules/users/user.model.js'
import { Session } from '../../modules/auth/session.model.js'
import { AdminUser } from '../../modules/admin/adminUser.model.js'

const DEAD_TOKEN_CODES = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'])

let cachedApp = null
let initAttempted = false
let overrideSender = null

/** Tests capture or stub outgoing push calls without Firebase credentials. */
export const setPushSender = (fn) => (overrideSender = fn)

function loadServiceAccount() {
  if (env.FIREBASE_CONFIG) {
    const parsed = JSON.parse(env.FIREBASE_CONFIG)
    if (typeof parsed.private_key === 'string') parsed.private_key = parsed.private_key.replace(/\\n/g, '\n')
    return parsed
  }
  if (env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    const filePath = path.resolve(env.FIREBASE_SERVICE_ACCOUNT_PATH)
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  }
  return null
}

/** Lazy-initialize Firebase Admin from env credentials only. Returns null if not configured. */
export function getFirebaseApp() {
  if (cachedApp) return cachedApp
  const existing = getApps()
  if (existing.length > 0) {
    cachedApp = existing[0]
    return cachedApp
  }
  if (initAttempted) return null
  initAttempted = true
  const cred = loadServiceAccount()
  if (!cred) return null
  try {
    cachedApp = initializeApp({ credential: cert(cred) })
    logger.info({ projectId: cred.project_id }, 'Firebase Admin initialized for push notifications')
    return cachedApp
  } catch (err) {
    logger.error({ err }, 'Firebase Admin initialization failed')
    return null
  }
}

export const isPushEnabled = () => Boolean(overrideSender || env.FIREBASE_CONFIG || env.FIREBASE_SERVICE_ACCOUNT_PATH)

/** Convert an in-app { kind, id } link into a web portal path for notification clicks. */
export function linkToPath(role, link) {
  const kind = link?.kind
  const id = link?.id ? encodeURIComponent(link.id) : ''
  if (role === 'advocate') {
    if (kind === 'case' && id) return '/advocate/cases/' + id
    if (kind === 'ticket' && id) return '/advocate/help/' + id
    if (kind === 'wallet') return '/advocate/wallet'
    if (kind === 'membership') return '/advocate/membership'
    return '/advocate'
  }
  if (kind === 'request' && id) return '/app/requests/' + id
  if (kind === 'challan' && id) return '/app/challan/orders/' + id
  if (kind === 'ticket' && id) return '/app/help/' + id
  if (kind === 'gst' && id) return '/app/gst/' + id
  if (kind === 'wallet') return '/app/wallet'
  return '/app'
}

function stringifyData(data = {}) {
  const out = {}
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) out[k] = String(v)
  }
  return out
}

async function pruneDeadTokens(tokens, responses) {
  const dead = []
  responses.forEach((r, i) => {
    if (!r.success && DEAD_TOKEN_CODES.has(r.error?.code)) dead.push(tokens[i])
  })
  if (dead.length) {
    await User.updateMany(
      { $or: [{ fcmTokens: { $in: dead } }, { fcmTokenMobile: { $in: dead } }] },
      { $pull: { fcmTokens: { $in: dead }, fcmTokenMobile: { $in: dead } } },
    ).catch((err) => logger.warn({ err }, 'Failed to prune expired FCM tokens'))
    await Session.updateMany({ fcmToken: { $in: dead } }, { $set: { fcmToken: null, fcmPlatform: null } }).catch((err) => logger.warn({ err }, 'Failed to prune expired session FCM tokens'))
  }
}

/** Send a push notification to an array of FCM registration tokens. */
export async function sendPushNotification(tokens, payload) {
  const uniqueTokens = [...new Set((tokens ?? []).filter(Boolean))]
  if (!uniqueTokens.length) return { successCount: 0, failureCount: 0, skipped: true }

  const data = stringifyData(payload?.data)
  if (overrideSender) return overrideSender(uniqueTokens, { title: payload.title, body: payload.body, data })

  const app = getFirebaseApp()
  if (!app) return { successCount: 0, failureCount: 0, disabled: true }

  const message = {
    notification: { title: String(payload.title ?? ''), body: String(payload.body ?? '') },
    data,
    tokens: uniqueTokens,
    android: { priority: 'high' },
    // FCM HTTP v1 rejects relative paths in webpush.fcmOptions.link; relative paths are handled via data.link in SW.
    ...(data.link?.startsWith('https://') ? { webpush: { fcmOptions: { link: data.link } } } : {}),
  }
  const response = await getMessaging(app).sendEachForMulticast(message)
  if (response.failureCount > 0) {
    const errors = response.responses
      .map((r, i) => (r.success ? null : { idx: i, code: r.error?.code, msg: r.error?.message }))
      .filter(Boolean)
      .slice(0, 10)
    logger.warn({ successCount: response.successCount, failureCount: response.failureCount, errors }, 'FCM multicast had failures')
  }
  await pruneDeadTokens(uniqueTokens, response.responses)
  return response
}

/** Send push notification to a single user across their registered web & mobile devices. */
export async function sendPushToUser(userId, { title, body, link, data = {} }, includeMobile = true) {
  if (!userId || !isPushEnabled()) return
  try {
    const user = await User.findById(userId).select('role status fcmTokens fcmTokenMobile').lean()
    if (!user || user.status !== 'active') return
    const tokens = [...(user.fcmTokens ?? []), ...(includeMobile ? (user.fcmTokenMobile ?? []) : [])]
    if (!tokens.length) return
    const hasActiveSession = await Session.exists({ subject: userId, kind: 'user', revokedAt: null, expiresAt: { $gt: new Date() } })
    if (!hasActiveSession) return
    const payloadData = {
      ...data,
      ...(link?.kind ? { type: link.kind } : {}),
      ...(link?.id ? { id: link.id } : {}),
      link: data.link ?? linkToPath(user.role, link),
    }
    await sendPushNotification(tokens, { title, body, data: payloadData })
  } catch (err) {
    logger.error({ err, userId: String(userId) }, 'FCM push to user failed')
  }
}

/** Send push notification to a batch of user IDs (e.g. admin broadcast). */
export async function sendPushToUsers(userIds, { title, body, data = {} }) {
  if (!userIds?.length || !isPushEnabled()) return
  try {
    const activeIds = await Session.distinct('subject', {
      subject: { $in: userIds },
      kind: 'user',
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
    if (!activeIds.length) return
    const users = await User.find({
      _id: { $in: activeIds },
      status: 'active',
      $or: [{ 'fcmTokens.0': { $exists: true } }, { 'fcmTokenMobile.0': { $exists: true } }],
    })
      .select('fcmTokens fcmTokenMobile')
      .lean()
    const tokens = users.flatMap((u) => [...(u.fcmTokens ?? []), ...(u.fcmTokenMobile ?? [])])
    if (!tokens.length) return
    // sendEachForMulticast supports up to 500 tokens per batch.
    for (let i = 0; i < tokens.length; i += 500) {
      await sendPushNotification(tokens.slice(i, i + 500), { title, body, data })
    }
  } catch (err) {
    logger.error({ err }, 'FCM broadcast push failed')
  }
}

/**
 * Send a push notification to every browser where an active admin is signed in to the panel and
 * allowed notifications. The token belongs to that browser's admin session, so pushes stop when the
 * session ends (log out, expiry, revoked) even if the admin is still signed in elsewhere.
 * link is an admin panel path, e.g. /admin/support/HD-1001. Never throws.
 */
export async function sendPushToAdmins({ title, body, link = '/admin', data = {} }) {
  if (!isPushEnabled()) return
  try {
    const sessions = await Session.find({ kind: 'admin', revokedAt: null, expiresAt: { $gt: new Date() }, fcmToken: { $type: 'string' } }).select('subject fcmToken').lean()
    if (!sessions.length) return
    const active = new Set((await AdminUser.find({ _id: { $in: sessions.map((s) => s.subject) }, status: 'active' }).select('_id').lean()).map((a) => String(a._id)))
    const tokens = [...new Set(sessions.filter((s) => active.has(String(s.subject))).map((s) => s.fcmToken))]
    if (!tokens.length) return
    for (let i = 0; i < tokens.length; i += 500) {
      await sendPushNotification(tokens.slice(i, i + 500), { title, body, data: { ...data, link } })
    }
  } catch (err) {
    logger.error({ err }, 'FCM push to admins failed')
  }
}
