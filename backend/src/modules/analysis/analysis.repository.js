import { withTransaction } from '../../shared/transaction.js'

export function createAnalysisRepository(pool) {
  async function claim({ applicationId,customerId,version,mode }) {
    return withTransaction(pool,async (client) => {
      const found = await client.query('SELECT * FROM applications WHERE id=$1 AND customer_id=$2 FOR UPDATE',[applicationId,customerId])
      const application = found.rows[0]
      if (!application) return { error:'NOT_FOUND' }
      const retryableFailure=application.status==='MANUAL_REVIEW'&&Array.isArray(application.issues)
        &&application.issues.length>0&&application.issues.every((issue)=>['AI_UNAVAILABLE','AI_TIMEOUT','AI_MALFORMED_OUTPUT'].includes(issue.code))
      if (application.version !== version || (!['DRAFT','CORRECTION_REQUIRED'].includes(application.status)&&!retryableFailure)) return { error:'CONFLICT' }
      const documentResult = await client.query('SELECT page_text FROM documents WHERE application_id=$1 AND revision=$2',[application.id,application.revision])
      const document = documentResult.rows[0]
      if (!document) return { error:'NO_DOCUMENT' }
      const runResult = await client.query(
        `INSERT INTO analysis_runs(application_id,revision,run_status,mode)
         VALUES ($1,$2,'RUNNING',$3) RETURNING id`,[application.id,application.revision,mode],
      )
      const runId = runResult.rows[0].id
      const updated = await client.query(
        `UPDATE applications SET status='ANALYZING',version=version+1,updated_at=NOW()
          WHERE id=$1 AND version=$2 RETURNING id,customer_id,revision,version,full_name,
          to_char(date_of_birth,'YYYY-MM-DD') AS date_of_birth,address`,[application.id,version],
      )
      await client.query(
        `INSERT INTO audit_events(application_id,actor_id,action,revision,old_status,new_status)
         VALUES ($1,$2,'ANALYSIS_STARTED',$3,$4,'ANALYZING')`,[application.id,customerId,application.revision,application.status],
      )
      return { runId,application:updated.rows[0],pages:document.page_text }
    })
  }

  async function complete({ runId,applicationId,revision,claimedVersion,status,extraction,issues,metadata,failureCode }) {
    return withTransaction(pool,async (client) => {
      const locked = await client.query('SELECT id,status,version,revision FROM applications WHERE id=$1 FOR UPDATE',[applicationId])
      const current = locked.rows[0]
      if (!current || current.status !== 'ANALYZING' || current.version !== claimedVersion || current.revision !== revision) return null
      await client.query(
        `UPDATE analysis_runs SET run_status=$1,mode=$2,model_id=$3,prompt_version=$4,extracted_fields=$5::jsonb,
          failure_code=$6,completed_at=NOW() WHERE id=$7 AND run_status='RUNNING'`,
        [failureCode ? 'FAILED':'COMPLETED',metadata?.analysisMode || 'mock',metadata?.modelId || 'deterministic-mock',metadata?.promptVersion || null,
          extraction ? JSON.stringify(extraction):null,failureCode,runId],
      )
      const updated = await client.query(
        `UPDATE applications SET status=$1,version=version+1,extracted_fields=$2::jsonb,issues=$3::jsonb,
          analysis_mode=$4,updated_at=NOW() WHERE id=$5 AND status='ANALYZING' AND version=$6
          RETURNING id,status,revision,version,full_name,to_char(date_of_birth,'YYYY-MM-DD') AS date_of_birth,
          address,extracted_fields,issues,requested_correction,analysis_mode`,
        [status,extraction ? JSON.stringify(extraction):null,JSON.stringify(issues),metadata?.analysisMode || 'mock',applicationId,claimedVersion],
      )
      if (!updated.rows[0]) return null
      await client.query(
        `INSERT INTO audit_events(application_id,actor_id,action,revision,old_status,new_status,reason_code)
         VALUES ($1,NULL,'ANALYSIS_COMPLETED',$2,'ANALYZING',$3,$4)`,
        [applicationId,revision,status,failureCode],
      )
      return updated.rows[0]
    })
  }

  return { claim,complete }
}
