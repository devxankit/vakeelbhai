import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PNG, bearer, clearDb, createAdmin, loginAdmin, loginUser, startTestServer } from './helpers.js'

let t
let admin
let planId
before(async () => (t = await startTestServer({ PAYMENT_PROVIDER: 'sandbox' })))
after(async () => t.stop())
beforeEach(async () => {
  await clearDb()
  await Category.insertMany(SOW_CATEGORIES.map((c, i) => ({ ...c, order: i })))
  await createAdmin()
  admin = (await loginAdmin(t)).token
  planId = (await t.api().post('/api/admin/plans').set(bearer(admin)).send({ name: 'Yearly', durationMonths: 12 }).expect(201)).body.data.id
})

const { Category } = await import('../src/modules/categories/category.model.js')
const { SOW_CATEGORIES } = await import('../src/modules/categories/sowCategories.js')
const { Otp } = await import('../src/modules/auth/otp.model.js')
const { User } = await import('../src/modules/users/user.model.js')
const { setPushSender } = await import('../src/providers/push/firebase.js')
const { notifyUser } = await import('../src/modules/notifications/notifications.js')
const DOCS = ['districtBar', 'stateBar', 'enrolment', 'cop', 'aadhaarFront', 'aadhaarBack']

async function advocate() {
  const s = await loginUser(t, '9876500001', 'advocate')
  const tok = s.accessToken
  await t.api().patch('/api/advocate/profile').set(bearer(tok)).send({ name: 'Rohan Malhotra', email: 'r@example.com', address: '1 Court Road', state: 'Madhya Pradesh', district: 'Indore', practice: ['criminal'], experienceYears: 10, courts: 'Indore District Court', enrolmentNumber: 'MP/1287/2014', copNumber: 'COP/1287/2020' }).expect(200)
  await t.api().put('/api/advocate/photo').set(bearer(tok)).attach('file', PNG, 'p.png').expect(200)
  for (const k of DOCS) await t.api().put('/api/advocate/documents/' + k).set(bearer(tok)).attach('file', PNG, 'd.png').expect(200)
  await t.api().post('/api/advocate/verification/submit').set(bearer(tok)).expect(200)
  await t.api().post('/api/admin/advocates/' + s.user.id + '/review').set(bearer(admin)).send({ decision: 'approve' }).expect(200)
  await t.api().post('/api/admin/advocates/' + s.user.id + '/membership').set(bearer(admin)).send({ planId, reason: 'Pilot advocate' }).expect(200)
  return { tok, id: s.user.id }
}

const list = async (tok) => (await t.api().get('/api/notifications').set(bearer(tok)).expect(200)).body
// Notifications are written after the response; give them a moment.
const settle = () => new Promise((r) => setTimeout(r, 150))

describe('Notifications', () => {
  test('each step of a request notifies the right person; read marks them', async () => {
    const a = await advocate()
    await settle()
    assert.deepEqual((await list(a.tok)).data.map((n) => n.title), ['Membership active', 'You are verified'])

    const c = await loginUser(t, '9876500100', 'client')
    await t.api().patch('/api/client/profile').set(bearer(c.accessToken)).send({ name: 'Rakesh Yadav', city: 'Indore' }).expect(200)
    const r = (await t.api().post('/api/client/requests').set(bearer(c.accessToken)).send({ category: 'criminal', issue: 'My brother was arrested in a cheque bounce matter. Hearing this week.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + r.id + '/assign').set(bearer(admin)).send({ advocateId: a.id }).expect(200)
    await t.api().post('/api/advocate/cases/' + r.id + '/accept').set(bearer(a.tok)).expect(200)
    await t.api().post('/api/advocate/cases/' + r.id + '/quote').set(bearer(a.tok)).send({ fee: 5000, scope: 'Bail application and one hearing.' }).expect(200)
    await settle()
    const mine = await list(c.accessToken)
    assert.deepEqual(mine.data.map((n) => n.title), ['Fee quote received', 'Advocate assigned'])
    assert.deepEqual(mine.data[0].link, { kind: 'request', id: r.id })
    assert.equal(mine.meta.unread, 2)
    assert.equal((await list(a.tok)).data[0].title, 'New client request')

    const res = await t.api().post('/api/notifications/read').set(bearer(c.accessToken)).send({}).expect(200)
    assert.equal(res.body.data.unread, 0)
    assert.ok((await list(c.accessToken)).data.every((n) => n.read))
  })
})

describe('Delete my account', () => {
  test('a client with no active work is erased; sessions end; the number can sign up again fresh', async () => {
    const c = await loginUser(t, '9876500100', 'client')
    await t.api().patch('/api/client/profile').set(bearer(c.accessToken)).send({ name: 'Rakesh Yadav', email: 'r@example.com', city: 'Indore' }).expect(200)
    await t.api().post('/api/client/requests').set(bearer(c.accessToken)).send({ category: 'criminal', issue: 'Need advice on a cheque bounce notice I received.', district: 'Indore', language: 'Hindi' }).expect(201)
    await t.api().delete('/api/auth/account').set(bearer(c.accessToken)).expect(200)
    await t.api().get('/api/client/profile').set(bearer(c.accessToken)).expect(401)
    await Otp.deleteMany({}) // skip the 30 s resend cooldown
    const again = await loginUser(t, '9876500100', 'client')
    assert.equal(again.isNew, true)
    assert.equal(again.user.name, '')
    assert.equal((await t.api().get('/api/client/requests').set(bearer(again.accessToken)).expect(200)).body.data.length, 0)
  })

  test('refused while a request is in progress', async () => {
    const a = await advocate()
    const c = await loginUser(t, '9876500100', 'client')
    const r = (await t.api().post('/api/client/requests').set(bearer(c.accessToken)).send({ category: 'criminal', issue: 'My brother was arrested in a cheque bounce matter. Hearing this week.', district: 'Indore', language: 'Hindi' }).expect(201)).body.data
    await t.api().post('/api/admin/requests/' + r.id + '/assign').set(bearer(admin)).send({ advocateId: a.id }).expect(200)
    const res = await t.api().delete('/api/auth/account').set(bearer(c.accessToken)).expect(409)
    assert.equal(res.body.error.code, 'ACTIVE_WORK')
    assert.equal((await t.api().delete('/api/auth/account').set(bearer(a.tok)).expect(409)).body.error.code, 'ACTIVE_WORK')
  })
})

describe('FCM push notifications', () => {
  test('saves, deduplicates, switches ownership, caps at 10, removes, and sends test + notification pushes', async () => {
    const sent = []
    setPushSender(async (tokens, payload) => {
      sent.push({ tokens, payload })
      return { successCount: tokens.length, failureCount: 0 }
    })
    try {
      const c1 = await loginUser(t, '9876500111', 'client')
      const c2 = await loginUser(t, '9876500112', 'client')

      // Save web + mobile tokens and verify deduplication & 10-token cap
      for (let i = 0; i < 12; i++) {
        await t.api().post('/api/fcm-tokens/save').set(bearer(c1.accessToken)).send({ token: 'web-token-00000-' + i, platform: 'web' }).expect(200)
      }
      await t.api().post('/api/fcm-tokens/mobile/save').set(bearer(c1.accessToken)).send({ token: 'mob-token-00000-1' }).expect(200)
      let u1 = await User.findById(c1.user.id).lean()
      assert.equal(u1.fcmTokens.length, 10)
      assert.equal(u1.fcmTokens[0], 'web-token-00000-2')
      assert.deepEqual(u1.fcmTokenMobile, ['mob-token-00000-1'])

      // Same device token saved by another account detaches from the old account
      await t.api().post('/api/fcm-tokens/save').set(bearer(c2.accessToken)).send({ token: 'web-token-00000-11', platform: 'web' }).expect(200)
      u1 = await User.findById(c1.user.id).lean()
      const u2 = await User.findById(c2.user.id).lean()
      assert.equal(u1.fcmTokens.includes('web-token-00000-11'), false)
      assert.deepEqual(u2.fcmTokens, ['web-token-00000-11'])

      // Test push endpoint
      const testRes = await t.api().post('/api/fcm-tokens/test').set(bearer(c2.accessToken)).expect(200)
      assert.equal(testRes.body.data.sent, 1)
      assert.equal(sent[0].payload.title, 'Vakeel Bhai Test Notification')
      assert.equal(sent[0].payload.data.link, '/app')

      // notifyUser sends both in-app notification and FCM push
      await notifyUser(c2.user.id, 'Case update', 'Your request has an update', { kind: 'request', id: 'VB-1001' })
      assert.equal(sent.length, 2)
      assert.equal(sent[1].payload.title, 'Case update')
      assert.equal(sent[1].payload.data.link, '/app/requests/VB-1001')

      // Admin broadcast sends push to active users with tokens
      await t.api().post('/api/admin/notifications/broadcast').set(bearer(admin)).send({ audience: 'clients', title: 'Maintenance notice', body: 'Scheduled update tonight.' }).expect(200)
      assert.equal(sent.length, 3)
      assert.equal(sent[2].payload.title, 'Maintenance notice')

      // Remove token on logout
      await t.api().delete('/api/fcm-tokens/remove').set(bearer(c2.accessToken)).send({ token: 'web-token-00000-11', platform: 'web' }).expect(200)
      assert.deepEqual((await User.findById(c2.user.id).lean()).fcmTokens, [])

      // Session-linked logout: logging out revokes only that device's FCM token automatically,
      // and when no active session remains, notifyUser sends no pushes.
      await t.api().post('/api/fcm-tokens/save').set(bearer(c1.accessToken)).send({ token: 'device-a-token-12345', platform: 'web' }).expect(200)
      await Otp.deleteMany({}) // skip the 30 s resend cooldown for second device login
      const c1b = await loginUser(t, '9876500111', 'client')
      await t.api().post('/api/fcm-tokens/save').set(bearer(c1b.accessToken)).send({ token: 'device-b-token-12345', platform: 'web' }).expect(200)
      await t.api().post('/api/auth/logout').set(bearer(c1.accessToken)).expect(200)
      const afterFirstLogout = await User.findById(c1.user.id).lean()
      assert.equal(afterFirstLogout.fcmTokens.includes('device-a-token-12345'), false)
      assert.equal(afterFirstLogout.fcmTokens.includes('device-b-token-12345'), true)

      const countBeforeSecondLogout = sent.length
      await t.api().post('/api/auth/logout').set(bearer(c1b.accessToken)).expect(200)
      assert.equal((await User.findById(c1.user.id).lean()).fcmTokens.includes('device-b-token-12345'), false)
      await notifyUser(c1.user.id, 'After logout', 'Should not be pushed', { kind: 'wallet' })
      assert.equal(sent.length, countBeforeSecondLogout)
    } finally {
      setPushSender(null)
    }
  })
})

describe('Admin panel push', () => {
  test('admins get a push for an advocate to verify and for help desk tickets; not after removing the token', async () => {
    const sent = []
    setPushSender(async (tokens, payload) => {
      sent.push({ tokens, payload })
      return { successCount: tokens.length, failureCount: 0 }
    })
    try {
      await t.api().post('/api/admin/fcm-tokens/save').set(bearer(admin)).send({ token: 'admin-web-token-1' }).expect(200)
      // A user token cannot be saved on the admin route.
      const c = await loginUser(t, '9876500120', 'client')
      await t.api().post('/api/admin/fcm-tokens/save').set(bearer(c.accessToken)).send({ token: 'x-token-000001' }).expect(403)

      // An advocate submits for verification.
      const s = await loginUser(t, '9876500002', 'advocate')
      await t.api().patch('/api/advocate/profile').set(bearer(s.accessToken)).send({ name: 'Rohan Malhotra', email: 'r@example.com', address: '1 Court Road', state: 'Madhya Pradesh', district: 'Indore', practice: ['criminal'], experienceYears: 10, courts: 'Indore District Court', enrolmentNumber: 'MP/1287/2014', copNumber: 'COP/1287/2020' }).expect(200)
      await t.api().put('/api/advocate/photo').set(bearer(s.accessToken)).attach('file', PNG, 'p.png').expect(200)
      for (const k of DOCS) await t.api().put('/api/advocate/documents/' + k).set(bearer(s.accessToken)).attach('file', PNG, 'd.png').expect(200)
      await t.api().post('/api/advocate/verification/submit').set(bearer(s.accessToken)).expect(200)
      await settle()
      const review = sent.find((x) => x.payload.title === 'New advocate to verify')
      assert.ok(review, 'verification push sent')
      assert.deepEqual(review.tokens, ['admin-web-token-1'])
      assert.equal(review.payload.data.link, '/admin/advocates/' + s.user.id)

      // A client opens a ticket and writes again.
      const tk = (await t.api().post('/api/support/tickets').set(bearer(c.accessToken)).send({ topic: 'payments', subject: 'Refund', message: 'Where is my refund?' }).expect(201)).body.data
      await t.api().post('/api/support/tickets/' + tk.id + '/messages').set(bearer(c.accessToken)).send({ text: 'Any update?' }).expect(201)
      await settle()
      const opened = sent.find((x) => x.payload.title === 'New help desk ticket ' + tk.id)
      assert.ok(opened, 'new ticket push sent')
      assert.equal(opened.payload.data.link, '/admin/support/' + tk.id)
      assert.ok(sent.find((x) => x.payload.title === 'New message on ' + tk.id && x.payload.body.includes('Any update?')))

      // The admin's own reply does not push to admins.
      const before = sent.filter((x) => x.tokens.includes('admin-web-token-1')).length
      await t.api().post('/api/admin/support/' + tk.id + '/messages').set(bearer(admin)).send({ text: 'Processing it today.' }).expect(201)
      // The same browser also used by a client: saving it as a user token keeps the admin push.
      await t.api().post('/api/fcm-tokens/save').set(bearer(c.accessToken)).send({ token: 'admin-web-token-1', platform: 'web' }).expect(200)
      await t.api().post('/api/support/tickets/' + tk.id + '/messages').set(bearer(c.accessToken)).send({ text: 'Still there?' }).expect(201)
      await settle()
      assert.ok(sent.find((x) => x.payload.title === 'New message on ' + tk.id && x.payload.body.includes('Still there?') && x.tokens.includes('admin-web-token-1')))

      // Removed: no more admin pushes to it.
      await t.api().delete('/api/admin/fcm-tokens/remove').set(bearer(admin)).send({ token: 'admin-web-token-1' }).expect(200)
      const afterRemove = sent.filter((x) => x.payload.title.startsWith('New message on')).length
      await t.api().post('/api/support/tickets/' + tk.id + '/messages').set(bearer(c.accessToken)).send({ text: 'Thanks' }).expect(201)
      await settle()
      assert.equal(sent.filter((x) => x.payload.title.startsWith('New message on')).length, afterRemove)
      assert.ok(before >= 3)

      // Saved again, then the admin logs out: the session ends, so pushes stop too.
      await t.api().post('/api/admin/fcm-tokens/save').set(bearer(admin)).send({ token: 'admin-web-token-2' }).expect(200)
      await t.api().post('/api/admin/auth/logout').set(bearer(admin)).expect(200)
      await t.api().post('/api/support/tickets/' + tk.id + '/messages').set(bearer(c.accessToken)).send({ text: 'Hello?' }).expect(201)
      await settle()
      assert.equal(sent.filter((x) => x.tokens.includes('admin-web-token-2')).length, 0)
    } finally {
      setPushSender(null)
    }
  })
})
