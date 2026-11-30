import { isDeepStrictEqual } from 'node:util'
import { validationFixtures } from '../../../../../sample-data/fixtures/validation.mjs'
import { validateOnboarding } from '../index.js'

const fields = ['fullName', 'dateOfBirth', 'address']
const isDiscrepancy = ({ code }) => code === 'MISSING_FIELD' || code.endsWith('_CONFLICT')
const issueKey = ({ code, field }) => JSON.stringify([code, field])
let evidenceCorrect = 0
let evidenceTotal = 0
let routesCorrect = 0
let blockersPreserved = 0
let blockersTotal = 0
let discrepancyTruePositive = 0
let discrepancyFalsePositive = 0
let discrepancyFalseNegative = 0
const cases = []

for (const { id, input, expected } of validationFixtures) {
  const actual = validateOnboarding(input)
  const issues = actual.issues.map(({ code, field, blocking, action }) => ({ code, field, blocking, action }))
  const evidence = fields.map(field => actual.evidence[field]?.status ?? null)
  expected.evidence.forEach((status, index) => {
    if (status === null) return
    evidenceTotal++
    if (status === evidence[index]) evidenceCorrect++
  })
  const comparisons = fields.map(field => actual.comparisons.find(item => item.field === field)?.status ?? null)
  const routeMatched = actual.outcome === expected.outcome
  if (routeMatched) routesCorrect++
  const expectedDiscrepancies = new Set(expected.issues.filter(isDiscrepancy).map(issueKey))
  const actualDiscrepancies = new Set(issues.filter(isDiscrepancy).map(issueKey))
  for (const discrepancy of expectedDiscrepancies) {
    if (actualDiscrepancies.has(discrepancy)) discrepancyTruePositive++
    else discrepancyFalseNegative++
  }
  for (const discrepancy of actualDiscrepancies) {
    if (!expectedDiscrepancies.has(discrepancy)) discrepancyFalsePositive++
  }
  for (const issue of expected.issues.filter(issue => issue.blocking && issue.code.endsWith('_CONFLICT'))) {
    blockersTotal++
    if (issues.some(actualIssue => actualIssue.blocking && issueKey(actualIssue) === issueKey(issue))) blockersPreserved++
  }
  cases.push({
    id,
    expectedOutcome: expected.outcome,
    actualOutcome: actual.outcome,
    matched: routeMatched && isDeepStrictEqual(expected.evidence, evidence) &&
      isDeepStrictEqual(expected.comparisons, comparisons) && isDeepStrictEqual(expected.issues, issues),
  })
}

const failures = cases.filter(entry => !entry.matched).map(entry => entry.id)
console.log(JSON.stringify({
  mode: 'synthetic labelled extraction fixtures',
  cases,
  evidenceSupport: { correct: evidenceCorrect, total: evidenceTotal },
  discrepancyDetection: {
    truePositive: discrepancyTruePositive,
    falsePositive: discrepancyFalsePositive,
    falseNegative: discrepancyFalseNegative,
  },
  policyRouting: { correct: routesCorrect, total: cases.length },
  materialBlockers: { preserved: blockersPreserved, total: blockersTotal },
  failures,
}, null, 2))
if (failures.length) process.exitCode = 1
