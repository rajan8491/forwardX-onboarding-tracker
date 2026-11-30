import {
  EXTRACTION_PROMPT_VERSION,
  MalformedOutputError,
  ProviderTimeoutError,
  ProviderUnavailableError,
  extractionJsonSchema,
  parseDocumentPages,
  validateExtraction,
} from '../extraction.schema.js'
import { extractionSystemPrompt, makeDocumentMessage } from '../prompts/extract-v2-openai.js'
import { createMockAdapter } from './mock.adapter.js'

const DEFAULT_PROVIDER_TIMEOUT_MS = 20_000

function isTimeout(error) {
  return error?.name === 'TimeoutError'
    || error?.name === 'AbortError'
    || error?.code === 'ETIMEDOUT'
    || error?.code === 'AI_TIMEOUT'
}

function isProviderUnavailable(error) {
  const status = error?.status ?? error?.statusCode
  return status === 429 || status >= 500 || Boolean(error?.code && /^E(CONN|HOST|PIPE|AI_NETWORK)/.test(error.code))
}

async function makeLangChainModel(model, timeoutMs, schema) {
  const { ChatOpenAI } = await import('@langchain/openai')
  const chat = new ChatOpenAI({
    model,
    temperature: 0,
    timeout: timeoutMs,
    maxRetries: 0,
  })
  return chat.withStructuredOutput(schema, {
    name: 'onboardiq_document_extraction',
    strict: true,
  })
}

export function createOpenAIAdapter({
  modelId = process.env.OPENAI_MODEL,
  timeoutMs = Number(process.env.AI_PROVIDER_TIMEOUT_MS ?? DEFAULT_PROVIDER_TIMEOUT_MS),
  modelFactory = makeLangChainModel,
} = {}) {
  return Object.freeze({
    mode: 'live',
    modelId,
    async extract(documentText, schema = extractionJsonSchema) {
      const pages = parseDocumentPages(documentText)
      if (!process.env.OPENAI_API_KEY) throw new ProviderUnavailableError()
      if (!modelId || !Number.isFinite(timeoutMs) || timeoutMs < 1) throw new ProviderUnavailableError()

      let model
      try {
        model = await modelFactory(modelId, timeoutMs, schema)
      } catch {
        throw new ProviderUnavailableError()
      }

      let timer
      try {
        const pending = model.invoke([
          { role: 'system', content: extractionSystemPrompt },
          { role: 'user', content: makeDocumentMessage(documentText) },
        ])
        const deadline = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new ProviderTimeoutError()), timeoutMs)
          timer.unref?.()
        })
        const fields = await Promise.race([pending, deadline])
        validateExtraction(fields)
        return {
          fields,
          metadata: {
            analysisMode: 'live',
            modelId,
            promptVersion: EXTRACTION_PROMPT_VERSION,
          },
        }
      } catch (error) {
        if (error instanceof ProviderTimeoutError || isTimeout(error)) throw new ProviderTimeoutError()
        if (error instanceof MalformedOutputError) throw error
        if (isProviderUnavailable(error)) throw new ProviderUnavailableError()
        // Provider SDK errors may include document text, credentials, or raw responses.
        throw new ProviderUnavailableError()
      } finally {
        clearTimeout(timer)
      }
    },
  })
}

export function createConfiguredAdapter(env = process.env) {
  if (env.AI_MODE === 'mock') return createMockAdapter()
  if (env.AI_MODE && env.AI_MODE !== 'live') throw new ProviderUnavailableError('AI_MODE must be live or mock')
  return createOpenAIAdapter({ modelId: env.OPENAI_MODEL, timeoutMs: Number(env.AI_PROVIDER_TIMEOUT_MS ?? DEFAULT_PROVIDER_TIMEOUT_MS) })
}
