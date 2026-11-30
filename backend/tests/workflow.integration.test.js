import bcrypt from 'bcrypt'
import express from 'express'
import request from 'supertest'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { migrate } from '../db/migrate.js'
import { createPool, inTransaction } from '../db/postgres.js'
import { resetDemo, seedDemoAccounts } from '../db/seeds/demo.js'
import { createAnalysisService, recoverExpiredAnalyses } from '../src/modules/analysis/analysis.service.js'
import { createApplicationService } from '../src/modules/applications/application.service.js'
import { createDocumentService, parseTxt } from '../src/modules/documents/document.service.js'
import { uploadDocument } from '../src/modules/documents/document.upload.js'
import { createReviewService } from '../src/modules/review/review.service.js'

const testUrl = process.env.TEST_DATABASE_URL
const schemaName = `onboardiq_test_${randomUUID().replaceAll('-', '')}`
const declared = { fullName: 'Jaya Example', dateOfBirth: '2001-05-15', address: '17 Fictional Way' }
const evidence = {
  fullName: { page: 1, quote: 'Name: Jaya Example' },
  dateOfBirth: { page: 1, quote: 'DOB: 2001-05-15' },
  address: { page: 1, quote: 'Address: 17 Fictional Way' },
}
const txt = Object.values(evidence).map(({ quote }) => quote).join('\n')
const extraction = {
  fullName: { ...evidence.fullName, status: 'found', value: declared.fullName },
  dateOfBirth: { ...evidence.dateOfBirth, status: 'found', value: declared.dateOfBirth },
  address: { ...evidence.address, status: 'found', value: declared.address },
}
const extractedField = z.strictObject({
  value: z.string(), status: z.literal('found'), page: z.number(), quote: z.string(),
})
const extractionSchema = z.strictObject({ fullName: extractedField, dateOfBirth: extractedField, address: extractedField })
const dob = {
  field: 'dateOfBirth', code: 'DOB_CONFLICT', blocking: true,
  action: 'CONFIRM_AND_CORRECT', evidence: evidence.dateOfBirth,
}
const name = { field: 'fullName', code: 'NAME_AMBIGUOUS', blocking: true, evidence: evidence.fullName }
const cleanPolicy = ({ extraction }) => ({ status: 'READY_FOR_REVIEW', extractedFields: extraction, issues: [] })
const policy = (status, issues) => ({ extraction }) => ({ status, extractedFields: extraction, issues })
const mockProvider = { mode: 'mock', promptVersion: 'fixture-v1', extract: async () => extraction }
const invalid = (code) => expect.objectContaining({ code })

describe.skipIf(!testUrl)('PostgreSQL onboarding workflow', () => {
  let control
  let pool
  let schemaCreated = false
  let applied
  let customer
  let other
  let reviewer
  let applications
  let documents
  let reviews
  const passwords = {
    customerPassword: randomUUID(),
    reviewerPassword: randomUUID(),
  }

  const service = (options) => createAnalysisService({
    pool, provider: mockProvider, extractionSchema, evaluate: cleanPolicy,
    policyVersion: 'test-policy-v1', ...options,
  })

  async function draftWithDocument(fields = declared, text = txt) {
    const draft = await applications.create(customer, fields)
    return documents.upload(customer, draft.id, {
      version: draft.version,
      document: parseTxt({ buffer: Buffer.from(text), originalname: 'evidence.txt', mimetype: 'text/plain' }),
    })
  }

  async function ready() {
    const draft = await draftWithDocument()
    return service().analyze(customer, draft.id, { version: draft.version })
  }

  function heldProvider() {
    let resolve
    let started
    const response = new Promise((done) => { resolve = done })
    const startedPromise = new Promise((done) => { started = done })
    const provider = { ...mockProvider, extract: vi.fn(() => { started(); return response }) }
    return { provider, started: startedPromise, complete: () => resolve(extraction) }
  }

  function verifyAmbiguity(item) {
    return { issueId: item.id, ...evidence.fullName }
  }

  async function forceExpiry(id) {
    await pool.query(`
      UPDATE analysis_runs SET lease_expires_at = clock_timestamp() - interval '1 second'
      WHERE application_id = $1 AND run_status = 'RUNNING'
    `, [id])
  }

  beforeAll(async () => {
    control = createPool(testUrl)
    const { rows: [{ name }] } = await control.query('SELECT current_database() AS name')
    if (name !== 'onboardiq_test') throw new Error('TEST_DATABASE_URL must point to onboardiq_test')
    // The identifier is generated exclusively from a local UUID.
    await control.query(`CREATE SCHEMA ${schemaName}`)
    schemaCreated = true
    const url = new URL(testUrl)
    url.searchParams.set('options', `-c search_path=${schemaName}`)
    pool = createPool(url.href)
    applied = await migrate(pool)
    const accounts = await seedDemoAccounts(pool, passwords)
    customer = accounts[0]
    reviewer = accounts[1]
    other = { id: randomUUID(), role: 'CUSTOMER' }
    await pool.query('INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4)',
      [other.id, 'other@example.test', await bcrypt.hash(randomUUID(), 4), other.role])
    applications = createApplicationService({ pool })
    documents = createDocumentService({ pool })
    reviews = createReviewService({ pool })
  }, 20000)

  afterAll(async () => {
    try {
      await pool?.end()
      if (schemaCreated) await control.query(`DROP SCHEMA ${schemaName} CASCADE`)
    } finally {
      await control?.end()
    }
  })

  it('applies versioned migrations on an empty schema and records each migration once', async () => {
    expect(applied).toEqual(['001_onboarding.sql', '002_workflow_indexes.sql', '003_employer_review.sql'])
    expect(await migrate(pool)).toEqual([])
    const { rows } = await pool.query(`
      SELECT tablename FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename
    `)
    expect(rows.map(({ tablename }) => tablename)).toEqual([
      'analysis_runs', 'applications', 'audit_events', 'documents', 'exceptions',
      'review_decisions', 'schema_migrations', 'users',
    ])
    await expect(pool.query('INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4)',
      [randomUUID(), 'invalid@example.test', 'unused', 'ADMIN'])).rejects.toMatchObject({ code: '23514' })
  })

  it('seeds reproducible accounts with bcrypt hashes and refuses demo reset on the test database', async () => {
    expect(await seedDemoAccounts(pool, passwords)).toEqual([customer, reviewer])
    const { rows } = await pool.query('SELECT password_hash, role FROM users WHERE id = ANY($1::uuid[])',
      [[customer.id, reviewer.id]])
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      const password = row.role === 'CUSTOMER' ? passwords.customerPassword : passwords.reviewerPassword
      expect(await bcrypt.compare(password, row.password_hash)).toBe(true)
    }
    await expect(resetDemo(pool)).rejects.toThrow('A dedicated OnboardIQ database is required')
  })

  it('creates and retrieves an incomplete customer draft and lists just the customer’s applications', async () => {
    const draft = await applications.create(customer, { dateOfBirth: declared.dateOfBirth })
    await applications.create(other, declared)
    const detail = await applications.get(customer, draft.id)
    expect(detail).toMatchObject({
      id: draft.id, status: 'DRAFT', revision: 1, version: 1, dateOfBirth: declared.dateOfBirth,
      fullName: null, address: null, issues: [], document: null,
      timeline: [{ action: 'APPLICATION_CREATED', revision: 1 }],
    })
    const list = await applications.list(customer, { limit: 1 })
    expect(list).toMatchObject({ items: [{ id: draft.id }], limit: 1, offset: 0 })
    expect(detail.timeline[0]).not.toHaveProperty('actorId')
    await expect(applications.create(customer, { dateOfBirth: '2025-02-29' })).rejects.toThrow(invalid('INVALID_INPUT'))
  })

  it('denies cross-customer reads, edits, uploads and analysis', async () => {
    const draft = await draftWithDocument()
    const parsed = parseTxt({ buffer: Buffer.from(txt), originalname: 'evidence.txt', mimetype: 'text/plain' })
    await expect(applications.get(other, draft.id)).rejects.toThrow(invalid('APPLICATION_NOT_FOUND'))
    await expect(applications.update(other, draft.id, { version: draft.version, address: 'Zero' }))
      .rejects.toThrow(invalid('APPLICATION_NOT_FOUND'))
    await expect(documents.upload(other, draft.id, { version: draft.version, document: parsed }))
      .rejects.toThrow(invalid('APPLICATION_NOT_FOUND'))
    await expect(service().analyze(other, draft.id, { version: draft.version }))
      .rejects.toThrow(invalid('APPLICATION_NOT_FOUND'))
    expect((await applications.get(customer, draft.id)).version).toBe(draft.version)
  })

  it('stores a TXT revision and limits page text to the reviewer projection', async () => {
    const application = await applications.create(customer, declared)
    const app = express()
    app.post('/:id/document', uploadDocument, async (req, res) => {
      res.json(await documents.upload(customer, req.params.id, {
        version: req.body.version, document: req.document,
      }))
    })
    const { body: draft } = await request(app).post(`/${application.id}/document`)
      .field('version', String(application.version)).attach('file', Buffer.from(txt), 'evidence.txt').expect(200)
    expect(draft).toMatchObject({
      revision: 2, version: 2,
      document: { revision: 2, mediaType: 'text/plain', parseStatus: 'PARSED', pageCount: 1 },
    })
    expect(draft.document).not.toHaveProperty('pages')
    const review = await applications.get(reviewer, draft.id)
    expect(review.document.pages).toEqual([{ page: 1, text: txt }])
    expect(review.timeline.at(-1)).toMatchObject({ action: 'DOCUMENT_UPLOADED', actorId: customer.id })
  })

  it('persists unreadable TXT and routes it to manual review without calling the provider', async () => {
    const draft = await draftWithDocument(declared, ' \n\t')
    expect(draft.document).toMatchObject({ parseStatus: 'UNREADABLE', pageCount: 0 })
    const extract = vi.fn(mockProvider.extract)
    const result = await service({ provider: { ...mockProvider, extract } }).analyze(customer, draft.id, { version: draft.version })
    expect(extract).not.toHaveBeenCalled()
    expect(result).toMatchObject({ status: 'MANUAL_REVIEW', issues: [{ code: 'UNREADABLE_DOCUMENT', blocking: true }] })
    await expect(service().analyze(customer, draft.id, { version: result.version }))
      .rejects.toThrow(invalid('INVALID_TRANSITION'))
  })

  it('copies parsed evidence forward on a form-only edit and invalidates the previous analysis', async () => {
    const draft = await draftWithDocument({ ...declared, dateOfBirth: '2002-05-15' })
    const analysis = service({ evaluate: policy('CORRECTION_REQUIRED', [dob]) })
    const conflict = await analysis.analyze(customer, draft.id, { version: draft.version })
    expect(conflict).toMatchObject({
      status: 'CORRECTION_REQUIRED', version: 4, revision: 2, analysisMode: 'mock',
      issues: [{ code: 'DOB_CONFLICT', declared: '2002-05-15', extracted: '2001-05-15', blocking: true }],
    })
    const corrected = await applications.update(customer, draft.id, { version: conflict.version, dateOfBirth: declared.dateOfBirth })
    expect(corrected).toMatchObject({ status: 'DRAFT', revision: 3, version: 5, issues: [], document: { pageCount: 1 } })
    expect(corrected).not.toHaveProperty('analysisMode')
    expect(corrected.document.id).not.toBe(draft.document.id)
    const { rows: [older, newer] } = await pool.query(
      'SELECT sha256, page_text FROM documents WHERE application_id = $1 ORDER BY revision', [draft.id],
    )
    expect(newer).toEqual(older)
    const { rows } = await pool.query('SELECT revision, run_status FROM analysis_runs WHERE application_id = $1', [draft.id])
    expect(rows).toEqual([{ revision: 2, run_status: 'COMPLETED' }])
    await expect(reviews.decide(reviewer, draft.id, { version: corrected.version, action: 'APPROVE', reason: 'Checked' }))
      .rejects.toThrow(invalid('INVALID_TRANSITION'))
    const reanalyzed = await service().analyze(customer, draft.id, { version: corrected.version })
    const approved = await reviews.decide(reviewer, draft.id, { version: reanalyzed.version, action: 'APPROVE', reason: 'Checked' })
    expect(approved).toMatchObject({ status: 'APPROVED', revision: corrected.revision })
  })

  it('rejects stale updates and preserves the accepted revision', async () => {
    const draft = await applications.create(customer, declared)
    const next = await applications.update(customer, draft.id, { version: draft.version, address: '2 Demo Lane' })
    await expect(applications.update(customer, draft.id, { version: draft.version, address: '3 Demo Lane' }))
      .rejects.toThrow(invalid('STALE_VERSION'))
    expect(await applications.get(customer, draft.id)).toMatchObject({ address: next.address, revision: 2, version: 2 })
    const same = await applications.update(customer, draft.id, { version: next.version, address: next.address })
    expect(same).toMatchObject({ revision: next.revision, version: next.version })
  })

  it('allows exactly one concurrent claim and releases the connection before the provider runs', async () => {
    const draft = await draftWithDocument()
    const held = heldProvider()
    const workflow = service({ provider: held.provider })
    const first = workflow.analyze(customer, draft.id, { version: draft.version })
    try {
      await Promise.race([held.started, first])
      expect(pool.idleCount).toBe(pool.totalCount)
      await expect(workflow.analyze(customer, draft.id, { version: draft.version })).rejects.toThrow(invalid('STALE_VERSION'))
      const active = await applications.get(customer, draft.id)
      expect(active).toMatchObject({ status: 'ANALYZING', version: draft.version + 1 })
      await expect(workflow.analyze(customer, draft.id, { version: active.version })).rejects.toThrow(invalid('ANALYSIS_ACTIVE'))
      await expect(pool.query(`
        INSERT INTO analysis_runs (
          id, application_id, revision, run_status, lease_expires_at, mode, prompt_version, policy_version, declared_snapshot
        )
        SELECT $1, application_id, revision, run_status, lease_expires_at, mode, prompt_version, policy_version, declared_snapshot
        FROM analysis_runs WHERE application_id = $2
      `, [randomUUID(), draft.id])).rejects.toMatchObject({ code: '23505' })
      expect(held.provider.extract).toHaveBeenCalledTimes(1)
      expect(held.provider.extract.mock.calls[0][0]).toBe(`--- Page 1 ---\n${txt}`)
    } finally {
      held.complete()
      await first
    }
    expect(await first).toMatchObject({ status: 'READY_FOR_REVIEW', version: draft.version + 2 })
  })

  it('persists a typed provider timeout, aborts the call and allows an untouched technical case to retry', async () => {
    const draft = await draftWithDocument()
    const extract = vi.fn((_text, _schema, { signal }) => new Promise((resolve) => {
      signal.addEventListener('abort', resolve, { once: true })
    }))
    const timeout = await service({ provider: { ...mockProvider, extract }, providerDeadlineMs: 20 }).analyze(customer,
      draft.id, { version: draft.version })
    expect(extract.mock.calls[0][2].signal.aborted).toBe(true)
    expect(timeout).toMatchObject({ status: 'MANUAL_REVIEW', issues: [{ code: 'AI_UNAVAILABLE', blocking: true }] })
    expect(timeout.timeline.at(-1)).toMatchObject({ action: 'ANALYSIS_FAILED', reasonCode: 'PROVIDER_TIMEOUT' })
    expect(await service().analyze(customer, draft.id, { version: timeout.version })).toMatchObject({
      status: 'READY_FOR_REVIEW', revision: draft.revision, issues: [],
    })
  })

  it('routes malformed provider output and disallows a policy-issued final decision', async () => {
    const malformed = await draftWithDocument()
    const failed = await service({ provider: { ...mockProvider, extract: async () => ({ raw: 'provider string' }) } })
      .analyze(customer, malformed.id, { version: malformed.version })
    expect(failed.timeline.at(-1)).toMatchObject({ reasonCode: 'PROVIDER_MALFORMED_OUTPUT' })
    expect(JSON.stringify(failed)).not.toContain('provider string')
    const draft = await draftWithDocument()
    const result = await service({ evaluate: policy('APPROVED', []) }).analyze(customer, draft.id, { version: draft.version })
    expect(result).toMatchObject({ status: 'MANUAL_REVIEW', issues: [{ code: 'EXTRACTION_UNCERTAIN' }] })
  })

  it('classifies otherwise shaped extraction with invalid database text as malformed provider output', async () => {
    const draft = await draftWithDocument()
    const extract = async () => ({ ...extraction, address: { ...extraction.address, value: 'Invalid\0text' } })
    const result = await service({ provider: { ...mockProvider, extract } })
      .analyze(customer, draft.id, { version: draft.version })
    expect(result).toMatchObject({ status: 'MANUAL_REVIEW', issues: [{ code: 'AI_UNAVAILABLE' }] })
    expect(result.timeline.at(-1).reasonCode).toBe('PROVIDER_MALFORMED_OUTPUT')
  })

  it('recovers an expired run and discards its late result after a new run completes', async () => {
    const draft = await draftWithDocument()
    const held = heldProvider()
    const first = service({ provider: held.provider }).analyze(customer, draft.id, { version: draft.version })
    let recovered
    try {
      await Promise.race([held.started, first])
      await forceExpiry(draft.id)
      expect(await recoverExpiredAnalyses(pool, { limit: 1 })).toBe(1)
      const expired = await applications.get(customer, draft.id)
      expect(expired).toMatchObject({ status: 'MANUAL_REVIEW', issues: [{ code: 'ANALYSIS_EXPIRED' }] })
      expect(expired.timeline.at(-1)).toMatchObject({ action: 'ANALYSIS_EXPIRED' })
      recovered = await service().analyze(customer, draft.id, { version: expired.version })
      expect(recovered).toMatchObject({ status: 'READY_FOR_REVIEW', issues: [] })
    } finally {
      held.complete()
      await first
    }
    expect(await first).toEqual(recovered)
    const { rows } = await pool.query('SELECT run_status FROM analysis_runs WHERE application_id = $1 ORDER BY created_at', [draft.id])
    expect(rows).toEqual([{ run_status: 'EXPIRED' }, { run_status: 'COMPLETED' }])
  })

  it('recovers an expired run when a customer polls the case', async () => {
    const draft = await draftWithDocument()
    const held = heldProvider()
    const running = service({ provider: held.provider }).analyze(customer, draft.id, { version: draft.version })
    try {
      await Promise.race([held.started, running])
      await forceExpiry(draft.id)
      expect(await applications.get(customer, draft.id)).toMatchObject({ status: 'MANUAL_REVIEW' })
    } finally {
      held.complete()
      await running
    }
    expect(await running).toMatchObject({ status: 'MANUAL_REVIEW', version: draft.version + 2 })
  })

  it('makes an abandoned run visible when the reviewer loads the manual-review queue', async () => {
    const draft = await draftWithDocument()
    const held = heldProvider()
    const running = service({ provider: held.provider }).analyze(customer, draft.id, { version: draft.version })
    try {
      await Promise.race([held.started, running])
      await forceExpiry(draft.id)
      const queue = await reviews.list(reviewer, { status: 'MANUAL_REVIEW' })
      expect(queue.items).toContainEqual(expect.objectContaining({ id: draft.id, status: 'MANUAL_REVIEW' }))
    } finally {
      held.complete()
      await running
    }
    expect(await running).toMatchObject({ status: 'MANUAL_REVIEW', version: draft.version + 2 })
  })

  it('keeps both blockers on mixed cases and prevents approval or ambiguity resolution', async () => {
    const draft = await draftWithDocument({ ...declared, dateOfBirth: '2002-05-15' })
    const result = await service({ evaluate: policy('MANUAL_REVIEW', [name, dob]) })
      .analyze(customer, draft.id, { version: draft.version })
    const ambiguity = result.issues.find(({ code }) => code === 'NAME_AMBIGUOUS')
    await expect(reviews.decide(reviewer, draft.id, { version: result.version, action: 'APPROVE', reason: 'Reviewed' }))
      .rejects.toThrow(invalid('INVALID_TRANSITION'))
    await expect(reviews.decide(reviewer, draft.id, {
      version: result.version, action: 'RESOLVE_AMBIGUITY', reason: 'Verified evidence',
      evidenceReferences: [verifyAmbiguity(ambiguity)],
    })).rejects.toThrow(invalid('BLOCKING_ISSUES'))
    const corrected = await reviews.decide(reviewer, draft.id, {
      version: result.version, action: 'REQUEST_CORRECTION', reason: 'Correct the date of birth.',
    })
    expect(corrected.status).toBe('CORRECTION_REQUIRED')
    expect(corrected.issues).toHaveLength(2)
    expect(corrected.issues.every((issue) => issue.blocking && issue.resolutionStatus === 'OPEN')).toBe(true)
    expect(corrected.timeline.at(-1).action).toBe('CORRECTION_REQUESTED')
  })

  it('checks persisted blockers even when the current status is ready for review', async () => {
    const draft = await draftWithDocument({ ...declared, dateOfBirth: '2002-05-15' })
    const conflict = await service({ evaluate: policy('CORRECTION_REQUIRED', [dob]) })
      .analyze(customer, draft.id, { version: draft.version })
    await pool.query("UPDATE applications SET status = 'READY_FOR_REVIEW' WHERE id = $1", [draft.id])
    await expect(reviews.decide(reviewer, draft.id, { version: conflict.version, action: 'APPROVE', reason: 'Reviewed' }))
      .rejects.toThrow(invalid('BLOCKING_ISSUES'))
    expect((await applications.get(reviewer, draft.id)).reviewDecisions).toEqual([])
  })

  it('requires reviewer-verified references from the current document before resolving a name ambiguity', async () => {
    const draft = await draftWithDocument()
    const manual = await service({ evaluate: policy('MANUAL_REVIEW', [name]) })
      .analyze(customer, draft.id, { version: draft.version })
    const decision = { version: manual.version, action: 'RESOLVE_AMBIGUITY', reason: 'Verified name against the demo source.' }
    await expect(reviews.decide(reviewer, draft.id, {
      ...decision, evidenceReferences: [{ issueId: manual.issues[0].id, ...evidence.address }],
    })).rejects.toThrow(invalid('INVALID_EVIDENCE'))
    const resolved = await reviews.decide(reviewer, draft.id, {
      ...decision, evidenceReferences: [verifyAmbiguity(manual.issues[0])],
    })
    expect(resolved).toMatchObject({
      status: 'READY_FOR_REVIEW', issues: [{ resolutionStatus: 'RESOLVED', verifiedEvidence: evidence.fullName }],
      reviewDecisions: [{ action: 'RESOLVE_AMBIGUITY', reason: decision.reason, reviewerId: reviewer.id }],
    })
    const approved = await reviews.decide(reviewer, draft.id, {
      version: resolved.version, action: 'APPROVE', reason: 'Required evidence was reviewed.',
    })
    expect(approved.status).toBe('APPROVED')
  })

  it('rejects stale or unauthorized review and atomically records a valid decision and its audit event', async () => {
    const result = await ready()
    const decision = { version: result.version, action: 'APPROVE', reason: 'All checks have passed.' }
    await expect(reviews.decide(customer, result.id, decision)).rejects.toThrow(invalid('FORBIDDEN'))
    await expect(reviews.decide(reviewer, result.id, { ...decision, version: result.version - 1 }))
      .rejects.toThrow(invalid('STALE_VERSION'))
    const approved = await reviews.decide(reviewer, result.id, decision)
    expect(approved).toMatchObject({
      status: 'APPROVED', version: result.version + 1, revision: result.revision,
      reviewDecisions: [{ action: 'APPROVE', reviewerId: reviewer.id, reason: decision.reason }],
    })
    expect(approved.timeline.at(-1)).toMatchObject({
      actorId: reviewer.id, action: 'APPLICATION_APPROVED', revision: result.revision,
      oldStatus: 'READY_FOR_REVIEW', newStatus: 'APPROVED',
    })
    expect(JSON.stringify(approved.timeline)).not.toContain(decision.reason)
  })

  it('paginates the reviewer queue and makes rejection terminal', async () => {
    const result = await ready()
    const { items, limit, offset } = await reviews.list(reviewer, { status: 'READY_FOR_REVIEW', limit: 1 })
    expect({ items, limit, offset }).toMatchObject({
      items: [{ id: result.id, status: 'READY_FOR_REVIEW' }], limit: 1, offset: 0,
    })
    await expect(reviews.list(reviewer, { limit: 101 })).rejects.toThrow(invalid('INVALID_INPUT'))
    const rejected = await reviews.decide(reviewer, result.id, { version: result.version, action: 'REJECT', reason: 'Demo rejection' })
    expect(rejected.status).toBe('REJECTED')
    await expect(reviews.decide(reviewer, result.id, { version: rejected.version, action: 'APPROVE', reason: 'Changed mind' }))
      .rejects.toThrow(invalid('INVALID_TRANSITION'))
  })

  it('rolls back audit-write failures in analysis and review and releases checked-out connections', async () => {
    const result = await ready()
    const draft = await draftWithDocument()
    await pool.query(`
      ALTER TABLE audit_events ADD CONSTRAINT test_audit_failure
      CHECK (action NOT IN ('APPLICATION_APPROVED', 'ANALYSIS_COMPLETED')) NOT VALID
    `)
    try {
      const decision = { version: result.version, action: 'APPROVE', reason: 'Reviewed' }
      await expect(reviews.decide(reviewer, result.id, decision)).rejects.toMatchObject({ code: '23514' })
      await expect(service({ evaluate: policy('CORRECTION_REQUIRED', [dob]) })
        .analyze(customer, draft.id, { version: draft.version })).rejects.toMatchObject({ code: '23514' })
      expect(pool.idleCount).toBe(pool.totalCount)
      expect(await applications.get(reviewer, result.id)).toMatchObject({
        status: 'READY_FOR_REVIEW', version: result.version, reviewDecisions: [],
      })
      expect(await applications.get(customer, draft.id)).toMatchObject({ status: 'ANALYZING', issues: [] })
      const { rows: [run] } = await pool.query('SELECT run_status, extracted_fields FROM analysis_runs WHERE application_id = $1', [draft.id])
      expect(run).toEqual({ run_status: 'RUNNING', extracted_fields: null })
    } finally {
      await pool.query('ALTER TABLE audit_events DROP CONSTRAINT test_audit_failure')
    }
    const marker = new Error('Synthetic transaction failure')
    await expect(inTransaction(pool, async () => { throw marker })).rejects.toBe(marker)
    expect(pool.idleCount).toBe(pool.totalCount)
  })
})
