import { randomUUID } from 'node:crypto'

export async function listReviewQueue(db, { statuses, limit, offset }) {
  const { rows } = await db.query(`
    SELECT id, customer_id, status, revision, version, full_name,
      to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth, address, created_at, updated_at
    FROM applications WHERE status = ANY($1::text[])
    ORDER BY updated_at DESC, id LIMIT $2 OFFSET $3
  `, [statuses, limit, offset])
  return rows
}

export async function insertDecision(db, { applicationId, revision, reviewerId, action, reason }) {
  await db.query(`
    INSERT INTO review_decisions (id, application_id, revision, reviewer_id, action, reason, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp())
  `, [randomUUID(), applicationId, revision, reviewerId, action, reason])
}

export async function hasReviewDecision(db, applicationId, revision) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM review_decisions WHERE application_id = $1 AND revision = $2 LIMIT 1',
    [applicationId, revision],
  )
  return rowCount > 0
}

export async function listDecisions(db, applicationId, reviewer) {
  const { rows } = await db.query(`
    SELECT id, revision, reviewer_id, action, reason, created_at
    FROM review_decisions WHERE application_id = $1 ORDER BY created_at, id
  `, [applicationId])
  return rows.map((row) => ({
    id: row.id,
    revision: row.revision,
    action: row.action,
    reason: row.reason,
    createdAt: row.created_at,
    ...(reviewer ? { reviewerId: row.reviewer_id } : {}),
  }))
}
