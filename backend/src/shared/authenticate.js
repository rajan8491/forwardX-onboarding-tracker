import jwt from 'jsonwebtoken'
import { HttpError } from './http-error.js'

export function authenticate({ pool,jwtSecret,issuer,audience,roles = [] }) {
  return async (req,_res,next) => {
    try {
      const header = req.get('authorization') || ''
      if (!header.startsWith('Bearer ')) throw new HttpError(401,'UNAUTHORIZED','Sign in to continue.')
      const claims = jwt.verify(header.slice(7),jwtSecret,{ issuer,audience })
      const result = await pool.query('SELECT id,username,email,role,active FROM users WHERE id=$1',[claims.sub])
      const user = result.rows[0]
      if (!user?.active || user.role !== claims.role) throw new HttpError(401,'UNAUTHORIZED','Your session is no longer valid.')
      if (roles.length && !roles.includes(user.role)) throw new HttpError(403,'FORBIDDEN','This action is not available for your role.')
      req.user = user
      next()
    } catch (error) { next(error instanceof HttpError ? error : new HttpError(401,'UNAUTHORIZED','Your session is invalid or expired.')) }
  }
}
