import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { MAX_DOCUMENT_CHARS, MAX_PAGE_COUNT } from '../analysis/extraction.schema.js'
import { replaceDocument } from '../applications/application.service.js'
import { WorkflowError, validateInput, versionSchema } from '../applications/workflow-input.js'

export const MAX_FILE_BYTES = 2 * 1024 * 1024
const textMediaTypes = new Set(['text/plain', 'application/octet-stream'])
const nonTextCharacters = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u
const decoder = new TextDecoder('utf-8', { fatal: true })

function textWithinLimit(text) {
  if (text.length <= MAX_DOCUMENT_CHARS) return true
  let length = 0
  for (const character of text) {
    if (++length > MAX_DOCUMENT_CHARS) return false
  }
  return true
}

function checkFile(file) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new WorkflowError('INVALID_INPUT', 'Upload one TXT or PDF document')
  }
  if (file.buffer.length > MAX_FILE_BYTES) {
    throw new WorkflowError('DOCUMENT_TOO_LARGE', 'The document must be at most 2 MiB')
  }
}

export function parseTxt(file) {
  checkFile(file)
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

  return documentResult(file, 'text/plain', [{ page: 1, text }])
}

function documentResult(file, mediaType, pages) {
  const readable = pages.some(({ text }) => text.trim())
  return {
    mediaType,
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
    pages: readable ? pages : [],
    parseStatus: readable ? 'PARSED' : 'UNREADABLE',
  }
}

export async function parseDocument(file) {
  checkFile(file)
  if (!/\.pdf$/i.test(file.originalname ?? '')) return parseTxt(file)
  if (!['application/pdf', 'application/octet-stream'].includes(file.mimetype) ||
      !file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw new WorkflowError('UNSUPPORTED_DOCUMENT', 'The file must be a valid PDF')
  }

  const pdfModule = 'pdfjs-dist/legacy/build/pdf.mjs'
  const { getDocument } = await import(pdfModule)
  const assets = new URL('../../', import.meta.resolve(pdfModule))
  const loading = getDocument({
    data: Uint8Array.from(file.buffer),
    stopAtErrors: true,
    cMapUrl: fileURLToPath(new URL('cmaps/', assets)),
    cMapPacked: true,
    standardFontDataUrl: fileURLToPath(new URL('standard_fonts/', assets)),
    useSystemFonts: false,
    disableFontFace: true,
  })
  try {
    const pdf = await loading.promise
    if (pdf.numPages > MAX_PAGE_COUNT) {
      throw new WorkflowError('DOCUMENT_TOO_LARGE', 'The PDF must be at most five pages')
    }
    const pages = []
    let length = 2 * (pdf.numPages - 1)
    const invalidText = new RegExp(nonTextCharacters, 'gu')
    for (let page = 1; page <= pdf.numPages; page++) {
      const pdfPage = await pdf.getPage(page)
      const reader = pdfPage.streamTextContent().getReader()
      const parts = []
      try {
        for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
          for (const item of chunk.value.items) {
            if (typeof item.str !== 'string') continue
            const part = item.str.replace(invalidText, '') +
              (item.hasEOL ? '\n' : '')
            length += Array.from(part).length
            if (length > MAX_DOCUMENT_CHARS) {
              throw new WorkflowError('DOCUMENT_TOO_LARGE', 'Extracted text must be at most 20,000 characters')
            }
            parts.push(part)
          }
        }
      } finally {
        pdfPage.cleanup()
      }
      pages.push({ page, text: parts.join('').trim() })
    }
    return documentResult(file, 'application/pdf', pages)
  } catch (error) {
    if (error instanceof WorkflowError) throw error
    throw new WorkflowError('UNSUPPORTED_DOCUMENT', 'Upload a readable, unencrypted PDF')
  } finally {
    await loading.destroy()
  }
}

const page = z.strictObject({
  page: z.number().int().min(1).max(MAX_PAGE_COUNT),
  text: z.string().refine((text) => textWithinLimit(text) && !nonTextCharacters.test(text)),
})
const document = z.strictObject({
  mediaType: z.enum(['text/plain', 'application/pdf']),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  pages: z.array(page).max(MAX_PAGE_COUNT),
  parseStatus: z.enum(['PARSED', 'UNREADABLE']),
}).refine(({ mediaType, pages, parseStatus }) => {
  if (parseStatus === 'UNREADABLE') return pages.length === 0
  if (mediaType === 'text/plain' && pages.length !== 1) return false
  return pages.some(({ text }) => text.trim()) &&
    pages.every(({ page }, index) => page === index + 1) &&
    textWithinLimit(pages.map(({ text }) => text).join('\n\n'))
})
const uploadInput = z.strictObject({ version: versionSchema, document })

export function createDocumentService({ pool }) {
  return {
    async upload(actor, applicationId, input) {
      return replaceDocument(pool, actor, applicationId, validateInput(uploadInput, input))
    },
  }
}
