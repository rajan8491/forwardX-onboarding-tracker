import { randomUUID } from 'node:crypto'
import bcrypt from 'bcrypt'
import request from 'supertest'
import { beforeEach, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { readConfig } from '../src/config/env.js'

const config = readConfig({
  DATABASE_URL: 'postgresql://localhost/onboardiq_test',
  JWT_SECRET: randomUUID(),
})
const credentials = { email: 'customer@example.test', password: 'Passphrase!234' }
let accounts, app

beforeEach(() => {
  const users = new Map()
  accounts = {
    createAccount: vi.fn(async (email, passwordHash, role) => {
      if (users.has(email)) return undefined
      const account = { id: randomUUID(), email, password_hash: passwordHash, role, active: true }
      users.set(email, account)
      return account
    }),
    findByEmail: async email => users.get(email),
    findById: async id => [...users.values()].find(account => account.id === id),
  }
  app = createApp({ config, accounts })
})

const register = body => request(app).post('/api/v1/auth/register').send(body)

it('registers a customer with a normalized email, a hashed password, and a usable session', async () => {
  const signup = await register({ ...credentials, email: ' CUSTOMER@EXAMPLE.TEST ' }).expect(201)
  expect(signup.body.user).toEqual({ id: expect.any(String), email: credentials.email, role: 'CUSTOMER' })
  const account = await accounts.findByEmail(credentials.email)
  expect(account.password_hash).not.toBe(credentials.password)
  expect(await bcrypt.compare(credentials.password, account.password_hash)).toBe(true)
  const me = await request(app).get('/api/v1/auth/me').auth(signup.body.accessToken, { type: 'bearer' }).expect(200)
  expect(me.body.user).toEqual(signup.body.user)
  const login = await request(app).post('/api/v1/auth/login').send(credentials).expect(200)
  expect(login.body.user).toEqual(signup.body.user)
})

it('rejects a duplicate email after normalization', async () => {
  await register(credentials).expect(201)
  const duplicate = await register({ ...credentials, email: credentials.email.toUpperCase() }).expect(409)
  expect(duplicate.body.error.code).toBe('DUPLICATE_EMAIL')
})

it.each([
  { password: 'short' },
  { password: '🌱'.repeat(19) },
  { email: 'invalid' },
  { role: 'REVIEWER' },
])('rejects invalid registration before writing an account (%j)', async fields => {
  await register({ ...credentials, ...fields }).expect(400)
  expect(accounts.createAccount).not.toHaveBeenCalled()
})

it('creates an employer account using email and password', async () => {
  const employerSignup = () => request(app).post('/api/v1/auth/register/employer').send(credentials)
  const signup = await employerSignup().expect(201)
  expect(signup.body.user.role).toBe('REVIEWER')
  const me = await request(app).get('/api/v1/auth/me').auth(signup.body.accessToken, { type: 'bearer' }).expect(200)
  expect(me.body.user).toEqual(signup.body.user)
  await employerSignup().expect(409)
})
