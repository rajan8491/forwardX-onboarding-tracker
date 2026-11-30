import { rateLimit } from 'express-rate-limit'
import { ApiError } from '../shared/errors.js'
import { requireActor } from '../modules/applications/workflow-input.js'

export const role = required => (req, _res, next) => {
  requireActor(req.actor, [required])
  next()
}

export const media = expected => (req, _res, next) => {
  if (!req.is(expected)) throw new ApiError('UNSUPPORTED_MEDIA_TYPE')
  next()
}

export function accountLimit(limit) {
  return rateLimit({
    windowMs: 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: req => req.actor.id,
    handler: (_req, _res, next) => next(new ApiError('RATE_LIMITED')),
  })
}

export function pageOptions(query) {
  const options = { ...query }
  for (const key of ['limit', 'offset']) {
    if (options[key] === undefined) continue
    if (typeof options[key] !== 'string' || !/^\d+$/.test(options[key])) throw new ApiError('INVALID_INPUT')
    options[key] = Number(options[key])
  }
  return options
}
