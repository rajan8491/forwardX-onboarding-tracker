export const EXTRACTION_PROMPT_VERSION = 'extract-v2-openai'
export const MAX_DOCUMENT_CHARS = 20_000
export const MAX_PAGE_COUNT = 5

export const extractionJsonSchema = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['fullName', 'dateOfBirth', 'address'],
  properties: Object.fromEntries(
    ['fullName', 'dateOfBirth', 'address'].map((field) => [field, {
      type: 'object',
      additionalProperties: false,
      required: ['value', 'page', 'quote', 'status'],
      properties: {
        value: { type: ['string', 'null'], maxLength: field === 'address' ? 500 : 160 },
        page: { type: ['integer', 'null'], minimum: 1, maximum: MAX_PAGE_COUNT },
        quote: { type: ['string', 'null'], maxLength: 1000 },
        status: { type: 'string', enum: ['found', 'missing', 'ambiguous'] },
      },
    }]),
  ),
})

export class MalformedOutputError extends Error {
  constructor(message = 'The extraction output did not match the required schema') {
    super(message)
    this.name = 'MalformedOutputError'
    this.code = 'AI_MALFORMED_OUTPUT'
  }
}

export class ProviderUnavailableError extends Error {
  constructor(message = 'The extraction provider is unavailable') {
    super(message)
    this.name = 'ProviderUnavailableError'
    this.code = 'AI_UNAVAILABLE'
  }
}

export class ProviderTimeoutError extends Error {
  constructor(message = 'The extraction provider exceeded its deadline') {
    super(message)
    this.name = 'ProviderTimeoutError'
    this.code = 'AI_TIMEOUT'
  }
}

function isRealCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
}

export function validateExtraction(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new MalformedOutputError()
  }
  const fields = ['fullName', 'dateOfBirth', 'address']
  if (Object.keys(value).length !== fields.length || fields.some((field) => !(field in value))) {
    throw new MalformedOutputError()
  }

  for (const field of fields) {
    const item = value[field]
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new MalformedOutputError()
    const keys = Object.keys(item)
    if (keys.length !== 4 || ['value', 'page', 'quote', 'status'].some((key) => !(key in item))) {
      throw new MalformedOutputError()
    }
    if (!['found', 'missing', 'ambiguous'].includes(item.status)) throw new MalformedOutputError()
    if (item.status === 'found') {
      const maxValueLength = field === 'address' ? 500 : 160
      if (typeof item.value !== 'string' || item.value.trim().length === 0 || item.value.length > maxValueLength) {
        throw new MalformedOutputError()
      }
      if (!Number.isInteger(item.page) || item.page < 1 || item.page > MAX_PAGE_COUNT) {
        throw new MalformedOutputError()
      }
      if (typeof item.quote !== 'string' || item.quote.trim().length === 0 || item.quote.length > 1000) {
        throw new MalformedOutputError()
      }
      if (field === 'dateOfBirth' && !isRealCalendarDate(item.value)) throw new MalformedOutputError()
    } else if (item.value !== null || item.page !== null || item.quote !== null) {
      throw new MalformedOutputError()
    }
  }
  return value
}

export function parseDocumentPages(documentText) {
  if (typeof documentText !== 'string' || documentText.length === 0 ||
      documentText.length > 2 * MAX_DOCUMENT_CHARS + 32 * MAX_PAGE_COUNT) {
    throw new MalformedOutputError('Document text must be a non-empty string within the configured limit')
  }
  const header = /^---[ \t]+PAGE[ \t]+(\d+)[ \t]+---[ \t]*\r?(?:\n|$)/gim
  const matches = [...documentText.matchAll(header)]
  if (matches.length > MAX_PAGE_COUNT || [...documentText.replace(header, '')].length > MAX_DOCUMENT_CHARS) {
    throw new MalformedOutputError('Document exceeds the configured text or page limit')
  }
  if (matches.length === 0) return [{ page: 1, text: documentText }]

  const pages = []
  for (let index = 0; index < matches.length; index += 1) {
    const page = Number(matches[index][1])
    const start = matches[index].index + matches[index][0].length
    const end = index + 1 < matches.length ? matches[index + 1].index : documentText.length
    if (page !== index + 1) throw new MalformedOutputError('Page markers must be sequential starting at 1')
    pages.push({ page, text: documentText.slice(start, end).trim() })
  }
  return pages
}
