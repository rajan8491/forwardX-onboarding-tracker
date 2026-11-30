import { createConfiguredAdapter } from './adapters/openai.adapter.js'
import { extractionJsonSchema, validateExtraction } from './extraction.schema.js'
import { validateEvidence } from '../validation/evidence.js'
import { createAnalysisRepository } from './analysis.repository.js'

function formatPages(pages) {
  return pages.map(({page,text}) => `--- PAGE ${page} ---\n${text}`).join('\n')
}

function routeIssues(issues) {
  if (issues.some((issue) => ['NAME_AMBIGUOUS','EXTRACTION_UNCERTAIN'].includes(issue.code))) return 'MANUAL_REVIEW'
  if (issues.length) return 'CORRECTION_REQUIRED'
  return 'READY_FOR_REVIEW'
}

export function createAnalysisService({ pool,adapter = createConfiguredAdapter() }) {
  const repository = createAnalysisRepository(pool)
  return {
    async analyze({ applicationId,customerId,version }) {
      const mode = adapter.mode || (process.env.AI_MODE === 'mock' ? 'mock' : 'live')
      const claim = await repository.claim({ applicationId,customerId,version,mode })
      if (claim.error) return claim
      const declared = {
        fullName:claim.application.full_name,
        dateOfBirth:claim.application.date_of_birth,
        address:claim.application.address,
      }
      try {
        const result = await adapter.extract(formatPages(claim.pages),extractionJsonSchema)
        const extraction = result?.fields || result
        const metadata = result?.metadata || { analysisMode:'mock',modelId:'deterministic-mock' }
        validateExtraction(extraction)
        const issues = validateEvidence(extraction,claim.pages,declared)
        const completed = await repository.complete({
          runId:claim.runId,applicationId,revision:claim.application.revision,claimedVersion:claim.application.version,
          status:routeIssues(issues),extraction,issues,metadata,
        })
        return completed || { error:'CONFLICT' }
      } catch (error) {
        const failureCode = ['AI_UNAVAILABLE','AI_TIMEOUT','AI_MALFORMED_OUTPUT'].includes(error.code) ? error.code : 'AI_MALFORMED_OUTPUT'
        const issues = [{ code:failureCode,field:null,blocking:true }]
        const completed = await repository.complete({
          runId:claim.runId,applicationId,revision:claim.application.revision,claimedVersion:claim.application.version,
          status:'MANUAL_REVIEW',extraction:null,issues,metadata:{analysisMode:mode,modelId:adapter.modelId || null},failureCode,
        })
        if (!completed) return { error:'CONFLICT' }
        return completed
      }
    },
  }
}
