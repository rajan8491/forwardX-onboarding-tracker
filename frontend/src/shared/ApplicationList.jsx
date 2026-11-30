import { useEffect, useState } from 'react'
import { declaredFields, formatTimestamp, STATUS_LABELS } from './workflow'
import { Message, PageTitle, StatusBadge } from './ui'

const PAGE_SIZE = 10
const REVIEW_STATUSES = ['READY_FOR_REVIEW', 'UNDER_REVIEW', 'MANUAL_REVIEW', 'CORRECTION_REQUIRED', 'APPROVED', 'REJECTED']

export default function ApplicationList({ list, reviewer = false, onOpen, onNew }) {
  const [status, setStatus] = useState('')
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  const queryKey = JSON.stringify([status, offset, attempt])

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      try {
        const data = await list({ status, offset, limit: PAGE_SIZE, signal: controller.signal })
        if (!Array.isArray(data.items)) throw new Error('The onboarding service returned an invalid list.')
        if (!controller.signal.aborted) setResult({ queryKey, data })
      } catch (error) {
        if (!controller.signal.aborted) setResult({ queryKey, error })
      }
    }

    void load()
    return () => controller.abort()
  }, [list, status, offset, queryKey])

  const current = result?.queryKey === queryKey ? result : null
  const items = current?.data?.items
  const pageLimit = current?.data?.limit || PAGE_SIZE

  return (
    <div className="stack page-stack">
      <div className="page-heading">
        <PageTitle>{reviewer ? 'Employer review queue' : 'Your applications'}</PageTitle>
        {onNew && <button className="button button-primary" onClick={onNew}>New application</button>}
      </div>
      <section className="panel stack" aria-label={reviewer ? 'Review applications' : 'Saved applications'} aria-busy={!current}>
        {reviewer && (
          <div className="filter field">
            <label htmlFor="review-status">Filter by status</label>
            <select id="review-status" value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0) }}>
              <option value="">Active review cases</option>
              {REVIEW_STATUSES.map((value) => <option key={value} value={value}>{STATUS_LABELS[value]}</option>)}
            </select>
          </div>
        )}
        {!current && <Message>Loading applications…</Message>}
        {current?.error && (
          <div className="stack">
            <Message error requestId={current.error.requestId}>{current.error.message}</Message>
            <button className="button button-secondary align-start" onClick={() => setAttempt(attempt + 1)}>Retry</button>
          </div>
        )}
        {items?.length === 0 && <p className="empty-state">{reviewer ? 'No cases match this filter.' : 'No applications on this page.'}</p>}
        {items?.length > 0 && (
          <ul className="application-list">
            {items.map((application) => {
              const updated = formatTimestamp(application.updatedAt)
              return (
                <li key={application.id}>
                  <button className="application-row" onClick={() => onOpen(application.id)}>
                    <span className="stack row-name">
                      <strong>{declaredFields(application).fullName || 'Application ' + application.id}</strong>
                      <span className="muted">{updated ? 'Updated ' + updated : 'Revision ' + application.revision}</span>
                    </span>
                    <StatusBadge status={application.status} />
                    <span className="row-open">{reviewer ? 'Review case' : 'Open application'}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {items && (offset > 0 || items.length >= pageLimit) && (
          <nav className="pagination" aria-label="Application pages">
            <button className="button button-secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageLimit))}>Previous</button>
            <span aria-live="polite">Page {Math.floor(offset / pageLimit) + 1}</span>
            <button className="button button-secondary" disabled={items.length < pageLimit} onClick={() => setOffset(offset + pageLimit)}>Next</button>
          </nav>
        )}
      </section>
    </div>
  )
}
