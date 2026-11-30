// Use the parsed document limit as an upper bound for individual strings too.
export const MAX_TEXT_LENGTH = 20_000

export function isBoundedText(value) {
  return typeof value === 'string' && (value.length <= MAX_TEXT_LENGTH ||
    (value.length <= 2 * MAX_TEXT_LENGTH && [...value].length <= MAX_TEXT_LENGTH))
}

export function normalizeText(value) {
  if (!isBoundedText(value) || /[\p{Cf}\p{Cs}\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/u.test(value)) return null
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase()
}

const months = 'january february march april may june july august september october november december'.split(' ')

export function normalizeDate(value) {
  const text = normalizeText(value)
  if (!text) return null
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  const named = /^(\d{1,2}) ([a-z]+) (\d{4})$/.exec(text)
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  if (numeric) {
    const [, first, second, year] = numeric
    const dayFirst = Number(first) > 12 && Number(second) <= 12
    const monthFirst = Number(second) > 12 && Number(first) <= 12
    if (!dayFirst && !monthFirst) return null
    const [day, month] = dayFirst ? [first, second] : [second, first]
    return normalizeDate(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`)
  }
  if (!iso && !named) return null
  const year = Number(iso?.[1] ?? named[3])
  const month = iso ? Number(iso[2]) : months.findIndex(name => name === named[2] || name.slice(0, 3) === named[2]) + 1
  const day = Number(iso?.[3] ?? named[1])
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (year < 1 || day < 1 || !(day <= daysInMonth[month - 1])) return null
  return [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-')
}

export function normalizeField(field, value) {
  return (field === 'dateOfBirth' ? normalizeDate(value) : normalizeText(value)) || null
}

export function isUnresolvedDate(value) {
  const text = normalizeText(value)
  return Boolean(text && /^(?:\d{1,2}\/\d{1,2}\/\d{4}|\d{4}(?:-\d{2})?|[a-z]+ \d{4})$/.test(text))
}

export function isUncertainName(left, right) {
  const a = left.split(' ')
  const b = right.split(' ')
  if ([a, b].some(parts => parts.some(token =>
    /^\p{L}\.$|^(?:\p{L}\.){2,}$/u.test(token) || (parts.length > 1 && /^\p{L}$/u.test(token))))) return true
  if (left === right) return false
  if ([...a].sort().join(' ') === [...b].sort().join(' ')) return true
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  if (shorter.length < 2 || shorter.length >= longer.length ||
      shorter[0] !== longer[0] || shorter.at(-1) !== longer.at(-1)) return false
  let index = 0
  for (const token of longer) {
    if (token === shorter[index]) index++
  }
  return index === shorter.length
}
