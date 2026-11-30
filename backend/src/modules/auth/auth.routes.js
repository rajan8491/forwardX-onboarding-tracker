import { Router } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { ApiError } from '../../shared/errors.js'

const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).refine(value => Buffer.byteLength(value, 'utf8') <= 72),
})

export function authRouter(auth) {
  const router = Router()
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  const loginLimit = rateLimit({
    windowMs: 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: req => JSON.stringify([ipKeyGenerator(req.ip), req.credentials.email]),
    handler: (_req, _res, next) => next(new ApiError('RATE_LIMITED')),
  })
  router.post('/login', (req, _res, next) => {
    if (!req.is('application/json')) throw new ApiError('UNSUPPORTED_MEDIA_TYPE')
    const result = credentials.safeParse(req.body)
    if (!result.success) throw new ApiError('INVALID_INPUT')
    req.credentials = result.data
    next()
  }, loginLimit, async (req, res) => {
    res.json(await auth.login(req.credentials))
  })
  const signupLimit = rateLimit({
    windowMs: 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, _res, next) => next(new ApiError('RATE_LIMITED')),
  })
  const signup = register => async (req, res) => {
    if (!req.is('application/json')) throw new ApiError('UNSUPPORTED_MEDIA_TYPE')
    const result = credentials.safeParse(req.body)
    if (!result.success || Array.from(result.data.password).length < 10) {
      throw new ApiError('INVALID_SIGNUP')
    }
    res.status(201).json(await register(result.data))
  }
  router.post('/register', signupLimit, signup(auth.register))
  router.post('/register/employer', signupLimit, signup(auth.registerEmployer))
  router.get('/me', auth.authenticate, (req, res) => res.json({ user: req.actor }))
  return router
}
