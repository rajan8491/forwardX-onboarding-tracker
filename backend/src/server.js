import { loadEnvFile } from 'node:process'
import { Pool } from 'pg'
import { createApp } from './app.js'
import { readConfig } from './config/env.js'
import { createAccounts } from './modules/auth/accounts.js'

try {
  loadEnvFile(new URL('../../.env', import.meta.url))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const config = readConfig(process.env)
const pool = config.DATABASE_URL ? new Pool({
  connectionString: config.DATABASE_URL,
  max: 10, connectionTimeoutMillis: 3000, statement_timeout: 5000,
}) : undefined
pool?.on('error', () => console.error('PostgreSQL connection lost.'))

const app = createApp({ config, accounts: pool && createAccounts(pool) })
const server = app.listen(config.PORT, () => {
  console.log('Server listening on port ' + config.PORT)
})
function shutdown() {
  server.close(async () => {
    await pool?.end()
  })
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
