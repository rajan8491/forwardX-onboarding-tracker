import { createHash } from 'node:crypto'
import { z } from 'zod'
import { replaceDocument } from '../applications/application.service.js'
import { WorkflowError, validateInput, versionSchema } from '../applications/workflow-input.js'

export const MAX_FILE_BYTES = 2 * 1024 * 1024
const maxTextCharacters = 20000
const textMediaTypes = new Set(['text/plain', 'application/octet-stream'])
const nonTextCharacters = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u
const decoder = new TextDecoder('utf-8', { fatal: true })

function textWithinLimit(text) {
  if (text.length <= maxTextCharacters) return true
  let length = 0
  for (const character of text) {
    if (++length > maxTextCharacters) return false
  }
  return true
}

export function parseTxt(file) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new WorkflowError('INVALID_INPUT', 'Upload one TXT document')
  }
  if (file.buffer.length > MAX_FILE_BYTES) {
    throw new WorkflowError('DOCUMENT_TOO_LARGE', 'The document must be at most 2 MiB')
  }
  if (!/\.txt$/i.test(file.originalname ?? '') || !textMediaTypes.has(file.mimetype)) {
    throw new WorkflowError('UNSUPPORTED_DOCUMENT', 'Only UTF-8 TXT documents are supported')
  }

  let text
  try {
    text = decoder.decode(file.buffer)
  } catch {
    throw new WorkflowError('UNSUPPORTED_DOCUMENT', 'The document is not valid UTF-8 text')
  }
  if (nonTextCharacters.test(text) || /^\s*%PDF-/u.test(text)) {
    throw new WorkflowError('UNSUPPORTED_DOCUMENT', 'The document is not plain text')
  }
  if (!textWithinLimit(text)) {
    throw new WorkflowError('DOCUMENT_TOO_LARGE', 'Extracted text must be at most 20,000 characters')
  }

  const readable = Boolean(text.trim())
  return {
    mediaType: 'text/plain',
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
    pages: readable ? [{ page: 1, text }] : [],
    parseStatus: readable ? 'PARSED' : 'UNREADABLE',
  }
}

const page = z.strictObject({
  page: z.literal(1),
  text: z.string().refine((text) => text.trim() && textWithinLimit(text) && !nonTextCharacters.test(text)),
})
const document = z.discriminatedUnion('parseStatus', [
  z.strictObject({
    mediaType: z.literal('text/plain'),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    pages: z.tuple([page]),
    parseStatus: z.literal('PARSED'),
  }),
  z.strictObject({
    mediaType: z.literal('text/plain'),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    pages: z.tuple([]),
    parseStatus: z.literal('UNREADABLE'),
  }),
])
const uploadInput = z.strictObject({ version: versionSchema, document })

export function createDocumentService({ pool }) {
  return {
    async upload(actor, applicationId, input) {
      return replaceDocument(pool, actor, applicationId, validateInput(uploadInput, input))
    },
  }
}
