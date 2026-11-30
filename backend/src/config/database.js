import pg from 'pg'
import { requireEnv } from './env.js'

const { Pool } = pg

export function createPool(connectionString = requireEnv('DATABASE_URL')) {
  return new Pool({ connectionString, max: 10, connectionTimeoutMillis: 5000 })
}
