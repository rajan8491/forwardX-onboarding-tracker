import './src/config/env.js'
import { createPool } from './src/config/database.js'
import { createApp } from './src/app.js'

process.env.AI_MODE ||= 'mock'
const pool = createPool()
const app = createApp({
  pool,
  jwtSecret:process.env.JWT_SECRET,
  issuer:process.env.JWT_ISSUER || 'onboardiq',
  audience:process.env.JWT_AUDIENCE || 'onboardiq-users',
})
const port = Number(process.env.PORT || 5100)
const server = app.listen(port,() => process.stdout.write(`OnboardIQ API listening on http://localhost:${port}\n`))

async function shutdown() {
  server.close(async () => { await pool.end(); process.exit(0) })
}
process.on('SIGINT',shutdown)
process.on('SIGTERM',shutdown)
