import { fields, inspectDocument, verifyEvidence } from './evidence.validator.js'
import { isBoundedText, isUncertainName, isUnresolvedDate, normalizeField } from './normalization.js'

const fieldNames = { fullName: 'full name', dateOfBirth: 'date of birth', address: 'address' }
const correctableIssues = new Set(['MISSING_FIELD', 'DOB_CONFLICT', 'ADDRESS_CONFLICT', 'NAME_CONFLICT'])
const guidance = {
  MISSING_FIELD: ['CONFIRM_AND_CORRECT', null],
  DOB_CONFLICT: ['CONFIRM_AND_CORRECT', 'Confirm and correct your date of birth.'],
  ADDRESS_CONFLICT: ['CONFIRM_AND_CORRECT', 'Confirm and correct your address.'],
  NAME_CONFLICT: ['CONFIRM_AND_CORRECT', 'Confirm and correct your full name.'],
  NAME_AMBIGUOUS: [null, 'The full name requires further verification.'],
  EXTRACTION_UNCERTAIN: [null, 'The extracted information could not be verified against the document.'],
  UNREADABLE_DOCUMENT: [null, 'Provide a readable supported document for review.'],
  AI_UNAVAILABLE: [null, 'Automatic analysis could not be completed.'],
}

function makeIssue(code, details = {}, comparisonStatus) {
  const [action, fixedMessage] = guidance[code]
  const comparisonMessage = code === 'EXTRACTION_UNCERTAIN' && details.field === 'dateOfBirth'
    ? { ambiguous: 'The date format or source evidence requires further verification.',
      invalid: 'Provide a valid date of birth or corrected evidence.' }[comparisonStatus]
    : null
  const message = comparisonMessage ?? fixedMessage ?? `Provide the missing ${fieldNames[details.field]} or supporting evidence.`
  return { code, field: null, blocking: true, ...details, action, message }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}

function isExtractionField(entry) {
  if (!isRecord(entry) || !Object.hasOwn(entry, 'status') || !Object.hasOwn(entry, 'value')) return false
  if (Object.keys(entry).some(key => !['status', 'value', 'page', 'quote'].includes(key))) return false
  if (entry.status === 'found') return isBoundedText(entry.value) && Boolean(entry.value.trim())
  return (entry.status === 'missing' || entry.status === 'ambiguous') &&
    entry.value === null && entry.page === null && entry.quote === null
}

const conflicts = { fullName: 'NAME_CONFLICT', dateOfBirth: 'DOB_CONFLICT', address: 'ADDRESS_CONFLICT' }

function compare(field, declared, extracted, verification, invalidDeclared) {
  const original = { field, declared, extracted, evidence: verification.evidence }
  const left = normalizeField(field, declared)
  const right = normalizeField(field, extracted)
  if (verification.status === 'unsupported') return { ...original, status: 'unsupported', code: 'EXTRACTION_UNCERTAIN' }
  if (verification.status === 'invalid') return { ...original, status: 'invalid', code: 'EXTRACTION_UNCERTAIN' }
  if (verification.status === 'ambiguous') {
    return { ...original, status: 'ambiguous', code: field === 'fullName' ? 'NAME_AMBIGUOUS' : 'EXTRACTION_UNCERTAIN' }
  }
  if (invalidDeclared) return { ...original, status: 'invalid', code: 'EXTRACTION_UNCERTAIN' }
  if (verification.status === 'missing' || declared === null || !declared.trim()) {
    return { ...original, status: 'missing', code: 'MISSING_FIELD' }
  }
  if (!left) {
    const status = field === 'dateOfBirth' && isUnresolvedDate(declared) ? 'ambiguous' : 'invalid'
    return { ...original, status, code: 'EXTRACTION_UNCERTAIN' }
  }
  if (field === 'fullName' && isUncertainName(left, right)) {
    return { ...original, status: 'ambiguous', code: 'NAME_AMBIGUOUS' }
  }
  if (left === right) return { ...original, status: 'match', exact: declared === extracted, code: null }
  return { ...original, status: 'conflict', code: conflicts[field] }
}

/**
 * Evaluate a declared snapshot, numbered document pages and the Stage 2 extraction object.
 * parseStatus is "parsed" or "unreadable". providerFailure is an optional { code } object.
 */
export function validateOnboarding(input) {
  const { declared, pages, parseStatus, extraction, providerFailure } = isRecord(input) ? input : {}
  const issues = []
  const comparisons = []
  const evidence = {}
  const document = parseStatus === 'parsed' ? inspectDocument(pages) : null
  if (!document) issues.push(makeIssue('UNREADABLE_DOCUMENT'))
  const hasExtraction = isRecord(extraction)
  const hasDeclared = isRecord(declared)
  if (providerFailure != null || (document && !hasExtraction)) issues.push(makeIssue('AI_UNAVAILABLE'))
  if (document && !hasDeclared) issues.push(makeIssue('EXTRACTION_UNCERTAIN'))
  if (document?.suspicious) issues.push(makeIssue('EXTRACTION_UNCERTAIN'))

  if (document && hasExtraction && providerFailure == null) {
    if (Object.keys(extraction).some(key => !fields.includes(key))) issues.push(makeIssue('AI_UNAVAILABLE'))
    for (const field of fields) {
      const entry = extraction[field]
      const value = hasDeclared && Object.hasOwn(declared, field) ? declared[field] : null
      const declaredValue = isBoundedText(value) ? value : null
      const invalidDeclared = value != null && declaredValue === null
      if (!Object.hasOwn(extraction, field) || !isExtractionField(entry)) {
        issues.push(makeIssue('AI_UNAVAILABLE', { field }))
        continue
      }
      const verification = verifyEvidence(field, entry, document.records)
      evidence[field] = {
        status: verification.status,
        quotes: verification.evidence.map(item => ({ page: item.page, quote: item.quote ?? item.line })),
      }
      const { code, ...comparison } = compare(field, declaredValue, entry.value, {
        status: verification.status, evidence: evidence[field].quotes,
      }, invalidDeclared)
      comparisons.push(comparison)
      if (code) {
        issues.push(makeIssue(code, {
          field, declared: declaredValue, extracted: entry.value,
          evidence: comparison.evidence[0] ?? null,
        }, comparison.status))
      }
    }
  }
  let outcome = 'MANUAL_REVIEW'
  if (issues.length > 0 && issues.every(issue => correctableIssues.has(issue.code))) {
    outcome = 'CORRECTION_REQUIRED'
  } else if (issues.length === 0 && comparisons.length === fields.length &&
      comparisons.every(({ status }) => status === 'match')) {
    outcome = 'READY_FOR_REVIEW'
  }
  const code = isRecord(providerFailure) && Object.hasOwn(providerFailure, 'code') ? providerFailure.code : null
  const failureCode = typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : null
  return {
    outcome,
    policyVersion: 'validation-v1',
    evidence,
    comparisons,
    issues,
    hasBlockers: issues.some(issue => issue.blocking),
    failureCode,
  }
}
