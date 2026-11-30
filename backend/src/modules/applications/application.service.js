import { appendAuditEvent } from '../../../db/audit.repository.js'
import { inTransaction } from '../../../db/postgres.js'
import { recoverExpiredRun } from '../analysis/analysis.service.js'
import { copyDocument, insertDocument } from '../documents/document.repository.js'
import {
  applicationSummary, declaredData, insertApplication, listCustomerApplications, lockApplication, readCase,
} from './application.repository.js'
import { assertActiveActor, transitionApplication, transitionTarget } from './application-transition.js'
import {
  declaredFields, pageQuery, requireActor, requireVersion, uuid, validateInput, versionSchema,
} from './workflow-input.js'

const patchSchema = declaredFields.extend({ version: versionSchema })
  .refine(({ version, ...fields }) => Object.keys(fields).length > 0)

export function createApplicationService({ pool }) {
  return {
    async create(actor, input) {
      requireActor(actor, ['CUSTOMER'])
      const declared = validateInput(declaredFields, input)
      return inTransaction(pool, async (db) => {
        await assertActiveActor(db, actor)
        const application = await insertApplication(db, actor.id, declared)
        await appendAuditEvent(db, {
          applicationId: application.id,
          actorId: actor.id,
          action: 'APPLICATION_CREATED',
          revision: application.revision,
          newStatus: application.status,
        })
        return applicationSummary(application)
      })
    },

    async list(actor, query = {}) {
      requireActor(actor, ['CUSTOMER'])
      const page = validateInput(pageQuery, query)
      await assertActiveActor(pool, actor)
      return { ...page, items: await listCustomerApplications(pool, actor.id, page) }
    },

    async get(actor, applicationId) {
      requireActor(actor, ['CUSTOMER', 'REVIEWER'])
      const id = validateInput(uuid, applicationId)
      return inTransaction(pool, async (db) => {
        await assertActiveActor(db, actor)
        const current = await lockApplication(db, id, actor.role === 'CUSTOMER' ? actor.id : null)
        const application = await recoverExpiredRun(db, current)
        return readCase(db, application, actor.role)
      })
    },

    async update(actor, applicationId, input) {
      requireActor(actor, ['CUSTOMER'])
      const id = validateInput(uuid, applicationId)
      const { version, ...changes } = validateInput(patchSchema, input)
      return inTransaction(pool, async (db) => {
        await assertActiveActor(db, actor)
        const current = await lockApplication(db, id, actor.id)
        requireVersion(current, version)
        const action = 'APPLICATION_UPDATED'
        transitionTarget(current, action)
        const before = declaredData(current)
        if (Object.entries(changes).every(([key, value]) => before[key] === value)) {
          return readCase(db, current, actor.role)
        }

        const updated = await transitionApplication(db, current, action, {
          actorId: actor.id,
          declared: { ...before, ...changes },
        })
        await copyDocument(db, id, current.revision, updated.revision)
        return readCase(db, updated, actor.role)
      })
    },
  }
}

export async function replaceDocument(pool, actor, id, { version, document }) {
  requireActor(actor, ['CUSTOMER'])
  const applicationId = validateInput(uuid, id)
  return inTransaction(pool, async (db) => {
    await assertActiveActor(db, actor)
    const current = await lockApplication(db, applicationId, actor.id)
    requireVersion(current, version)
    const updated = await transitionApplication(db, current, 'DOCUMENT_UPLOADED', {
      actorId: actor.id,
      reasonCode: document.parseStatus === 'UNREADABLE' ? 'UNREADABLE_DOCUMENT' : null,
    })
    await insertDocument(db, applicationId, updated.revision, document)
    return readCase(db, updated, actor.role)
  })
}
