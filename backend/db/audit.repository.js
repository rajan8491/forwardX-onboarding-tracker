import { randomUUID } from 'node:crypto'

export async function appendAuditEvent(db, {
  applicationId, actorId = null, action, revision, oldStatus = null, newStatus, reasonCode = null,
}) {
  await db.query(`
    INSERT INTO audit_events (id, application_id, actor_id, action, revision, old_status, new_status, reason_code, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, clock_timestamp())
  `, [randomUUID(), applicationId, actorId, action, revision, oldStatus, newStatus, reasonCode])
}

export async function readAuditEvents(db, applicationId, reviewer) {
  const { rows } = await db.query(`
    SELECT id, actor_id, action, revision, old_status, new_status, reason_code, created_at
    FROM audit_events WHERE application_id = $1 ORDER BY created_at, id
  `, [applicationId])
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    revision: row.revision,
    oldStatus: row.old_status,
    newStatus: row.new_status,
    reasonCode: row.reason_code,
    createdAt: row.created_at,
    ...(reviewer ? { actorId: row.actor_id } : {}),
  }))
}
