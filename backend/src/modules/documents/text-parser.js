import { createHash } from 'node:crypto'
import { HttpError } from '../../shared/http-error.js'

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024
export const MAX_TEXT_CHARS = 20_000

export function parseTxtUpload(file) {
  if (!file) throw new HttpError(400, 'VALIDATION_ERROR', 'Attach one TXT document.', { file: 'Choose a supporting TXT document.' })
  if (!file.originalname.toLowerCase().endsWith('.txt') || !['text/plain', 'application/octet-stream'].includes(file.mimetype)) {
    throw new HttpError(415, 'UNSUPPORTED_FILE', 'Only UTF-8 TXT documents are supported.', { file: 'Choose a .txt file.' })
  }
  let text
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer).trim() } catch {
    throw new HttpError(400, 'INVALID_DOCUMENT', 'The TXT document must be valid UTF-8.', { file: 'The document is not valid UTF-8.' })
  }
  if (!text || text.length > MAX_TEXT_CHARS) throw new HttpError(400, 'INVALID_DOCUMENT', 'The TXT document must contain 1–20,000 characters.', { file: 'Keep the document within 20,000 characters.' })
  return {
    pages: [{ page: 1, text }],
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
    originalName: file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120),
  }
}
