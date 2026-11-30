import { appendAuditEvent } from '../../../db/audit.repository.js'
import { declaredData, updateApplication } from './application.repository.js'
import { WorkflowError } from './workflow-input.js'

const draftSources = ['DRAFT', 'CORRECTION_REQUIRED']
const reviewSources = ['MANUAL_REVIEW', 'READY_FOR_REVIEW', 'UNDER_REVIEW']
const transitions = {
  APPLICATION_UPDATED: { from: draftSources, to: ['DRAFT'], newRevision: true },
  DOCUMENT_UPLOADED: { from: draftSources, to: ['DRAFT'], newRevision: true },
  ANALYSIS_STARTED: { from: ['DRAFT', 'MANUAL_REVIEW'], to: ['ANALYZING'] },
  ANALYSIS_COMPLETED: {
    from: ['ANALYZING'],
    to: ['READY_FOR_REVIEW', 'CORRECTION_REQUIRED', 'MANUAL_REVIEW'],
  },
  ANALYSIS_FAILED: { from: ['ANALYZING'], to: ['MANUAL_REVIEW'] },
  ANALYSIS_EXPIRED: { from: ['ANALYZING'], to: ['MANUAL_REVIEW'] },
  CORRECTION_REQUESTED: { from: reviewSources, to: ['CORRECTION_REQUIRED'] },
  REVIEW_STARTED: { from: ['MANUAL_REVIEW', 'READY_FOR_REVIEW'], to: ['UNDER_REVIEW'] },
  AMBIGUITY_RESOLVED: { from: ['MANUAL_REVIEW', 'UNDER_REVIEW'], to: ['READY_FOR_REVIEW'] },
  APPLICATION_APPROVED: { from: ['READY_FOR_REVIEW', 'UNDER_REVIEW'], to: ['APPROVED'] },
  APPLICATION_REJECTED: { from: reviewSources, to: ['REJECTED'] },
}

export function transitionTarget(application, action, outcome) {
  const rule = transitions[action]
  const status = outcome ?? rule?.to[0]
  if (!rule?.from.includes(application.status) || !rule.to.includes(status)) {
    throw new WorkflowError('INVALID_TRANSITION', 'The application state does not permit this operation')
  }
  return { status, revision: application.revision + Number(Boolean(rule.newRevision)) }
}

export async function assertActiveActor(db, actor) {
  const { rows } = await db.query(
    'SELECT id FROM users WHERE id = $1 AND role = $2 AND active',
    [actor.id, actor.role],
  )
  if (!rows.length) throw new WorkflowError('FORBIDDEN', 'This account cannot perform the operation')
}

export async function transitionApplication(db, current, action, {
  actorId, reasonCode, outcome, declared = declaredData(current),
} = {}) {
  const target = transitionTarget(current, action, outcome)
  const updated = await updateApplication(db, current, { ...target, declared })
  await appendAuditEvent(db, {
    applicationId: current.id,
    actorId,
    action,
    revision: updated.revision,
    oldStatus: current.status,
    newStatus: updated.status,
    reasonCode,
  })
  return updated
}
