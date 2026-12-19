import mongoose from 'mongoose'

/**
 * Shared dynamic document requirements for GST (New Registration) and ITR applications.
 * Admins can add, edit, reorder, activate/deactivate, mark required/optional, and choose
 * whether a requirement applies to GST, ITR, or Both without any app/web code changes.
 *
 * Applications store an immutable snapshot of applicable requirements at creation time.
 */
export const DOC_APPLIES_TO = ['gst', 'itr', 'both']

export const DEFAULT_DOCUMENT_REQUIREMENTS = [
  {
    key: 'address-proof',
    name: 'Address Proof',
    description: 'Aadhaar Card, Voter ID, Passport or Driving Licence',
    appliesTo: 'both',
    required: true,
    active: true,
    order: 0,
  },
  {
    key: 'electricity-bill',
    name: 'Electricity Bill',
    description: 'Latest electricity bill of the premises',
    appliesTo: 'gst',
    required: true,
    active: true,
    order: 1,
  },
  {
    key: 'rent-agreement-noc',
    name: 'Rent Agreement / NOC',
    description: 'Submit either a Rent Agreement or Property Owner NOC as applicable to your situation',
    appliesTo: 'gst',
    required: false,
    active: true,
    order: 2,
  },
  {
    key: 'pan-card',
    name: 'PAN Card',
    description: 'Clear photo of your PAN card',
    appliesTo: 'both',
    required: true,
    active: true,
    order: 3,
  },
  {
    key: 'bank-passbook',
    name: 'Bank Passbook',
    description: 'First page of bank passbook or cancelled cheque',
    appliesTo: 'both',
    required: true,
    active: true,
    order: 4,
  },
]

const documentRequirementSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 60 },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    appliesTo: { type: String, enum: DOC_APPLIES_TO, required: true, default: 'both' },
    required: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  },
  { timestamps: true },
)

documentRequirementSchema.index({ active: 1, appliesTo: 1, order: 1 })
export const DocumentRequirement = mongoose.model('DocumentRequirement', documentRequirementSchema)
