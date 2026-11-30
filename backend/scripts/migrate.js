import { readdir,readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import '../src/config/env.js'
import { requireEnv } from '../src/config/env.js'

const {Pool}=pg
const pool=new Pool({connectionString:requireEnv('DATABASE_URL')})
const migrationDirectory=fileURLToPath(new URL('../db/migrations/',import.meta.url))
try {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
  const files=(await readdir(migrationDirectory)).filter((name)=>name.endsWith('.sql')).sort()
  for (const name of files) {
    const known=await pool.query('SELECT 1 FROM schema_migrations WHERE name=$1',[name])
    if (known.rowCount) continue
    const sql=await readFile(new URL(`../db/migrations/${name}`,import.meta.url),'utf8')
    const client=await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(sql)
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)',[name])
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally { client.release() }
    process.stdout.write(`Applied ${name}\n`)
  }
} finally { await pool.end() }
