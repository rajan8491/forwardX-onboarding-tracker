import { z } from 'zod'

export class WorkflowError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'WorkflowError'
    this.code = code
  }
}

export const uuid = z.uuid()
export const versionSchema = z.number().int().positive().max(2147483647)
const date = z.iso.date().refine((value) => !value.startsWith('0000-'))
export function isDatabaseText(value) {
  return value.isWellFormed() && !value.includes('\0')
}

const text = (max) => z.string().trim().min(1).max(max).refine(isDatabaseText)
export const declaredFields = z.strictObject({
  fullName: text(200).nullable().optional(),
  dateOfBirth: date.nullable().optional(),
  address: text(1000).nullable().optional(),
})
export const declaredFieldNames = Object.keys(declaredFields.shape)
export const pagination = {
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).max(10000).default(0),
}
export const pageQuery = z.strictObject(pagination)

export function validateInput(schema, input) {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new WorkflowError('INVALID_INPUT', 'Invalid workflow input')
  return parsed.data
}

export function requireActor(actor, roles) {
  if (!actor || !uuid.safeParse(actor.id).success) {
    throw new WorkflowError('UNAUTHENTICATED', 'Authentication is required')
  }
  if (!roles.includes(actor.role)) throw new WorkflowError('FORBIDDEN', 'This role cannot perform the operation')
}

export function requireVersion(application, expected) {
  if (application.version !== expected) {
    throw new WorkflowError('STALE_VERSION', 'The application changed. Reload it and try again.')
  }
}
