import { inspectDocument } from '../../validation/evidence.validator.js'
import { normalizeDate } from '../../validation/normalization.js'
import {
  EXTRACTION_PROMPT_VERSION,
  MalformedOutputError,
  parseDocumentPages,
  validateExtraction,
} from '../extraction.schema.js'

function found(value, page, quote) {
  return { value, page, quote, status: 'found' }
}

function empty(status) {
  return { value: null, page: null, quote: null, status }
}

function extractField(field, records) {
  const candidates = []
  for (const record of records) {
    if (record.field !== field) continue
    const raw = record.value.trim()
    const value = field === 'dateOfBirth' ? normalizeDate(raw) : raw
    if (!value) return empty('ambiguous')
    candidates.push({ value, page: record.page, quote: record.line.trim() })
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
      const records = inspectDocument(pages)?.records ?? []
      const fields = {
        fullName: extractField('fullName', records),
        dateOfBirth: extractField('dateOfBirth', records),
        address: extractField('address', records),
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
