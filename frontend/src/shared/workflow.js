export const FIELD_LABELS = {
  fullName: 'Full name',
  dateOfBirth: 'Date of birth',
  address: 'Address',
}

export const STATUS_LABELS = {
  DRAFT: 'Draft',
  ANALYZING: 'Analyzing',
  CORRECTION_REQUIRED: 'Correction required',
  MANUAL_REVIEW: 'Manual review',
  READY_FOR_REVIEW: 'Ready for review',
  UNDER_REVIEW: 'Under review',
  APPROVED: 'Approved',
  REJECTED: 'Discarded',
}

export const DECISION_LABELS = {
  REQUEST_CORRECTION: 'Request correction',
  RESOLVE_AMBIGUITY: 'Resolve ambiguity',
  APPROVE: 'Approve',
  MARK_UNDER_REVIEW: 'Mark under review',
  REJECT: 'Discard',
}

const ISSUE_MESSAGES = {
  MISSING_FIELD: 'Fill in the missing detail or provide a document that includes it.',
  DOB_CONFLICT: 'Check the date of birth against the document and correct the entry or replace the document.',
  NAME_AMBIGUOUS: 'The name on the document needs clarification.',
  NAME_CONFLICT: 'Check the full name against the document and correct the entry or replace the document.',
  ANALYSIS_EXPIRED: 'The analysis expired. Retry the checks when the retry option is available.',
  ADDRESS_CONFLICT: 'Check the address against the document and correct the entry or replace the document.',
  EXTRACTION_UNCERTAIN: 'The document evidence needs a closer review.',
  UNREADABLE_DOCUMENT: 'The document could not be read. A reviewer can request a readable copy.',
  AI_UNAVAILABLE: 'Automated checks could not finish. A reviewer can review the case, or you can retry if available.',
}

const ISSUE_ACTIONS = {
  CONFIRM_AND_CORRECT: 'Review the source and correct the application details or document.',
  RETRY_ANALYSIS: 'Run the checks again when retry is available.',
}

export function label(value) {
  if (!value) return ''
  const readable = value.replaceAll('_', ' ').toLowerCase()
  return readable[0].toUpperCase() + readable.slice(1)
}

export function issueMessage(issue) {
  return ISSUE_MESSAGES[issue.code] || 'Review this issue and its source evidence.'
}

export function issueAction(issue) {
  return ISSUE_ACTIONS[issue.action] || label(issue.action)
}

export function declaredFields(application = {}) {
  const fields = application.declared ?? application
  return {
    fullName: fields.fullName ?? '',
    dateOfBirth: fields.dateOfBirth ?? '',
    address: fields.address ?? '',
  }
}

export function openIssue(issue) {
  return issue.resolutionStatus?.toUpperCase() !== 'RESOLVED'
}

export function formatTimestamp(value) {
  if (!value) return ''
  const time = new Date(value)
  return Number.isNaN(time.getTime())
    ? ''
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(time)
}
