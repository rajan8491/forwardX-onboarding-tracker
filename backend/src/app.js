import express from 'express'
import multer from 'multer'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAuthRouter } from './modules/auth/auth.routes.js'
import { createApplicationRouter } from './modules/applications/application.routes.js'
import { createReviewRouter } from './modules/review/review.routes.js'
import { createConfiguredAdapter } from './modules/analysis/adapters/openai.adapter.js'
import { HttpError } from './shared/http-error.js'

const frontendDist = fileURLToPath(new URL('../../frontend/dist/',import.meta.url))

export function createApp({pool,jwtSecret,issuer='onboardiq',audience='onboardiq-users',analysisAdapter=createConfiguredAdapter()}={}) {
  if (!pool) throw new Error('PostgreSQL pool is required')
  if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters')
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({limit:'32kb'}))
  app.get(['/api/health','/api/v1/health'],async (_req,res,next) => {
    try { await pool.query('SELECT 1'); res.json({status:'ok',analysisMode:analysisAdapter.mode || process.env.AI_MODE || 'mock'}) }
    catch (error) { next(error) }
  })
  app.use('/api/v1/auth',createAuthRouter({pool,jwtSecret,issuer,audience}))
  app.use('/api/v1/applications',createApplicationRouter({pool,jwtSecret,issuer,audience,analysisAdapter}))
  app.use('/api/v1/review',createReviewRouter({pool,jwtSecret,issuer,audience}))
  app.use(express.static(frontendDist,{index:'index.html'}))
  app.get(/^(?!\/api\/).*/,(_req,res,next) => {
    res.sendFile(path.join(frontendDist,'index.html'),(error) => { if (error) next(error) })
  })
  app.use((req,_res,next) => next(new HttpError(404,'NOT_FOUND','Route not found.')))
  app.use((error,_req,res,_next) => {
    if (res.headersSent) return
    if (error instanceof multer.MulterError) {
      const tooLarge=error.code==='LIMIT_FILE_SIZE'
      const tooMany=error.code==='LIMIT_FILE_COUNT'
      return res.status(tooLarge?413:400).json({error:{code:tooLarge?'FILE_TOO_LARGE':'INVALID_UPLOAD',message:tooLarge?'TXT files are limited to 2 MiB.':tooMany?'Upload one TXT document.':'The multipart upload is invalid.',requestId:null}})
    }
    const status = Number(error.status) || 500
    const payload = {error:{code:error.code || 'INTERNAL_ERROR',message:status >= 500 ? 'Something went wrong. Please retry.' : error.message,requestId:res.getHeader('X-Request-Id') || null}}
    if (error.fields) payload.error.fields = error.fields
    res.status(status).json(payload)
  })
  return app
}
