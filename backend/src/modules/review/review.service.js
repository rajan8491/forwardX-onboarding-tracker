import { z } from 'zod'
import { inTransaction } from '../../../db/postgres.js'
import { recoverExpiredAnalyses } from '../analysis/analysis.service.js'
import { findLatestRun, findRunningRun, listIssues, resolveIssue } from '../analysis/analysis.repository.js'
import { applicationSummary, lockApplication, readCase } from '../applications/application.repository.js'
import { assertActiveActor, transitionApplication, transitionTarget } from '../applications/application-transition.js'
import {
  isDatabaseText, pagination, requireActor, requireVersion, uuid, validateInput, versionSchema, WorkflowError,
} from '../applications/workflow-input.js'
import { findDocument } from '../documents/document.repository.js'
import { insertDecision, listReviewQueue } from './review.repository.js'

const decisionActions = {
  REQUEST_CORRECTION: 'CORRECTION_REQUESTED',
  RESOLVE_AMBIGUITY: 'AMBIGUITY_RESOLVED',
  APPROVE: 'APPLICATION_APPROVED',
  MARK_UNDER_REVIEW: 'REVIEW_STARTED',
  REJECT: 'APPLICATION_REJECTED',
}
const queueStatuses = ['MANUAL_REVIEW', 'READY_FOR_REVIEW', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'APPROVED', 'REJECTED']
const queueInput = z.strictObject({ ...pagination, status: z.enum(queueStatuses).optional() })
const decisionFields = {
  version: versionSchema,
  reason: z.string().trim().min(1).max(1000).refine(isDatabaseText),
}
const reference = z.strictObject({
  issueId: uuid,
  page: z.number().int().positive(),
  quote: z.string().min(1).max(2000).refine((quote) => Boolean(quote.trim()) && isDatabaseText(quote)),
})
const independentReference = z.strictObject({
  issueId: uuid,
  sourceRef: z.string().trim().min(1).max(1000).refine(isDatabaseText),
})
const references = item => z.array(item).min(1).max(30)
  .refine(items => new Set(items.map(ref => ref.issueId)).size === items.length)
const decisionInput = z.union([
  z.strictObject({ ...decisionFields, action: z.enum(['APPROVE', 'REJECT', 'REQUEST_CORRECTION', 'MARK_UNDER_REVIEW']) }),
  z.strictObject({
    ...decisionFields,
    action: z.literal('RESOLVE_AMBIGUITY'),
    evidenceReferences: references(reference),
  }),
  z.strictObject({
    ...decisionFields,
    action: z.literal('RESOLVE_AMBIGUITY'),
    verifiedEvidence: references(independentReference),
  }),
])

async function currentCompletedRun(db, application) {
  const run = await findLatestRun(db, application.id, application.revision)
  if (run?.run_status !== 'COMPLETED') {
    throw new WorkflowError('ANALYSIS_REQUIRED', 'A completed analysis of the current revision is required')
  }
  return run
}

async function resolveAmbiguity(db, application, actor, decision) {
  const run = await currentCompletedRun(db, application)
  const open = (await listIssues(db, run.id)).filter(({ resolution_status }) => resolution_status === 'OPEN')
  const issueById = new Map(open.map((issue) => [issue.id, issue]))
  const document = await findDocument(db, application.id, application.revision)
  const verifiedReferences = []
  for (const ref of decision.verifiedEvidence ?? decision.evidenceReferences) {
    const { issueId } = ref
    const issue = issueById.get(issueId)
    if (issue?.issue_code !== 'NAME_AMBIGUOUS' || issue.field !== 'fullName') {
      throw new WorkflowError('BLOCKING_ISSUES', 'Only a current eligible name ambiguity can be resolved by review')
    }
    const source = issue.evidence?.source
    const { page, quote } = ref.sourceRef ? source ?? {} : ref
    const text = document?.page_text.find((item) => item.page === page)?.text
    if (!source || source.page !== page || source.quote !== quote || !text?.includes(quote)) {
      throw new WorkflowError('INVALID_EVIDENCE', 'The reference must match the issue and its current document evidence')
    }
    verifiedReferences.push({ ...ref, page, quote })
  }
  if (open.length !== verifiedReferences.length) {
    throw new WorkflowError('BLOCKING_ISSUES', 'Other unresolved issues require correction or review')
  }

  for (const { issueId, ...verified } of verifiedReferences) {
    if (!await resolveIssue(db, {
      runId: run.id, issueId, reviewerId: actor.id, reason: decision.reason, verified,
    })) throw new WorkflowError('STALE_VERSION', 'The issue changed. Reload the case and try again.')
  }
}

export function createReviewService({ pool }) {
  return {
    async list(actor, query = {}) {
      requireActor(actor, ['REVIEWER'])
      const { status, ...page } = validateInput(queueInput, query)
      await assertActiveActor(pool, actor)
      await recoverExpiredAnalyses(pool)
      const rows = await listReviewQueue(pool, {
        ...page, statuses: status ? [status] : ['MANUAL_REVIEW', 'READY_FOR_REVIEW', 'UNDER_REVIEW'],
      })
      return { ...page, items: rows.map((row) => ({ ...applicationSummary(row), customerId: row.customer_id })) }
    },

    async decide(actor, applicationId, input) {
      requireActor(actor, ['REVIEWER'])
      const id = validateInput(uuid, applicationId)
      const decision = validateInput(decisionInput, input)
      return inTransaction(pool, async (db) => {
        await assertActiveActor(db, actor)
        const current = await lockApplication(db, id)
        requireVersion(current, decision.version)
        const action = decisionActions[decision.action]
        transitionTarget(current, action)
        if (await findRunningRun(db, id)) {
          throw new WorkflowError('ANALYSIS_ACTIVE', 'Wait until analysis finishes before reviewing the application')
        }

        if (decision.action === 'APPROVE') {
          const run = await currentCompletedRun(db, current)
          const issues = await listIssues(db, run.id)
          if (issues.some((issue) => issue.blocking && issue.resolution_status === 'OPEN')) {
            throw new WorkflowError('BLOCKING_ISSUES', 'Approval requires all mandatory issues to be resolved')
          }
        } else if (decision.action === 'RESOLVE_AMBIGUITY') {
          await resolveAmbiguity(db, current, actor, decision)
        }

        await insertDecision(db, {
          applicationId: id,
          revision: current.revision,
          reviewerId: actor.id,
          action: decision.action,
          reason: decision.reason,
        })
        const updated = await transitionApplication(db, current, action, { actorId: actor.id })
        return readCase(db, updated, actor.role)
      })
    },
  }
}
