import { z } from 'zod'
import { createAnalysisService } from '../modules/analysis/analysis.service.js'
import { createConfiguredAdapter } from '../modules/analysis/adapters/openai.adapter.js'
import { EXTRACTION_PROMPT_VERSION, extractionJsonSchema, validateExtraction } from '../modules/analysis/extraction.schema.js'
import { createApplicationService } from '../modules/applications/application.service.js'
import { WorkflowError } from '../modules/applications/workflow-input.js'
import { createDocumentService } from '../modules/documents/document.service.js'
import { createReviewService } from '../modules/review/review.service.js'
import { validateOnboarding } from '../modules/validation/index.js'

const policyVersion = 'validation-v1'
const extractionSchema = z.unknown().transform((value, ctx) => {
  try {
    return validateExtraction(value)
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Invalid extracted fields' })
    return z.NEVER
  }
})

function evaluate(input) {
  const result = validateOnboarding({ ...input, parseStatus: 'parsed' })
  if (result.policyVersion !== policyVersion) throw new Error('Unexpected validation policy version')
  const extractedFields = {}
  for (const [name, field] of Object.entries(input.extraction)) {
    const support = result.evidence[name]?.status
    extractedFields[name] = support === 'supported' ? field : {
      status: support === 'missing' ? 'missing' : 'ambiguous', value: null, page: null, quote: null,
    }
  }
  return {
    status: result.outcome, extractedFields,
    issues: result.issues.map(({ code, field, blocking, evidence, action }) =>
      ({ code, field, blocking, evidence, action })),
  }
}

export function createWorkflow(pool, config, adapter = createConfiguredAdapter(config)) {
  const provider = {
    mode: config.AI_MODE,
    modelId: config.AI_MODE === 'mock' ? 'deterministic-mock' : config.OPENAI_MODEL,
    promptVersion: EXTRACTION_PROMPT_VERSION,
    async extract(text) {
      try {
        const { fields, metadata } = await adapter.extract(text, extractionJsonSchema)
        if (metadata.analysisMode !== this.mode || metadata.modelId !== this.modelId ||
          metadata.promptVersion !== this.promptVersion) {
          throw new WorkflowError('PROVIDER_MALFORMED_OUTPUT', 'Unexpected provider metadata')
        }
        return fields
      } catch (error) {
        if (error.code === 'AI_TIMEOUT') throw new WorkflowError('PROVIDER_TIMEOUT', 'Analysis timed out')
        if (error.code === 'AI_MALFORMED_OUTPUT') throw new WorkflowError('PROVIDER_MALFORMED_OUTPUT', 'Invalid extraction')
        throw error
      }
    },
  }
  return {
    applications: createApplicationService({ pool }),
    documents: createDocumentService({ pool }),
    analysis: createAnalysisService({
      pool, provider, extractionSchema, evaluate, policyVersion, providerDeadlineMs: config.AI_PROVIDER_TIMEOUT_MS,
    }),
    reviews: createReviewService({ pool }),
  }
}
