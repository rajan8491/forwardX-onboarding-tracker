import { Router } from 'express'
import multer from 'multer'
import { authenticate } from '../../shared/authenticate.js'
import { HttpError } from '../../shared/http-error.js'
import { parseTxtUpload,MAX_UPLOAD_BYTES } from '../documents/text-parser.js'
import { validDob } from '../auth/auth.validation.js'
import { createApplicationRepository } from './application.repository.js'
import { createAnalysisService } from '../analysis/analysis.service.js'

const upload = multer({ storage:multer.memoryStorage(),limits:{fileSize:MAX_UPLOAD_BYTES,files:1,fields:8} })

export function createApplicationRouter({ pool,jwtSecret,issuer,audience,analysisAdapter }) {
  const router = Router()
  const auth = authenticate({pool,jwtSecret,issuer,audience,roles:['CUSTOMER']})
  const repository = createApplicationRepository(pool)
  const analysis = createAnalysisService({pool,adapter:analysisAdapter})

  router.get('/',auth,async (req,res,next) => {
    try { res.json({items:await repository.listOwned(req.user.id)}) } catch (error) { next(error) }
  })
  router.get('/:id',auth,async (req,res,next) => {
    try {
      const application = await repository.getOwned(req.params.id,req.user.id)
      if (!application) throw new HttpError(404,'NOT_FOUND','Application not found.')
      res.json({application})
    } catch (error) { next(error) }
  })
  router.patch('/:id',auth,upload.single('file'),async (req,res,next) => {
    try {
      const allowed = new Set(['version','fullName','dateOfBirth','address'])
      const errors = {}
      if (Object.keys(req.body || {}).some((key) => !allowed.has(key))) errors.form = 'Unexpected field submitted.'
      const version = Number(req.body?.version)
      if (!Number.isInteger(version) || version < 1) errors.version = 'Refresh the application and retry.'
      if (typeof req.body?.fullName !== 'string' || req.body.fullName.trim().length < 2 || req.body.fullName.trim().length > 160) errors.fullName = 'Enter a name between 2 and 160 characters.'
      if (!validDob(req.body?.dateOfBirth)) errors.dateOfBirth = 'Enter a valid YYYY-MM-DD date of birth.'
      if (typeof req.body?.address !== 'string' || req.body.address.trim().length < 5 || req.body.address.trim().length > 500) errors.address = 'Enter an address between 5 and 500 characters.'
      let document = null
      if (req.file) {
        try { document = parseTxtUpload(req.file) } catch (error) {
          if (error.status === 415) throw error
          errors.file = error.fields?.file || error.message
        }
      }
      if (Object.keys(errors).length) throw new HttpError(400,'VALIDATION_ERROR','Check the highlighted fields.',errors)
      const result = await repository.saveCorrection({
        applicationId:req.params.id,customerId:req.user.id,version,
        fields:{fullName:req.body.fullName.trim(),dateOfBirth:req.body.dateOfBirth,address:req.body.address.trim()},document,
      })
      if (result.error === 'NOT_FOUND') throw new HttpError(404,'NOT_FOUND','Application not found.')
      if (result.error === 'CONFLICT') throw new HttpError(409,'VERSION_CONFLICT','The application changed or is not open for correction.')
      res.json({application:result})
    } catch (error) { next(error) }
  })
  router.post('/:id/analyze',auth,async (req,res,next) => {
    try {
      const version = Number(req.body?.version)
      if (!Number.isInteger(version) || version < 1) throw new HttpError(400,'VALIDATION_ERROR','A current application version is required.')
      const result = await analysis.analyze({applicationId:req.params.id,customerId:req.user.id,version})
      if (result.error === 'NOT_FOUND') throw new HttpError(404,'NOT_FOUND','Application not found.')
      if (result.error === 'NO_DOCUMENT') throw new HttpError(409,'NO_DOCUMENT','Attach a supported document before analysis.')
      if (result.error === 'CONFLICT' || !result.status) throw new HttpError(409,'VERSION_CONFLICT','The application changed during analysis. Refresh and retry.')
      const full = await repository.getOwned(req.params.id,req.user.id)
      res.json({application:full})
    } catch (error) { next(error) }
  })
  return router
}
