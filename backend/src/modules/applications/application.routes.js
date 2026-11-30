import { Router } from 'express'
import { accountLimit, media, pageOptions, role } from '../../middleware/workflow.js'
import { uploadDocument } from '../documents/document.upload.js'
import { declaredFieldNames } from './workflow-input.js'

export function applicationRouter(workflow) {
  const router = Router()
  const customer = role('CUSTOMER')
  const json = media('application/json')
  router.get('/', customer, async (req, res) => {
    res.json(await workflow.applications.list(req.actor, pageOptions(req.query)))
  })
  router.post('/', customer, json, async (req, res) => {
    const draft = await workflow.applications.create(req.actor, req.body)
    res.status(201).location('/api/v1/applications/' + draft.id).json(draft)
  })
  router.get('/:id', async (req, res) => {
    res.json(await workflow.applications.get(req.actor, req.params.id))
  })
  router.patch('/:id', customer, json, async (req, res) => {
    const changes = { ...req.body }
    for (const field of declaredFieldNames) {
      if (changes[field] === '') changes[field] = null
    }
    res.json(await workflow.applications.update(req.actor, req.params.id, changes))
  })
  router.post('/:id/document', customer, accountLimit(10), media('multipart/form-data'), uploadDocument, async (req, res) => {
    res.json(await workflow.documents.upload(req.actor, req.params.id, { ...req.body, document: req.document }))
  })
  router.post('/:id/analyze', customer, accountLimit(3), json, async (req, res) => {
    res.json(await workflow.analysis.analyze(req.actor, req.params.id, req.body))
  })
  return router
}
