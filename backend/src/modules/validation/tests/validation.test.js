import assert from 'node:assert/strict'
import test from 'node:test'
import { validationFixtures } from '../../../../../sample-data/fixtures/validation.mjs'
import { validateOnboarding } from '../index.js'
import { normalizeDate, normalizeText } from '../normalization.js'

const fields = ['fullName', 'dateOfBirth', 'address']

function freeze(value) {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze)
  return value
}

for (const { id, input, expected } of validationFixtures) {
  test(id, () => {
    const snapshot = structuredClone(input)
    const actual = validateOnboarding(freeze(input))
    assert.deepEqual(input, snapshot)
    assert.deepEqual(validateOnboarding(snapshot), actual)
    assert.equal(actual.outcome, expected.outcome)
    assert.deepEqual(fields.map(key => actual.evidence[key]?.status ?? null), expected.evidence)
    assert.deepEqual(actual.issues.map(({ code, field, blocking, action }) => ({ code, field, blocking, action })), expected.issues)
    assert.deepEqual(fields.map(field => actual.comparisons.find(item => item.field === field)?.status ?? null), expected.comparisons)
    assert.equal(actual.hasBlockers, expected.issues.some(issue => issue.blocking))
    assert.ok(actual.issues.every(issue => typeof issue.message === 'string' && issue.message.length))
    assert.equal(actual.failureCode, input.providerFailure?.code ?? null)
  })
}

test('dates are normalized only with supported formats and valid Gregorian days', () => {
  assert.equal(normalizeDate('15 MAY 2002'), '2002-05-15')
  assert.equal(normalizeDate('29 Feb 2000'), '2000-02-29')
  assert.equal(normalizeDate('2024-02-29'), '2024-02-29')
  for (const invalid of ['1900-02-29', '2023-02-29', '0000-01-01', '2002-04-31', '2002-13-01', '03/04/2002']) {
    assert.equal(normalizeDate(invalid), null, invalid)
  }
})

test('text normalization preserves punctuation and diacritics', () => {
  assert.equal(normalizeText('  Jose\u0301   Vale '), 'josé vale')
  assert.equal(normalizeText('  14 A, Block-2 '), '14 a, block-2')
})

test('exact quote from the second numbered page is returned verbatim', () => {
  const input = structuredClone(validationFixtures[0].input)
  const [name, ...rest] = input.pages[0].text.split('\n')
  input.pages = [{ page: 1, text: rest.join('\n') }, { page: 2, text: `  ${name}  ` }]
  input.extraction.fullName.page = 2
  const result = validateOnboarding(input)
  assert.equal(result.outcome, 'READY_FOR_REVIEW')
  assert.deepEqual(result.evidence.fullName.quotes, [{ page: 2, quote: name }])
  assert.ok(result.comparisons.every(comparison => comparison.status === 'match'))
})

test('material blockers keep their source and correction action under mixed routing', () => {
  const { input } = validationFixtures.find(({ id }) => id === 'mixed-conflict-and-ambiguity')
  const result = validateOnboarding(input)
  const { message, ...issue } = result.issues.find(({ code }) => code === 'DOB_CONFLICT')
  assert.equal(message, 'Confirm and correct your date of birth.')
  assert.deepEqual(issue, {
    code: 'DOB_CONFLICT', field: 'dateOfBirth', blocking: true, declared: '2001-05-15', extracted: '2002-05-15',
    evidence: { page: 1, quote: 'DOB: 15 May 2002' }, action: 'CONFIRM_AND_CORRECT',
  })
})

test('reordered names remain ambiguous', () => {
  const input = structuredClone(validationFixtures[0].input)
  input.declared.fullName = 'Vale Mira'
  assert.equal(validateOnboarding(input).issues[0].code, 'NAME_AMBIGUOUS')
})

test('empty parsed text routes to manual review', () => {
  const input = structuredClone(validationFixtures[0].input)
  input.pages[0].text = '   '
  assert.equal(validateOnboarding(input).issues[0].code, 'UNREADABLE_DOCUMENT')
})

test('malformed field does not erase an independently supported material conflict', () => {
  const input = structuredClone(validationFixtures[1].input)
  delete input.extraction.fullName
  const result = validateOnboarding(input)
  assert.equal(result.outcome, 'MANUAL_REVIEW')
  assert.deepEqual(result.issues.map(({ code, blocking }) => [code, blocking]), [
    ['AI_UNAVAILABLE', true], ['DOB_CONFLICT', true],
  ])
})
