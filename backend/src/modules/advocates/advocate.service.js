import { Category } from '../categories/category.model.js'
import { badRequest } from '../../utils/errors.js'
import { AdvocateDocument, AdvocateProfile, DOC_KEYS, DOC_TITLES } from './advocate.models.js'
import { Membership, membershipDuration } from '../membership/membership.model.js'
import { normalizeFeatures } from '../membership/plan.model.js'
import { ServiceRequest } from '../requests/request.models.js'
import { User } from '../users/user.model.js'

const NO_FEATURES = Object.freeze({ listedInExplore: false, receiveClientCases: false })

function mapUpcomingPeriod(m) {
  const dur = membershipDuration(m)
  return {
    planName: m.planName,
    durationValue: dur.value,
    durationUnit: dur.unit,
    durationLabel: dur.label,
    startAt: m.startAt,
    endAt: m.endAt,
    features: normalizeFeatures(m.features),
    benefits: [...(m.benefitsSnapshot ?? [])],
  }
}

/** The advocate's membership card data: active plan + actual expiry + stacked upcoming plans; null before the first membership. */
export async function membershipSummary(userId) {
  const now = new Date()
  const userDoc = await User.findById(userId).select('accountResetAt').lean()
  const resetFilter = userDoc?.accountResetAt ? { createdAt: { $gt: userDoc.accountResetAt } } : {}
  const [livePeriods, latest] = await Promise.all([
    Membership.find({ user: userId, revokedAt: null, endAt: { $gt: now }, ...resetFilter }).sort({ startAt: 1, endAt: 1 }),
    Membership.findOne({ user: userId, revokedAt: null, ...resetFilter }).sort({ endAt: -1 }),
  ])
  const active = livePeriods.find((x) => x.startAt <= now && x.endAt > now) ?? null
  const upcoming = livePeriods.filter((x) => x.startAt > now)
  const m = active ?? upcoming[0] ?? latest
  if (!m) {
    const revokedDoc = await Membership.findOne({
      user: userId,
      revokedAt: { $ne: null },
      ...resetFilter,
      $or: [{ revokedBy: { $ne: null } }, { revokeReason: { $exists: true, $ne: '' } }],
    }).sort({ revokedAt: -1, endAt: -1 })
    if (!revokedDoc) return null
    const dur = membershipDuration(revokedDoc)
    return {
      active: false,
      revoked: true,
      revokedAt: revokedDoc.revokedAt,
      revokeReason: revokedDoc.revokeReason ?? null,
      planName: revokedDoc.planName,
      memberId: revokedDoc.memberId,
      startAt: revokedDoc.startAt,
      endAt: revokedDoc.endAt,
      totalEndAt: revokedDoc.endAt,
      durationValue: dur.value,
      durationUnit: dur.unit,
      durationLabel: dur.label,
      features: { ...NO_FEATURES },
      planFeatures: normalizeFeatures(revokedDoc.features),
      benefits: [...(revokedDoc.benefitsSnapshot ?? [])],
      upcoming: [],
    }
  }
  const dur = membershipDuration(m)
  const planFeatures = normalizeFeatures(m.features)
  const totalEndAt = (upcoming.at(-1) ?? m).endAt
  return {
    active: !!active,
    revoked: false,
    revokedAt: null,
    revokeReason: null,
    planName: m.planName,
    memberId: m.memberId,
    startAt: m.startAt,
    endAt: m.endAt,
    totalEndAt,
    durationValue: dur.value,
    durationUnit: dur.unit,
    durationLabel: dur.label,
    features: active ? planFeatures : { ...NO_FEATURES },
    planFeatures,
    benefits: [...(m.benefitsSnapshot ?? [])],
    upcoming: upcoming.map(mapUpcomingPeriod),
  }
}

export async function getOrCreateProfile(userId, session) {
  return AdvocateProfile.findOneAndUpdate({ user: userId }, { $setOnInsert: { user: userId } }, { upsert: true, new: true, setDefaultsOnInsert: true, session })
}

/** Practice areas must be active category keys. */
export async function checkPractice(keys) {
  if (!keys) return
  const found = await Category.find({ key: { $in: keys }, active: true }).select('key').lean()
  const ok = new Set(found.map((c) => c.key))
  const bad = keys.filter((k) => !ok.has(k))
  if (bad.length) throw badRequest('Unknown practice area: ' + bad.join(', '))
}

const COURT_ORDER = { supreme: 0, high: 1, district: 2, tehsil: 3 }

/** Deduplicate and normalize structured court entries, or convert legacy free-text `courts` string. */
export function normalizeCourtList(profile) {
  const raw = Array.isArray(profile?.courtList) ? profile.courtList : []
  if (raw.length) {
    const seen = new Set()
    const out = []
    for (const c of raw) {
      if (!c || !['supreme', 'high', 'district', 'tehsil'].includes(c.level)) continue
      const entry = {
        level: c.level,
        state: c.level === 'supreme' ? '' : (c.state ?? '').trim(),
        bench: c.level === 'high' ? (c.bench ?? '').trim() : '',
        district: c.level === 'district' || c.level === 'tehsil' ? (c.district ?? '').trim() : '',
        tehsil: c.level === 'tehsil' ? (c.tehsil ?? '').trim() : '',
      }
      if (entry.level === 'high' && (!entry.state || !entry.bench)) continue
      if (entry.level === 'district' && (!entry.state || !entry.district)) continue
      if (entry.level === 'tehsil' && (!entry.state || !entry.district || !entry.tehsil)) continue
      const key = `${entry.level}|${entry.state}|${entry.bench}|${entry.district}|${entry.tehsil}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(entry)
    }
    return out.sort((a, b) => (COURT_ORDER[a.level] ?? 9) - (COURT_ORDER[b.level] ?? 9))
  }
  const text = (profile?.courts ?? '').trim()
  if (!text) return []
  return [{ level: 'district', state: (profile?.state ?? '').trim(), bench: '', district: text, tehsil: '' }]
}

/** Build a readable single-line summary from structured court entries (<= 200 chars). */
export function formatCourts(list) {
  if (!list?.length) return ''
  const parts = []
  if (list.some((c) => c.level === 'supreme')) parts.push('Supreme Court')
  for (const c of list) if (c.level === 'high') parts.push(c.bench || `High Court (${c.state})`)
  for (const c of list) if (c.level === 'district') parts.push(`${c.district} District Court`)
  const tehsils = list.filter((c) => c.level === 'tehsil')
  if (tehsils.length) {
    const byDistrict = new Map()
    for (const t of tehsils) {
      const k = t.district || t.state || 'Tehsil'
      if (!byDistrict.has(k)) byDistrict.set(k, [])
      byDistrict.get(k).push(t.tehsil)
    }
    for (const [d, names] of byDistrict) parts.push(`Tehsil Court (${d}): ${names.join(', ')}`)
  }
  const joined = parts.join(' · ')
  return joined.length <= 200 ? joined : joined.slice(0, 197) + '...'
}

/** What is still missing before the profile can be submitted. */
export function missingForSubmit(user, profile, docs) {
  const m = []
  if (!user.name) m.push('name')
  if (!user.email) m.push('email')
  if (!profile.address) m.push('address')
  if (!profile.state) m.push('state')
  if (!profile.district) m.push('district')
  if (!profile.practice?.length) m.push('practice')
  if (profile.experienceYears == null) m.push('experienceYears')
  if (!profile.courts && !profile.courtList?.length) m.push('courts')
  if (!profile.enrolmentNumber) m.push('enrolmentNumber')
  if (!profile.copNumber) m.push('copNumber')
  if (!profile.photo) m.push('photo')
  const have = new Set(docs.map((d) => d.key))
  for (const k of DOC_KEYS) if (!have.has(k)) m.push('document:' + k)
  return m
}

export function docsView(docs) {
  const by = Object.fromEntries(docs.map((d) => [d.key, d]))
  return DOC_KEYS.map((key) => {
    const d = by[key]
    return { key, title: DOC_TITLES[key], status: d ? d.status : 'missing', note: d?.note ?? null, uploadedAt: d?.file?.uploadedAt ?? null, version: d?.version ?? 0 }
  })
}

/** The advocate's own view of their registration. */
export async function ownView(user) {
  const [profile, docs, committed] = await Promise.all([
    getOrCreateProfile(user._id),
    AdvocateDocument.find({ user: user._id }),
    ServiceRequest.exists({ advocate: user._id, status: { $in: ['accepted', 'quoted', 'paid', 'done', 'disputed', 'completed', 'refunded'] } }),
  ])
  const courtList = normalizeCourtList(profile)
  return {
    user: user.toPublic(),
    address: profile.address,
    state: profile.state,
    district: profile.district,
    practice: profile.practice,
    experienceYears: profile.experienceYears,
    courts: profile.courts || formatCourts(courtList),
    courtList,
    enrolmentNumber: profile.enrolmentNumber,
    copNumber: profile.copNumber,
    hasPhoto: !!profile.photo,
    hasCommittedCases: !!committed,
    verification: { status: profile.verification.status, submittedAt: profile.verification.submittedAt ?? null, reviewedAt: profile.verification.reviewedAt ?? null, reason: profile.verification.reason ?? null },
    documents: docsView(docs),
    missing: missingForSubmit(user, profile, docs),
    membership: await membershipSummary(user._id),
  }
}
