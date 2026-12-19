import mongoose from 'mongoose'

export const TRANSFER_KIND = ['external', 'existing']
export const TRANSFER_STATUS = ['pending_review', 'approved', 'rejected', 'cancelled']

const fileRef = new mongoose.Schema({ path: { type: String, required: true }, mime: String, size: Number, sha256: String, uploadedAt: Date }, { _id: false })

/**
 * Case Transfer request:
 * - `external`: an advocate refers/transfers a client's outside case OR a client submits an
 *   existing outside court case for Vakeel Bhai to review and assign to a verified advocate.
 * - `existing`: an advocate or client requests transferring an active VB-XXXX case to another advocate.
 */
const caseTransferSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true },
    kind: { type: String, enum: TRANSFER_KIND, required: true },
    initiatedByRole: { type: String, enum: ['advocate', 'client'], required: true },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sourceRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceRequest', default: null },
    convertedRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceRequest', default: null },
    fromAdvocate: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    /** Set immediately for client-initiated transfers; populated on admin approval for advocate external transfers. */
    clientUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    clientName: { type: String, required: true, trim: true, maxlength: 80 },
    clientPhone: { type: String, required: true, match: /^[6-9]\d{9}$/ },
    clientEmail: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
    category: { type: String, required: true, trim: true, maxlength: 40 },
    district: { type: String, required: true, trim: true, maxlength: 60 },
    language: { type: String, required: true, trim: true, maxlength: 30 },
    courtName: { type: String, trim: true, maxlength: 120, default: '' },
    caseNumber: { type: String, trim: true, maxlength: 60, default: '' },
    currentStage: { type: String, trim: true, maxlength: 80, default: '' },
    summary: { type: String, required: true, trim: true, minlength: 15, maxlength: 1500 },
    transferReason: { type: String, required: true, trim: true, minlength: 5, maxlength: 500 },
    attachments: { type: [new mongoose.Schema({ file: fileRef }, { timestamps: { createdAt: true, updatedAt: false } })], default: [] },
    status: { type: String, enum: TRANSFER_STATUS, default: 'pending_review' },
    adminNote: { type: String, trim: true, maxlength: 500, default: '' },
    rejectionReason: { type: String, trim: true, maxlength: 300, default: '' },
    assignedAdvocate: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

caseTransferSchema.index({ status: 1, createdAt: 1 })
caseTransferSchema.index({ initiatedBy: 1, createdAt: -1 })
caseTransferSchema.index({ clientUser: 1, status: 1, createdAt: -1 })
caseTransferSchema.index({ sourceRequest: 1, status: 1 })

export const CaseTransfer = mongoose.model('CaseTransfer', caseTransferSchema)
