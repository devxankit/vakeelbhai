import mongoose from 'mongoose'
import { withTransaction } from '../../config/db.js'
import { removePrivate, savePrivate } from '../../providers/storage/privateFiles.js'
import { Payment } from '../payments/payment.models.js'
import { closeUnpaid, finalizePaid, persistOrderAndReconcile } from '../payments/payment.service.js'
import { offerAmounts, pickOffer, reserveOffer } from '../offers/offer.service.js'
import { filingTotal } from '../pricing/pricing.js'
import { conflict, notFound, unavailable } from '../../utils/errors.js'
import { env } from '../../config/env.js'

export const FILING_MAX_DOCS = 15

/**
 * Returns missing required checklist items from an application's frozen docChecklist snapshot.
 * Legacy records and GST return filings (docChecklist = []) always return [].
 */
export function missingRequiredDocs(app) {
  const checklist = app?.docChecklist ?? []
  if (!checklist.length) return []
  const uploaded = new Set((app.docs ?? []).map((d) => d.requirementKey).filter(Boolean))
  return checklist.filter((c) => c.required && !uploaded.has(c.key)).map((c) => ({ key: c.key, name: c.name }))
}

export const hasDocOverride = (app) => Boolean(app?.docOverride?.at)

/**
 * Deletes an encrypted private file ONLY if no database document still references its path.
 */
export async function safeRemovePrivate(relPath) {
  if (!relPath) return
  const models = mongoose.models
  const checks = [
    models.GstFiling?.exists({ 'docs.file.path': relPath }),
    models.ItrFiling?.exists({ 'docs.file.path': relPath }),
    models.ServiceRequest?.exists({ 'attachments.file.path': relPath }),
    models.CaseTransfer?.exists({ 'attachments.file.path': relPath }),
    models.CaseEntry?.exists({ 'file.path': relPath }),
    models.SupportMessage?.exists({ 'file.path': relPath }),
    models.Message?.exists({ 'file.path': relPath }),
    models.AdvocateProfile?.exists({
      $or: [
        { 'photo.path': relPath },
        { 'documents.districtBar.file.path': relPath },
        { 'documents.stateBar.file.path': relPath },
        { 'documents.enrolment.file.path': relPath },
        { 'documents.cop.file.path': relPath },
        { 'documents.aadhaarFront.file.path': relPath },
        { 'documents.aadhaarBack.file.path': relPath },
      ],
    }),
  ].filter(Boolean)
  const hits = await Promise.all(checks)
  if (hits.some(Boolean)) return
  await removePrivate(relPath)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Concurrency-safe checkout starter for GST and ITR filings:
 * - Acquires a short atomic lease on the parent filing document so simultaneous taps
 *   cannot create parallel active Payment records.
 * - Reuses an existing valid non-expired open order when amounts match.
 * - Expires stale/elapsed checkouts cleanly.
 */
export async function startLockedFilingCheckout({
  Model,
  filingId,
  userId,
  role = 'client',
  purpose,
  category = null,
  filingField,
  filingNumber,
  feePaise,
  platformFeePaise = 0,
  gstBp,
  code,
  provider,
  createPaymentNumber,
}) {
  const now = () => new Date()
  const cleanCode = code?.trim() ? code.trim().toUpperCase() : null

  // Fast-check for a valid open payment matching fee, rate, and requested coupon (or active auto-offer)
  const findValidOpen = async () => {
    const existing = await Payment.findOne({
      [filingField]: filingId,
      status: 'created',
      orderId: { $ne: null },
      expiresAt: { $gt: now() },
      'amounts.feePaise': feePaise,
      'amounts.platformFeePaise': platformFeePaise,
      'rates.gstBp': gstBp,
      'offer.code': cleanCode ?? null,
    }).sort({ createdAt: -1 })
    if (!existing) return null
    if (!cleanCode) {
      const auto = await pickOffer({
        code: undefined,
        userId,
        role,
        scope: purpose,
        category,
        feePaise: feePaise + platformFeePaise,
        ignorePaymentIds: [existing._id],
      })
      if (String(auto?._id ?? '') !== String(existing.offer?.id ?? '')) return null
    }
    return existing
  }

  let locked = false
  for (let attempt = 0; attempt < 25; attempt++) {
    const existing = await findValidOpen()
    if (existing) return { payment: existing, reused: true, zeroPay: existing.amounts.totalPaise === 0 }

    const leaseUntil = new Date(Date.now() + 15000)
    const claimed = await Model.findOneAndUpdate(
      {
        _id: filingId,
        paidAt: null,
        status: { $nin: ['draft', 'closed'] },
        $or: [{ checkoutLockUntil: null }, { checkoutLockUntil: { $lt: now() } }],
      },
      { $set: { checkoutLockUntil: leaseUntil } },
      { new: true },
    )
    if (claimed) {
      locked = true
      break
    }
    const fresh = await Model.findById(filingId).select('paidAt status').lean()
    if (!fresh) throw conflict('Application not found')
    if (fresh.paidAt) throw conflict('Already paid', 'ALREADY_PAID')
    if (fresh.status === 'closed') throw conflict('This application is closed')
    if (fresh.status === 'draft') throw conflict('Submit required documents before paying', 'INCOMPLETE_DOCUMENTS')
    await sleep(100)
  }

  if (!locked) {
    const existing = await findValidOpen()
    if (existing) return { payment: existing, reused: true, zeroPay: existing.amounts.totalPaise === 0 }
    throw conflict('Checkout is already in progress, please try again', 'CHECKOUT_IN_PROGRESS')
  }

  try {
    // Re-check after acquiring lease
    const existing = await findValidOpen()
    if (existing) return { payment: existing, reused: true, zeroPay: existing.amounts.totalPaise === 0 }

    const eligiblePaise = feePaise + platformFeePaise
    let totals = null
    let payment = await withTransaction(async (session) => {
      const open = await Payment.find({ [filingField]: filingId, status: 'created' }).session(session)
      const ts = now()
      for (const op of open) {
        const exp = op.expiresAt && op.expiresAt <= ts
        await closeUnpaid(session, op, exp ? 'expired' : 'cancelled', exp ? 'Checkout expired' : 'A new checkout was started')
      }

      const offer = await pickOffer({ code: cleanCode, userId, role, scope: purpose, category, feePaise: eligiblePaise }, session)
      const oa = offer ? offerAmounts(offer, eligiblePaise) : { discountPaise: 0 }
      totals = filingTotal({ feePaise, platformFeePaise, discountPaise: oa.discountPaise, gstBp })
      if (totals.totalPaise > 0 && !provider) throw unavailable('Online payment is not available yet', 'PAYMENTS_DISABLED')

      const [p] = await Payment.create(
        [
          {
            number: createPaymentNumber(),
            user: userId,
            purpose,
            [filingField]: filingId,
            amounts: {
              feePaise: totals.pricePaise,
              platformFeePaise: totals.platformFeePaise,
              discountPaise: totals.discountPaise,
              basePaise: totals.basePaise,
              gstPaise: totals.gstPaise,
              totalPaise: totals.totalPaise,
            },
            rates: { gstBp },
            offer: offer ? { id: offer._id, title: offer.title, code: offer.code, kind: offer.kind, cashbackPaise: 0 } : undefined,
            provider: totals.totalPaise > 0 ? provider.name : 'wallet',
            expiresAt: new Date(Date.now() + env.PAYMENT_EXPIRY_MINUTES * 60000),
          },
        ],
        { session },
      )
      if (offer) await reserveOffer(session, offer, { userId, paymentId: p._id, discountPaise: totals.discountPaise, cashbackPaise: 0 })
      return p
    })

    if (totals.totalPaise === 0) {
      await finalizePaid(payment._id, { gatewayPaymentId: null, method: 'free' })
      return { payment: await Payment.findById(payment._id), reused: false, zeroPay: true }
    }

    try {
      const { orderId } = await provider.createOrder({
        amountPaise: totals.totalPaise,
        receipt: payment.number,
        notes: { purpose, request: filingNumber, payment: payment.number },
      })
      payment = await persistOrderAndReconcile(payment, orderId, provider)
    } catch (e) {
      await withTransaction((session) => closeUnpaid(session, payment, 'failed', 'Gateway order failed'))
      throw e
    }
    return { payment, reused: false, zeroPay: false }
  } finally {
    await Model.updateOne({ _id: filingId }, { $set: { checkoutLockUntil: null } })
  }
}

/**
 * Transaction-safe document upload/replacement for GST and ITR filings.
 * Re-reads the parent document inside the transaction so concurrent replace/delete/max-doc checks are atomic.
 */
export async function replaceOrAddFilingDoc({ Model, filingId, userId, file, name, requirementKey, replaceDocId, replaceReq, maxDocs = FILING_MAX_DOCS, entityLabel = 'Application' }) {
  const saved = await savePrivate(file.buffer, userId)
  const newEntry = { file: { ...saved, mime: file.mime, uploadedAt: new Date() }, name, requirementKey }
  let stalePaths = []
  let updated = null

  try {
    await withTransaction(async (session) => {
      stalePaths = []
      const fresh = await Model.findOne({ _id: filingId, user: userId }).session(session)
      if (!fresh) throw notFound(entityLabel)
      if (['filed', 'closed'].includes(fresh.status)) throw conflict('This ' + entityLabel.toLowerCase() + ' is closed')

      if (replaceDocId) {
        const oldDoc = fresh.docs.id(replaceDocId)
        if (!oldDoc) throw notFound('Document')
        const pulled = await Model.findOneAndUpdate(
          { _id: fresh._id, status: { $nin: ['filed', 'closed'] }, 'docs._id': oldDoc._id },
          { $pull: { docs: { _id: oldDoc._id } } },
          { new: true, session },
        )
        if (!pulled) throw notFound('Document')
        if (oldDoc.file?.path) stalePaths.push(oldDoc.file.path)
        updated = await Model.findByIdAndUpdate(
          fresh._id,
          {
            $push: {
              docs: newEntry,
              events: { status: 'doc_replaced', at: new Date(), note: 'Replaced document: ' + (name || oldDoc.name || requirementKey || 'Document') },
            },
          },
          { new: true, session },
        )
        return
      }

      if (replaceReq && requirementKey) {
        const matching = fresh.docs.filter((d) => d.requirementKey === requirementKey)
        if (fresh.docs.length - matching.length + 1 > maxDocs) {
          throw conflict('You can add up to ' + maxDocs + ' documents')
        }
        if (matching.length) {
          await Model.updateOne({ _id: fresh._id }, { $pull: { docs: { requirementKey } } }, { session })
          for (const m of matching) {
            if (m.file?.path) stalePaths.push(m.file.path)
          }
        }
        updated = await Model.findByIdAndUpdate(
          fresh._id,
          {
            $push: {
              docs: newEntry,
              ...(matching.length ? { events: { status: 'doc_replaced', at: new Date(), note: 'Replaced document: ' + (name || requirementKey) } } : {}),
            },
          },
          { new: true, session },
        )
        return
      }

      if (fresh.docs.length >= maxDocs) throw conflict('You can add up to ' + maxDocs + ' documents')
      updated = await Model.findOneAndUpdate(
        { _id: fresh._id, status: { $nin: ['filed', 'closed'] }, [`docs.${maxDocs - 1}`]: { $exists: false } },
        { $push: { docs: newEntry } },
        { new: true, session },
      )
      if (!updated) throw conflict('You can add up to ' + maxDocs + ' documents')
    })
  } catch (err) {
    await removePrivate(saved.path).catch(() => {})
    throw err
  }

  for (const p of stalePaths) await safeRemovePrivate(p).catch(() => {})
  return updated
}

/**
 * Transaction-safe document deletion for GST and ITR filings.
 * Prevents concurrent deletes from emitting duplicate events and blocks deletion after payment/processing/filing.
 */
export async function deleteFilingDoc({ Model, filingId, userId, docId, entityLabel = 'Application' }) {
  let removedPath = ''
  let updated = null
  const blocked = ['paid', 'processing', 'filed', 'closed']

  await withTransaction(async (session) => {
    const fresh = await Model.findOne({ _id: filingId, user: userId }).session(session)
    if (!fresh) throw notFound(entityLabel)
    if (['filed', 'closed'].includes(fresh.status)) throw conflict('This ' + entityLabel.toLowerCase() + ' is closed')
    if (fresh.paidAt || ['paid', 'processing'].includes(fresh.status)) throw conflict('Documents cannot be deleted after payment')
    const d = fresh.docs.id(docId)
    if (!d) throw notFound('Document')
    removedPath = d.file?.path || ''
    updated = await Model.findOneAndUpdate(
      { _id: fresh._id, paidAt: null, status: { $nin: blocked }, 'docs._id': d._id },
      {
        $pull: { docs: { _id: d._id } },
        $push: { events: { status: 'doc_removed', at: new Date(), note: 'Removed document: ' + (d.name || d.requirementKey || 'Document') } },
      },
      { new: true, session },
    )
    if (!updated) throw conflict('Document could not be deleted')
  })

  await safeRemovePrivate(removedPath).catch(() => {})
  return updated
}
