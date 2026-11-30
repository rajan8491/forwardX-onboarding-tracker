import { compareFields } from './fields.js'

const LABELS = {
  fullName: /^(?:full\s*name|name)\s*:/i,
  dateOfBirth: /^(?:date\s*of\s*birth|dob|birth\s*date)\s*:/i,
  address: /^address\s*:/i,
}

export function validateEvidence(extraction,pages,declared) {
  const issues = []
  const pageMap = new Map(pages.map((page) => [page.page,page.text]))
  for (const [field,item] of Object.entries(extraction)) {
    if (item.status === 'missing') {
      issues.push({ code:'MISSING_FIELD',field,blocking:true })
      continue
    }
    if (item.status === 'ambiguous') {
      issues.push({ code:field === 'fullName' ? 'NAME_AMBIGUOUS' : 'EXTRACTION_UNCERTAIN',field,blocking:true })
      continue
    }
    const text = pageMap.get(item.page)
    const quote = item.quote
    const supported = typeof text === 'string' && text.split(/\r?\n/).some((line) => line.trim() === quote)
      && LABELS[field]?.test(quote)
    if (!supported) {
      issues.push({ code:'EXTRACTION_UNCERTAIN',field,blocking:true,evidence:{page:item.page,quote} })
      continue
    }
    if (!compareFields(field,declared[field],item.value)) {
      issues.push({
        code:field === 'dateOfBirth' ? 'DOB_CONFLICT' : field === 'fullName' ? 'NAME_CONFLICT' : 'ADDRESS_CONFLICT',
        field,blocking:true,declared:declared[field],extracted:item.value,evidence:{page:item.page,quote},
        action:'CONFIRM_AND_CORRECT',
      })
    }
  }
  return issues
}
