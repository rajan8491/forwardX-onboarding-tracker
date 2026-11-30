import { randomUUID } from 'node:crypto'
import { readAuditEvents } from '../../../db/audit.repository.js'
import { findLatestRun, listIssues } from '../analysis/analysis.repository.js'
import { findDocument, documentMetadata } from '../documents/document.repository.js'
import { listDecisions } from '../review/review.repository.js'
import { WorkflowError } from './workflow-input.js'

const columns = `id, customer_id, status, revision, version, full_name,
  to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth, address, created_at, updated_at`

export function declaredData(row) {
  return { fullName: row.full_name, dateOfBirth: row.date_of_birth, address: row.address }
}

export function applicationSummary(row) {
  return {
    id: row.id,
    status: row.status,
    revision: row.revision,
    version: row.version,
    ...declaredData(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function insertApplication(db, customerId, declared) {
  const { rows: [row] } = await db.query(`
    INSERT INTO applications (id, customer_id, full_name, date_of_birth, address)
    VALUES ($1, $2, $3, $4, $5) RETURNING ${columns}
  `, [randomUUID(), customerId, declared.fullName, declared.dateOfBirth, declared.address])
  return row
}

export async function lockApplication(db, id, customerId = null) {
  const { rows: [row] } = await db.query(`
    SELECT ${columns} FROM applications
    WHERE id = $1 AND ($2::uuid IS NULL OR customer_id = $2)
    FOR UPDATE
  `, [id, customerId])
  if (!row) throw new WorkflowError('APPLICATION_NOT_FOUND', 'Application not found')
  return row
}

export async function listCustomerApplications(db, customerId, { limit, offset }) {
  const { rows } = await db.query(`
    SELECT ${columns} FROM applications WHERE customer_id = $1
    ORDER BY updated_at DESC, id LIMIT $2 OFFSET $3
  `, [customerId, limit, offset])
  return rows.map(applicationSummary)
}

export async function updateApplication(db, current, { status, revision, declared }) {
  const { rows: [row] } = await db.query(`
    UPDATE applications
    SET status = $1, revision = $2, version = version + 1,
      full_name = $3, date_of_birth = $4, address = $5, updated_at = clock_timestamp()
    WHERE id = $6 AND version = $7 AND revision = $8 AND status = $9
    RETURNING ${columns}
  `, [status, revision, declared.fullName, declared.dateOfBirth, declared.address,
    current.id, current.version, current.revision, current.status])
  if (!row) throw new WorkflowError('STALE_VERSION', 'The application changed. Reload it and try again.')
  return row
}

export async function lockExpiredApplications(db, limit) {
  const { rows } = await db.query(`
    SELECT app.id, app.customer_id, app.status, app.revision, app.version, app.full_name,
      to_char(app.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, app.address, app.created_at, app.updated_at
    FROM analysis_runs run JOIN applications app ON app.id = run.application_id AND app.revision = run.revision
    WHERE app.status = 'ANALYZING' AND run.run_status = 'RUNNING' AND run.lease_expires_at <= clock_timestamp()
    ORDER BY run.lease_expires_at, app.id LIMIT $1 FOR UPDATE OF app SKIP LOCKED
  `, [limit])
  return rows
}

export async function readCase(db, application, role) {
  const reviewer = role === 'REVIEWER'
  const { id, revision } = application
  const document = await findDocument(db, id, revision)
  const run = await findLatestRun(db, id, revision)
  const issues = run ? await listIssues(db, run.id) : []
  const open = issues.filter(issue => issue.resolution_status === 'OPEN')
  const reviewDecisions = await listDecisions(db, id, reviewer)
  const availableActions = []
  if (['MANUAL_REVIEW', 'READY_FOR_REVIEW', 'UNDER_REVIEW'].includes(application.status)) {
    availableActions.push('REQUEST_CORRECTION', 'REJECT')
    if (application.status !== 'UNDER_REVIEW') availableActions.push('MARK_UNDER_REVIEW')
    if (['READY_FOR_REVIEW', 'UNDER_REVIEW'].includes(application.status) &&
      run?.run_status === 'COMPLETED' && !open.some(issue => issue.blocking)) availableActions.push('APPROVE')
    if (['MANUAL_REVIEW', 'UNDER_REVIEW'].includes(application.status) && open.length &&
      open.every(issue => issue.issue_code === 'NAME_AMBIGUOUS' && issue.evidence?.source)) availableActions.push('RESOLVE_AMBIGUITY')
  }
  return {
    ...applicationSummary(application),
    ...(reviewer ? { customerId: application.customer_id } : {}),
    document: documentMetadata(document, reviewer),
    ...(run ? { analysisMode: run.mode } : {}),
    ...(reviewer ? {
      availableActions, extractedFields: run?.extracted_fields ?? null, policyVersion: run?.policy_version ?? null,
    } : {
      canRetryAnalysis: application.status === 'MANUAL_REVIEW' && ['FAILED', 'EXPIRED'].includes(run?.run_status) &&
        open.length > 0 && open.every(issue => ['AI_UNAVAILABLE', 'ANALYSIS_EXPIRED'].includes(issue.issue_code)) &&
        !reviewDecisions.some(decision => decision.revision === revision),
    }),
    issues: issues.map((issue) => {
      const evidence = issue.evidence ?? {}
      return {
        id: issue.id,
        code: issue.issue_code,
        field: issue.field,
        blocking: issue.blocking,
        resolutionStatus: issue.resolution_status,
        declared: run.declared_snapshot[issue.field] ?? null,
        extracted: run.extracted_fields?.[issue.field]?.value ?? null,
        evidence: evidence.source ?? null,
        action: evidence.action ?? null,
        ...(reviewer ? {
          verifiedEvidence: evidence.verified ?? null,
          resolvedBy: issue.resolved_by,
          resolutionReason: issue.resolution_reason,
          resolvedAt: issue.resolved_at,
        } : {}),
      }
    }),
    timeline: (await readAuditEvents(db, id, reviewer)).map(event => ({ ...event, status: event.newStatus })),
    reviewDecisions,
  }
}
