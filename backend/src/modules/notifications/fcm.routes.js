import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin, requireUser } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { ok } from '../../utils/http.js'
import { User } from '../users/user.model.js'
import { Session } from '../auth/session.model.js'
import { isPushEnabled, linkToPath, sendPushNotification } from '../../providers/push/firebase.js'

const MAX_TOKENS_PER_PLATFORM = 10
const tokenSchema = z.string().trim().min(10, 'Invalid FCM token').max(1024)
const platformSchema = z.enum(['web', 'mobile']).default('web')

async function saveTokenForUser(userId, sid, token, platform) {
  const field = platform === 'mobile' ? 'fcmTokenMobile' : 'fcmTokens'
  // A device switching accounts/roles should no longer receive notifications for the old account.
  await User.updateMany({ _id: { $ne: userId }, [field]: token }, { $pull: { [field]: token } })
  // User sessions only: the same browser may also have an admin panel session with this token.
  await Session.updateMany({ _id: { $ne: sid }, kind: 'user', fcmToken: token }, { $set: { fcmToken: null, fcmPlatform: null } })
  // Pull first then push with $slice so the newest token sits at the end without duplicates.
  await User.updateOne({ _id: userId }, { $pull: { [field]: token } })
  await User.updateOne({ _id: userId }, { $push: { [field]: { $each: [token], $slice: -MAX_TOKENS_PER_PLATFORM } } })
  if (sid) await Session.updateOne({ _id: sid }, { $set: { fcmToken: token, fcmPlatform: platform } })
}

export function fcmTokenRoutes() {
  const r = Router()
  r.use(requireUser())

  /** Save a web or mobile FCM registration token for the signed-in user. */
  r.post('/save', validate({ body: z.object({ token: tokenSchema, platform: platformSchema }) }), async (req, res) => {
    const { token, platform } = req.valid.body
    await saveTokenForUser(req.auth.id, req.auth.sid, token, platform)
    ok(res, { saved: true, platform })
  })

  /** Convenience endpoint for mobile apps. */
  r.post('/mobile/save', validate({ body: z.object({ token: tokenSchema }) }), async (req, res) => {
    await saveTokenForUser(req.auth.id, req.auth.sid, req.valid.body.token, 'mobile')
    ok(res, { saved: true, platform: 'mobile' })
  })

  /** Remove an FCM registration token (e.g. on logout). */
  r.delete('/remove', validate({ body: z.object({ token: tokenSchema, platform: z.enum(['web', 'mobile']).optional() }) }), async (req, res) => {
    const { token, platform } = req.valid.body
    const pull = platform ? { [platform === 'mobile' ? 'fcmTokenMobile' : 'fcmTokens']: token } : { fcmTokens: token, fcmTokenMobile: token }
    await Promise.all([
      User.updateOne({ _id: req.auth.id }, { $pull: pull }),
      Session.updateMany({ subject: req.auth.id, fcmToken: token }, { $set: { fcmToken: null, fcmPlatform: null } }),
    ])
    ok(res, { removed: true })
  })

  /** Send a test push notification to all tokens registered on the caller's account. */
  r.post('/test', async (req, res) => {
    const user = await User.findById(req.auth.id).select('role fcmTokens fcmTokenMobile').lean()
    const tokens = [...new Set([...(user?.fcmTokens ?? []), ...(user?.fcmTokenMobile ?? [])])]
    if (!tokens.length) return ok(res, { sent: 0, totalTokens: 0, enabled: isPushEnabled(), message: 'No FCM tokens registered for this account' })
    const result = await sendPushNotification(tokens, {
      title: 'Vakeel Bhai Test Notification',
      body: 'Push notifications are working for your account.',
      data: { type: 'test', link: linkToPath(user.role, null) },
    })
    ok(res, { sent: result.successCount ?? 0, failed: result.failureCount ?? 0, totalTokens: tokens.length, enabled: isPushEnabled() })
  })

  return r
}

/** Web push tokens for the admin panel: new advocates to verify, help desk tickets. */
export function adminFcmTokenRoutes() {
  const r = Router()
  r.use(requireAdmin())

  // The token is kept on this browser's admin session: it receives pushes only while that session lives.
  r.post('/save', validate({ body: z.object({ token: tokenSchema }) }), async (req, res) => {
    const { token } = req.valid.body
    // One browser, one admin session: a token moves to the session that saved it last.
    await Session.updateMany({ _id: { $ne: req.auth.sid }, kind: 'admin', fcmToken: token }, { $set: { fcmToken: null, fcmPlatform: null } })
    await Session.updateOne({ _id: req.auth.sid, kind: 'admin' }, { $set: { fcmToken: token, fcmPlatform: 'web' } })
    ok(res, { saved: true })
  })

  r.delete('/remove', validate({ body: z.object({ token: tokenSchema }) }), async (req, res) => {
    await Session.updateMany({ kind: 'admin', subject: req.auth.id, fcmToken: req.valid.body.token }, { $set: { fcmToken: null, fcmPlatform: null } })
    ok(res, { removed: true })
  })

  return r
}
