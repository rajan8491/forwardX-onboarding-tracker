import multer from 'multer'
import { z } from 'zod'
import { WorkflowError, validateInput, versionSchema } from '../applications/workflow-input.js'
import { MAX_FILE_BYTES, parseDocument } from './document.service.js'

const fields = z.strictObject({
  version: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(versionSchema),
})
const multipart = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES + 1, files: 1, fields: 1, parts: 3, fieldSize: 32, fieldNameSize: 32 },
}).single('file')

export function uploadDocument(req, res, next) {
  multipart(req, res, async (error) => {
    try {
      if (error?.code === 'LIMIT_FILE_SIZE') {
        throw new WorkflowError('DOCUMENT_TOO_LARGE', 'The document must be at most 2 MiB')
      }
      if (error) throw new WorkflowError('INVALID_INPUT', 'Expected multipart fields file and version')
      req.body = validateInput(fields, req.body)
      req.document = await parseDocument(req.file)
    } catch (uploadError) {
      delete req.file
      return next(uploadError)
    }
    delete req.file
    next()
  })
}
