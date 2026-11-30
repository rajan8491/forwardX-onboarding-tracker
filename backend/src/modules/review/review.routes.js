import { Router } from 'express'
import { media, pageOptions, role } from '../../middleware/workflow.js'
import { ApiError } from '../../shared/errors.js'

export function reviewRouter(workflow) {
  const router = Router()
  router.use(role('REVIEWER'))
  router.get('/applications', async (req, res) => {
    res.json(await workflow.reviews.list(req.actor, pageOptions(req.query)))
  })
  router.post('/applications/:id/decision', media('application/json'), async (req, res) => {
    if (Object.hasOwn(req.body ?? {}, 'evidenceReferences')) throw new ApiError('INVALID_INPUT')
    res.json(await workflow.reviews.decide(req.actor, req.params.id, req.body))
  })
  return router
}
