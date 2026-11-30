import bcrypt from 'bcrypt'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { createPool, inTransaction } from '../postgres.js'

const allowedDatabases = new Set(['onboardiq_dev', 'onboardiq_demo', 'onboardiq_test'])

async function requireDedicatedDatabase(db, allowed = allowedDatabases) {
  const { rows: [database] } = await db.query('SELECT current_database() AS name')
  if (!allowed.has(database.name)) throw new Error('A dedicated OnboardIQ database is required')
}

export async function seedDemoAccounts(pool, {
  customerPassword = process.env.DEMO_CUSTOMER_PASSWORD,
  reviewerPassword = process.env.DEMO_REVIEWER_PASSWORD,
} = {}) {
  const accounts = [
    { email: 'customer@example.test', role: 'CUSTOMER', password: customerPassword },
    { email: 'reviewer@example.test', role: 'REVIEWER', password: reviewerPassword },
  ]
  for (const { password } of accounts) {
    if (typeof password !== 'string' || Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 72) {
      throw new Error('Demo passwords must each contain 12 to 72 UTF-8 bytes')
    }
  }
  const hashes = await Promise.all(accounts.map(({ password }) => bcrypt.hash(password, 12)))

  return inTransaction(pool, async (db) => {
    await requireDedicatedDatabase(db)
    await db.query('SELECT pg_advisory_xact_lock(80512, 1)')
    const users = []
    for (const [index, { email, role }] of accounts.entries()) {
      const { rows: [user] } = await db.query(`
        INSERT INTO users (id, email, role, password_hash)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (email) DO UPDATE
          SET password_hash = EXCLUDED.password_hash, active = TRUE, updated_at = now()
          WHERE users.role = EXCLUDED.role
        RETURNING id, email, role
      `, [randomUUID(), email, role, hashes[index]])
      if (!user) throw new Error('The existing demo account has a different role')
      users.push(user)
    }
    return users
  })
}

export async function resetDemo(pool) {
  await inTransaction(pool, async (db) => {
    await requireDedicatedDatabase(db, new Set(['onboardiq_demo']))
    await db.query('SELECT pg_advisory_xact_lock(80512, 1)')
    await db.query('TRUNCATE audit_events, review_decisions, exceptions, analysis_runs, documents, applications, users')
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let pool
  try {
    const args = process.argv.slice(2)
    const reset = args.length === 2 && args[0] === 'reset' && args[1] === '--confirm-onboardiq-demo'
    if (args.length && !reset) throw new Error('Use reset --confirm-onboardiq-demo to reset the demo')
    const url = reset ? process.env.DEMO_DATABASE_URL : process.env.DATABASE_URL
    if (!url) throw new Error('Set the database URL for the requested operation')
    pool = createPool(url)
    if (reset) {
      await resetDemo(pool)
      console.log('Demo workflow data cleared')
    } else {
      const accounts = await seedDemoAccounts(pool)
      console.log(accounts.map(({ email, role }) => `${role} ${email}`).join('\n'))
    }
  } catch {
    console.error('Demo operation failed. Check the dedicated database, migrations, arguments and demo password settings.')
    process.exitCode = 1
  } finally {
    await pool?.end()
  }
}
