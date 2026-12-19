import mongoose from 'mongoose'

/**
 * Genuine functional permissions controllable per membership plan.
 * Every key maps directly to backend authorization checks.
 */
export const PLAN_FEATURE_DEFS = [
  { key: 'listedInExplore', label: 'Listed in Explore directory', description: 'Show advocate profile to clients browsing Explore' },
  { key: 'receiveClientCases', label: 'Receive & handle client cases', description: 'Eligible for case assignment, accepting cases, and quoting fees' },
]

export const DEFAULT_PLAN_FEATURES = Object.freeze({ listedInExplore: true, receiveClientCases: true })

export function normalizeFeatures(raw) {
  return {
    listedInExplore: raw?.listedInExplore ?? true,
    receiveClientCases: raw?.receiveClientCases ?? true,
  }
}

export function planDuration(p) {
  const unit = (p?.durationUnit ?? p?.unit) === 'days' ? 'days' : 'months'
  const value = p?.durationValue ?? p?.value ?? p?.durationMonths ?? p?.months ?? 1
  const months = unit === 'months' ? value : null
  const label = unit === 'days' ? `${value} ${value === 1 ? 'day' : 'days'}` : `${value} ${value === 1 ? 'month' : 'months'}`
  return { value, unit, months, label }
}

const featuresSchema = new mongoose.Schema(
  {
    listedInExplore: { type: Boolean, default: true },
    receiveClientCases: { type: Boolean, default: true },
  },
  { _id: false },
)

/**
 * Advocate membership plans, created by the admin (SOW 4.4, SCOPE-OF-WORK 3.4).
 * No plans or prices are built in. Supports validity in days or months (backward compatible
 * with durationMonths) and structured feature permissions.
 */
const planSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    durationMonths: { type: Number, min: 1, max: 60 },
    durationValue: { type: Number, min: 1, max: 1825 },
    durationUnit: { type: String, enum: ['days', 'months'], default: 'months' },
    /** Price before GST, in paise. null = not decided yet. */
    pricePaise: { type: Number, default: null, min: 0 },
    features: { type: featuresSchema, default: () => ({ ...DEFAULT_PLAN_FEATURES }) },
    benefits: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
    note: { type: String, trim: true, maxlength: 80, default: '' },
    highlight: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  },
  { timestamps: true },
)

planSchema.index({ active: 1, order: 1 })

export const MembershipPlan = mongoose.model('MembershipPlan', planSchema)
