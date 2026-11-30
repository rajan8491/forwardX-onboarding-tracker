import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { HttpError } from '../../shared/http-error.js'
import { withTransaction } from '../../shared/transaction.js'
import { normalizeUsername } from './auth.validation.js'

export function createAuthService({ pool, jwtSecret, issuer, audience }) {
  function sign(user) {
    return jwt.sign({ role: user.role, username: user.username, email: user.email }, jwtSecret, {
      subject: user.id, issuer, audience, expiresIn: process.env.JWT_EXPIRES_IN || '30m',
    })
  }

  async function register({ body, document }) {
    const username = normalizeUsername(body.username)
    const passwordHash = await bcrypt.hash(body.password, 12)
    const created = await withTransaction(pool, async (client) => {
      const users = await client.query(
        `INSERT INTO users (username,password_hash,role,active)
         VALUES ($1,$2,'CUSTOMER',TRUE) RETURNING id,username,email,role`, [username,passwordHash],
      )
      const user = users.rows[0]
      const apps = await client.query(
        `INSERT INTO applications (customer_id,status,revision,version,full_name,date_of_birth,address,declared_snapshot)
         VALUES ($1,'DRAFT',1,1,$2,$3,$4,$5::jsonb) RETURNING id,status,revision,version`,
        [user.id, body.fullName.trim(), body.dateOfBirth, body.address.trim(), JSON.stringify({ fullName: body.fullName.trim(), dateOfBirth: body.dateOfBirth, address: body.address.trim() })],
      )
      const application = apps.rows[0]
      await client.query(
        `INSERT INTO documents (application_id,revision,media_type,original_name,sha256,page_text)
         VALUES ($1,1,'text/plain',$2,$3,$4::jsonb)`,
        [application.id, document.originalName, document.sha256, JSON.stringify(document.pages)],
      )
      await client.query(
        `INSERT INTO audit_events (application_id,actor_id,action,revision,old_status,new_status,reason_code)
         VALUES ($1,$2,'APPLICATION_SUBMITTED',1,NULL,'DRAFT','CUSTOMER_SIGNUP')`, [application.id,user.id],
      )
      return { user, application }
    })

    // The access token is issued only after the transaction commits.
    return {
      accessToken: sign(created.user),
      user: publicUser(created.user),
      application: created.application,
    }
  }

  async function login({ username, email, password }) {
    const identity = normalizeUsername(username || email)
    if (!identity || typeof password !== 'string') throw new HttpError(400,'VALIDATION_ERROR','Enter your username or email and password.')
    const result = await pool.query(
      `SELECT id,username,email,password_hash,role,active FROM users
        WHERE (username=lower($1) OR email=lower($1)) AND active=TRUE LIMIT 1`, [identity],
    )
    const user = result.rows[0]
    if (!user || !(await bcrypt.compare(password,user.password_hash))) throw new HttpError(401,'INVALID_CREDENTIALS','Username/email or password is incorrect.')
    return { accessToken: sign(user), user: publicUser(user) }
  }

  return { register, login }
}

export function publicUser(user) {
  return { id: user.id, username: user.username, email: user.email, role: user.role }
}
