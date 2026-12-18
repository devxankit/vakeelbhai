import mongoose from 'mongoose'
import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { ok } from '../../utils/http.js'
import { audit } from '../audit/audit.service.js'
import { User } from '../users/user.model.js'
import { Notification } from '../notifications/notifications.js'
import { sendPushToUsers } from '../../providers/push/firebase.js'
import { toUser } from '../../realtime/io.js'

/**
 * Content the admin manages (SCOPE-OF-WORK 12 "Content"): FAQs and the legal pages, shown in
 * the app and on the website. Until the admin edits them, the draft texts below are served
 * (marked as drafts) so the screens are never empty.
 */
export const DOC_KEYS = ['terms', 'privacy', 'refund']

const DEFAULTS = {
  faqs: [
    { q: 'Will the advocate see my phone number?', a: "No. You and your advocate talk through private chat in the app. Neither side's phone number is shared.", audience: 'all' },
    { q: 'When does the advocate get paid?', a: "Your payment is held by Vakeel Bhai. It is released after you confirm the work is done, or automatically after the auto-confirm period if you don't raise a dispute.", audience: 'all' },
    { q: 'How are advocates verified?', a: "Our team checks each advocate's District Bar Association card, State Bar Council certificate, enrolment certificate and Aadhaar before their profile goes live.", audience: 'all' },
    { q: 'Can I get a refund?', a: 'If the work is not done, raise a dispute from the request screen before confirming. Our team reviews it and can refund you.', audience: 'client' },
    { q: 'How does e-Challan payment work?', a: 'Add your vehicle, select the challans and pay in the app. Vakeel Bhai pays the traffic department for you and you get the department receipt here.', audience: 'client' },
    { q: 'How does the commission work for advocates?', a: 'Vakeel Bhai keeps a commission (set by the admin) plus GST on that commission. The rest goes to your wallet when the client confirms.', audience: 'advocate' },
  ],
  terms: {
    title: 'Terms of use',
    body: [
      'Vakeel Bhai is a technology platform that connects clients with independent, verified advocates. Vakeel Bhai is not a law firm and does not give legal advice.',
      'Advocates set their own fees. Payments are made through Vakeel Bhai and held until the client confirms the work, or until the auto-confirm period passes without a dispute.',
      "Vakeel Bhai keeps a platform commission from the advocate's fee, plus GST on it.",
    ],
  },
  privacy: {
    title: 'Privacy policy',
    body: [
      "Last updated: 14 December 2026",
      "This privacy policy explains how Vakeelbhai (\"Vakeelbhai\", \"we\", \"us\") collects, uses, shares and protects your personal data when you use the Vakeelbhai mobile app and the website vakeelbhai.com (together, the \"Platform\"). Vakeelbhai is a technology platform that connects clients with independent, verified advocates, and helps users pay traffic e-Challans and request GST filing. By using the Platform you agree to this policy. If you do not agree, please do not use the Platform.",
      "1. Data we collect from clients. Mobile number (used to log in with a one-time code); name, email address, city, state and district; the legal issue you describe, your preferred language and any documents or photos you attach to a request; messages, photos and documents you send in chat; vehicle registration numbers and challan details for e-Challan; GSTIN, return details and documents for GST filing; referral codes; and records of payments, invoices, refunds, wallet credits and ratings or reviews you give.",
      "2. Data we collect from advocates. In addition to the above: address, practice areas, years of experience, courts, Bar Council enrolment number, profile photo, and verification documents (District Bar Association card, State Bar Council certificate, enrolment certificate and Aadhaar front and back); membership details; and bank account or UPI details used to pay your earnings.",
      "3. Data collected automatically. When you use the Platform our servers record technical data needed to run and secure the service, such as IP address, device and app version, date and time of requests, and error logs. If you allow notifications, we store a push-notification token for your device. We do not use advertising identifiers, we do not show ads and we do not track you across other apps or websites.",
      "4. Payments. Payments are processed by Razorpay. Your card, UPI or net-banking details are entered in Razorpay's secure checkout and are handled by Razorpay under its own privacy policy. Vakeelbhai does not see or store your full card number, CVV or UPI PIN. We keep a record of each payment (amount, date, status, reference numbers and GST invoice).",
      "5. How we use your data. To create and secure your account and log you in; to receive your request and assign a suitable verified advocate; to let you and your advocate chat and share documents; to take payments, hold them until work is confirmed, pay advocates, process refunds and issue GST invoices; to verify advocates before their profile goes live; to pay e-Challans and process GST filing requests you ask for; to send you service updates by SMS, push notification or WhatsApp (you can switch push and WhatsApp updates off in Settings); to give customer support and resolve disputes; to prevent fraud and misuse; and to meet our legal, tax and accounting obligations.",
      "6. What other users see. Phone numbers are never shared between clients and advocates. An advocate assigned to your request sees your name, the request details, documents you attach and your chat messages. A client sees the assigned advocate's name, photo, experience, practice areas and district. Advocate verification documents, including Aadhaar, are visible only to the Vakeelbhai verification team and are never shown to clients.",
      "7. Who we share data with. We do not sell your personal data. We share only what is needed with service providers who work for us under contract: Razorpay (payments and refunds), our SMS provider (one-time login codes and alerts), Google Firebase (push notifications), our cloud hosting and database providers (where the Platform and its data are stored), and the e-Challan and GST service partners and government portals needed to complete a payment or filing you ask for. We may also disclose data when required by law, a court order or a government authority, or to protect the rights, safety and property of our users and Vakeelbhai.",
      "8. Data storage and security. Your data is stored on secure servers and transmitted over encrypted connections (HTTPS). Verification documents and chat files are stored privately and served only to people allowed to see them. Access by our team is limited to staff who need it for their work. No method of transmission or storage is completely secure, but we take reasonable technical and organisational measures to protect your data.",
      "9. How long we keep data. We keep your account data while your account is active. When you delete your account we erase or anonymise your profile (name, email, photo and contact details). Records we must keep by law, such as payment, invoice, tax and case records, are kept for the period required by Indian law (generally up to 8 years) and then deleted. Server logs are kept for a short period for security purposes.",
      "10. Your rights and choices. Under the Digital Personal Data Protection Act, 2023 and other applicable law, you can ask to access the personal data we hold about you, correct or update it, and erase it; withdraw consent (this may stop us from providing some services); and nominate another person to exercise your rights in case of death or incapacity. You can edit your profile in the app and switch notifications on or off in Settings.",
      "11. Deleting your account. You can delete your account at any time in the app: Profile > Settings > Delete my account. You can also ask us to delete your account and data by emailing vakeelbhai633@gmail.com from your registered email or with your registered mobile number. We act on deletion requests within 30 days, subject to the records we must keep by law as explained in section 9.",
      "12. Children. The Platform is meant only for people aged 18 and over. We do not knowingly collect data from children. If you believe a child has given us personal data, contact us and we will delete it.",
      "13. Changes to this policy. We may update this policy from time to time. We will post the new version on this page with a new \"Last updated\" date, and tell you in the app if the changes are significant.",
      "14. Contact and grievance officer. If you have a question or complaint about this policy or your personal data, contact our Grievance Officer at vakeelbhai633@gmail.com or through Help desk in the app. We acknowledge complaints within 48 hours and resolve them within 30 days, as required by the Information Technology Act, 2000 and the rules made under it.",
    ],
  },
  refund: {
    title: 'Refund policy',
    body: [
      'If the agreed work is not done, raise a dispute before confirming. The payment stays on hold while our team reviews it.',
      'If the dispute is upheld, the amount is refunded to your original payment method.',
      'If we cannot pay an e-Challan to the department, you get the full amount back.',
      'Membership fees are non-refundable once the membership is active.',
    ],
  },
}

const contentSchema = new mongoose.Schema(
  {
    _id: String,
    title: String,
    body: { type: [String], default: undefined },
    faqs: { type: [new mongoose.Schema({ q: String, a: String, audience: { type: String, enum: ['all', 'client', 'advocate'], default: 'all' } }, { _id: false })], default: undefined },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  },
  { timestamps: true },
)
export const Content = mongoose.model('Content', contentSchema)

/** Everything, with drafts filled in from DEFAULTS. */
export async function allContent() {
  const rows = new Map((await Content.find().lean()).map((c) => [c._id, c]))
  const faqs = rows.get('faqs')
  const docs = Object.fromEntries(
    DOC_KEYS.map((k) => {
      const c = rows.get(k)
      return [k, c ? { title: c.title, body: c.body, draft: false, updatedAt: c.updatedAt } : { ...DEFAULTS[k], draft: true, updatedAt: null }]
    }),
  )
  return { faqs: faqs ? faqs.faqs : DEFAULTS.faqs, faqsDraft: !faqs, ...docs }
}

export function contentRoutes() {
  const r = Router()
  r.get('/', async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=120')
    ok(res, await allContent())
  })
  return r
}

export function adminContentRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get('/content', async (_req, res) => ok(res, await allContent()))

  r.put(
    '/content/faqs',
    requireAdmin('super_admin'),
    validate({ body: z.object({ faqs: z.array(z.object({ q: z.string().trim().min(5).max(200), a: z.string().trim().min(5).max(1500), audience: z.enum(['all', 'client', 'advocate']).default('all') })).max(60) }) }),
    async (req, res) => {
      await Content.findByIdAndUpdate('faqs', { $set: { faqs: req.valid.body.faqs, updatedBy: req.auth.id } }, { upsert: true })
      await audit(req, { action: 'content.faqs', entityType: 'Content', entityId: 'faqs', after: { count: req.valid.body.faqs.length } })
      ok(res, await allContent())
    },
  )

  r.put(
    '/content/:key',
    requireAdmin('super_admin'),
    validate({ params: z.object({ key: z.enum(DOC_KEYS) }), body: z.object({ title: z.string().trim().min(3).max(80), body: z.array(z.string().trim().min(1).max(3000)).min(1).max(80) }) }),
    async (req, res) => {
      await Content.findByIdAndUpdate(req.valid.params.key, { $set: { ...req.valid.body, updatedBy: req.auth.id } }, { upsert: true })
      await audit(req, { action: 'content.' + req.valid.params.key, entityType: 'Content', entityId: req.valid.params.key })
      ok(res, await allContent())
    },
  )

  /** Notification broadcast to clients, advocates or everyone (in-app; push later). */
  r.post(
    '/notifications/broadcast',
    requireAdmin('super_admin'),
    validate({ body: z.object({ audience: z.enum(['clients', 'advocates', 'all']), title: z.string().trim().min(3).max(120), body: z.string().trim().min(5).max(400) }) }),
    async (req, res) => {
      const { audience, title, body } = req.valid.body
      const f = { status: 'active', ...(audience === 'all' ? {} : { role: audience === 'clients' ? 'client' : 'advocate' }) }
      let sent = 0
      let batch = []
      const broadcastLink = audience === 'clients' ? '/app' : audience === 'advocates' ? '/advocate' : '/'
      const flush = async () => {
        if (!batch.length) return
        const docs = await Notification.insertMany(batch.map((u) => ({ user: u, title, body })))
        docs.forEach((n) => toUser(n.user, 'notification', { id: String(n._id), title, body, link: null, read: false, at: n.createdAt }))
        await sendPushToUsers(batch, { title, body, data: { type: 'broadcast', link: broadcastLink } })
        sent += docs.length
        batch = []
      }
      for await (const u of User.find(f).select('_id').lean().cursor()) {
        batch.push(u._id)
        if (batch.length >= 500) await flush()
      }
      await flush()
      await audit(req, { action: 'notification.broadcast', entityType: 'Notification', entityId: audience, after: { title, sent } })
      ok(res, { sent })
    },
  )

  return r
}
