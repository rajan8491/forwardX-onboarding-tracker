import { declaredFields, FIELD_LABELS, formatTimestamp, issueAction, issueMessage, label, openIssue, STATUS_LABELS } from './workflow'
import { Message, PageTitle, StatusBadge } from './ui'

export function CaseHeading({ application, onBack, reviewer, busy }) {
  return (
    <div className="stack case-heading">
      <button className="button button-secondary align-start" onClick={onBack} disabled={busy}>{reviewer ? 'Back to review queue' : 'Back to applications'}</button>
      {application && (
        <div className="page-heading">
          <div className="stack compact">
            <PageTitle>{declaredFields(application).fullName || 'Untitled application'}</PageTitle>
            <p className="muted">Revision {application.revision}</p>
          </div>
          <div className="case-tags">
            <StatusBadge status={application.status} />
            {['mock', 'live'].includes(application.analysisMode) && (
              <span className="mode-badge">{application.analysisMode === 'mock' ? 'Mock analysis' : 'Live analysis'}</span>
            )}
          </div>
        </div>
      )}
      {!application && <PageTitle>Application details</PageTitle>}
    </div>
  )
}

export function CaseNotice({ workflow }) {
  const { notice, application, busy } = workflow
  return (
    <>
      {notice && <Message error={notice.error} requestId={notice.requestId}>{notice.text}</Message>}
      {application?.status === 'ANALYZING' && <Message>Analysis is running. This page updates automatically.</Message>}
      <span className="sr-only" role="status">{busy ? 'Sending your changes' : ''}</span>
    </>
  )
}

export function DeclaredDetails({ application, reviewer }) {
  const fields = declaredFields(application)
  return (
    <section className="panel stack" aria-labelledby="declared-title">
      <h2 id="declared-title">{reviewer ? 'Submitted and extracted details' : 'Submitted details'}</h2>
      <dl className="field-details">
        {Object.entries(FIELD_LABELS).map(([field, fieldLabel]) => {
          const extracted = reviewer && application.extractedFields?.[field]
          const fieldIssue = reviewer && application.issues?.find((issue) => issue.field === field && issue.extracted != null)
          return (
            <div className="field-comparison" key={field}>
              <dt>{fieldLabel}</dt>
              <dd>
                {reviewer && <span className="muted">Submitted</span>}
                <span>{fields[field] || 'Missing'}</span>
              </dd>
              {reviewer && (
                <dd>
                  <span className="muted">Extracted</span>
                  <span>{extracted?.value ?? fieldIssue?.extracted ?? (label(extracted?.status) || 'Unavailable')}</span>
                  <EvidenceQuote evidence={extracted} />
                </dd>
              )}
            </div>
          )
        })}
      </dl>
      {reviewer && application.policyVersion && <p className="muted">Policy version {application.policyVersion}</p>}
    </section>
  )
}

function EvidenceQuote({ evidence }) {
  if (!evidence?.quote) return null
  return (
    <figure className="evidence-quote">
      {evidence.page && <figcaption>Document page {evidence.page}</figcaption>}
      <blockquote>{evidence.quote}</blockquote>
    </figure>
  )
}

export function DocumentDetails({ document }) {
  if (!document) return <p className="muted">No document attached.</p>
  return (
    <div className="document-details">
      <span>{document.fileName || document.filename || (document.mediaType === 'application/pdf' ? 'Attached PDF document' : 'Attached TXT document')}</span>
      {document.parseStatus && <strong>{label(document.parseStatus)}</strong>}
      {document.pages?.length > 0 && <details>
        <summary>Read document evidence</summary>
        {document.pages.map(({ page, text }) => <section key={page}>
          <h3>Page {page}</h3>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</p>
        </section>)}
      </details>}
    </div>
  )
}

export function Evidence({ application }) {
  const issues = application.issues ?? []
  return (
    <section className="panel stack" aria-labelledby="evidence-title">
      <h2 id="evidence-title">Evidence and issues</h2>
      {issues.length === 0 && <p className="muted">{application.analysisMode ? 'No issues recorded for this revision.' : 'Evidence issues will appear after analysis.'}</p>}
      {issues.length > 0 && (
        <ul className="issue-list">
          {issues.map((issue, index) => {
            const unresolved = openIssue(issue)
            return (
              <li className="issue-card stack compact" key={issue.id ?? issue.code + '-' + index}>
                <div className="issue-heading">
                  <h3>{FIELD_LABELS[issue.field] || label(issue.code) || 'Application issue'}</h3>
                  <span className="issue-state">{unresolved ? (issue.blocking ? 'Blocking issue' : 'Open issue') : 'Resolved'}</span>
                </div>
                <p>{issueMessage(issue)}</p>
                {(issue.declared != null || issue.extracted != null) && (
                  <dl className="issue-values">
                    <div><dt>Submitted</dt><dd>{issue.declared ?? 'Missing'}</dd></div>
                    <div><dt>Extracted</dt><dd>{issue.extracted ?? 'Missing'}</dd></div>
                  </dl>
                )}
                <EvidenceQuote evidence={issue.evidence} />
                {issue.verifiedEvidence?.sourceRef && <p>Verified source: {issue.verifiedEvidence.sourceRef}</p>}
                {unresolved && issue.action && <p className="issue-action">{issueAction(issue)}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export function Timeline({ timeline = [], decisions = [] }) {
  return (
    <section className="panel stack" aria-labelledby="timeline-title">
      <h2 id="timeline-title">Status timeline</h2>
      {decisions.length > 0 && <div>
        <h3>Reviewer decisions</h3>
        <ol>{decisions.map(decision => <li key={decision.id}>
          <strong>{label(decision.action)}</strong> · {formatTimestamp(decision.createdAt)}
          <p>{decision.reason}</p>
        </li>)}</ol>
      </div>}
      {timeline.length === 0 && <p className="muted">No activity recorded yet.</p>}
      {timeline.length > 0 && (
        <ol className="timeline">
          {timeline.map((event, index) => {
            const timestamp = formatTimestamp(event.createdAt ?? event.timestamp)
            const status = event.newStatus ?? event.status
            return (
              <li className="stack compact" key={event.id ?? index}>
                <div className="timeline-event">
                  <strong>{STATUS_LABELS[status] || label(status) || label(event.action) || 'Application updated'}</strong>
                  {timestamp && <time dateTime={event.createdAt ?? event.timestamp}>{timestamp}</time>}
                </div>
                {event.revision != null && <p className="muted">Revision {event.revision}</p>}
                {event.reason && <p>{event.reason}</p>}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
