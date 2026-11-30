import { z } from 'zod'

const origin = z.url({ protocol: /^https?$/ }).pipe(z.string().refine(value => {
  const url = new URL(value)
  return value === url.origin || value === url.origin + '/'
})).transform(value => new URL(value).origin)

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
  JWT_SECRET: z.string().min(32).optional(),
  JWT_ISSUER: z.string().trim().min(1).default('onboardiq-api'),
  JWT_AUDIENCE: z.string().trim().min(1).default('onboardiq-web'),
  CORS_ORIGIN: z.string().transform(value => value.split(',').map(item => item.trim()))
    .pipe(z.array(origin)).optional(),
  AI_MODE: z.enum(['live', 'mock']).default('mock'),
  OPENAI_MODEL: z.string().trim().min(1).optional(),
  OPENAI_API_KEY: z.string().trim().min(1).optional(),
  GEMINI_MODEL: z.string().trim().min(1).optional(),
  GOOGLE_API_KEY: z.string().trim().min(1).optional(),
})

export function readConfig(env) {
  const values = Object.fromEntries(Object.keys(schema.shape)
    .map(key => [key, env[key] === '' ? undefined : env[key]]))
  const result = schema.safeParse(values)
  if (!result.success) {
    const keys = result.error.issues.map(issue => issue.path[0])
    throw new Error('Invalid settings: ' + [...new Set(keys)].join(', '))
  }
  const config = result.data
  if (Boolean(config.DATABASE_URL) !== Boolean(config.JWT_SECRET)) {
    throw new Error('Configure DATABASE_URL and JWT_SECRET together.')
  }
  const hasOpenAI = config.OPENAI_MODEL && config.OPENAI_API_KEY
  const hasGemini = config.GEMINI_MODEL && config.GOOGLE_API_KEY
  if (config.AI_MODE === 'live' && !hasOpenAI && !hasGemini) {
    throw new Error('Live mode requires OPENAI_MODEL and OPENAI_API_KEY, or GEMINI_MODEL and GOOGLE_API_KEY.')
  }
  return config
}
