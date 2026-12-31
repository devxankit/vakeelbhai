import mongoose from 'mongoose'
import { withTransaction } from '../../config/db.js'
import { toAdmins, toUser } from '../../realtime/io.js'
import { badRequest, conflict, notFound } from '../../utils/errors.js'
import { audit } from '../audit/audit.service.js'
import { Category } from '../categories/category.model.js'
import { ClientProfile } from '../clients/clientProfile.model.js'
import { nextSeq } from '../common/counter.model.js'
import { notifyAdmins, notifyUser } from '../notifications/notifications.js'
import { Payment } from '../payments/payment.models.js'
import { cancelOpenForRequest } from '../payments/payment.service.js'
import { CaseEntry, ServiceRequest } from '../requests/request.models.js'
import { eligibleAdvocates, notifyChange, notifyMessage, systemMessage } from '../requests/request.service.js'
import { User } from '../users/user.model.js'
import { post } from '../wallet/wallet.service.js'
import { CaseTransfer } from './transfer.models.js'

const iso = (d) => (d ? new Date(d).toISOString() : null)
export const EXISTING_TRANSFER_STATUSES = ['accepted', 'quoted', 'paid']

export function transferView(t, { role, usersMap = new Map(), reqsMap = new Map() } = {}) {
  const initUser = usersMap.get(String(t.initiatedBy))
  const advUser = t.assignedAdvocate ? usersMap.get(String(t.assignedAdvocate)) : null
  const fromAdv = t.fromAdvocate ? usersMap.get(String(t.fromAdvocate)) : null
  const srcReq = t.sourceRequest ? reqsMap.get(String(t.sourceRequest)) : null
  const convReq = t.convertedRequest ? reqsMap.get(String(t.convertedRequest)) : null
  const base = {
    id: t.number,
    kind: t.kind,
    initiatedByRole: t.initiatedByRole,
    initiatedByName: initUser?.name || (t.initiatedByRole === 'advocate' ? 'Advocate' : 'Client'),
    sourceRequestNumber: srcReq?.number ?? null,
    convertedRequestNumber: convReq?.number ?? null,
    fromAdvocateName: fromAdv?.name ? 'Adv. ' + fromAdv.name : null,
    assignedAdvocateName: advUser?.name ? 'Adv. ' + advUser.name : null,
    clientName: t.clientName,
    category: t.category,
    district: t.district,
    language: t.language,
    courtName: t.courtName || '',
    caseNumber: t.caseNumber || '',
    currentStage: t.currentStage || '',
    summary: t.summary,
    transferReason: t.transferReason,
    docs: (t.attachments ?? []).map((a) => ({ id: String(a._id), at: iso(a.createdAt) })),
    status: t.status,
    adminNote: t.adminNote || '',
    rejectionReason: t.rejectionReason || '',
    reviewedAt: iso(t.reviewedAt),
    createdAt: iso(t.createdAt),
    updatedAt: iso(t.updatedAt),
  }
  if (role === 'admin' || role === 'advocate') {
    base.clientPhone = t.clientPhone
    base.clientEmail = t.clientEmail || ''
  }
  if (role === 'admin') {
    base.initiatorPhone = initUser?.phone ?? ''
    base.clientUserId = t.clientUser ? String(t.clientUser) : null
  }
  return base
}

export async function hydrateTransfers(list, role) {
  if (!list.length) return []
  const userIds = [
    ...new Set(
      list
        .flatMap((t) => [t.initiatedBy, t.assignedAdvocate, t.fromAdvocate, t.clientUser])
        .filter(Boolean)
        .map(String),
    ),
  ]
  const reqIds = [
    ...new Set(
      list
        .flatMap((t) => [t.sourceRequest, t.convertedRequest])
        .filter(Boolean)
        .map(String),
    ),
  ]
  const [users, reqs] = await Promise.all([
    userIds.length ? User.find({ _id: { $in: userIds } }).select('name phone role').lean() : [],
    reqIds.length ? ServiceRequest.find({ _id: { $in: reqIds } }).select('number status').lean() : [],
  ])
  const usersMap = new Map(users.map((u) => [String(u._id), u]))
  const reqsMap = new Map(reqs.map((r) => [String(r._id), r]))
  return list.map((t) => transferView(t, { role, usersMap, reqsMap }))
}

export async function createTransfer({ req, role, body }) {
  const user = req.auth.user
  if (body.kind === 'existing') {
    const r = await ServiceRequest.findOne({ number: body.sourceRequestNumber })
    if (!r) throw notFound('Request')
    if (role === 'advocate' && String(r.advocate) !== req.auth.id) throw notFound('Request')
    if (role === 'client' && String(r.client) !== req.auth.id) throw notFound('Request')
    if (!EXISTING_TRANSFER_STATUSES.includes(r.status)) {
      throw conflict('Only accepted, quoted or paid active cases can be transferred', 'CANNOT_TRANSFER')
    }
    const existingPending = await CaseTransfer.exists({ sourceRequest: r._id, status: 'pending_review' })
    if (existingPending) throw conflict('A transfer request for this case is already pending admin review', 'ALREADY_PENDING')

    const clientUser = await User.findById(r.client).select('name phone email').lean()
    const createdDoc = await withTransaction(async (session) => {
      const number = 'CT-' + (await nextSeq('caseTransfer', 1000, session))
      const [doc] = await CaseTransfer.create(
        [
          {
            number,
            kind: 'existing',
            initiatedByRole: role,
            initiatedBy: req.auth.id,
            sourceRequest: r._id,
            fromAdvocate: r.advocate,
            clientUser: r.client,
            clientName: clientUser?.name || 'Client',
            clientPhone: clientUser?.phone || '9000000000',
            clientEmail: clientUser?.email || '',
            category: r.category,
            district: r.district,
            language: r.language,
            courtName: r.caseMeta?.courtName || '',
            caseNumber: r.caseMeta?.caseNumber || '',
            currentStage: body.currentStage || '',
            summary: r.issue,
            transferReason: body.transferReason,
          },
        ],
        { session },
      )
      return doc
    })
    toAdmins('transfer:update', { number: createdDoc.number })
    notifyAdmins('New case transfer ' + createdDoc.number, (role === 'advocate' ? 'Advocate' : 'Client') + ' requested a case transfer', { kind: 'transfer', id: createdDoc.number })
    return createdDoc
  }

  // External / new case transfer
  if (!(await Category.exists({ key: body.category, active: true }))) throw badRequest('Choose a legal service')
  let clientName = body.clientName
  let clientPhone = body.clientPhone
  let clientEmail = body.clientEmail || ''
  let clientUserId = null
  if (role === 'client') {
    clientUserId = req.auth.id
    clientName = user.name || clientName || 'Client'
    clientPhone = user.phone
    clientEmail = user.email || clientEmail
  } else {
    if (!clientName || clientName.length < 2) throw badRequest('Enter client name')
    if (!clientPhone || !/^[6-9]\d{9}$/.test(clientPhone)) throw badRequest('Enter a valid 10-digit client mobile number')
  }

  const createdDoc = await withTransaction(async (session) => {
    const number = 'CT-' + (await nextSeq('caseTransfer', 1000, session))
    const [doc] = await CaseTransfer.create(
      [
        {
          number,
          kind: 'external',
          initiatedByRole: role,
          initiatedBy: req.auth.id,
          clientUser: clientUserId,
          clientName,
          clientPhone,
          clientEmail,
          category: body.category,
          district: body.district,
          language: body.language,
          courtName: body.courtName || '',
          caseNumber: body.caseNumber || '',
          currentStage: body.currentStage || '',
          summary: body.summary,
          transferReason: body.transferReason,
        },
      ],
      { session },
    )
    return doc
  })
  toAdmins('transfer:update', { number: createdDoc.number })
  notifyAdmins('New case transfer ' + createdDoc.number, (role === 'advocate' ? 'Advocate' : 'Client') + ' requested an external case transfer', { kind: 'transfer', id: createdDoc.number })
  return createdDoc
}

export async function approveTransfer({ req, transfer, advocateId, adminNote = '' }) {
  let outReq = null
  let clientUserId = null
  let oldAdvId = null
  let assignedAdvId = null

  await withTransaction(async (session) => {
    const t = await CaseTransfer.findOne({ _id: transfer._id, status: 'pending_review' }).session(session)
    if (!t) throw conflict('This transfer request has already been processed', 'ALREADY_PROCESSED')
    const now = new Date()

    if (t.kind === 'external') {
      // Find or create the client account on approval (admin verifies before client sees advocate-submitted transfer)
      let clientUser = t.clientUser
        ? await User.findById(t.clientUser).session(session)
        : await User.findOne({ phone: t.clientPhone, role: 'client' }).session(session)
      if (!clientUser) {
        ;[clientUser] = await User.create([{ phone: t.clientPhone, role: 'client', name: t.clientName, email: t.clientEmail || '' }], { session })
      } else {
        if (clientUser.status === 'blocked') throw conflict('This client account is blocked')
        if (clientUser.status === 'deleted') throw conflict('This client account was deleted')
        if (!clientUser.name) {
          clientUser.name = t.clientName
          if (!clientUser.email && t.clientEmail) clientUser.email = t.clientEmail
          await clientUser.save({ session })
        }
      }
      await ClientProfile.findOneAndUpdate(
        { user: clientUser._id },
        { $setOnInsert: { user: clientUser._id, city: t.district } },
        { upsert: true, setDefaultsOnInsert: true, session },
      )
      clientUserId = clientUser._id

      const reqNumber = 'VB-' + (await nextSeq('request', 1000, session))
      let advObjId = null
      if (advocateId) {
        const mockReq = { category: t.category, district: t.district, assignments: [] }
        const eligible = await eligibleAdvocates(mockReq)
        if (!eligible.some((a) => a.id === advocateId)) throw badRequest('Chosen advocate is not eligible for this case', { reason: 'NOT_ELIGIBLE' })
        advObjId = new mongoose.Types.ObjectId(advocateId)
        assignedAdvId = advObjId
      }

      const [reqDoc] = await ServiceRequest.create(
        [
          {
            number: reqNumber,
            client: clientUser._id,
            category: t.category,
            issue: t.summary,
            district: t.district,
            language: t.language,
            attachments: (t.attachments ?? []).map((a) => ({ file: a.file })),
            status: advObjId ? 'assigned' : 'submitted',
            advocate: advObjId,
            ...(advObjId ? { assignedAt: now, assignments: [{ advocate: advObjId, assignedAt: now, assignedBy: req.auth.id, response: 'pending' }] } : {}),
            caseMeta: {
              courtName: t.courtName || '',
              caseNumber: t.caseNumber || '',
              lastUpdateAt: now,
              updateCount: 1,
            },
          },
        ],
        { session },
      )
      outReq = reqDoc

      await systemMessage(reqDoc, 'Transferred case ' + reqDoc.number + ' onboarded via ' + t.number + '. ' + (advObjId ? 'Waiting for the assigned advocate.' : 'Our team will assign a verified advocate.'), session)
      await CaseEntry.create(
        [
          {
            request: reqDoc._id,
            authorRole: 'admin',
            authorAdmin: req.auth.id,
            authorName: req.auth.admin?.name || 'Vakeel Bhai Team',
            stage: 'Admin note',
            eventDate: now,
            summary:
              'Case transferred via ' +
              t.number +
              (t.currentStage ? ' (stage: ' + t.currentStage + ')' : '') +
              '. Reason: ' +
              t.transferReason,
            courtName: t.courtName || '',
            caseNumber: t.caseNumber || '',
          },
        ],
        { session },
      )

      const updatedTransfer = await CaseTransfer.findOneAndUpdate(
        { _id: t._id, status: 'pending_review' },
        {
          $set: {
            status: 'approved',
            clientUser: clientUser._id,
            convertedRequest: reqDoc._id,
            assignedAdvocate: advObjId,
            adminNote,
            reviewedBy: req.auth.id,
            reviewedAt: now,
          },
        },
        { new: true, session },
      )
      if (!updatedTransfer) throw conflict('This transfer request has already been processed', 'ALREADY_PROCESSED')
      await audit(req, { action: 'transfer.approved', entityType: 'CaseTransfer', entityId: t.number, after: { kind: t.kind, request: reqDoc.number, advocateId: advocateId || null } }, session)
      return
    }

    // Existing VakeelBhai request transfer
    const r = await ServiceRequest.findById(t.sourceRequest).session(session)
    if (!r || !EXISTING_TRANSFER_STATUSES.includes(r.status)) {
      throw conflict('The linked request can no longer be transferred', 'CANNOT_TRANSFER')
    }
    clientUserId = r.client
    oldAdvId = r.advocate
    await cancelOpenForRequest(session, r._id, 'Case transfer approved by admin')

    if (r.status === 'paid' && r.payment && oldAdvId) {
      const p = await Payment.findById(r.payment).session(session)
      if (p?.payout?.netPaise > 0 && p.status === 'paid') {
        await post(session, {
          userId: oldAdvId,
          role: 'advocate',
          type: 'hold_release',
          hold: -p.payout.netPaise,
          title: 'Case ' + r.number + ' · transferred',
          sub: t.transferReason,
          ref: { kind: 'request', id: r.number },
          status: 'Transferred out',
          key: 'tr:' + t.number + ':release',
        })
      }
    }

    let advObjId = null
    if (advocateId) {
      if (oldAdvId && String(oldAdvId) === advocateId) throw badRequest('Choose a different advocate for transfer')
      const eligible = await eligibleAdvocates(r)
      if (!eligible.some((a) => a.id === advocateId)) throw badRequest('Chosen advocate is not eligible for this case', { reason: 'NOT_ELIGIBLE' })
      advObjId = new mongoose.Types.ObjectId(advocateId)
      assignedAdvId = advObjId
    }

    if (oldAdvId) {
      await ServiceRequest.updateOne(
        { _id: r._id },
        { $set: { 'assignments.$[a].response': 'withdrawn', 'assignments.$[a].respondedAt': now, 'assignments.$[a].reason': 'Transferred: ' + t.transferReason } },
        { session, arrayFilters: [{ 'a.advocate': oldAdvId, 'a.response': { $in: ['pending', 'accepted'] } }] },
      )
    }

    const reqSet = {
      status: advObjId ? 'assigned' : 'submitted',
      advocate: advObjId,
      ...(advObjId ? { assignedAt: now } : {}),
    }
    const reqUnset = { ...(advObjId ? {} : { assignedAt: 1 }), acceptedAt: 1, ...(!r.paidAt ? { quote: 1 } : {}) }
    const reqUpdate = {
      $set: reqSet,
      $unset: reqUnset,
      $inc: { 'caseMeta.updateCount': 1 },
      ...(advObjId ? { $push: { assignments: { advocate: advObjId, assignedAt: now, assignedBy: req.auth.id, response: 'pending' } } } : {}),
    }
    reqUpdate.$set['caseMeta.lastUpdateAt'] = now

    outReq = await ServiceRequest.findByIdAndUpdate(r._id, reqUpdate, { new: true, session })
    await CaseEntry.create(
      [
        {
          request: r._id,
          authorRole: 'admin',
          authorAdmin: req.auth.id,
          authorName: req.auth.admin?.name || 'Vakeel Bhai Team',
          stage: 'Admin note',
          eventDate: now,
          summary: 'Case transferred (' + t.number + '): ' + t.transferReason + (adminNote ? ' · ' + adminNote : ''),
        },
      ],
      { session },
    )
    const msg = await systemMessage(outReq, 'Case transfer ' + t.number + ' approved. ' + (advObjId ? 'Assigned to a new verified advocate.' : 'Our team is assigning a new verified advocate.'), session)
    outReq._transferSysMsg = msg

    const updatedTransfer = await CaseTransfer.findOneAndUpdate(
      { _id: t._id, status: 'pending_review' },
      {
        $set: {
          status: 'approved',
          convertedRequest: r._id,
          assignedAdvocate: advObjId,
          adminNote,
          reviewedBy: req.auth.id,
          reviewedAt: now,
        },
      },
      { new: true, session },
    )
    if (!updatedTransfer) throw conflict('This transfer request has already been processed', 'ALREADY_PROCESSED')
    await audit(req, { action: 'transfer.approved', entityType: 'CaseTransfer', entityId: t.number, after: { kind: t.kind, request: r.number, advocateId: advocateId || null } }, session)
  })

  if (outReq) {
    notifyChange(outReq, oldAdvId ? [oldAdvId] : [])
    if (outReq._transferSysMsg) notifyMessage(outReq, outReq._transferSysMsg)
  }
  toAdmins('transfer:update', { number: transfer.number })
  toUser(transfer.initiatedBy, 'transfer:update', { number: transfer.number })
  if (clientUserId) toUser(clientUserId, 'transfer:update', { number: transfer.number })
  if (assignedAdvId) {
    toUser(assignedAdvId, 'case:new', { number: outReq.number })
    notifyUser(assignedAdvId, 'New transferred case assigned', 'Case ' + outReq.number + ' was assigned to you via case transfer.', { kind: 'case', id: outReq.number })
  }
  if (transfer.initiatedByRole === 'advocate') {
    notifyUser(transfer.initiatedBy, 'Case transfer approved', 'Your transfer ' + transfer.number + ' is now live as ' + outReq.number + '.', { kind: 'transfer', id: transfer.number })
  }
  if (clientUserId) {
    notifyUser(clientUserId, 'Case transfer ready', 'Case ' + outReq.number + ' is active in your account.', { kind: 'request', id: outReq.number })
  }
  if (oldAdvId && String(oldAdvId) !== String(transfer.initiatedBy)) {
    notifyUser(oldAdvId, 'Case transferred', 'Case ' + outReq.number + ' has been transferred by admin.', { kind: 'case', id: outReq.number })
  }
  return CaseTransfer.findById(transfer._id)
}

export async function rejectTransfer({ req, transfer, reason }) {
  const upd = await withTransaction(async (session) => {
    const t = await CaseTransfer.findOneAndUpdate(
      { _id: transfer._id, status: 'pending_review' },
      { $set: { status: 'rejected', rejectionReason: reason, reviewedBy: req.auth.id, reviewedAt: new Date() } },
      { new: true, session },
    )
    if (!t) throw conflict('This transfer request has already been processed', 'ALREADY_PROCESSED')
    await audit(req, { action: 'transfer.rejected', entityType: 'CaseTransfer', entityId: t.number, after: { reason } }, session)
    return t
  })
  toAdmins('transfer:update', { number: upd.number })
  toUser(upd.initiatedBy, 'transfer:update', { number: upd.number })
  notifyUser(upd.initiatedBy, 'Case transfer not approved', upd.number + ': ' + reason, { kind: 'transfer', id: upd.number })
  return upd
}
