export function createAccounts(pool) {
  return {
    async findByEmail(email) {
      const result = await pool.query(
        'SELECT id, email, role, active, password_hash FROM users WHERE email = $1',
        [email],
      )
      return result.rows[0]
    },
    async findById(id) {
      const result = await pool.query(
        'SELECT id, email, role, active FROM users WHERE id = $1',
        [id],
      )
      return result.rows[0]
    },
  }
}
