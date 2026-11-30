import { randomBytes, randomUUID } from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { readConfig } from '../src/config/env.js'

const config = readConfig({
  DATABASE_URL: 'postgresql://localhost/onboardiq_test',
  JWT_SECRET: randomBytes(32).toString('hex'),
  CORS_ORIGIN: 'http://localhost:5173',
})
const user = { id: randomUUID(), email: 'customer@example.test', role: 'CUSTOMER' }
const login = { email: user.email, password: 'synthetic-test-password' }
let hash
let accounts
let app

beforeAll(async () => { hash = await bcrypt.hash(login.password, 4) })
beforeEach(() => {
  const account = { ...user, active: true, password_hash: hash }
  accounts = {
    findByEmail: vi.fn(async email => email === user.email ? account : undefined),
    findById: vi.fn(async id => id === user.id ? account : undefined),
  }
  app = createApp({ config, accounts })
})

const signIn = (input = login) => request(app).post('/api/v1/auth/login').send(input)
const me = token => request(app).get('/api/v1/auth/me').auth(token, { type: 'bearer' })

function expectError(response, status, code) {
  expect(response.status).toBe(status)
  expect(response.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/)
  expect(response.body).toEqual({
    error: { code, message: expect.any(String), requestId: response.headers['x-request-id'] },
  })
}

describe('API entry point', () => {
  it('serves public health, security headers and a fresh request ID', async () => {
    const health = await request(app).get('/api/v1/health').set('X-Request-Id', 'client-id')
    expect(health.status).toBe(200)
    expect(health.body).toEqual({ status: 'ok' })
    expect(health.headers['x-content-type-options']).toBe('nosniff')
    const missing = await request(app).get('/api/v1/missing')
    expectError(missing, 404, 'NOT_FOUND')
    expect(health.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/)
    expect(health.headers['x-request-id']).not.toBe(missing.headers['x-request-id'])
  })

  it('continues serving the existing demo endpoints', async () => {
    expect((await request(app).get('/api/health')).body).toEqual({ status: 'ok' })
    const customers = await request(app).get('/api/customers').expect(200)
    expect(customers.body.map(item => item.name)).toEqual(['Acme Retail', 'Northstar Logistics'])
  })

  it('sets CORS headers only for an exact configured origin', async () => {
    const allowed = await request(app).options('/api/v1/auth/me')
      .set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'GET')
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173')
    const other = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5174')
    expect(other.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('returns safe errors for malformed, oversized and non-JSON input', async () => {
    const post = () => request(app).post('/api/v1/auth/login')
    expectError(await post().type('json').send('{"sensitive":'), 400, 'INVALID_INPUT')
    expectError(await post().send({ text: 'a'.repeat(33 * 1024) }), 413, 'PAYLOAD_TOO_LARGE')
    expectError(await post().type('text').send('hello'), 415, 'UNSUPPORTED_MEDIA_TYPE')
    expect(accounts.findByEmail).not.toHaveBeenCalled()
  })
})

describe('sign-in and session', () => {
  it('authenticates a normalized email and projects only public fields', async () => {
    const response = await signIn({ ...login, email: ' CUSTOMER@Example.test ' }).expect(200)
    expect(response.body.user).toEqual(user)
    expect(response.headers['cache-control']).toBe('no-store')
    const claims = jwt.verify(response.body.accessToken, config.JWT_SECRET, {
      algorithms: ['HS256'], audience: config.JWT_AUDIENCE, issuer: config.JWT_ISSUER,
    })
    expect(claims.sub).toBe(user.id)
    expect(claims.exp - claims.iat).toBe(900)
    accounts.findById.mockResolvedValueOnce({ ...user, role: 'REVIEWER', active: true })
    expect((await me(response.body.accessToken).expect(200)).body)
      .toEqual({ user: { ...user, role: 'REVIEWER' } })
    accounts.findById.mockResolvedValueOnce({ ...user, active: false })
    expectError(await me(response.body.accessToken), 401, 'UNAUTHORIZED')
  })

  it('requires an active account and the matching password', async () => {
    expectError(await signIn({ ...login, password: 'wrong' }), 401, 'INVALID_CREDENTIALS')
    expectError(await signIn({ ...login, email: 'unknown@example.test' }), 401, 'INVALID_CREDENTIALS')
    accounts.findByEmail.mockResolvedValueOnce({ ...user, password_hash: hash, active: false })
    expectError(await signIn(), 401, 'INVALID_CREDENTIALS')
  })

  it('rejects client-supplied roles and passwords above the bcrypt byte limit', async () => {
    expectError(await signIn({ ...login, role: 'REVIEWER' }), 400, 'INVALID_INPUT')
    expectError(await signIn({ ...login, password: 'é'.repeat(37) }), 400, 'INVALID_INPUT')
    expect(accounts.findByEmail).not.toHaveBeenCalled()
  })

  it('limits login by normalized account and IP', async () => {
    for (let i = 0; i < 5; i++) {
      await signIn({ ...login, password: 'wrong' }).expect(401)
    }
    expectError(await signIn({ ...login, email: login.email.toUpperCase() }), 429, 'RATE_LIMITED')
    expectError(await signIn({ ...login, email: 'other@example.test' }), 401, 'INVALID_CREDENTIALS')
  })

  it('rejects missing or malformed bearer tokens', async () => {
    expectError(await request(app).get('/api/v1/auth/me'), 401, 'UNAUTHORIZED')
    expectError(await me('invalid'), 401, 'UNAUTHORIZED')
    expect(accounts.findById).not.toHaveBeenCalled()
  })

  it.each([
    { expiresIn: -1 }, { issuer: 'different' }, { audience: 'different' }, { algorithm: 'HS384' },
    { subject: 'invalid-id' },
  ])('rejects a token with invalid claims or algorithm %j', async overrides => {
    const token = jwt.sign({}, config.JWT_SECRET, {
      issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE,
      subject: user.id, expiresIn: 900, ...overrides,
    })
    expectError(await me(token), 401, 'UNAUTHORIZED')
    expect(accounts.findById).not.toHaveBeenCalled()
  })

  it('keeps internal failure details out of API responses', async () => {
    accounts.findByEmail.mockRejectedValueOnce(new Error('PRIVATE_DATABASE_DETAIL'))
    const response = await signIn()
    expectError(response, 500, 'INTERNAL_ERROR')
    expect(response.text).not.toContain('PRIVATE_DATABASE_DETAIL')
  })
})

describe('configuration', () => {
  it('serves health with a closed sign-in path before credentials are configured', async () => {
    app = createApp({ config: readConfig({}) })
    expectError(await signIn(), 503, 'AUTH_UNAVAILABLE')
    await request(app).get('/api/v1/health').expect(200)
  })

  it('rejects incomplete or invalid settings without printing secret values', () => {
    expect(() => readConfig({ DATABASE_URL: config.DATABASE_URL })).toThrow(/JWT_SECRET/)
    expect(() => readConfig({ JWT_SECRET: 'sensitive' })).toThrow(/^Invalid settings: JWT_SECRET$/)
    expect(() => readConfig({ CORS_ORIGIN: 'http://localhost/path' })).toThrow(/CORS_ORIGIN/)
    expect(() => readConfig({ CORS_ORIGIN: 'invalid' })).toThrow(/^Invalid settings: CORS_ORIGIN$/)
    expect(() => readConfig({ AI_MODE: 'live' })).toThrow(/GEMINI_MODEL/)
    expect(readConfig({ AI_MODE: 'live', OPENAI_MODEL: 'test-model', OPENAI_API_KEY: 'test-only' }).AI_MODE)
      .toBe('live')
    expect(() => readConfig({ AI_MODE: 'live', OPENAI_MODEL: 'test-model' })).toThrow(/OPENAI_API_KEY/)
  })
})
