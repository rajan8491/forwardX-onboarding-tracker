const errors = {
  INVALID_INPUT: [400, 'Invalid request.'],
  INVALID_CREDENTIALS: [401, 'Invalid email or password.'],
  UNAUTHORIZED: [401, 'A valid bearer token is required.'],
  FORBIDDEN: [403, 'Forbidden.'],
  NOT_FOUND: [404, 'Resource not found.'],
  PAYLOAD_TOO_LARGE: [413, 'Request is too large.'],
  UNSUPPORTED_MEDIA_TYPE: [415, 'Unsupported media type.'],
  RATE_LIMITED: [429, 'Too many requests. Please try again later.'],
  INTERNAL_ERROR: [500, 'An unexpected error occurred.'],
  AUTH_UNAVAILABLE: [503, 'Sign-in is temporarily unavailable.'],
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
  else if (Object.hasOwn(parserErrors, error.type)) code = parserErrors[error.type]
  else if (error instanceof URIError && error.status === 400) code = 'INVALID_INPUT'
  const [status, message] = errors[code]
  res.status(status).json({ error: { code, message, requestId: req.requestId } })
}
