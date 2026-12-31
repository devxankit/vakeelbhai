import { withTransaction } from '../../config/db.js'
import { removePrivate, savePrivate } from '../../providers/storage/privateFiles.js'
import { badRequest, conflict } from '../../utils/errors.js'
import { toRupees } from '../../utils/money.js'
import { audit } from '../audit/audit.service.js'
import { notifyUser } from '../notifications/notifications.js'
import { User } from '../users/user.model.js'
import { CaseEntry, ServiceRequest } from './request.models.js'
import { CHAT_OPEN, caseMetaView, notifyChange, notifyMessage, systemMessage } from './request.service.js'

const iso = (d) => (d ? new Date(d).toISOString() : null)
const dateLabel = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '')

export const ADVOCATE_CASE_FILE_STATUSES = ['accepted', 'quoted', 'paid', 'done', 'disputed']
export const CLOSED_CASE_STATUSES = ['completed', 'refunded', 'cancelled']

export function parseDateField(v, { allowNull = false } = {}) {
  if (v === undefined) return undefined
  if (v === null || v === '') return allowNull ? null : undefined
  const s = String(v).trim()
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T12:00:00.000+05:30') : new Date(s)
  if (Number.isNaN(d.getTime())) throw badRequest('Enter a valid date')
  return d
}

export function caseEntryView(e, viewerRole) {
  return {
    id: String(e._id),
    authorRole: e.authorRole,
    authorName: e.authorName,
    stage: e.stage,
    eventDate: iso(e.eventDate),
    summary: e.summary,
    nextHearingAt: iso(e.nextHearingAt),
    courtName: e.courtName || '',
    caseNumber: e.caseNumber || '',
    hasFile: !!e.file,
    hidden: !!e.hiddenAt,
    ...(viewerRole === 'admin' ? { hiddenReason: e.hiddenReason || null } : {}),
    createdAt: iso(e.createdAt),
  }
}

/**
 * Builds the chronological lifecycle milestones for a case while preserving privacy rules:
 * - Client never sees unaccepted/declined assignments.
 * - Advocate sees their own assignment/accept/decline events (or prior work on this case).
 * - Admin sees the full assignment, quote, payment, work-done, dispute and completion trail.
 */
export async function buildMilestones(r, viewerRole, viewerUserId) {
  const out = []
  if (viewerRole !== 'advocate') {
    out.push({ key: 'submitted', title: 'Request submitted', at: iso(r.createdAt), note: r.district + ' · ' + r.language })
  }

  const advIds = [...new Set((r.assignments ?? []).map((a) => String(a.advocate)))]
  const advs = advIds.length ? new Map((await User.find({ _id: { $in: advIds } }).select('name').lean()).map((u) => [String(u._id), u.name])) : new Map()

  for (const a of r.assignments ?? []) {
    const mine = viewerUserId && String(a.advocate) === String(viewerUserId)
    const name = 'Adv. ' + (advs.get(String(a.advocate)) || 'Advocate')
    if (viewerRole === 'admin') {
      out.push({ key: 'assigned', title: 'Assigned to ' + name, at: iso(a.assignedAt), note: null })
      if (a.response === 'accepted' && a.respondedAt) out.push({ key: 'accepted', title: name + ' accepted the case', at: iso(a.respondedAt), note: null })
      if (a.response === 'declined' && a.respondedAt) out.push({ key: 'declined', title: name + ' declined', at: iso(a.respondedAt), note: a.reason || null })
      if (a.response === 'withdrawn' && a.respondedAt) out.push({ key: 'withdrawn', title: 'Assignment withdrawn from ' + name, at: iso(a.respondedAt), note: null })
    } else if (viewerRole === 'client') {
      if (a.response === 'accepted' && a.respondedAt) out.push({ key: 'accepted', title: name + ' accepted your request', at: iso(a.respondedAt), note: null })
    } else if (viewerRole === 'advocate' && mine) {
      out.push({ key: 'assigned', title: 'Assigned to you', at: iso(a.assignedAt), note: null })
      if (a.response === 'accepted' && a.respondedAt) out.push({ key: 'accepted', title: 'You accepted this case', at: iso(a.respondedAt), note: null })
      if (a.response === 'declined' && a.respondedAt) out.push({ key: 'declined', title: 'You declined this request', at: iso(a.respondedAt), note: a.reason || null })
    }
  }

  const isDeclinedViewer = viewerRole === 'advocate' && (!r.advocate || String(r.advocate) !== String(viewerUserId))
  if (!isDeclinedViewer) {
    if (r.quote?.sentAt) {
      out.push({
        key: 'quoted',
        title: 'Fee quote sent (₹' + toRupees(r.quote.feePaise).toLocaleString('en-IN') + ')',
        at: iso(r.quote.sentAt),
        note: r.quote.scope,
      })
    }
    if (r.paidAt) out.push({ key: 'paid', title: 'Payment received & held safely', at: iso(r.paidAt), note: null })
    if (r.doneAt) out.push({ key: 'done', title: 'Advocate marked work as done', at: iso(r.doneAt), note: null })
    if (r.dispute?.at) {
      out.push({
        key: 'disputed',
        title: 'Dispute raised',
        at: iso(r.dispute.at),
        note: r.dispute.reason || null,
      })
    }
    if (r.dispute?.resolvedAt) {
      out.push({
        key: r.dispute.status === 'refunded' ? 'refunded' : 'completed',
        title: r.dispute.status === 'refunded' ? 'Dispute resolved: refunded to client' : 'Dispute resolved: released to advocate',
        at: iso(r.dispute.resolvedAt),
        note: r.dispute.note || null,
      })
    } else if (r.completedAt) {
      const byText = r.completedBy === 'auto' ? 'Confirmed automatically' : r.completedBy === 'admin' ? 'Completed by Vakeel Bhai' : 'Confirmed by client'
      out.push({ key: 'completed', title: byText, at: iso(r.completedAt), note: r.rating ? 'Rated ' + r.rating + '/5' : null })
    }
  }

  out.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
  return out
}

export async function getCaseFilePayload(r, viewerRole, viewerUserId) {
  const isDeclinedViewer = viewerRole === 'advocate' && (!r.advocate || String(r.advocate) !== String(viewerUserId))
  if (isDeclinedViewer) {
    return {
      id: r.number,
      status: r.status,
      caseMeta: null,
      entries: [],
      milestones: await buildMilestones(r, viewerRole, viewerUserId),
    }
  }
  const filter = { request: r._id, ...(viewerRole === 'admin' ? {} : { hiddenAt: null }) }
  const [entries, milestones] = await Promise.all([
    CaseEntry.find(filter).sort({ eventDate: -1, createdAt: -1 }).lean(),
    buildMilestones(r, viewerRole, viewerUserId),
  ])
  return {
    id: r.number,
    status: r.status,
    caseMeta: caseMetaView(r),
    entries: entries.map((e) => caseEntryView(e, viewerRole)),
    milestones,
  }
}

export async function addCaseEntry({ req, r, authorRole, authorId, authorName, body, file }) {
  if (CLOSED_CASE_STATUSES.includes(r.status)) {
    throw conflict('This case is closed and cannot receive case-file updates', 'CASE_CLOSED')
  }
  if (authorRole === 'advocate') {
    if (String(r.advocate) !== String(authorId) || !ADVOCATE_CASE_FILE_STATUSES.includes(r.status)) {
      throw conflict('Case updates can only be posted on your active accepted cases', 'CANNOT_UPDATE_CASE_FILE')
    }
  }

  const eventDate = parseDateField(body.eventDate) ?? new Date()
  const nextHearingAt = body.nextHearingAt === '' || body.nextHearingAt === null ? null : parseDateField(body.nextHearingAt)
  const courtName = body.courtName !== undefined ? String(body.courtName).trim().slice(0, 120) : undefined
  const caseNumber = body.caseNumber !== undefined ? String(body.caseNumber).trim().slice(0, 60) : undefined

  const saved = file ? await savePrivate(file.buffer, String(r._id)) : null
  const fileObj = saved ? { ...saved, mime: file.mime, uploadedAt: new Date() } : undefined

  let createdEntry = null
  let updatedReq = null
  let sysMsg = null

  try {
    await withTransaction(async (session) => {
      const now = new Date()
      const [entry] = await CaseEntry.create(
        [
          {
            request: r._id,
            authorRole,
            authorUser: authorRole === 'advocate' ? authorId : null,
            authorAdmin: authorRole === 'admin' ? authorId : null,
            authorName,
            stage: body.stage,
            eventDate,
            summary: body.summary,
            nextHearingAt: nextHearingAt ?? null,
            courtName: courtName ?? '',
            caseNumber: caseNumber ?? '',
            file: fileObj,
          },
        ],
        { session },
      )
      createdEntry = entry

      const setMeta = { 'caseMeta.lastUpdateAt': now }
      if (courtName) setMeta['caseMeta.courtName'] = courtName
      if (caseNumber) setMeta['caseMeta.caseNumber'] = caseNumber
      if (nextHearingAt) setMeta['caseMeta.nextHearingAt'] = nextHearingAt

      const reqFilter =
        authorRole === 'advocate'
          ? { _id: r._id, advocate: authorId, status: { $in: ADVOCATE_CASE_FILE_STATUSES } }
          : { _id: r._id, status: { $nin: CLOSED_CASE_STATUSES } }
      updatedReq = await ServiceRequest.findOneAndUpdate(
        reqFilter,
        { $set: setMeta, $inc: { 'caseMeta.updateCount': 1 } },
        { new: true, session },
      )
      if (!updatedReq) {
        const latest = await ServiceRequest.findById(r._id).select('status').session(session).lean()
        if (latest && CLOSED_CASE_STATUSES.includes(latest.status)) {
          throw conflict('This case is closed and cannot receive case-file updates', 'CASE_CLOSED')
        }
        throw conflict('Case updates can only be posted on your active accepted cases', 'CANNOT_UPDATE_CASE_FILE')
      }

      if (CHAT_OPEN.includes(r.status)) {
        const snippet = body.summary.length > 140 ? body.summary.slice(0, 137).trimEnd() + '…' : body.summary
        const nextTxt = nextHearingAt ? ' · Next date: ' + dateLabel(nextHearingAt) : ''
        sysMsg = await systemMessage(r, 'Case file update (' + body.stage + ' · ' + dateLabel(eventDate) + '): ' + snippet + nextTxt, session)
      }

      if (authorRole === 'admin') {
        await audit(
          req,
          {
            action: 'request.case_entry_added',
            entityType: 'ServiceRequest',
            entityId: r.number,
            after: { stage: body.stage, eventDate, nextHearingAt: nextHearingAt ?? null },
          },
          session,
        )
      }
    })
  } catch (err) {
    if (saved?.path) await removePrivate(saved.path).catch(() => {})
    throw err
  }

  notifyChange(updatedReq)
  if (sysMsg) notifyMessage(updatedReq, sysMsg)

  const nextNote = nextHearingAt ? ' Next date: ' + dateLabel(nextHearingAt) + '.' : ''
  if (authorRole === 'advocate') {
    notifyUser(updatedReq.client, 'Case file updated', authorName + ' updated ' + updatedReq.number + ' (' + body.stage + ').' + nextNote, { kind: 'request', id: updatedReq.number })
  } else {
    notifyUser(updatedReq.client, 'Case file note added', 'Vakeel Bhai team added an update on ' + updatedReq.number + '.' + nextNote, { kind: 'request', id: updatedReq.number })
    if (updatedReq.advocate) {
      notifyUser(updatedReq.advocate, 'Admin updated case file', 'Vakeel Bhai team added a note on case ' + updatedReq.number + '.' + nextNote, { kind: 'case', id: updatedReq.number })
    }
  }

  return { entry: caseEntryView(createdEntry, authorRole), caseMeta: caseMetaView(updatedReq) }
}

/** Update case diary / court metadata for an active case (advocate or admin). */
export async function updateCaseMeta({ req, doc, actorRole, actorId, body }) {
  if (CLOSED_CASE_STATUSES.includes(doc.status)) {
    throw conflict('This case is closed and case details cannot be edited', 'CASE_CLOSED')
  }
  if (actorRole === 'advocate') {
    if (String(doc.advocate) !== String(actorId) || !ADVOCATE_CASE_FILE_STATUSES.includes(doc.status)) {
      throw conflict('Case details can only be updated on your active accepted cases', 'CANNOT_UPDATE_CASE_FILE')
    }
  }
  const set = {}
  if (body.partyName !== undefined) set['caseMeta.partyName'] = body.partyName
  if (body.courtName !== undefined) set['caseMeta.courtName'] = body.courtName
  if (body.caseNumber !== undefined) set['caseMeta.caseNumber'] = body.caseNumber
  if (body.caseStatus !== undefined) set['caseMeta.caseStatus'] = body.caseStatus
  if (body.prevHearingAt !== undefined) set['caseMeta.prevHearingAt'] = parseDateField(body.prevHearingAt, { allowNull: true })
  if (body.nextHearingAt !== undefined) {
    const nextD = parseDateField(body.nextHearingAt, { allowNull: true })
    set['caseMeta.nextHearingAt'] = nextD
    // If previous date wasn't explicitly set and the next date changed, carry the old next date into previous date.
    if (body.prevHearingAt === undefined && doc.caseMeta?.nextHearingAt && (!nextD || new Date(doc.caseMeta.nextHearingAt).getTime() !== nextD.getTime())) {
      set['caseMeta.prevHearingAt'] = doc.caseMeta.nextHearingAt
    }
  }
  if (!Object.keys(set).length) return caseMetaView(doc)
  const filter =
    actorRole === 'advocate'
      ? { _id: doc._id, advocate: actorId, status: { $in: ADVOCATE_CASE_FILE_STATUSES } }
      : { _id: doc._id, status: { $nin: CLOSED_CASE_STATUSES } }
  const upd = await withTransaction(async (session) => {
    const u = await ServiceRequest.findOneAndUpdate(filter, { $set: set }, { new: true, session })
    if (!u) throw conflict('This case is closed and case details cannot be edited', 'CASE_CLOSED')
    if (actorRole === 'admin') {
      await audit(req, { action: 'request.case_meta_updated', entityType: 'ServiceRequest', entityId: doc.number, before: caseMetaView(doc), after: caseMetaView(u) }, session)
    }
    return u
  })
  notifyChange(upd)
  return caseMetaView(upd)
}
