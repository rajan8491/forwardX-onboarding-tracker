import { readdir, readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createPool, inTransaction } from './postgres.js'

const directory = new URL('./migrations/', import.meta.url)

export async function migrate(pool) {
  const migrations = (await readdir(directory))
    .filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name))
    .sort()

  return inTransaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(80512, 1)')
    await db.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `)
    const applied = new Set((await db.query('SELECT name FROM schema_migrations')).rows.map(({ name }) => name))
    const pending = migrations.filter((name) => !applied.has(name))
    for (const name of pending) {
      await db.query(await readFile(new URL(name, directory), 'utf8'))
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name])
    }
    return pending
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let pool
  try {
    pool = createPool()
    const applied = await migrate(pool)
    console.log(applied.length ? applied.join('\n') : 'Database migrations are up to date')
  } catch {
    console.error('Migration failed. Check PostgreSQL access and DATABASE_URL.')
    process.exitCode = 1
  } finally {
    await pool?.end()
  }
}
