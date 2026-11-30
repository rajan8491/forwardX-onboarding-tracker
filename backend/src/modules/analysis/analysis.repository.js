import { randomUUID } from 'node:crypto'

export async function insertRun(db, { applicationId, revision, leaseMs, mode, modelId, promptVersion, policyVersion, declared }) {
  const id = randomUUID()
  await db.query(`
    INSERT INTO analysis_runs (
      id, application_id, revision, run_status, lease_expires_at,
      mode, model_id, prompt_version, policy_version, declared_snapshot, created_at
    )
    VALUES ($1, $2, $3, 'RUNNING', clock_timestamp() + $4 * INTERVAL '1 millisecond',
      $5, $6, $7, $8, $9, clock_timestamp())
  `, [id, applicationId, revision, leaseMs, mode, modelId, promptVersion, policyVersion, declared])
  return id
}

export async function findLatestRun(db, applicationId, revision) {
  const { rows: [row] } = await db.query(`
    SELECT id, revision, run_status, mode, policy_version, declared_snapshot, extracted_fields
    FROM analysis_runs WHERE application_id = $1 AND revision = $2
    ORDER BY created_at DESC, id DESC LIMIT 1
  `, [applicationId, revision])
  return row
}

export async function findRunningRun(db, applicationId) {
  const { rows: [row] } = await db.query(`
    SELECT id, revision FROM analysis_runs WHERE application_id = $1 AND run_status = 'RUNNING'
  `, [applicationId])
  return row
}

export async function finishRun(db, id, { runStatus, extractedFields = null }) {
  const { rowCount } = await db.query(`
    UPDATE analysis_runs
    SET run_status = $2, extracted_fields = $3, completed_at = clock_timestamp()
    WHERE id = $1 AND run_status = 'RUNNING' AND lease_expires_at > clock_timestamp()
  `, [id, runStatus, extractedFields])
  return rowCount === 1
}

export async function expireRun(db, id) {
  const { rowCount } = await db.query(`
    UPDATE analysis_runs SET run_status = 'EXPIRED', completed_at = clock_timestamp()
    WHERE id = $1 AND run_status = 'RUNNING' AND lease_expires_at <= clock_timestamp()
  `, [id])
  return rowCount === 1
}

export async function insertIssues(db, runId, issues) {
  for (const issue of issues) {
    const evidence = issue.evidence || issue.action
      ? { source: issue.evidence ?? null, action: issue.action ?? null }
      : null
    await db.query(`
      INSERT INTO exceptions (id, analysis_run_id, field, issue_code, blocking, evidence)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [randomUUID(), runId, issue.field, issue.code, issue.blocking, evidence])
  }
}

export async function listIssues(db, runId) {
  const { rows } = await db.query(`
    SELECT id, field, issue_code, blocking, evidence, resolution_status, resolution_reason, resolved_by, resolved_at
    FROM exceptions WHERE analysis_run_id = $1 ORDER BY created_at, id
  `, [runId])
  return rows
}

export async function resolveIssue(db, { runId, issueId, reviewerId, reason, verified }) {
  const { rowCount } = await db.query(`
    UPDATE exceptions SET resolution_status = 'RESOLVED', resolution_reason = $4,
      resolved_by = $3, resolved_at = clock_timestamp(),
      evidence = coalesce(evidence, '{}'::jsonb) || jsonb_build_object('verified', $5::jsonb)
    WHERE id = $1 AND analysis_run_id = $2 AND resolution_status = 'OPEN'
  `, [issueId, runId, reviewerId, reason, verified])
  return rowCount === 1
}
