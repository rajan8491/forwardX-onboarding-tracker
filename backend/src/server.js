import { loadEnvFile } from 'node:process'
import { createPool } from '../db/postgres.js'
import { createApp } from './app.js'
import { readConfig } from './config/env.js'
import { createAccounts } from './modules/auth/accounts.js'
import { createWorkflow } from './config/workflow.js'

try {
  loadEnvFile(new URL('../../.env', import.meta.url))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const config = readConfig(process.env)
const pool = config.DATABASE_URL && createPool(config.DATABASE_URL)
const app = createApp({ config, accounts: pool && createAccounts(pool), workflow: pool && createWorkflow(pool, config) })
const server = app.listen(config.PORT, config.HOST, () => {
  console.log('Server listening on port ' + config.PORT)
})
function shutdown() {
  server.close(async () => {
    await pool?.end()
  })
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
