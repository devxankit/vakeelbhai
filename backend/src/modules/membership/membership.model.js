import mongoose from 'mongoose'
import { nextSeq } from '../common/counter.model.js'
import { AdvocateProfile } from '../advocates/advocate.models.js'
import { DEFAULT_PLAN_FEATURES, normalizeFeatures, planDuration } from './plan.model.js'

const featuresSchema = new mongoose.Schema(
  {
    listedInExplore: { type: Boolean, default: true },
    receiveClientCases: { type: Boolean, default: true },
  },
  { _id: false },
)

/**
 * An advocate's membership period (SOW 4.4, SCOPE-OF-WORK 3.4). One document per paid or
 * granted period; renewing adds a new period starting at the current end date.
 * Snapshots the plan's feature permissions and validity so later plan edits do not
 * retroactively alter existing subscribers.
 */
const membershipSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    plan: { type: mongoose.Schema.Types.ObjectId, ref: 'MembershipPlan' },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment' },
    planName: { type: String, required: true },
    memberId: { type: String, required: true },
    durationValue: { type: Number, min: 1, max: 1825 },
    durationUnit: { type: String, enum: ['days', 'months'], default: 'months' },
    features: { type: featuresSchema, default: () => ({ ...DEFAULT_PLAN_FEATURES }) },
    benefitsSnapshot: { type: [String], default: [] },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    source: { type: String, enum: ['payment', 'admin_grant'], required: true },
    grantedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
    reason: { type: String, maxlength: 300 },
    revokedAt: Date,
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
    revokeReason: { type: String, maxlength: 300 },
  },
  { timestamps: true },
)

membershipSchema.index({ user: 1, endAt: -1 })
membershipSchema.index({ payment: 1 })

export const Membership = mongoose.model('Membership', membershipSchema)

/** The membership covering now, or null. */
export const activeMembership = (userId, session) => Membership.findOne({ user: userId, revokedAt: null, startAt: { $lte: new Date() }, endAt: { $gt: new Date() } }).sort({ endAt: -1 }).session(session ?? null)

/** Current or latest non-revoked period (for showing the card and renewing). */
export const latestMembership = (userId) => Membership.findOne({ user: userId, revokedAt: null }).sort({ endAt: -1 })

/** Check whether an active, non-revoked membership grants a specific permission. */
export function hasMembershipFeature(membershipDoc, featureKey) {
  if (!membershipDoc || membershipDoc.revokedAt) return false
  const now = new Date()
  if (membershipDoc.startAt > now || membershipDoc.endAt <= now) return false
  return !!normalizeFeatures(membershipDoc.features)[featureKey]
}

export function membershipDuration(m) {
  if (m?.durationValue != null) return planDuration({ durationValue: m.durationValue, durationUnit: m.durationUnit ?? 'months' })
  if (!m?.startAt || !m?.endAt) return planDuration({ durationValue: 1, durationUnit: 'months' })
  const start = new Date(m.startAt)
  const end = new Date(m.endAt)
  const months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth())
  if (months >= 1 && Math.abs(addMonths(start, months).getTime() - end.getTime()) <= 86400000) {
    return planDuration({ durationValue: months, durationUnit: 'months' })
  }
  const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000))
  return planDuration({ durationValue: days, durationUnit: 'days' })
}

/**
 * Serialize all concurrent membership writes (payment activation, admin grants, revokes,
 * and refund recalculations) per advocate inside a MongoDB transaction.
 */
export async function lockAdvocateMembership(userId, session) {
  return AdvocateProfile.findOneAndUpdate(
    { user: userId },
    { $inc: { membershipSeq: 1 } },
    { upsert: true, new: true, setDefaultsOnInsert: true, session },
  )
}

/** The advocate's permanent member ID, created once under the transaction lock. */
export async function memberIdFor(userId, session) {
  const prof = await AdvocateProfile.findOne({ user: userId }).select('memberId').session(session ?? null).lean()
  if (prof?.memberId) return prof.memberId
  const prev = await Membership.findOne({ user: userId }).sort({ createdAt: 1 }).select('memberId').session(session ?? null).lean()
  const id = prev?.memberId || 'VB-AD-' + String(await nextSeq('memberId', 0, session)).padStart(5, '0')
  await AdvocateProfile.updateOne({ user: userId }, { $set: { memberId: id } }, { session })
  return id
}

export function addDays(date, days) {
  const d = new Date(date)
  d.setDate(d.getDate() + days)
  return d
}

/** Add calendar months while clamping end-of-month dates (e.g. Jan 31 + 1m -> Feb 28/29). */
export function addMonths(date, months) {
  const d = new Date(date)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, lastDay))
  return d
}

export function addValidity(date, spec) {
  const dur = planDuration(spec)
  return dur.unit === 'days' ? addDays(date, dur.value) : addMonths(date, dur.value)
}
