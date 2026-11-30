export function normalizeText(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase()
}

export function compareFields(field,left,right) {
  return field === 'dateOfBirth' ? left === right : normalizeText(left) === normalizeText(right)
}
