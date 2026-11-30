import bcrypt from 'bcryptjs'
import pg from 'pg'
import '../src/config/env.js'
import { requireEnv } from '../src/config/env.js'

const {Pool}=pg
const username=String(process.env.SEED_REVIEWER_USERNAME || 'demo.reviewer').trim().toLowerCase()
const email=String(process.env.SEED_REVIEWER_EMAIL || 'reviewer@example.test').trim().toLowerCase()
const password=process.env.SEED_REVIEWER_PASSWORD || 'ReviewerDemo!234'
if (password.length<10) throw new Error('SEED_REVIEWER_PASSWORD must have at least 10 characters.')
const passwordHash=await bcrypt.hash(password,12)
const pool=new Pool({connectionString:requireEnv('DATABASE_URL')})
try {
  await pool.query(
    `INSERT INTO users(username,email,password_hash,role,active) VALUES($1,$2,$3,'REVIEWER',TRUE)
     ON CONFLICT (lower(username)) WHERE username IS NOT NULL
     DO UPDATE SET email=EXCLUDED.email,password_hash=EXCLUDED.password_hash,role='REVIEWER',active=TRUE,updated_at=NOW()`,
    [username,email,passwordHash],
  )
  process.stdout.write(`Seeded reviewer ${username}\n`)
} finally { await pool.end() }
