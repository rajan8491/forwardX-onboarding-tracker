import {
  EXTRACTION_PROMPT_VERSION,
  MalformedOutputError,
  parseDocumentPages,
  validateExtraction,
} from '../extraction.schema.js'

const aliases = {
  fullName: /^(?:full\s*name|name)\s*:\s*(.+?)\s*$/i,
  dateOfBirth: /^(?:date\s*of\s*birth|dob|birth\s*date)\s*:\s*(.+?)\s*$/i,
  address: /^address\s*:\s*(.+?)\s*$/i,
}

function parseDate(source) {
  const value = source.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const match = value.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/)
  if (!match) return null
  const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
  const month = months.indexOf(match[2].toLowerCase()) + 1
  if (!month) return null
  return `${match[3]}-${String(month).padStart(2, '0')}-${String(match[1]).padStart(2, '0')}`
}

function found(value, page, quote) {
  return { value, page, quote, status: 'found' }
}

function empty(status) {
  return { value: null, page: null, quote: null, status }
}

function extractField(field, pages) {
  const candidates = []
  for (const { page, text } of pages) {
    for (const line of text.split(/\r?\n/)) {
      const quote = line.trim()
      const match = quote.match(aliases[field])
      if (!match) continue
      const raw = match[1].trim()
      const value = field === 'dateOfBirth' ? parseDate(raw) : raw
      if (!value) return empty('ambiguous')
      candidates.push({ value, page, quote })
    }
  }
  const uniqueValues = [...new Set(candidates.map(({ value }) => value))]
  if (uniqueValues.length === 0) return empty('missing')
  if (uniqueValues.length > 1) return empty('ambiguous')
  return found(candidates[0].value, candidates[0].page, candidates[0].quote)
}

export function createMockAdapter({ modelId = 'deterministic-mock' } = {}) {
  return Object.freeze({
    mode: 'mock',
    modelId,
    async extract(documentText, _schema) {
      const pages = parseDocumentPages(documentText)
      const fields = {
        fullName: extractField('fullName', pages),
        dateOfBirth: extractField('dateOfBirth', pages),
        address: extractField('address', pages),
      }
      try {
        validateExtraction(fields)
      } catch {
        throw new MalformedOutputError('Mock extraction could not produce valid structured output')
      }
      return {
        fields,
        metadata: {
          analysisMode: 'mock',
          modelId,
          promptVersion: EXTRACTION_PROMPT_VERSION,
        },
      }
    },
  })
}

export const mockAdapter = createMockAdapter()
