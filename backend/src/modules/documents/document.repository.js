import { randomUUID } from 'node:crypto'

export async function findDocument(db, applicationId, revision) {
  const { rows: [row] } = await db.query(`
    SELECT id, revision, media_type, sha256, page_text, parse_status, created_at
    FROM documents WHERE application_id = $1 AND revision = $2
  `, [applicationId, revision])
  return row
}

export function documentMetadata(row, reviewer) {
  if (!row) return null
  return {
    id: row.id,
    revision: row.revision,
    mediaType: row.media_type,
    parseStatus: row.parse_status,
    pageCount: row.page_text.length,
    createdAt: row.created_at,
    ...(reviewer ? { pages: row.page_text } : {}),
  }
}

export async function insertDocument(db, applicationId, revision, document) {
  await db.query(`
    INSERT INTO documents (id, application_id, revision, media_type, sha256, page_text, parse_status)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `, [randomUUID(), applicationId, revision, document.mediaType, document.sha256,
    JSON.stringify(document.pages), document.parseStatus])
}

export async function copyDocument(db, applicationId, previousRevision, revision) {
  await db.query(`
    INSERT INTO documents (id, application_id, revision, media_type, sha256, page_text, parse_status, created_at)
    SELECT $1, application_id, $2, media_type, sha256, page_text, parse_status, created_at
    FROM documents WHERE application_id = $3 AND revision = $4
  `, [randomUUID(), revision, applicationId, previousRevision])
}

export async function documentExists(db, applicationId, revision) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM documents WHERE application_id = $1 AND revision = $2',
    [applicationId, revision],
  )
  return rowCount === 1
}
