import { Router } from 'express'
import { z } from 'zod'
import { validate } from '../../middleware/validate.js'
import { requireAdmin, requireUser } from '../../middleware/auth.js'
import { conflict, notFound } from '../../utils/errors.js'
import { created, escapeRegex, ok, pageArgs, pageMeta } from '../../utils/http.js'
import { toRupees } from '../../utils/money.js'
import { audit } from '../audit/audit.service.js'
import { User } from '../users/user.model.js'
import { paymentView, previewChallanBill, startChallanCheckout } from '../payments/payment.service.js'
import { ChallanOrder, normalisePlate, PLATE_RE, VEHICLE_TYPES, Vehicle } from './challan.models.js'
import { challansForVehicle, completeChallanOrder, orderView, refundChallanOrder, vehicleView } from './challan.service.js'

const idParam = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid vehicle') })
const orderParam = z.object({ number: z.string().regex(/^EC-\d{4,9}$/, 'Invalid order') })
const plate = z
  .string()
  .transform(normalisePlate)
  .refine((p) => PLATE_RE.test(p), 'Enter a valid number plate, e.g. MP 09 AB 1234')

/* ================================================================== client & advocate */

function challanRoutesFor(role) {
  const r = Router()
  r.use(requireUser(role))

  r.get('/vehicles', async (req, res) => {
    const list = await Vehicle.find({ user: req.auth.id, removedAt: null }).sort({ createdAt: 1 }).lean()
    ok(res, list.map(vehicleView))
  })

  /** Add a vehicle (number plate; vehicle type optional). Adding a removed one brings it back. */
  r.post('/vehicles', validate({ body: z.object({ plate, type: z.enum(VEHICLE_TYPES).default('other') }) }), async (req, res) => {
    const { plate: p, type } = req.valid.body
    const count = await Vehicle.countDocuments({ user: req.auth.id, removedAt: null })
    if (count >= 10) throw conflict('You can save up to 10 vehicles', 'TOO_MANY_VEHICLES')
    const v = await Vehicle.findOneAndUpdate({ user: req.auth.id, plate: p }, { $set: { type, removedAt: null } }, { upsert: true, new: true, setDefaultsOnInsert: true })
    created(res, vehicleView(v))
  })

  r.delete('/vehicles/:id', validate({ params: idParam }), async (req, res) => {
    const v = await Vehicle.findOneAndUpdate({ _id: req.valid.params.id, user: req.auth.id, removedAt: null }, { $set: { removedAt: new Date() } })
    if (!v) throw notFound('Vehicle')
    ok(res, { removed: true })
  })

  /** The vehicle's challans from the e-Challan provider, marked due / processing / paid. */
  r.get('/vehicles/:id/challans', validate({ params: idParam }), async (req, res) => {
    const v = await Vehicle.findOne({ _id: req.valid.params.id, user: req.auth.id, removedAt: null }).lean()
    if (!v) throw notFound('Vehicle')
    ok(res, { vehicle: vehicleView(v), challans: await challansForVehicle(v, req.auth.id) })
  })

  /** Preview challan checkout totals with an optional coupon (or best auto-offer). */
  r.get(
    '/challans/checkout',
    validate({
      query: z.object({
        vehicleId: idParam.shape.id,
        challans: z
          .union([z.string(), z.array(z.string())])
          .transform((v) => (Array.isArray(v) ? v : String(v).split(',')).map((s) => s.trim()).filter(Boolean))
          .refine((a) => a.length >= 1 && a.length <= 20, 'Select 1 to 20 challans'),
        code: z.string().trim().max(20).optional(),
      }),
    }),
    async (req, res) => {
      const { bill, gstPercent, offer } = await previewChallanBill(req.auth, { vehicleId: req.valid.query.vehicleId, challanNos: req.valid.query.challans, code: req.valid.query.code || undefined })
      ok(res, {
        bill: {
          challans: toRupees(bill.challanPaise),
          fee: toRupees(bill.feePaise),
          platformFee: toRupees(bill.platformFeePaise),
          discount: toRupees(bill.discountPaise),
          taxableCharges: toRupees(bill.taxableChargesPaise),
          base: toRupees(bill.basePaise),
          gst: toRupees(bill.gstPaise),
          total: toRupees(bill.totalPaise),
          gstPercent,
        },
        offer: offer ? { title: offer.title, code: offer.code ?? null, kind: offer.kind, auto: !!offer.autoApply } : null,
      })
    },
  )

  /** Pay challans: amounts come from the provider again on the server. */
  r.post('/challans/checkout', validate({ body: z.object({ vehicleId: idParam.shape.id, challans: z.array(z.string().trim().min(4).max(40)).min(1).max(20), code: z.string().trim().max(20).optional() }) }), async (req, res) => {
    const out = await startChallanCheckout(req.auth, { vehicleId: req.valid.body.vehicleId, challanNos: req.valid.body.challans, code: req.valid.body.code || undefined })
    const g = out.gateway
    created(res, { order: orderView(out.order), payment: paymentView(out.payment), gateway: g ? { provider: g.provider, keyId: g.keyId ?? null, orderId: g.orderId, amount: g.amountPaise, currency: g.currency } : null })
  })

  r.get('/challans/orders', validate({ query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }), async (req, res) => {
    const pg = pageArgs({ limit: 100, ...req.valid.query })
    const filter = { user: req.auth.id, status: { $nin: ['cancelled', 'awaiting_payment'] } }
    const [list, total] = await Promise.all([
      ChallanOrder.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
      ChallanOrder.countDocuments(filter),
    ])
    ok(res, list.map(orderView), pageMeta(pg, total))
  })

  r.get('/challans/orders/:number', validate({ params: orderParam }), async (req, res) => {
    const o = await ChallanOrder.findOne({ number: req.valid.params.number, user: req.auth.id }).lean()
    if (!o) throw notFound('e-Challan order')
    ok(res, orderView(o))
  })

  return r
}

export const clientChallanRoutes = () => challanRoutesFor('client')
export const advocateChallanRoutes = () => challanRoutesFor('advocate')

/* ================================================================== admin */

export function adminChallanRoutes() {
  const r = Router()
  r.use(requireAdmin())

  r.get(
    '/',
    validate({ query: z.object({ status: z.enum(['processing', 'completed', 'refunded', 'all']).default('processing'), q: z.string().trim().max(30).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }),
    async (req, res) => {
      const q = req.valid.query
      const pg = pageArgs({ limit: 25, ...q })
      const f = q.status === 'all' ? { status: { $in: ['processing', 'completed', 'refunded'] } } : { status: q.status }
      if (q.q) {
        const rawRe = new RegExp(escapeRegex(q.q), 'i')
        const norm = normalisePlate(q.q)
        f.$or = [{ number: rawRe }, ...(norm ? [{ 'vehicle.plate': new RegExp(escapeRegex(norm), 'i') }] : []), { 'items.challanNo': rawRe }]
      }
      // Waiting orders: the closest deadline first.
      const sort = q.status === 'processing' ? { dueBy: 1 } : { updatedAt: -1 }
      const [items, total] = await Promise.all([ChallanOrder.find(f).sort(sort).skip(pg.skip).limit(pg.limit).populate('user', 'name phone role').lean(), ChallanOrder.countDocuments(f)])
      const now = Date.now()
      ok(
        res,
        items.map((o) => ({
          ...orderView(o),
          client: o.user?.name ? (o.user.role === 'advocate' ? 'Adv. ' + o.user.name : o.user.name) : o.user?.role === 'advocate' ? 'Advocate' : 'Client',
          clientPhone: o.user?.phone ?? null,
          overdue: o.status === 'processing' && o.dueBy && new Date(o.dueBy).getTime() < now,
        })),
        pageMeta(pg, total),
      )
    },
  )

  r.get('/:number', validate({ params: orderParam }), async (req, res) => {
    const o = await ChallanOrder.findOne({ number: req.valid.params.number }).populate('payment').lean()
    if (!o) throw notFound('e-Challan order')
    const u = await User.findById(o.user).select('name phone role').lean()
    const clientName = u?.name ? (u.role === 'advocate' ? 'Adv. ' + u.name : u.name) : u?.role === 'advocate' ? 'Advocate' : 'Client'
    ok(res, { ...orderView(o), client: { id: String(o.user), name: clientName, phone: u?.phone ?? null }, payment: o.payment ? { ...paymentView(o.payment), provider: o.payment.provider, gatewayPaymentId: o.payment.gatewayPaymentId ?? null } : null, overdue: o.status === 'processing' && o.dueBy < new Date() })
  })

  /** Our team paid the department: record its receipt or transaction number. */
  r.post('/:number/complete', validate({ params: orderParam, body: z.object({ departmentRef: z.string().trim().min(4, 'Enter the department receipt number').max(60), note: z.string().trim().max(300).optional() }) }), async (req, res) => {
    const o = await completeChallanOrder(req.valid.params.number, { adminId: req.auth.id, ...req.valid.body })
    await audit(req, { action: 'challan.completed', entityType: 'ChallanOrder', entityId: o.number, after: { departmentRef: o.departmentRef, amount: toRupees(o.amounts.challanPaise) } })
    ok(res, orderView(o))
  })

  /** It could not be paid: full refund (challans, charge and GST). Money decision: super admin only. */
  r.post('/:number/refund', requireAdmin('super_admin'), validate({ params: orderParam, body: z.object({ reason: z.string().trim().min(5, 'Explain why').max(300) }) }), async (req, res) => {
    const o = await refundChallanOrder(req.valid.params.number, { adminId: req.auth.id, reason: req.valid.body.reason })
    await audit(req, { action: 'challan.refunded', entityType: 'ChallanOrder', entityId: o.number, after: { amount: toRupees(o.amounts.totalPaise), reason: req.valid.body.reason } })
    ok(res, orderView(o))
  })

  return r
}
