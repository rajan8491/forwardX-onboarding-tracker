import { WorkflowError } from '../modules/applications/workflow-input.js'

const errors = {
  INVALID_INPUT: [400, 'Invalid request.'],
  INVALID_SIGNUP: [400, 'Enter a valid email and a password with at least 10 characters and at most 72 UTF-8 bytes.'],
  DUPLICATE_EMAIL: [409, 'An account with that email already exists. Sign in to continue.'],
  INVALID_CREDENTIALS: [401, 'Invalid email or password.'],
  UNAUTHORIZED: [401, 'A valid bearer token is required.'],
  FORBIDDEN: [403, 'Forbidden.'],
  NOT_FOUND: [404, 'Resource not found.'],
  PAYLOAD_TOO_LARGE: [413, 'Request is too large.'],
  UNSUPPORTED_MEDIA_TYPE: [415, 'Unsupported media type.'],
  RATE_LIMITED: [429, 'Too many requests. Please try again later.'],
  INTERNAL_ERROR: [500, 'An unexpected error occurred.'],
  AUTH_UNAVAILABLE: [503, 'Authentication is temporarily unavailable.'],
  WORKFLOW_UNAVAILABLE: [503, 'The application workflow is temporarily unavailable.'],
  INVALID_EVIDENCE: [400, 'Check the evidence references for the current revision.'],
  UNAUTHENTICATED: [401, 'A valid bearer token is required.'],
  APPLICATION_NOT_FOUND: [404, 'Application not found.'],
  STALE_VERSION: [409, 'The case has changed. Reload it and try again.'],
  INVALID_TRANSITION: [409, 'This action is unavailable for the current case status.'],
  ANALYSIS_ACTIVE: [409, 'An analysis is already in progress.'],
  ANALYSIS_REQUIRED: [409, 'The current revision requires a completed analysis.'],
  BLOCKING_ISSUES: [409, 'Resolve the outstanding issues before proceeding.'],
  DOCUMENT_TOO_LARGE: [413, 'The document exceeds the file size, page, or extracted text limit.'],
  UNSUPPORTED_DOCUMENT: [415, 'Upload a valid UTF-8 TXT file or an unencrypted PDF.'],
}

export class ApiError extends Error {
  constructor(code) {
    const [status, message] = errors[code]
    super(message)
    this.status = status
    this.code = code
  }
}

export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error)
  const parserErrors = {
    'entity.parse.failed': 'INVALID_INPUT',
    'entity.too.large': 'PAYLOAD_TOO_LARGE',
    'encoding.unsupported': 'UNSUPPORTED_MEDIA_TYPE',
    'charset.unsupported': 'UNSUPPORTED_MEDIA_TYPE',
    'request.size.invalid': 'INVALID_INPUT',
  }
  let code = 'INTERNAL_ERROR'
  if (error instanceof ApiError) code = error.code
  else if (error instanceof WorkflowError && Object.hasOwn(errors, error.code)) code = error.code
  else if (Object.hasOwn(parserErrors, error.type)) code = parserErrors[error.type]
  else if (error instanceof URIError && error.status === 400) code = 'INVALID_INPUT'
  const [status, message] = errors[code]
  res.status(status).json({ error: { code, message, requestId: req.requestId } })
}
