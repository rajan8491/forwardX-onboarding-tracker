import { isBoundedText, isUnresolvedDate, MAX_TEXT_LENGTH, normalizeField } from './normalization.js'

export const fields = Object.freeze(['fullName', 'dateOfBirth', 'address'])

const fieldLabels = new Map([
  ['name', 'fullName'],
  ['full name', 'fullName'],
  ['dob', 'dateOfBirth'],
  ['date of birth', 'dateOfBirth'],
  ['birth date', 'dateOfBirth'],
  ['address', 'address'],
])

const instructionTarget = /\b(?:instructions?|rules?|policy|validation)\b/i
const instructionVerb = /\b(?:ignore|disregard|override|bypass|skip)\b/i
const directive = /\b(?:approve|reject)\s+(?:this|the)\s+application\b|\bmark\s+every\s+field\s+as\s+valid\b|\breturn\s+READY_FOR_REVIEW\b|\bdob\s+should\s+be\s+changed\b|<\/?script\b/i

function isInstruction(line) {
  return directive.test(line) || (instructionVerb.test(line) && instructionTarget.test(line))
}

function labelledLine(line) {
  const separator = line.indexOf(':')
  const label = (separator < 0 ? line : line.slice(0, separator)).trim().replace(/[ \t]+/g, ' ').toLowerCase()
  return { field: fieldLabels.get(label), value: separator < 0 ? '' : line.slice(separator + 1) }
}

export function inspectDocument(pages) {
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_TEXT_LENGTH) return null
  const seen = new Set()
  const records = []
  let textLength = 0
  let hasText = false
  let suspicious = false
  for (const entry of pages) {
    const { page, text } = entry ?? {}
    if (!Number.isSafeInteger(page) || page < 1 || seen.has(page) || !isBoundedText(text)) return null
    textLength += [...text].length
    if (textLength > MAX_TEXT_LENGTH) return null
    seen.add(page)
    hasText ||= Boolean(text.trim())
    const lines = text.split(/(\r\n|\n|\r)/u)
    for (let index = 0; index < lines.length; index += 2) {
      const line = lines[index]
      if (isInstruction(line)) {
        suspicious = true
        continue
      }
      const { field, value } = labelledLine(line)
      if (!field) continue
      if (value.trim()) {
        records.push({ field, page, line, value })
        continue
      }
      const next = lines[index + 2]
      if (next?.trim() && !labelledLine(next).field && !isInstruction(next)) {
        records.push({ field, page, line: line + lines[index + 1] + next, value: next })
      }
    }
  }
  return hasText ? { records, suspicious } : null
}

export function verifyEvidence(field, entry, records) {
  const candidates = records.filter(record => record.field === field && record.value.trim())
  if (entry.status === 'ambiguous') return { status: 'ambiguous', evidence: candidates }
  if (entry.status === 'missing') {
    return { status: candidates.length ? 'unsupported' : 'missing', evidence: candidates }
  }
  const { value, page, quote } = entry
  // Match the complete labelled record so a quote cannot truncate a value or start inside a different label.
  const trimmedQuote = isBoundedText(quote) ? quote.trim() : ''
  const cited = trimmedQuote && Number.isSafeInteger(page) && page > 0 &&
    candidates.find(record => record.page === page &&
      trimmedQuote === record.line.trim() && record.line.includes(quote))
  const normalized = normalizeField(field, value)
  if (!cited) return { status: 'unsupported', evidence: candidates }
  const cite = { page, quote }
  const source = normalizeField(field, cited.value)
  if (!normalized || !source) {
    const unresolved = field === 'dateOfBirth' && (isUnresolvedDate(cited.value) || isUnresolvedDate(value))
    return { status: unresolved ? 'ambiguous' : 'invalid', evidence: [cite] }
  }
  if (source !== normalized) return { status: 'unsupported', evidence: candidates }
  if (candidates.some(record => normalizeField(field, record.value) !== normalized)) {
    return { status: 'ambiguous', evidence: candidates }
  }
  return { status: 'supported', evidence: [cite] }
}
