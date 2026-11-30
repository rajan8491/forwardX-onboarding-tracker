import { withTransaction } from '../../shared/transaction.js'

export function createReviewRepository(pool) {
  async function list({status,limit=50,offset=0}={}) {
    const result = await pool.query(
      `SELECT a.id,a.status,a.revision,a.version,a.full_name,to_char(a.date_of_birth,'YYYY-MM-DD') AS date_of_birth,
        a.address,a.issues,a.requested_correction,u.username,u.email
       FROM applications a JOIN users u ON u.id=a.customer_id
       WHERE ($1::text IS NULL OR a.status=$1) ORDER BY a.updated_at DESC LIMIT $2 OFFSET $3`,
      [status || null,Math.min(Number(limit)||50,100),Math.max(Number(offset)||0,0)],
    )
    return result.rows
  }

  async function get(applicationId) {
    const result = await pool.query(
      `SELECT a.id,a.customer_id,a.status,a.revision,a.version,a.full_name,to_char(a.date_of_birth,'YYYY-MM-DD') AS date_of_birth,
        a.address,a.declared_snapshot,a.extracted_fields,a.issues,a.requested_correction,a.analysis_mode,
        d.page_text,d.original_name,u.username,u.email
       FROM applications a JOIN users u ON u.id=a.customer_id
       LEFT JOIN documents d ON d.application_id=a.id AND d.revision=a.revision WHERE a.id=$1`,[applicationId],
    )
    return result.rows[0] || null
  }

  async function decide({applicationId,reviewerId,version,action,reason,field}) {
    return withTransaction(pool,async (client) => {
      const found = await client.query('SELECT * FROM applications WHERE id=$1 FOR UPDATE',[applicationId])
      const app = found.rows[0]
      if (!app) return {error:'NOT_FOUND'}
      if (app.version !== version || ['APPROVED','REJECTED'].includes(app.status)) return {error:'CONFLICT'}
      let status
      if (action === 'REQUEST_CORRECTION') {
        if (!['fullName','dateOfBirth','address'].includes(field)) return {error:'INVALID_FIELD'}
        status = 'CORRECTION_REQUIRED'
      } else if (action === 'APPROVE') {
        if (app.status !== 'READY_FOR_REVIEW' || app.revision < 1 || !app.extracted_fields
          || app.issues.some((issue) => issue.blocking)) return {error:'NOT_ELIGIBLE'}
        status = 'APPROVED'
      } else if (action === 'REJECT') {
        if (!['READY_FOR_REVIEW','MANUAL_REVIEW'].includes(app.status)) return {error:'NOT_ELIGIBLE'}
        status = 'REJECTED'
      } else return {error:'INVALID_ACTION'}

      const correction = action === 'REQUEST_CORRECTION' ? JSON.stringify({field,request:reason}) : null
      const updated = await client.query(
        `UPDATE applications SET status=$1,version=version+1,requested_correction=$2::jsonb,updated_at=NOW()
          WHERE id=$3 AND version=$4 RETURNING id,status,revision,version,requested_correction`,
        [status,correction,applicationId,version],
      )
      await client.query(
        `INSERT INTO review_decisions(application_id,revision,reviewer_id,action,reason) VALUES ($1,$2,$3,$4,$5)`,
        [applicationId,app.revision,reviewerId,action,reason],
      )
      await client.query(
        `INSERT INTO audit_events(application_id,actor_id,action,revision,old_status,new_status,reason_code,details)
         VALUES ($1,$2,$3,$4,$5,$6,$3,$7::jsonb)`,
        [applicationId,reviewerId,action,app.revision,app.status,status,JSON.stringify({field:field || null,reason})],
      )
      return updated.rows[0]
    })
  }

  return {list,get,decide}
}
