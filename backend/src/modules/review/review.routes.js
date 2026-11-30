import { Router } from 'express'
import { authenticate } from '../../shared/authenticate.js'
import { HttpError } from '../../shared/http-error.js'
import { createReviewRepository } from './review.repository.js'

export function createReviewRouter({pool,jwtSecret,issuer,audience}) {
  const router = Router()
  const auth = authenticate({pool,jwtSecret,issuer,audience,roles:['REVIEWER']})
  const repository = createReviewRepository(pool)
  router.get('/applications',auth,async (req,res,next) => {
    try { res.json({items:await repository.list({status:req.query.status,limit:req.query.limit,offset:req.query.offset})}) }
    catch (error) { next(error) }
  })
  router.get('/applications/:id',auth,async (req,res,next) => {
    try {
      const application = await repository.get(req.params.id)
      if (!application) throw new HttpError(404,'NOT_FOUND','Application not found.')
      res.json({application})
    } catch (error) { next(error) }
  })
  router.post('/applications/:id/decision',auth,async (req,res,next) => {
    try {
      const {version,action,reason,field} = req.body || {}
      if (!Number.isInteger(version) || typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 500) {
        throw new HttpError(400,'VALIDATION_ERROR','Provide the current version and a reason between 5 and 500 characters.')
      }
      const result = await repository.decide({applicationId:req.params.id,reviewerId:req.user.id,version,action,reason:reason.trim(),field})
      if (result.error === 'NOT_FOUND') throw new HttpError(404,'NOT_FOUND','Application not found.')
      if (result.error === 'CONFLICT') throw new HttpError(409,'VERSION_CONFLICT','The case has changed or is already final.')
      if (result.error === 'NOT_ELIGIBLE') throw new HttpError(409,'NOT_ELIGIBLE','This case is not eligible for that decision.')
      if (result.error) throw new HttpError(400,'INVALID_DECISION','The decision or correction field is invalid.')
      res.json({application:result})
    } catch (error) { next(error) }
  })
  return router
}
