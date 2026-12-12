import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { RULEPACK_VERSION } from '@inkcube/contract'

const root = resolve(import.meta.dirname, '..')
const docs = {
  req: readFileSync(resolve(root, 'docs/InkCube-需求书.md'), 'utf8'),
  design: readFileSync(resolve(root, 'docs/InkCube-设计书.md'), 'utf8'),
  arch: readFileSync(resolve(root, 'docs/InkCube-架构书.md'), 'utf8'),
  rule: readFileSync(resolve(root, 'docs/InkCube-规则书.md'), 'utf8'),
}

interface Check {
  name: string
  actual: number
  expected: number
}

function countMatches(text: string, pattern: RegExp): number {
  return [...text.matchAll(pattern)].length
}

function uniqueMatches(text: string, pattern: RegExp): string[] {
  return [...new Set([...text.matchAll(pattern)].map((match) => match[1] ?? match[0]))]
}

const fr = uniqueMatches(docs.req, /^\| (FR-[A-Z]+-\d+) \|/gm)
const nfr = uniqueMatches(docs.req, /^\| (NFR-[A-Z0-9]+-\d+) \|/gm)
const ac = uniqueMatches(docs.req, /\*\*(AC-[A-Z]+-\d+)\*\*/g)
const dr = uniqueMatches(docs.req, /^\| (DR-\d+) \|/gm)
const pg = uniqueMatches(docs.rule, /\b(PG-\d{2})\b/g)
const sc = uniqueMatches(docs.rule, /^\| (SC-\d{2}) \|/gm)
const slots = uniqueMatches(docs.rule, /^\| \d+ \| `([a-z][a-z.]+\.[a-z.]+)` \|/gm)
const adr = uniqueMatches(docs.arch, /^\| (ADR-\d{2}) \|/gm)

const dimensions = [...docs.rule.matchAll(/^\| (R-W-\d{2}) \| [^|]+ \| (\d+) \| ([ABC]) \|/gm)]
const dimensionTotal = dimensions.reduce((sum, match) => sum + Number(match[2]), 0)
const ruleCodes = [
  ...docs.rule.matchAll(/^\| (R-[FLPCXS]-\d{2}) \| [^|]+ \| (blocking|advisory) \|/gm),
]
const blockingCodes = ruleCodes.filter((match) => match[2] === 'blocking')
const errorCodes = uniqueMatches(docs.rule, /^\| [A-Z]+ \| `(INK_[A-Z_]+)` \|/gm)
const designDod = countMatches(
  docs.design.split('## 12. 设计验收清单（DoD）')[1] ?? '',
  /^- \[ \]/gm,
)
const versionDod = countMatches(
  (docs.req.split('### 8.2 版本 DoD')[1] ?? '').split('### 8.3')[0] ?? '',
  /^- \[ \]/gm,
)

const checks: Check[] = [
  { name: 'FR', actual: fr.length, expected: 100 },
  { name: 'NFR', actual: nfr.length, expected: 41 },
  { name: 'AC', actual: ac.length, expected: 15 },
  { name: 'DR', actual: dr.length, expected: 7 },
  { name: 'PG', actual: pg.length, expected: 15 },
  { name: 'SC', actual: sc.length, expected: 13 },
  { name: 'UI slots', actual: slots.length, expected: 16 },
  { name: 'ADR', actual: adr.length, expected: 10 },
  { name: 'R-W dimensions', actual: dimensions.length, expected: 15 },
  { name: 'R-W total', actual: dimensionTotal, expected: 150 },
  { name: 'rule codes', actual: ruleCodes.length, expected: 67 },
  { name: 'blocking codes', actual: blockingCodes.length, expected: 29 },
  { name: 'error codes', actual: errorCodes.length, expected: 44 },
  { name: 'design DoD', actual: designDod, expected: 10 },
  { name: 'version DoD', actual: versionDod, expected: 7 },
]

const stalePatterns = [
  'review/report',
  'packages/shared',
  'packages/plugins',
  'docs/fixtures',
  '仅紧邻上一章',
  '空闲 2s',
  'p95 < 80ms',
  '冷启动 < 2s',
]
const staleHits: string[] = []
for (const [name, text] of Object.entries(docs)) {
  for (const line of text.split('\n')) {
    if (/^\| R\d+ \|/.test(line)) continue
    for (const pattern of stalePatterns) {
      if (line.includes(pattern)) staleHits.push(`${name}: ${pattern}: ${line.slice(0, 120)}`)
    }
  }
}

const rulepackVersionMismatch = docs.rule.includes(`rulepackVersion: ${RULEPACK_VERSION}`)
  ? []
  : [`规则书未声明当前 rulepackVersion: ${RULEPACK_VERSION}`]
const failures = [
  ...checks.filter((check) => check.actual !== check.expected),
  ...rulepackVersionMismatch,
]
for (const check of checks) {
  const status = check.actual === check.expected ? 'OK ' : 'FAIL'
  console.log(`[${status}] ${check.name}: ${check.actual} / ${check.expected}`)
}
if (staleHits.length > 0) {
  console.error('\n[FAIL] stale patterns:')
  for (const hit of staleHits) console.error(`  ${hit}`)
}
if (failures.length > 0 || staleHits.length > 0) {
  throw new Error(`文档一致性检查失败：${failures.length} 个计数错误，${staleHits.length} 个旧口径`)
}
console.log('\ndocs consistency OK')
