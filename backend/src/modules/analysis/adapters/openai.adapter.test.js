import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MalformedOutputError,
  MAX_DOCUMENT_CHARS,
  ProviderTimeoutError,
  ProviderUnavailableError,
  parseDocumentPages,
  validateExtraction,
} from '../extraction.schema.js'
import { createConfiguredAdapter, createOpenAIAdapter } from './openai.adapter.js'
import { createMockAdapter } from './mock.adapter.js'

const validFields = {
  fullName: { value: 'Rahul K. Sharma', page: 1, quote: 'Name: Rahul K. Sharma', status: 'found' },
  dateOfBirth: { value: '2001-05-15', page: 1, quote: 'DOB: 15 May 2001', status: 'found' },
  address: { value: null, page: null, quote: null, status: 'missing' },
}

test('schema accepts found, missing and ambiguous fields with valid evidence shapes', () => {
  assert.equal(validateExtraction(validFields), validFields)
  const uncertain = structuredClone(validFields)
  uncertain.address.status = 'ambiguous'
  assert.equal(validateExtraction(uncertain), uncertain)
})

test('schema rejects extra keys, invalid calendar dates and invalid found evidence', () => {
  assert.throws(() => validateExtraction({ ...validFields, extra: true }), MalformedOutputError)
  assert.throws(() => validateExtraction({ ...validFields, dateOfBirth: { ...validFields.dateOfBirth, value: '2001-02-29' } }), MalformedOutputError)
  assert.throws(() => validateExtraction({ ...validFields, address: { ...validFields.address, status: 'found', value: '1 Main St', page: 1 } }), MalformedOutputError)
})

test('input parser enforces bounded text and sequential page markers', () => {
  assert.throws(() => parseDocumentPages('x'.repeat(MAX_DOCUMENT_CHARS + 1)), MalformedOutputError)
  assert.throws(() => parseDocumentPages('--- PAGE 2 ---\nName: Test'), MalformedOutputError)
  const fullPage = '😀'.repeat(MAX_DOCUMENT_CHARS)
  assert.equal(parseDocumentPages('--- Page 1 ---\n' + fullPage)[0].text, fullPage)
  assert.throws(() => parseDocumentPages('--- Page 1 ---\n' + fullPage + 'x'), MalformedOutputError)
})

test('mock extraction is deterministic and accurately identifies mock mode', async () => {
  const adapter = createMockAdapter()
  const text = '--- PAGE 1 ---\nName: Rahul K. Sharma\nDOB: 15 May 2001\nAddress: 1 Main Street'
  const first = await adapter.extract(text)
  const second = await adapter.extract(text)
  assert.deepEqual(first, second)
  assert.equal(first.fields.dateOfBirth.value, '2001-05-15')
  assert.equal(first.fields.address.quote, 'Address: 1 Main Street')
  assert.deepEqual(first.metadata, { analysisMode: 'mock', modelId: 'deterministic-mock', promptVersion: 'extract-v2-openai' })
})

test('mock represents absent and conflicting labelled fields without guessing', async () => {
  const result = await createMockAdapter().extract('--- PAGE 1 ---\nName: A Person\nDOB: 1 January 2000\n--- PAGE 2 ---\nDOB: 2 February 2000')
  assert.equal(result.fields.address.status, 'missing')
  assert.deepEqual(result.fields.dateOfBirth, { value: null, page: null, quote: null, status: 'ambiguous' })
})

test('mock extracts split labels with verbatim quotes and leaves ambiguous slash dates unresolved', async () => {
  const adapter = createMockAdapter()
  const source = 'Full Name\r\nJaya Example\r\nDate of Birth\r\n14/08/1998\r\nAddress\r\n24 Lake View Road'
  const { fields } = await adapter.extract(source)
  assert.equal(fields.fullName.value, 'Jaya Example')
  assert.equal(fields.dateOfBirth.value, '1998-08-14')
  assert.equal(fields.dateOfBirth.quote, 'Date of Birth\r\n14/08/1998')
  assert.equal(fields.address.value, '24 Lake View Road')
  const ambiguous = await adapter.extract(source.replace('14/08/1998', '04/08/1998'))
  assert.equal(ambiguous.fields.dateOfBirth.status, 'ambiguous')
})

test('live adapter returns live model and prompt metadata after structured output', async (t) => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'test-only'
  t.after(() => previous === undefined ? delete process.env.OPENAI_API_KEY : process.env.OPENAI_API_KEY = previous)
  const adapter = createOpenAIAdapter({ modelId: 'test-model', modelFactory: async () => ({ invoke: async () => validFields }) })
  const result = await adapter.extract('--- PAGE 1 ---\nName: Rahul K. Sharma')
  assert.deepEqual(result.metadata, { analysisMode: 'live', modelId: 'test-model', promptVersion: 'extract-v2-openai' })
})

test('live adapter exposes typed malformed, timeout and unavailable failures without provider details', async (t) => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'test-only'
  t.after(() => previous === undefined ? delete process.env.OPENAI_API_KEY : process.env.OPENAI_API_KEY = previous)
  const adapter = (invoke) => createOpenAIAdapter({ modelId: 'test-model', timeoutMs: 10, modelFactory: async () => ({ invoke }) })
  await assert.rejects(adapter(async () => ({ bad: true })).extract('Name: Test'), MalformedOutputError)
  await assert.rejects(adapter(() => new Promise(() => {})).extract('Name: Test'), ProviderTimeoutError)
  await assert.rejects(adapter(async () => { throw new Error('secret and raw payload must not escape') }).extract('Name: Test'), ProviderUnavailableError)
})

test('configured mock mode needs no API key and never labels itself live', async () => {
  const previous = process.env.OPENAI_API_KEY
  delete process.env.OPENAI_API_KEY
  try {
    const adapter = createConfiguredAdapter({ AI_MODE: 'mock' })
    const result = await adapter.extract('Name: Test Person')
    assert.equal(result.metadata.analysisMode, 'mock')
  } finally {
    if (previous !== undefined) process.env.OPENAI_API_KEY = previous
  }
})
