import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { createAuth } from './modules/auth/auth.js'
import { authRouter } from './modules/auth/auth.routes.js'
import { applicationRouter } from './modules/applications/application.routes.js'
import { reviewRouter } from './modules/review/review.routes.js'
import { ApiError, handleError } from './shared/errors.js'

const frontendDist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
const customers = [
  { id: 1, name: 'Acme Retail', status: 'In progress' },
  { id: 2, name: 'Northstar Logistics', status: 'Completed' },
]

export function createApp({ config, accounts, workflow }) {
  const app = express()
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    req.requestId = randomUUID()
    res.set('X-Request-Id', req.requestId)
    next()
  })
  app.use(helmet())
  if (config.CORS_ORIGIN?.length) {
    app.use('/api', cors({ origin: config.CORS_ORIGIN, exposedHeaders: ['X-Request-Id'] }))
  }

  const api = express.Router()
  api.use(express.json({ limit: '32kb' }))
  const health = (_req, res) => res.json({ status: 'ok' })
  api.get('/health', health)
  const auth = createAuth(accounts, config)
  api.use('/auth', authRouter(auth))
  const protectedRoute = [auth.authenticate, (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (!workflow) throw new ApiError('WORKFLOW_UNAVAILABLE')
    next()
  }]
  api.use('/applications', protectedRoute, applicationRouter(workflow))
  api.use('/review', protectedRoute, reviewRouter(workflow))
  app.use('/api/v1', api)

  app.get('/api/health', health)
  app.get('/api/customers', (_req, res) => res.json(customers))
  app.use('/api', (_req, _res, next) => next(new ApiError('NOT_FOUND')))
  app.use(express.static(frontendDist))
  app.use(handleError)
  return app
}
