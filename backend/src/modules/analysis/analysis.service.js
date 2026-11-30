import { z } from 'zod'
import { inTransaction } from '../../../db/postgres.js'
import { declaredData, lockApplication, lockExpiredApplications, readCase } from '../applications/application.repository.js'
import { assertActiveActor, transitionApplication, transitionTarget } from '../applications/application-transition.js'
import {
  declaredFieldNames, isDatabaseText, requireActor, requireVersion, uuid, validateInput, versionSchema, WorkflowError,
} from '../applications/workflow-input.js'
import { documentExists, findDocument } from '../documents/document.repository.js'
import { hasReviewDecision } from '../review/review.repository.js'
import { expireRun, findLatestRun, findRunningRun, finishRun, insertIssues, insertRun, listIssues } from './analysis.repository.js'

const providerMetadata = z.object({
  mode: z.enum(['live', 'mock']),
  modelId: z.string().trim().min(1).max(200).refine(isDatabaseText).nullable().default(null),
  promptVersion: z.string().trim().min(1).max(100).refine(isDatabaseText),
}).refine(({ mode, modelId }) => mode === 'mock' || modelId)
const issueCode = z.string().max(80).regex(/^[A-Z][A-Z0-9_]*$/)
const evidence = z.strictObject({
  page: z.number().int().positive(),
  quote: z.string().min(1).max(2000).refine(isDatabaseText),
})
const policyOutcome = z.strictObject({
  status: z.enum(['CORRECTION_REQUIRED', 'MANUAL_REVIEW', 'READY_FOR_REVIEW']),
  extractedFields: z.unknown(),
  issues: z.array(z.strictObject({
    field: z.enum(declaredFieldNames).nullable(),
    code: issueCode,
    blocking: z.boolean(),
    evidence: evidence.nullable().optional(),
    action: issueCode.nullable().optional(),
  })).max(30),
}).refine(({ status, issues }) => status === 'READY_FOR_REVIEW' ? issues.length === 0 : issues.length > 0)
const versionInput = z.strictObject({ version: versionSchema })
const recoveryInput = z.strictObject({ limit: z.number().int().min(1).max(100).default(25) })
const retryableIssues = new Set(['AI_UNAVAILABLE', 'ANALYSIS_EXPIRED'])

function failure(reasonCode, code) {
  return {
    action: 'ANALYSIS_FAILED',
    status: 'MANUAL_REVIEW',
    runStatus: 'FAILED',
    reasonCode,
    issues: [{ field: null, code, blocking: true }],
  }
}

function validExtractionText(extraction) {
  return declaredFieldNames.every((field) => {
    const { value, quote } = extraction?.[field] ?? {}
    return [value, quote].every((item) => typeof item !== 'string' || isDatabaseText(item))
  })
}

async function extractWithDeadline(provider, documentText, schema, deadlineMs) {
  const controller = new AbortController()
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new WorkflowError('PROVIDER_TIMEOUT', 'Analysis provider deadline exceeded'))
      controller.abort()
    }, deadlineMs)
  })
  try {
    return await Promise.race([
      deadline,
      provider.extract(documentText, schema, { signal: controller.signal }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function recoverExpiredRun(db, application, run) {
  if (application.status !== 'ANALYZING') return application
  const active = run ?? await findRunningRun(db, application.id)
  if (!active || active.revision !== application.revision || !await expireRun(db, active.id)) return application

  await insertIssues(db, active.id, [{ field: null, code: 'ANALYSIS_EXPIRED', blocking: true }])
  return transitionApplication(db, application, 'ANALYSIS_EXPIRED', { reasonCode: 'ANALYSIS_EXPIRED' })
}

async function assertRetryAllowed(db, application) {
  if (application.status !== 'MANUAL_REVIEW') return
  const run = await findLatestRun(db, application.id, application.revision)
  const issues = run ? await listIssues(db, run.id) : []
  if (!run || !['FAILED', 'EXPIRED'].includes(run.run_status) || !issues.length
    || issues.some(({ issue_code }) => !retryableIssues.has(issue_code))
    || await hasReviewDecision(db, application.id, application.revision)) {
    throw new WorkflowError('INVALID_TRANSITION', 'This case requires reviewer action before reanalysis')
  }
}

export function createAnalysisService({
  pool, provider, extractionSchema, evaluate, policyVersion, providerDeadlineMs = 20000, leaseMs = 60000,
}) {
  const metadata = providerMetadata.parse(provider)
  if (typeof provider.extract !== 'function' || typeof extractionSchema?.safeParse !== 'function'
    || typeof evaluate !== 'function') {
    throw new TypeError('An extraction provider, extraction schema and policy evaluator are required')
  }
  const checkedPolicyVersion = z.string().trim().min(1).max(100).refine(isDatabaseText).parse(policyVersion)
  if (!Number.isInteger(providerDeadlineMs) || providerDeadlineMs < 1
    || !Number.isInteger(leaseMs) || leaseMs <= providerDeadlineMs || leaseMs > 300000) {
    throw new RangeError('The analysis lease must exceed the provider deadline')
  }

  async function claim(actor, id, version) {
    return inTransaction(pool, async (db) => {
      await assertActiveActor(db, actor)
      const current = await lockApplication(db, id, actor.id)
      const active = await findRunningRun(db, id)
      const recovered = await recoverExpiredRun(db, current, active)
      if (recovered.version !== current.version) return null
      requireVersion(current, version)
      if (active) throw new WorkflowError('ANALYSIS_ACTIVE', 'An analysis run is already in progress')
      transitionTarget(current, 'ANALYSIS_STARTED')
      await assertRetryAllowed(db, current)
      const declared = declaredData(current)
      if (!Object.values(declared).every(Boolean) || !await documentExists(db, id, current.revision)) {
        throw new WorkflowError('INVALID_INPUT', 'Complete the draft and upload a TXT document before analysis')
      }

      const runId = await insertRun(db, {
        ...metadata, applicationId: id, revision: current.revision, leaseMs,
        policyVersion: checkedPolicyVersion, declared,
      })
      const application = await transitionApplication(db, current, 'ANALYSIS_STARTED', { actorId: actor.id })
      return { runId, revision: application.revision, version: application.version, declared }
    })
  }

  async function execute(id, claimed) {
    const document = await findDocument(pool, id, claimed.revision)
    if (document?.parse_status !== 'PARSED') return failure('UNREADABLE_DOCUMENT', 'UNREADABLE_DOCUMENT')
    const pages = document.page_text
    const text = pages.map(({ page, text }) => `--- Page ${page} ---\n${text}`).join('\n\n')
    let extraction
    try {
      extraction = extractionSchema.safeParse(await extractWithDeadline(provider, text, extractionSchema, providerDeadlineMs))
    } catch (error) {
      const reason = ['PROVIDER_TIMEOUT', 'PROVIDER_MALFORMED_OUTPUT'].includes(error?.code)
        ? error.code : 'PROVIDER_UNAVAILABLE'
      return failure(reason, 'AI_UNAVAILABLE')
    }
    if (!extraction.success || !validExtractionText(extraction.data)) {
      return failure('PROVIDER_MALFORMED_OUTPUT', 'AI_UNAVAILABLE')
    }

    try {
      const outcome = policyOutcome.parse(await evaluate({ declared: claimed.declared, pages, extraction: extraction.data }))
      const extractedFields = extractionSchema.parse(outcome.extractedFields)
      if (!validExtractionText(extractedFields)) throw new Error('Invalid extraction text')
      return { ...outcome, extractedFields, action: 'ANALYSIS_COMPLETED', runStatus: 'COMPLETED' }
    } catch {
      return failure('POLICY_EVALUATION_FAILED', 'EXTRACTION_UNCERTAIN')
    }
  }

  async function finalize(actor, id, claimed, outcome) {
    return inTransaction(pool, async (db) => {
      const current = await lockApplication(db, id, actor.id)
      const active = await findRunningRun(db, id)
      if (current.status !== 'ANALYZING' || current.version !== claimed.version
        || current.revision !== claimed.revision || active?.id !== claimed.runId
        || active.revision !== claimed.revision) {
        return readCase(db, current, actor.role)
      }

      if (!await finishRun(db, claimed.runId, outcome)) {
        return readCase(db, await recoverExpiredRun(db, current, active), actor.role)
      }
      await insertIssues(db, claimed.runId, outcome.issues)
      const updated = await transitionApplication(db, current, outcome.action, {
        outcome: outcome.status,
        reasonCode: outcome.reasonCode,
      })
      return readCase(db, updated, actor.role)
    })
  }

  return {
    async analyze(actor, applicationId, input) {
      requireActor(actor, ['CUSTOMER'])
      const id = validateInput(uuid, applicationId)
      const { version } = validateInput(versionInput, input)
      const claimed = await claim(actor, id, version)
      if (!claimed) throw new WorkflowError('STALE_VERSION', 'The analysis lease expired. Reload the case and try again.')
      return finalize(actor, id, claimed, await execute(id, claimed))
    },
  }
}

export async function recoverExpiredAnalyses(pool, input = {}) {
  const { limit } = validateInput(recoveryInput, input)
  return inTransaction(pool, async (db) => {
    const applications = await lockExpiredApplications(db, limit)
    let recovered = 0
    for (const current of applications) {
      const result = await recoverExpiredRun(db, current)
      if (result.version !== current.version) recovered++
    }
    return recovered
  })
}
