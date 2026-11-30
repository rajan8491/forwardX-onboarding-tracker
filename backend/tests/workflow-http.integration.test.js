import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import bcrypt from 'bcrypt'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createPool } from '../db/postgres.js'
import { migrate } from '../db/migrate.js'
import { seedDemoAccounts } from '../db/seeds/demo.js'
import { createApp } from '../src/app.js'
import { readConfig } from '../src/config/env.js'
import { createWorkflow } from '../src/config/workflow.js'
import { createAccounts } from '../src/modules/auth/accounts.js'

const testUrl = process.env.TEST_DATABASE_URL
const schema = 'http_test_' + randomUUID().replaceAll('-', '')
const fields = { fullName: 'Alex Rivera', dateOfBirth: '2002-05-15', address: '12 Example Road' }
const source = 'Name: Alex Rivera\nDOB: 2001-05-15\nAddress: 12 Example Road'

describe.skipIf(!testUrl)('HTTP onboarding journey', () => {
  let control, pool, app, config, customer, reviewer, other, created
  const http = (method, path, token) => {
    const req = request(app)[method]('/api/v1' + path)
    return token ? req.auth(token, { type: 'bearer' }) : req
  }
  function mount(adapter) {
    app = createApp({ config, accounts: createAccounts(pool), workflow: createWorkflow(pool, config, adapter) })
  }
  beforeAll(async () => {
    control = createPool(testUrl)
    const { rows } = await control.query('SELECT current_database() AS name')
    if (rows[0].name !== 'onboardiq_test') throw new Error('A dedicated onboardiq_test database is required')
    await control.query('CREATE SCHEMA ' + schema)
    created = true
    const url = new URL(testUrl)
    url.searchParams.set('options', '-c search_path=' + schema)
    pool = createPool(url.href)
    await migrate(pool)
    const password = randomUUID()
    await seedDemoAccounts(pool, { customerPassword: password, reviewerPassword: password })
    await pool.query('INSERT INTO users (id,email,password_hash,role) VALUES ($1,$2,$3,$4)',
      [randomUUID(), 'other@example.test', await bcrypt.hash(password, 4), 'CUSTOMER'])
    config = readConfig({ DATABASE_URL: url.href, JWT_SECRET: randomUUID() })
    mount()
    const login = async email => (await http('post', '/auth/login').send({ email, password }).expect(200)).body.accessToken
    customer = await login('customer@example.test')
    reviewer = await login('reviewer@example.test')
    other = await login('other@example.test')
  }, 20000)
  beforeEach(() => mount())
  afterAll(async () => {
    await pool?.end()
    try { if (created) await control.query('DROP SCHEMA ' + schema + ' CASCADE') }
    finally { await control?.end() }
  })

  async function attach(declared = fields, text = source) {
    const { body: draft } = await http('post', '/applications', customer).send(declared).expect(201)
    const path = '/applications/' + draft.id
    const { body } = await http('post', path + '/document', customer)
      .field('version', String(draft.version)).attach('file', Buffer.from(text), 'source.txt').expect(200)
    return { path, version: body.version }
  }
  it('uploads a PDF and analyzes evidence on its second page', async () => {
    const { body: draft } = await http('post', '/applications', customer)
      .send({ fullName: 'Jaya Example', dateOfBirth: '1994-08-17', address: '24 Lake View Road' }).expect(201)
    const path = '/applications/' + draft.id
    const { body: uploaded } = await http('post', path + '/document', customer)
      .field('version', String(draft.version))
      .attach('file', fileURLToPath(new URL('./fixtures/supporting-document.pdf', import.meta.url))).expect(200)
    expect(uploaded.document).toMatchObject({ mediaType: 'application/pdf', pageCount: 2, parseStatus: 'PARSED' })
    const { body: analyzed } = await analyze(path, uploaded.version).expect(200)
    expect(analyzed.status).toBe('READY_FOR_REVIEW')
    const { body: inReview } = await decide(path, analyzed.version, 'MARK_UNDER_REVIEW').expect(200)
    const { body: discarded } = await decide(path, inReview.version, 'REJECT').expect(200)
    expect(discarded.status).toBe('REJECTED')
    expect((await http('get', path, customer).expect(200)).body.status).toBe('REJECTED')
  })

  const analyze = (path, version) => http('post', path + '/analyze', customer).send({ version })
  const decide = (path, version, action, extra = {}) => http('post', '/review' + path + '/decision', reviewer)
    .send({ version, action, reason: 'Checked the synthetic record.', ...extra })

  it('corrects a cited conflict, carries the document forward and approves the new revision', async () => {
    const { path, version } = await attach()
    const { body: conflict } = await analyze(path, version).expect(200)
    expect(conflict).toMatchObject({ status: 'CORRECTION_REQUIRED', analysisMode: 'mock',
      issues: [{ code: 'DOB_CONFLICT', evidence: { page: 1, quote: 'DOB: 2001-05-15' } }] })
    await http('patch', path, customer).send({ version, dateOfBirth: '2001-05-15' }).expect(409)
    const { body: edited } = await http('patch', path, customer)
      .send({ version: conflict.version, dateOfBirth: '2001-05-15' }).expect(200)
    const { body: ready } = await analyze(path, edited.version).expect(200)
    expect(ready).toMatchObject({ status: 'READY_FOR_REVIEW', revision: conflict.revision + 1, issues: [] })
    expect(ready).not.toHaveProperty('extractedFields')
    const { body: queue } = await http('get', '/review/applications?status=READY_FOR_REVIEW&limit=10&offset=0', reviewer).expect(200)
    expect(queue.items.map(item => item.id)).toContain(ready.id)
    const { body: detail } = await http('get', path, reviewer).expect(200)
    expect(detail.extractedFields.fullName.value).toBe(fields.fullName)
    expect(detail.policyVersion).toBe('validation-v1')
    await http('post', '/review' + path + '/decision', customer)
      .send({ version: ready.version, action: 'MARK_UNDER_REVIEW', reason: 'Start reviewing.' }).expect(403)
    const { body: inReview } = await decide(path, ready.version, 'MARK_UNDER_REVIEW').expect(200)
    expect(inReview.status).toBe('UNDER_REVIEW')
    expect(inReview.timeline.at(-1).status).toBe('UNDER_REVIEW')
    const { body: customerCase } = await http('get', path, customer).expect(200)
    expect(customerCase.status).toBe('UNDER_REVIEW')
    const { body: reviewQueue } = await http('get', '/review/applications?status=UNDER_REVIEW', reviewer).expect(200)
    expect(reviewQueue.items.some(item => item.id === inReview.id)).toBe(true)
    await decide(path, ready.version, 'APPROVE').expect(409)
    const { body: approved } = await decide(path, inReview.version, 'APPROVE').expect(200)
    expect(approved.timeline.at(-1).status).toBe('APPROVED')
    expect(approved.reviewDecisions.at(-1).action).toBe('APPROVE')
  })

  it('retains independent source and original quote for a reviewer resolution', async () => {
    const { path, version } = await attach({ ...fields, fullName: 'Alex Michael Rivera', dateOfBirth: '2001-05-15' },
      source.replace('Alex Rivera', 'Alex M. Rivera'))
    const { body } = await analyze(path, version).expect(200)
    expect(body.issues[0].code).toBe('NAME_AMBIGUOUS')
    const ref = { issueId: body.issues[0].id, sourceRef: 'synthetic-register/44' }
    await decide(path, body.version, 'RESOLVE_AMBIGUITY', { evidenceReferences: [{ issueId: ref.issueId, ...body.issues[0].evidence }] }).expect(400)
    const { body: resolved } = await decide(path, body.version, 'RESOLVE_AMBIGUITY', { verifiedEvidence: [ref] }).expect(200)
    expect(resolved.status).toBe('READY_FOR_REVIEW')
    expect(resolved.issues[0].verifiedEvidence).toEqual({ sourceRef: ref.sourceRef, ...body.issues[0].evidence })
    expect((await http('get', path, customer).expect(200)).body.issues[0]).not.toHaveProperty('verifiedEvidence')
  })

  it('enforces ownership and roles across JSON and multipart routes', async () => {
    const { path, version } = await attach()
    await http('get', path).expect(401)
    await http('get', path, other).expect(404)
    await http('patch', path, other).send({ version, fullName: 'Different' }).expect(404)
    await http('post', path + '/document', other).field('version', String(version)).attach('file', Buffer.from(source), 'x.txt').expect(404)
    await analyze(path, version).expect(200)
    await http('post', path + '/analyze', other).send({ version }).expect(404)
    await http('get', '/applications?limit=1&offset=0', other).expect(200, { items: [], limit: 1, offset: 0 })
    await http('get', '/applications?limit=1.1', customer).expect(400)
    await http('get', '/review/applications', customer).expect(403)
    await http('post', '/review' + path + '/decision', customer).send({ version, action: 'APPROVE', reason: 'Test' }).expect(403)
    await http('post', path + '/document', reviewer).expect(403)
  })

  it('clears an optional draft field from the browser form', async () => {
    const { path, version } = await attach()
    const { body } = await http('patch', path, customer).send({ version, address: '' }).expect(200)
    expect(body.address).toBeNull()
    await analyze(path, body.version).expect(400)
  })

  it('persists provider failure for manual review and supports an eligible retry', async () => {
    const { path, version } = await attach({ ...fields, dateOfBirth: '2001-05-15' })
    mount({ extract: async () => { throw Object.assign(new Error('private provider details'), { code: 'AI_TIMEOUT' }) } })
    const { body } = await analyze(path, version).expect(200)
    expect(body).toMatchObject({ status: 'MANUAL_REVIEW', canRetryAnalysis: true, issues: [{ code: 'AI_UNAVAILABLE' }] })
    expect(JSON.stringify(body)).not.toContain('private provider details')
    mount()
    expect((await analyze(path, body.version).expect(200)).body.status).toBe('READY_FOR_REVIEW')
  })
})
