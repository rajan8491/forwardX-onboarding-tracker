import { withTransaction } from '../../shared/transaction.js'

const CASE_SELECT = `SELECT a.id,a.customer_id,a.status,a.revision,a.version,a.full_name,
  to_char(a.date_of_birth,'YYYY-MM-DD') AS date_of_birth,a.address,a.declared_snapshot,
  a.extracted_fields,a.issues,a.requested_correction,a.analysis_mode,d.original_name,
  d.page_text,d.sha256 FROM applications a LEFT JOIN documents d
  ON d.application_id=a.id AND d.revision=a.revision`

export function createApplicationRepository(pool) {
  async function listOwned(customerId) {
    const result = await pool.query(`${CASE_SELECT} WHERE a.customer_id=$1 ORDER BY a.created_at DESC`,[customerId])
    return result.rows
  }
  async function getOwned(applicationId,customerId) {
    const result = await pool.query(`${CASE_SELECT} WHERE a.id=$1 AND a.customer_id=$2`,[applicationId,customerId])
    return result.rows[0] || null
  }
  async function saveCorrection({ applicationId,customerId,version,fields,document }) {
    return withTransaction(pool,async (client) => {
      const found = await client.query('SELECT * FROM applications WHERE id=$1 AND customer_id=$2 FOR UPDATE',[applicationId,customerId])
      const current = found.rows[0]
      if (!current) return { error:'NOT_FOUND' }
      if (current.version !== version || !['CORRECTION_REQUIRED','MANUAL_REVIEW'].includes(current.status)) return { error:'CONFLICT' }
      const revision = current.revision + 1
      const declared = { fullName:fields.fullName,dateOfBirth:fields.dateOfBirth,address:fields.address }
      await client.query(
        `UPDATE applications SET full_name=$1,date_of_birth=$2,address=$3,declared_snapshot=$4::jsonb,
          status='DRAFT',revision=$5,version=version+1,extracted_fields=NULL,issues='[]'::jsonb,
          requested_correction=NULL,analysis_mode=NULL,updated_at=NOW() WHERE id=$6 AND version=$7`,
        [declared.fullName,declared.dateOfBirth,declared.address,JSON.stringify(declared),revision,current.id,version],
      )
      if (document) {
        await client.query(
          `INSERT INTO documents(application_id,revision,media_type,original_name,sha256,page_text)
           VALUES ($1,$2,'text/plain',$3,$4,$5::jsonb)`,[current.id,revision,document.originalName,document.sha256,JSON.stringify(document.pages)],
        )
      } else {
        await client.query(
          `INSERT INTO documents(application_id,revision,media_type,original_name,sha256,page_text)
           SELECT application_id,$2,media_type,original_name,sha256,page_text FROM documents
            WHERE application_id=$1 AND revision=$3`,[current.id,revision,current.revision],
        )
      }
      await client.query(
        `INSERT INTO audit_events(application_id,actor_id,action,revision,old_status,new_status,reason_code)
         VALUES ($1,$2,'CUSTOMER_CORRECTED',$3,$4,'DRAFT','RESUBMISSION')`,[current.id,customerId,revision,current.status],
      )
      const saved = await client.query(`${CASE_SELECT} WHERE a.id=$1`,[current.id])
      return saved.rows[0]
    })
  }
  return { listOwned,getOwned,saveCorrection }
}
