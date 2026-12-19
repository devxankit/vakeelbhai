import { Router } from 'express'
import { z } from 'zod'
import { validate } from '../../middleware/validate.js'
import { requireAdmin } from '../../middleware/auth.js'
import { badRequest, notFound } from '../../utils/errors.js'
import { created, ok } from '../../utils/http.js'
import { toPaise, toRupees, twoDp } from '../../utils/money.js'
import { audit, diff } from '../audit/audit.service.js'
import { MembershipPlan, PLAN_FEATURE_DEFS, normalizeFeatures, planDuration } from './plan.model.js'

/** Shape exposed in GET /api/meta for web and mobile apps. */
export const toPublicPlan = (p) => {
  const dur = planDuration(p)
  return {
    id: p.id,
    name: p.name,
    note: p.note,
    months: dur.months,
    durationValue: dur.value,
    durationUnit: dur.unit,
    durationLabel: dur.label,
    price: p.pricePaise == null ? null : toRupees(p.pricePaise),
    best: p.highlight,
    benefits: p.benefits,
    features: normalizeFeatures(p.features),
  }
}

const toAdmin = (p) => {
  const dur = planDuration(p)
  return {
    id: p.id,
    name: p.name,
    durationMonths: dur.months,
    durationValue: dur.value,
    durationUnit: dur.unit,
    durationLabel: dur.label,
    price: p.pricePaise == null ? null : toRupees(p.pricePaise),
    benefits: p.benefits,
    features: normalizeFeatures(p.features),
    note: p.note,
    highlight: p.highlight,
    active: p.active,
    order: p.order,
    updatedAt: p.updatedAt,
  }
}

const featuresZod = z.object({
  listedInExplore: z.boolean(),
  receiveClientCases: z.boolean(),
})

const fields = {
  name: z.string().trim().min(2).max(40),
  durationMonths: z.number().int().min(1).max(60),
  durationValue: z.number().int().min(1).max(1825),
  durationUnit: z.enum(['days', 'months']),
  price: z.number().min(0).max(10_000_000).refine(twoDp, 'At most 2 decimal places').nullable(),
  features: featuresZod,
  benefits: z.array(z.string().trim().min(1).max(120)).max(10),
  note: z.string().trim().max(80),
  highlight: z.boolean(),
  active: z.boolean(),
  order: z.number().int().min(0).max(1000),
}

function resolveValidity(body, fallback) {
  const hasExplicit = body.durationValue !== undefined || body.durationUnit !== undefined || body.durationMonths !== undefined
  if (!hasExplicit && !fallback) throw badRequest('Provide validity in days or months', 'INVALID_VALIDITY')
  const unit = body.durationUnit ?? (body.durationMonths !== undefined && body.durationValue === undefined ? 'months' : fallback?.durationUnit ?? 'months')
  const value = body.durationValue ?? body.durationMonths ?? fallback?.durationValue ?? fallback?.durationMonths
  if (!value || !Number.isInteger(value) || value < 1) throw badRequest('Validity must be at least 1', 'INVALID_VALIDITY')
  if (unit === 'months' && value > 60) throw badRequest('Month-based validity cannot exceed 60 months', 'INVALID_VALIDITY')
  if (unit === 'days' && value > 1825) throw badRequest('Day-based validity cannot exceed 1825 days', 'INVALID_VALIDITY')
  return {
    durationUnit: unit,
    durationValue: value,
    durationMonths: unit === 'months' ? value : undefined,
  }
}

const toStored = ({ price, features, durationMonths: _dm, durationValue: _dv, durationUnit: _du, ...rest }) => ({
  ...rest,
  ...(price === undefined ? {} : { pricePaise: price == null ? null : toPaise(price) }),
  ...(features === undefined ? {} : { features: normalizeFeatures(features) }),
})

function assertValidPublishedFeatures({ active, pricePaise, features }) {
  if (active && pricePaise != null && !features.listedInExplore && !features.receiveClientCases) {
    throw badRequest('An active paid plan must include at least one feature (Listed in Explore directory or Receive & handle client cases)', 'NO_FEATURES')
  }
}

/** Plans and prices change money, so only super admins edit them; staff can view. */
export function adminPlanRoutes() {
  const r = Router()
  r.get('/', requireAdmin(), async (_req, res) =>
    ok(res, (await MembershipPlan.find().sort({ order: 1, createdAt: 1 })).map(toAdmin), { featureDefs: PLAN_FEATURE_DEFS }),
  )

  r.post(
    '/',
    requireAdmin('super_admin'),
    validate({
      body: z.object({
        name: fields.name,
        durationMonths: fields.durationMonths.optional(),
        durationValue: fields.durationValue.optional(),
        durationUnit: fields.durationUnit.optional(),
        price: fields.price.optional().default(null),
        features: featuresZod.optional(),
        benefits: fields.benefits.optional().default([]),
        note: fields.note.optional().default(''),
        highlight: fields.highlight.optional().default(false),
        active: fields.active.optional().default(true),
        order: fields.order.optional(),
      }),
    }),
    async (req, res) => {
      const validity = resolveValidity(req.valid.body)
      const stored = toStored(req.valid.body)
      const features = normalizeFeatures(req.valid.body.features)
      assertValidPublishedFeatures({ active: stored.active ?? true, pricePaise: stored.pricePaise ?? null, features })
      const p = await MembershipPlan.create({
        ...stored,
        ...validity,
        features,
        updatedBy: req.auth.id,
      })
      await audit(req, { action: 'plan.created', entityType: 'MembershipPlan', entityId: p.id, after: toAdmin(p) })
      created(res, toAdmin(p))
    },
  )

  r.patch('/:id', requireAdmin('super_admin'), validate({ params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }), body: z.object(fields).partial().strict() }), async (req, res) => {
    const p = await MembershipPlan.findById(req.valid.params.id)
    if (!p) throw notFound('Plan')
    const before = toAdmin(p)
    const validity = resolveValidity(req.valid.body, p)
    const stored = toStored(req.valid.body)
    const nextActive = stored.active !== undefined ? stored.active : p.active
    const nextPricePaise = 'pricePaise' in stored ? stored.pricePaise : p.pricePaise
    const nextFeatures = stored.features ?? normalizeFeatures(p.features)
    assertValidPublishedFeatures({ active: nextActive, pricePaise: nextPricePaise, features: nextFeatures })
    p.set({ ...stored, ...validity, updatedBy: req.auth.id })
    if (validity.durationUnit === 'days') p.durationMonths = undefined
    await p.save()
    const after = toAdmin(p)
    const trackedKeys = new Set(Object.keys(req.valid.body))
    if (req.valid.body.durationValue !== undefined || req.valid.body.durationUnit !== undefined || req.valid.body.durationMonths !== undefined) {
      trackedKeys.add('durationValue')
      trackedKeys.add('durationUnit')
      trackedKeys.add('durationMonths')
      trackedKeys.add('durationLabel')
    }
    const d = diff(before, Object.fromEntries([...trackedKeys].map((k) => [k, after[k]])))
    if (d.changed) await audit(req, { action: 'plan.updated', entityType: 'MembershipPlan', entityId: p.id, before: d.before, after: d.after })
    ok(res, after)
  })
  return r
}
