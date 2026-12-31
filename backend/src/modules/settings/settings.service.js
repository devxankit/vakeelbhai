import { bpToFraction, bpToPercent, percentToBp, toPaise, toRupees } from '../../utils/money.js'
import { GST_RETURN_TYPES } from '../gstfiling/gstfiling.models.js'
import { ITR_FILING_TYPES } from '../itrfiling/itrfiling.models.js'
import { DEFAULT_COURT_LOCATIONS } from './courtLocations.js'
import { ALL_INDIA_DISTRICTS, ALL_INDIA_STATES } from './indiaLocations.js'
import { Settings } from './settings.model.js'

const typeFeesView = (list, keys) => {
  const map = new Map((list ?? []).map((x) => [x.type, x.feePaise]))
  return Object.fromEntries(keys.map((k) => [k, map.get(k) == null ? null : toRupees(map.get(k))]))
}

const typeFeesPatch = (incoming, keys, currentList) => {
  const map = new Map((currentList ?? []).map((x) => [x.type, x.feePaise ?? null]))
  for (const k of keys) {
    if (k in (incoming ?? {})) map.set(k, incoming[k] == null ? null : toPaise(incoming[k]))
  }
  return keys.map((k) => ({ type: k, feePaise: map.get(k) ?? null }))
}

export function defaultServiceFeePaise(list, key) {
  const hit = (list ?? []).find((x) => x.type === key)
  return hit?.feePaise == null ? null : hit.feePaise
}

const sortAlpha = (list) => [...(list ?? [])].sort((a, b) => a.localeCompare(b))

const cloneLocations = (list) =>
  (list ?? [])
    .map((st) => ({
      state: st.state,
      highCourts: [...(st.highCourts ?? [])],
      districts: (st.districts ?? [])
        .map((d) => ({ name: d.name, tehsils: [...(d.tehsils ?? [])] }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.state.localeCompare(b.state))

/** The one settings document, created with the scope defaults the first time it is read. */
export async function getSettings(session) {
  let s = await Settings.findOneAndUpdate(
    { _id: 'global' },
    { $setOnInsert: { _id: 'global', indiaLocationsSeeded: true } },
    { upsert: true, new: true, setDefaultsOnInsert: true, session },
  )
  if (!s.indiaLocationsSeeded) {
    const merged = await Settings.findOneAndUpdate(
      { _id: 'global', indiaLocationsSeeded: { $ne: true } },
      {
        $addToSet: { states: { $each: ALL_INDIA_STATES }, districts: { $each: ALL_INDIA_DISTRICTS } },
        $set: { indiaLocationsSeeded: true },
      },
      { new: true, session },
    )
    if (merged) s = merged
  }
  return s
}

const LISTS = ['districts', 'states', 'declineReasons', 'withdrawalAmounts']
const ALPHA_LISTS = new Set(['districts', 'states'])
const listsOf = (s) => Object.fromEntries(LISTS.map((k) => [k, ALPHA_LISTS.has(k) ? sortAlpha(s[k]) : [...(s[k] ?? [])]]))

/** Admin view: percentages and rupees, as typed in the admin panel. */
export function toAdminView(s) {
  const r = s.referral ?? {}
  return {
    commissionPercent: bpToPercent(s.commissionBp),
    gstPercent: bpToPercent(s.gstBp),
    autoConfirmDays: s.autoConfirmDays,
    quoteValidityDays: s.quoteValidityDays,
    walletMaxUsePercent: s.walletMaxUseBp == null ? null : bpToPercent(s.walletMaxUseBp),
    supportWhatsApp: s.supportWhatsApp,
    minWithdrawal: s.minWithdrawalPaise == null ? null : toRupees(s.minWithdrawalPaise),
    challanFee: s.challanFeePaise == null ? null : toRupees(s.challanFeePaise),
    challanPlatformFee: toRupees(s.challanPlatformFeePaise ?? 0),
    challanPayHours: s.challanPayHours ?? 24,
    gstPlatformFee: toRupees(s.gstPlatformFeePaise ?? 0),
    gstFees: typeFeesView(s.gstTypeFees, GST_RETURN_TYPES),
    itrPlatformFee: toRupees(s.itrPlatformFeePaise ?? 0),
    itrFees: typeFeesView(s.itrTypeFees, ITR_FILING_TYPES),
    invoice: { legalName: s.invoice?.legalName ?? 'Vakeel Bhai', gstin: s.invoice?.gstin ?? '', address: s.invoice?.address ?? '', email: s.invoice?.email ?? '' },
    referral: {
      enabled: !!r.enabled,
      rewardType: r.rewardType ?? null,
      rewardValue: r.rewardValue == null ? null : r.rewardType === 'flat' ? toRupees(r.rewardValue) : bpToPercent(r.rewardValue),
      monthlyCap: r.monthlyCapPaise == null ? null : toRupees(r.monthlyCapPaise),
    },
    ...listsOf(s),
    courtLocations: cloneLocations(s.courtLocations?.length ? s.courtLocations : DEFAULT_COURT_LOCATIONS),
    updatedAt: s.updatedAt,
  }
}

/** Turn an admin PATCH (percent / rupees) into stored units (bp / paise). */
export function fromAdminPatch(p, current) {
  const out = {}
  if (p.commissionPercent !== undefined) out.commissionBp = percentToBp(p.commissionPercent)
  if (p.gstPercent !== undefined) out.gstBp = percentToBp(p.gstPercent)
  if (p.autoConfirmDays !== undefined) out.autoConfirmDays = p.autoConfirmDays
  if (p.quoteValidityDays !== undefined) out.quoteValidityDays = p.quoteValidityDays
  if (p.walletMaxUsePercent !== undefined) out.walletMaxUseBp = p.walletMaxUsePercent == null ? null : percentToBp(p.walletMaxUsePercent)
  if (p.supportWhatsApp !== undefined) out.supportWhatsApp = p.supportWhatsApp
  if (p.minWithdrawal !== undefined) out.minWithdrawalPaise = p.minWithdrawal == null ? null : toPaise(p.minWithdrawal)
  if (p.challanFee !== undefined) out.challanFeePaise = p.challanFee == null ? null : toPaise(p.challanFee)
  if (p.challanPlatformFee !== undefined) out.challanPlatformFeePaise = toPaise(p.challanPlatformFee)
  if (p.challanPayHours !== undefined) out.challanPayHours = p.challanPayHours
  if (p.gstPlatformFee !== undefined) out.gstPlatformFeePaise = toPaise(p.gstPlatformFee)
  if (p.gstFees !== undefined) out.gstTypeFees = typeFeesPatch(p.gstFees, GST_RETURN_TYPES, current.gstTypeFees)
  if (p.itrPlatformFee !== undefined) out.itrPlatformFeePaise = toPaise(p.itrPlatformFee)
  if (p.itrFees !== undefined) out.itrTypeFees = typeFeesPatch(p.itrFees, ITR_FILING_TYPES, current.itrTypeFees)
  for (const k of LISTS) if (p[k] !== undefined) out[k] = p[k]
  if (p.courtLocations !== undefined) out.courtLocations = p.courtLocations
  if (p.invoice) out.invoice = { legalName: current.invoice?.legalName ?? 'Vakeel Bhai', gstin: current.invoice?.gstin ?? '', address: current.invoice?.address ?? '', email: current.invoice?.email ?? '', ...p.invoice }
  if (p.referral) {
    const cur = current.referral ?? {}
    const type = p.referral.rewardType !== undefined ? p.referral.rewardType : cur.rewardType ?? null
    const ref = {
      enabled: p.referral.enabled ?? !!cur.enabled,
      rewardType: type,
      rewardValue: cur.rewardValue ?? null,
      monthlyCapPaise: cur.monthlyCapPaise ?? null,
    }
    if (p.referral.rewardValue !== undefined) ref.rewardValue = p.referral.rewardValue == null ? null : type === 'flat' ? toPaise(p.referral.rewardValue) : percentToBp(p.referral.rewardValue)
    if (p.referral.monthlyCap !== undefined) ref.monthlyCapPaise = p.referral.monthlyCap == null ? null : toPaise(p.referral.monthlyCap)
    out.referral = ref
  }
  return out
}

/** What the apps need: same field names as the UI stores (rates as fractions, 0.2 = 20%). */
export function toPublicView(s) {
  return {
    rates: { commission: bpToFraction(s.commissionBp), gst: bpToFraction(s.gstBp) },
    autoConfirmDays: s.autoConfirmDays,
    quoteValidityDays: s.quoteValidityDays,
    walletMaxUsePercent: s.walletMaxUseBp == null ? null : bpToPercent(s.walletMaxUseBp),
    minWithdrawal: s.minWithdrawalPaise == null ? null : toRupees(s.minWithdrawalPaise),
    ...listsOf(s),
    courtLocations: cloneLocations(s.courtLocations?.length ? s.courtLocations : DEFAULT_COURT_LOCATIONS),
    supportWhatsApp: s.supportWhatsApp,
    referralOn: !!s.referral?.enabled,
    referral: s.referral?.enabled ? { rewardType: s.referral.rewardType, reward: s.referral.rewardValue == null ? null : s.referral.rewardType === 'flat' ? toRupees(s.referral.rewardValue) : bpToPercent(s.referral.rewardValue) } : null,
    challan: {
      fee: s.challanFeePaise == null ? null : toRupees(s.challanFeePaise),
      platformFee: toRupees(s.challanPlatformFeePaise ?? 0),
      payWithinHours: s.challanPayHours ?? 24,
    },
    gstPricing: {
      platformFee: toRupees(s.gstPlatformFeePaise ?? 0),
      fees: typeFeesView(s.gstTypeFees, GST_RETURN_TYPES),
    },
    itrPricing: {
      platformFee: toRupees(s.itrPlatformFeePaise ?? 0),
      fees: typeFeesView(s.itrTypeFees, ITR_FILING_TYPES),
    },
  }
}
