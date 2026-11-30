import { useState } from 'react'
import ApplicationList from '../../shared/ApplicationList'
import { CaseHeading, CaseNotice, DeclaredDetails, DocumentDetails, Evidence, Timeline } from '../../shared/CaseSummary'
import { CaseState, Message } from '../../shared/ui'
import { useApplication } from '../../shared/useApplication'
import { DECISION_LABELS, FIELD_LABELS, label, openIssue } from '../../shared/workflow'

function decisionOptions(application, candidates) {
  const open = (application.issues ?? []).filter(openIssue)
  const actions = []

  if (['MANUAL_REVIEW', 'READY_FOR_REVIEW'].includes(application.status)) actions.push('REQUEST_CORRECTION')
  if (application.status === 'MANUAL_REVIEW' && candidates.length > 0) actions.push('RESOLVE_AMBIGUITY')
  if (application.status === 'READY_FOR_REVIEW' && !open.some((issue) => issue.blocking)) actions.push('APPROVE')
  if (['MANUAL_REVIEW', 'READY_FOR_REVIEW'].includes(application.status)) actions.push('REJECT')

  const availableActions = application.availableActions
  return Array.isArray(availableActions) ? actions.filter((action) => availableActions.includes(action)) : actions
}

function ReviewDecision({ application, onDecision, disabled }) {
  const [action, setAction] = useState('')
  const [error, setError] = useState('')
  const candidates = (application.issues ?? []).filter((issue) => issue.id && openIssue(issue) &&
    (issue.code === 'NAME_AMBIGUOUS' || issue.action === 'RESOLVE_AMBIGUITY') &&
    !['DOB_CONFLICT', 'ADDRESS_CONFLICT', 'MISSING_FIELD'].includes(issue.code))
  const actions = decisionOptions(application, candidates)

  function submit(event) {
    event.preventDefault()
    if (!actions.includes(action)) return

    const form = new FormData(event.currentTarget)
    const reason = form.get('reason').trim()
    if (!reason) {
      setError('Enter a reason for the decision.')
      return
    }

    const decision = { action, reason }
    if (action === 'RESOLVE_AMBIGUITY') {
      const verifiedEvidence = candidates.map((issue) => ({
        issueId: issue.id,
        sourceRef: form.get('source-' + issue.id).trim(),
      }))
      if (verifiedEvidence.some(({ sourceRef }) => !sourceRef)) {
        setError('Enter the independently checked source reference for each issue.')
        return
      }
      decision.verifiedEvidence = verifiedEvidence
    }

    setError('')
    void onDecision(decision)
  }

  return (
    <section className="panel stack" aria-labelledby="review-decision-title">
      <h2 id="review-decision-title">Record a simulated decision</h2>
      {actions.length === 0 ? <p className="muted">There are no review actions available for this revision.</p> : (
        <form className="stack" onSubmit={submit}>
          {error && <Message error>{error}</Message>}
          <fieldset className="stack form-fields" disabled={disabled}>
            <div className="field">
              <label htmlFor="decision-action">Decision</label>
              <select id="decision-action" required value={action} onChange={(event) => { setAction(event.target.value); setError('') }}>
                <option value="">Choose a decision</option>
                {actions.map((value) => <option value={value} key={value}>{DECISION_LABELS[value]}</option>)}
              </select>
            </div>
            {action === 'RESOLVE_AMBIGUITY' && (
              <fieldset className="stack evidence-inputs">
                <legend>Independently verified evidence</legend>
                {candidates.map((issue) => {
                  const inputName = 'source-' + issue.id
                  return (
                    <div className="field" key={issue.id}>
                      <label htmlFor={inputName}>{FIELD_LABELS[issue.field] || label(issue.code)} source reference</label>
                      <input id={inputName} name={inputName} type="text" required />
                    </div>
                  )
                })}
              </fieldset>
            )}
            <div className="field">
              <label htmlFor="decision-reason">Reason</label>
              <textarea id="decision-reason" name="reason" rows={3} required />
            </div>
            <button className="button button-primary align-start" type="submit" disabled={!actions.includes(action)}>Record decision</button>
          </fieldset>
        </form>
      )}
    </section>
  )
}

function ReviewerCase({ api, id, onBack }) {
  const workflow = useApplication(api, id)
  const { application, error, busy, mutate } = workflow

  return (
    <div className="stack page-stack">
      <CaseHeading application={application} onBack={onBack} busy={busy} reviewer />
      <CaseState workflow={workflow} />
      <CaseNotice workflow={workflow} />
      {application && (
        <div className="case-layout">
          <div className="stack">
            <DeclaredDetails application={application} reviewer />
            <section className="panel stack" aria-labelledby="review-document-title">
              <h2 id="review-document-title">Supporting document</h2>
              <DocumentDetails document={application.document} />
            </section>
            <Evidence application={application} />
          </div>
          <div className="stack">
            <ReviewDecision key={application.version} application={application}
              disabled={busy || Boolean(error) || !Number.isInteger(application.version)}
              onDecision={(decision) => mutate((version) =>
                api.decideApplication(id, { ...decision, version }), 'Review decision recorded.')} />
            <Timeline timeline={application.timeline} decisions={application.reviewDecisions} />
          </div>
        </div>
      )}
    </div>
  )
}

export default function ReviewerWorkspace({ api }) {
  const [id, setId] = useState(null)

  if (id) return <ReviewerCase key={id} api={api} id={id} onBack={() => setId(null)} />
  return <ApplicationList reviewer list={api.listReviewApplications} onOpen={setId} />
}
