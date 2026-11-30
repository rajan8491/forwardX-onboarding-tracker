import { useRef, useState } from 'react'
import ApplicationList from '../../shared/ApplicationList'
import { CaseHeading, CaseNotice, DeclaredDetails, DocumentDetails, Evidence, Timeline } from '../../shared/CaseSummary'
import { CaseState, Message, PageTitle } from '../../shared/ui'
import { useApplication } from '../../shared/useApplication'
import { declaredFields } from '../../shared/workflow'
import DraftForm from './DraftForm'

const MAX_FILE_SIZE = 2 * 1024 * 1024
const EDITABLE_STATUSES = ['DRAFT', 'CORRECTION_REQUIRED']
const REVIEW_ACTIONS = ['REQUEST_CORRECTION', 'RESOLVE_AMBIGUITY', 'APPROVE', 'REJECT']

function NewApplication({ api, onBack, onOpen }) {
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)

  async function save(fields) {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError(null)
    try {
      const application = await api.createApplication(fields)
      if (!application.id) throw new Error('The draft response did not include an application ID.')
      onOpen(application.id)
    } catch (failure) {
      setError(failure)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <div className="stack page-stack">
      <button className="button button-secondary align-start" onClick={onBack} disabled={busy}>Back to applications</button>
      <section className="panel stack narrow-panel">
        <PageTitle>New application</PageTitle>
        <p className="muted">Use synthetic details. You can finish an incomplete draft later.</p>
        {error && <Message error requestId={error.requestId}>{error.message}</Message>}
        {busy && <Message>Saving draft…</Message>}
        <DraftForm initial={declaredFields()} disabled={busy} onSave={save} />
      </section>
    </div>
  )
}

function DocumentUpload({ document, disabled, onUpload }) {
  const [error, setError] = useState('')
  const [file, setFile] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (!file || !/\.(txt|pdf)$/i.test(file.name)) {
      setError('Choose a TXT or PDF document.')
      return
    }
    if (file.size > MAX_FILE_SIZE) {
      setError('Choose a TXT or PDF document no larger than 2 MiB.')
      return
    }

    setError('')
    const form = event.currentTarget
    if (await onUpload(file)) {
      form.reset()
      setFile(null)
    }
  }

  return (
    <section className="panel stack" aria-labelledby="document-title">
      <h2 id="document-title">Supporting document</h2>
      <DocumentDetails document={document} />
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label htmlFor="document-file">Synthetic TXT or PDF document</label>
          <input id="document-file" name="file" type="file" accept=".txt,.pdf,text/plain,application/pdf" aria-describedby="document-help" required disabled={disabled}
            onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError('') }} />
          <p className="muted" id="document-help">Up to 2 MiB. PDFs can have up to five pages. Use a PDF with selectable text for automatic analysis.</p>
        </div>
        {error && <Message error>{error}</Message>}
        <button className="button button-secondary align-start" type="submit" disabled={disabled || !file}>{document ? 'Replace document' : 'Attach document'}</button>
      </form>
    </section>
  )
}

function CustomerCase({ api, id, onBack }) {
  const workflow = useApplication(api, id)
  const { application, error, busy, mutate } = workflow
  const editable = EDITABLE_STATUSES.includes(application?.status)
  const disabled = busy || Boolean(error) || !Number.isInteger(application?.version)
  const fields = declaredFields(application ?? {})
  const reviewed = application?.timeline?.some((event) =>
    (event.revision == null || event.revision === application.revision) && REVIEW_ACTIONS.includes(event.action))
  const retryable = application?.canRetryAnalysis ?? application?.issues?.some((issue) =>
    issue.action === 'RETRY_ANALYSIS' || issue.code === 'AI_UNAVAILABLE')
  const canRetry = application?.status === 'MANUAL_REVIEW' && !reviewed && retryable

  function analyze() {
    return mutate((version) => api.analyzeApplication(id, version), 'Analysis complete. Check your application status.')
  }

  return (
    <div className="stack page-stack">
      <CaseHeading application={application} onBack={onBack} busy={busy} />
      <CaseState workflow={workflow} />
      <CaseNotice workflow={workflow} />
      {application && (
        <div className="case-layout">
          <div className="stack">
            {editable ? (
              <>
                <section className="panel stack" aria-labelledby="edit-title">
                  <h2 id="edit-title">{application.status === 'CORRECTION_REQUIRED' ? 'Correct application details' : 'Application details'}</h2>
                  <DraftForm key={JSON.stringify(fields)} initial={fields} editing disabled={disabled} hasDocument={Boolean(application.document)}
                    onSave={(draft) => mutate((version) => api.editApplication(id, { ...draft, version }), 'Draft saved.')}
                    onAnalyze={application.status === 'DRAFT' ? analyze : undefined} />
                </section>
                <DocumentUpload document={application.document} disabled={disabled} onUpload={(file) =>
                  mutate((version) => api.uploadDocument(id, version, file), 'Document saved.')} />
              </>
            ) : (
              <>
                <DeclaredDetails application={application} />
                <section className="panel stack" aria-labelledby="customer-document-title">
                  <h2 id="customer-document-title">Supporting document</h2>
                  <DocumentDetails document={application.document} />
                  {canRetry && <button className="button button-primary align-start" disabled={disabled} onClick={() => void analyze()}>Retry analysis</button>}
                </section>
              </>
            )}
          </div>
          <div className="stack">
            {['READY_FOR_REVIEW', 'MANUAL_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'].includes(application.status) && (
              <section className="panel stack" aria-labelledby="employer-review-status">
                <h2 id="employer-review-status">Employer review</h2>
                <p>{{
                  READY_FOR_REVIEW: 'Your application is in the employer review queue.',
                  MANUAL_REVIEW: 'Your application is waiting for an employer to review the evidence.',
                  UNDER_REVIEW: 'An employer reviewer has marked your application as under review.',
                  APPROVED: 'The employer approved your application.',
                  REJECTED: 'The employer discarded your application and closed this case.',
                }[application.status]}</p>
              </section>
            )}
            <Evidence application={application} />
            <Timeline timeline={application.timeline} decisions={application.reviewDecisions} />
          </div>
        </div>
      )}
    </div>
  )
}

export default function CustomerWorkspace({ api }) {
  const [screen, setScreen] = useState({ name: 'list' })
  const back = () => setScreen({ name: 'list' })
  const open = (id) => setScreen({ name: 'application', id })

  if (screen.name === 'new') return <NewApplication api={api} onBack={back} onOpen={open} />
  if (screen.name === 'application') return <CustomerCase key={screen.id} api={api} id={screen.id} onBack={back} />

  return <ApplicationList list={api.listApplications} onOpen={open} onNew={() => setScreen({ name: 'new' })} />
}
