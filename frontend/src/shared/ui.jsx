import { useEffect, useRef } from 'react'
import { label, STATUS_LABELS } from './workflow'

export function PageTitle({ children }) {
  const heading = useRef(null)
  useEffect(() => heading.current?.focus(), [])
  return <h1 ref={heading} tabIndex={-1}>{children}</h1>
}

export function StatusBadge({ status }) {
  return <span className="status-badge" data-status={status}>{STATUS_LABELS[status] || label(status)}</span>
}

export function Message({ children, error = false, requestId }) {
  return (
    <div className={error ? 'message message-error' : 'message'} role={error ? 'alert' : 'status'}>
      {children}
      {requestId && <span className="request-id">Request ID {requestId}</span>}
    </div>
  )
}

export function CaseState({ workflow }) {
  if (workflow.error) {
    return (
      <div className="stack">
        <Message error requestId={workflow.error.requestId}>{workflow.error.message}</Message>
        <button className="button button-secondary align-start" onClick={() => void workflow.reload()}>Refresh application</button>
      </div>
    )
  }
  if (!workflow.application) return <Message>Loading application…</Message>
  return null
}
