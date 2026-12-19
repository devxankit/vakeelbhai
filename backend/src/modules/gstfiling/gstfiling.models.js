import mongoose from 'mongoose'

/**
 * GST filing assistance (SCOPE-OF-WORK 10): a client asks our team to file a return or
 * register for GST. Workflow: requested → in_review → documents_needed → filed → closed.
 * The admin sets the service fee; the client pays it (plus GST) in the app before filing.
 * The conversation happens on a linked help-desk ticket (topic "gst").
 */
export const GST_RETURN_TYPES = ['GSTR-1', 'GSTR-3B', 'GSTR-9 (annual)', 'GSTR-4', 'New GST registration', 'Other']
export const GST_STATUS = ['draft', 'requested', 'in_review', 'documents_needed', 'filed', 'closed']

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

const gstFilingSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    returnType: { type: String, enum: GST_RETURN_TYPES, required: true },
    gstin: { type: String, trim: true, uppercase: true, default: '' },
    businessName: { type: String, trim: true, maxlength: 120, default: '' },
    period: { type: String, trim: true, maxlength: 40, default: '' },
    contactPhone: { type: String, trim: true, default: '' },
    contactEmail: { type: String, trim: true, default: '' },
    note: { type: String, trim: true, maxlength: 1000, default: '' },
    /** Snapshot of applicable shared document requirements at creation time (New GST registration). */
    docChecklist: { type: [checklistItemSchema], default: [] },
    docs: { type: [new mongoose.Schema({ file: fileRef, name: String, requirementKey: { type: String, trim: true, default: '' } }, { timestamps: { createdAt: true, updatedAt: false } })], default: [] },
    status: { type: String, enum: GST_STATUS, default: 'requested' },
    /** Set by default pricing or admin; the client pays (fee + platformFee) + GST. */
    feePaise: { type: Number, default: null, min: 0 },
    platformFeePaise: { type: Number, default: 0, min: 0 },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    paidAt: { type: Date, default: null },
    /** Atomic checkout lease preventing parallel open Payment creation. */
    checkoutLockUntil: { type: Date, default: null },
    /** Acknowledgement number (ARN) once filed. */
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
gstFilingSchema.index({ user: 1, createdAt: -1 })
gstFilingSchema.index({ status: 1, updatedAt: -1 })
export const GstFiling = mongoose.model('GstFiling', gstFilingSchema)
