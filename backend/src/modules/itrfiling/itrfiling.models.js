import mongoose from 'mongoose'

/**
 * ITR filing assistance: a client submits an income tax return application, views the
 * dynamic ITR document checklist snapshot, uploads documents, chats on a linked help-desk
 * ticket (topic "itr"), pays the admin-quoted fee (+ GST), and tracks progress to filing.
 *
 * Lifecycle:
 * requested -> in_review -> documents_needed -> fee_pending -> paid -> processing -> filed -> closed
 */
export const ITR_ASSESSMENT_YEARS = ['2026-27', '2025-26', '2024-25', '2023-24']
export const ITR_FILING_TYPES = [
  'Salaried / Pension (ITR-1)',
  'Capital Gains / Multiple Properties (ITR-2)',
  'Business / Profession (ITR-3)',
  'Presumptive Business / Freelancer (ITR-4)',
  'Other / Not sure',
]
export const ITR_INCOME_SOURCES = [
  'Salary',
  'Business / Profession',
  'House Property',
  'Capital Gains',
  'Freelance / Consultancy',
  'Other Income',
]
export const ITR_INCOME_RANGES = [
  'Below ₹2.5 Lakh',
  '₹2.5 Lakh – ₹5 Lakh',
  '₹5 Lakh – ₹10 Lakh',
  '₹10 Lakh – ₹25 Lakh',
  'Above ₹25 Lakh',
]
export const ITR_TAX_REGIMES = ['new', 'old', 'unsure']
export const ITR_CAPITAL_GAINS_TYPES = ['ltcg_112a_upto_125k', 'other_or_above_125k', 'unsure']
export const ITR_STATUS = ['draft', 'requested', 'in_review', 'documents_needed', 'fee_pending', 'paid', 'processing', 'filed', 'closed']

const fileRef = new mongoose.Schema({ path: { type: String, required: true }, mime: String, size: Number, sha256: String, uploadedAt: Date }, { _id: false })
const checklistItemSchema = new mongoose.Schema(
  {
    requirementId: mongoose.Schema.Types.ObjectId,
    key: String,
    name: String,
    description: String,
    required: Boolean,
    order: Number,
  },
  { _id: false },
)

const itrFilingSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assessmentYear: { type: String, required: true, trim: true, maxlength: 20 },
    filingType: { type: String, enum: ITR_FILING_TYPES, required: true, default: 'Salaried / Pension (ITR-1)' },
    applicantName: { type: String, required: true, trim: true, maxlength: 120 },
    pan: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    contactPhone: { type: String, required: true, trim: true, maxlength: 15 },
    contactEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
    incomeSources: { type: [String], enum: ITR_INCOME_SOURCES, required: true },
    capitalGainsType: { type: String, enum: ITR_CAPITAL_GAINS_TYPES, default: 'unsure' },
    annualIncomeRange: { type: String, enum: ITR_INCOME_RANGES, required: true },
    taxRegime: { type: String, enum: ITR_TAX_REGIMES, default: 'unsure' },
    note: { type: String, trim: true, maxlength: 1000, default: '' },
    /** Snapshot of applicable shared document requirements at application creation. */
    docChecklist: { type: [checklistItemSchema], default: [] },
    docs: {
      type: [new mongoose.Schema({ file: fileRef, name: String, requirementKey: { type: String, trim: true, default: '' } }, { timestamps: { createdAt: true, updatedAt: false } })],
      default: [],
    },
    status: { type: String, enum: ITR_STATUS, default: 'requested' },
    /** Set by default pricing or admin; client pays (fee + platformFee) + GST before filing proceeds. */
    feePaise: { type: Number, default: null, min: 0 },
    platformFeePaise: { type: Number, default: 0, min: 0 },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    paidAt: { type: Date, default: null },
    /** Atomic checkout lease preventing parallel open Payment creation. */
    checkoutLockUntil: { type: Date, default: null },
    /** Acknowledgement / e-verification number once filed. */
    filedRef: { type: String, default: '' },
    /** Super-admin missing-document override (does not mark docs as uploaded). */
    docOverride: {
      type: new mongoose.Schema(
        { reason: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' }, at: Date },
        { _id: false },
      ),
      default: null,
    },
    ticket: { type: mongoose.Schema.Types.ObjectId, ref: 'SupportTicket' },
    events: { type: [new mongoose.Schema({ status: String, at: Date, note: String }, { _id: false })], default: [] },
  },
  { timestamps: true },
)

itrFilingSchema.index({ user: 1, createdAt: -1 })
itrFilingSchema.index({ status: 1, updatedAt: -1 })
itrFilingSchema.index({ pan: 1 })
export const ItrFiling = mongoose.model('ItrFiling', itrFilingSchema)
