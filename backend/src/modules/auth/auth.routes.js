import { Router } from 'express'
import multer from 'multer'
import { createAuthService } from './auth.service.js'
import { validateRegistration } from './auth.validation.js'
import { parseTxtUpload,MAX_UPLOAD_BYTES } from '../documents/text-parser.js'
import { authenticate } from '../../shared/authenticate.js'
import { HttpError } from '../../shared/http-error.js'

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 8 } })

export function createAuthRouter({ pool,jwtSecret,issuer,audience }) {
  const router = Router()
  const service = createAuthService({ pool,jwtSecret,issuer,audience })
  router.post('/register', upload.single('file'), async (req,res,next) => {
    try {
      const { errors,value } = validateRegistration(req.body || {})
      let document
      try { document = parseTxtUpload(req.file) } catch (error) {
        if (error.status === 415) throw error
        if (error.fields) errors.file = error.fields.file
        else throw error
      }
      if (Object.keys(errors).length) throw new HttpError(400,'VALIDATION_ERROR','Check the highlighted fields.',errors)
      try {
        const result = await service.register({ body:value,document })
        return res.status(201).json(result)
      } catch (error) {
        if (error.code === '23505' && error.constraint === 'users_username_lower_unique') {
          throw new HttpError(409,'DUPLICATE_USERNAME','That username is already in use.',{ username:'Choose another username.' })
        }
        throw error
      }
    } catch (error) { next(error) }
  })
  router.post('/login', async (req,res,next) => {
    try { res.json(await service.login(req.body || {})) } catch (error) { next(error) }
  })
  router.get('/me',authenticate({ pool,jwtSecret,issuer,audience }), (req,res) => {
    res.json({ user:{ id:req.user.id,username:req.user.username,email:req.user.email,role:req.user.role } })
  })
  return router
}
