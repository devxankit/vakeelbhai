import mongoose from 'mongoose'
import { DEFAULT_COURT_LOCATIONS } from './courtLocations.js'
import { ALL_INDIA_DISTRICTS, ALL_INDIA_STATES } from './indiaLocations.js'

/**
 * Admin-controlled business settings: a single document (_id "global").
 * Rates are basis points (2000 = 20%). Money is paise.
 *
 * Defaults come from docs/SCOPE-OF-WORK.md. Values the client has not confirmed yet are
 * left empty or switched off (referral reward, wallet cap, WhatsApp number) rather than invented.
 * Every change is written to the audit log with before/after values, and each paid request
 * will store the rates that applied when it was paid (Phase 4), so history never changes.
 */
/** Starting values of the lists the admin can edit in Settings. */
const DISTRICTS = ALL_INDIA_DISTRICTS
const STATES = ALL_INDIA_STATES
const DECLINE_REASONS = ['Not my practice area', 'Too many active cases', 'Conflict of interest', 'Not available this week']

const settingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'global' },
    /** Platform commission on the (discounted) service fee. SOW: 20%. */
    commissionBp: { type: Number, default: 2000, min: 0, max: 10000 },
    /** GST rate. Working-scope default 18%; the client's CA must confirm the treatment. */
    gstBp: { type: Number, default: 1800, min: 0, max: 10000 },
    /** Days after "work done" before a request confirms automatically. Scope default 7. */
    autoConfirmDays: { type: Number, default: 7, min: 1, max: 90 },
    /** How long an advocate's fee quote stays valid. The UI shows 7 days. */
    quoteValidityDays: { type: Number, default: 7, min: 1, max: 90 },
    /** Max share of an order the client wallet may pay (bp). null = no cap. Not decided yet. */
    walletMaxUseBp: { type: Number, default: null, min: 0, max: 10000 },
    /** Smallest advocate withdrawal (paise). null = no minimum. Not decided yet. */
    minWithdrawalPaise: { type: Number, default: null, min: 0 },
    /** Lists shown in the apps: city and state pickers, decline reasons, quick withdrawal amounts (rupees). */
    districts: { type: [String], default: () => [...DISTRICTS] },
    states: { type: [String], default: () => [...STATES] },
    courtLocations: {
      type: [
        {
          _id: false,
          state: { type: String, required: true, trim: true, maxlength: 60 },
          highCourts: { type: [String], default: [] },
          districts: {
            type: [
              {
                _id: false,
                name: { type: String, required: true, trim: true, maxlength: 60 },
                tehsils: { type: [String], default: [] },
              },
            ],
            default: [],
          },
        },
      ],
      default: () => structuredClone(DEFAULT_COURT_LOCATIONS),
    },
    declineReasons: { type: [String], default: () => [...DECLINE_REASONS] },
    withdrawalAmounts: { type: [Number], default: () => [1000, 5000, 10000] },
    /** Support WhatsApp number, digits with country code. Empty until the client provides it. */
    supportWhatsApp: { type: String, default: '', match: /^(|\d{10,15})$/ },
    /** Tracks one-time seeding of initial shared GST/ITR document requirements. */
    docsSeeded: { type: Boolean, default: false },
    /** Tracks one-time backfill of all Indian states & cities on existing databases. */
    indiaLocationsSeeded: { type: Boolean, default: false },
    /**
     * e-Challan (SCOPE-OF-WORK 9): Vakeel Bhai pays the challan for the client and charges
     * this amount per challan (paise) plus GST on it. null = not decided yet; checkout stays
     * closed until the admin sets it.
     */
    challanFeePaise: { type: Number, default: null, min: 0 },
    /** Optional flat platform charge per e-Challan order (paise), taxed with GST alongside challanFeePaise. */
    challanPlatformFeePaise: { type: Number, default: 0, min: 0 },
    /** Promise shown to the client: the challan is paid to the department within this many hours. */
    challanPayHours: { type: Number, default: 24, min: 1, max: 240 },
    /** GST filing default pricing: platform fee (paise) + per-return-type default service charge (paise). */
    gstPlatformFeePaise: { type: Number, default: 0, min: 0 },
    gstTypeFees: {
      type: [{ _id: false, type: { type: String, required: true, trim: true }, feePaise: { type: Number, default: null, min: 0 } }],
      default: [],
    },
    /** ITR filing default pricing: platform fee (paise) + per-filing-type default service charge (paise). */
    itrPlatformFeePaise: { type: Number, default: 0, min: 0 },
    itrTypeFees: {
      type: [{ _id: false, type: { type: String, required: true, trim: true }, feePaise: { type: Number, default: null, min: 0 } }],
      default: [],
    },
    /** Business details printed on GST invoices. The GSTIN is empty until the client provides it. */
    invoice: {
      legalName: { type: String, trim: true, maxlength: 120, default: 'Vakeel Bhai' },
      gstin: { type: String, trim: true, uppercase: true, default: '', match: /^(|[0-9A-Z]{15})$/ },
      address: { type: String, trim: true, maxlength: 300, default: '' },
      email: { type: String, trim: true, maxlength: 120, default: '' },
    },
    referral: {
      enabled: { type: Boolean, default: false },
      /** 'flat' (paise) or 'percent' (bp of the first paid service fee). Not decided yet. */
      rewardType: { type: String, enum: ['flat', 'percent'], default: null },
      rewardValue: { type: Number, default: null, min: 0 },
      monthlyCapPaise: { type: Number, default: null, min: 0 },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  },
  { timestamps: true, minimize: false },
)

export const Settings = mongoose.model('Settings', settingsSchema)
