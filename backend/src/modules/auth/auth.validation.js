export function normalizeUsername(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function validUsername(value) {
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(value)
}

export function validDob(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  const now = new Date()
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day && date <= today
}

export function validateRegistration(body) {
  const errors = {}
  const allowed = new Set(['username', 'password', 'fullName', 'dateOfBirth', 'address'])
  if (Object.keys(body).some((key) => !allowed.has(key))) errors.form = 'Unexpected field submitted.'
  const username = normalizeUsername(body.username)
  if (!validUsername(username)) errors.username = 'Use 3–32 letters, numbers, dots, underscores, or hyphens.'
  if (typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 128) errors.password = 'Use 10–128 characters.'
  if (typeof body.fullName !== 'string' || body.fullName.trim().length < 2 || body.fullName.trim().length > 160) errors.fullName = 'Enter a name between 2 and 160 characters.'
  if (!validDob(body.dateOfBirth)) errors.dateOfBirth = 'Enter a real date in YYYY-MM-DD format.'
  if (typeof body.address !== 'string' || body.address.trim().length < 5 || body.address.trim().length > 500) errors.address = 'Enter an address between 5 and 500 characters.'
  return { errors, value: { ...body, username, fullName: body.fullName?.trim(), address: body.address?.trim() } }
}
