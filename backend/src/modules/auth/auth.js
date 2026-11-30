import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { ApiError } from '../../shared/errors.js'

// Use a bcrypt comparison even when the normalized email has no account.
const unusedHash = '$2b$12$Hw1Ab1hKA7Ef6gAwzKLJvum1CafgvAyHUhNwg29AX/Lhg6stWDnVq'

function publicUser(account) {
  return { id: account.id, email: account.email, role: account.role }
}

export function createAuth(accounts, config) {
  const tokenOptions = { issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE }
  function requireAccounts() {
    if (!accounts || !config.JWT_SECRET) throw new ApiError('AUTH_UNAVAILABLE')
    return accounts
  }

  function session(account) {
    const accessToken = jwt.sign({}, config.JWT_SECRET, {
      ...tokenOptions, algorithm: 'HS256', subject: account.id, expiresIn: '15m',
    })
    return { accessToken, user: publicUser(account) }
  }

  async function registerAccount({ email, password }, role) {
    const directory = requireAccounts()
    const account = await directory.createAccount(email, await bcrypt.hash(password, 12), role)
    if (!account) throw new ApiError('DUPLICATE_EMAIL')
    return session(account)
  }

  return {
    register: credentials => registerAccount(credentials, 'CUSTOMER'),
    registerEmployer: credentials => registerAccount(credentials, 'REVIEWER'),
    async login({ email, password }) {
      const account = await requireAccounts().findByEmail(email)
      const matches = await bcrypt.compare(password, account?.password_hash ?? unusedHash)
      if (!account?.active || !matches) throw new ApiError('INVALID_CREDENTIALS')
      return session(account)
    },
    async authenticate(req, _res, next) {
      const match = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') ?? '')
      if (!match) throw new ApiError('UNAUTHORIZED')
      const directory = requireAccounts()
      let claims
      try {
        claims = jwt.verify(match[1], config.JWT_SECRET, { ...tokenOptions, algorithms: ['HS256'] })
      } catch {
        throw new ApiError('UNAUTHORIZED')
      }
      if (!z.uuid().safeParse(claims.sub).success || !Number.isInteger(claims.exp)) {
        throw new ApiError('UNAUTHORIZED')
      }
      const account = await directory.findById(claims.sub)
      if (!account?.active) throw new ApiError('UNAUTHORIZED')
      req.actor = publicUser(account)
      next()
    },
  }
}
