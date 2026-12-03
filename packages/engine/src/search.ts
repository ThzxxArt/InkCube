import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export interface SearchHit {
  source: string
  title: string
  path: string
  snippet: string
  score: number
}

export interface SearchOptions {
  limit?: number
  maxFileBytes?: number
}

const SEARCH_DIRECTORIES = [
  'chapters',
  'outline',
  'plans',
  'ledger',
  'state',
  'summary',
  'handoff',
  'reviews',
] as const

const TEXT_EXTENSIONS = new Set(['.md', '.txt', '.yaml', '.yml', '.json', ''])

/**
 * 跨正文 / 设定 / 账本 / 摘要的统一检索。
 * 中文查询使用 bigram 近似匹配；返回可直接跳转的相对路径与片段。
 */
export function searchProject(
  rootPath: string,
  query: string,
  options: SearchOptions = {},
): SearchHit[] {
  const normalized = query.trim().toLowerCase()
  if (normalized.length === 0) return []
  const limit = Math.max(1, options.limit ?? 30)
  const maxBytes = options.maxFileBytes ?? 512 * 1024
  const terms = queryTerms(normalized)
  const hits: SearchHit[] = []

  for (const directory of SEARCH_DIRECTORIES) {
    const absolute = join(rootPath, directory)
    if (!existsSync(absolute)) continue
    for (const file of walk(absolute)) {
      const info = statSync(file)
      if (!info.isFile() || info.size > maxBytes) continue
      if (!TEXT_EXTENSIONS.has(extension(file))) continue
      const content = readFileSync(file, 'utf8')
      const lower = content.toLowerCase()
      const title = extractTitle(content, file)
      const score = scoreText(lower, title.toLowerCase(), normalized, terms)
      if (score <= 0) continue
      hits.push({
        source: directory,
        title,
        path: relative(rootPath, file).split(sep).join('/'),
        snippet: snippet(content, lower, normalized, terms),
        score,
      })
    }
  }
  return hits.sort((left, right) => right.score - left.score).slice(0, limit)
}

function queryTerms(query: string): string[] {
  const terms = new Set<string>()
  const chars = [...query].filter((char) => !/\s/u.test(char))
  if (chars.length <= 1) {
    terms.add(query)
    return [...terms]
  }
  for (let index = 0; index < chars.length - 1; index += 1) {
    terms.add(`${chars[index]}${chars[index + 1]}`)
  }
  terms.add(query)
  return [...terms]
}

function scoreText(lower: string, title: string, query: string, terms: string[]): number {
  let score = 0
  const exact = occurrences(lower, query)
  if (exact > 0) score += 100 + Math.min(50, exact * 3)
  if (title.includes(query)) score += 20
  let matched = 0
  for (const term of terms) {
    if (term === query) continue
    const count = occurrences(lower, term)
    if (count > 0) {
      matched += 1
      score += Math.min(12, count * 2)
    }
  }
  if (score === 0) return 0
  const coverage = terms.length <= 1 ? 1 : matched / (terms.length - 1)
  if (coverage < 0.5) return 0
  return score + Math.round(coverage * 10)
}

function snippet(content: string, lower: string, query: string, terms: string[]): string {
  const index = lower.indexOf(query) >= 0 ? lower.indexOf(query) : firstTermIndex(lower, terms)
  const start = Math.max(0, index - 40)
  const end = Math.min(content.length, index + 100)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < content.length ? '…' : ''
  return `${prefix}${content.slice(start, end).replaceAll(/\s+/gu, ' ').trim()}${suffix}`
}

function firstTermIndex(lower: string, terms: string[]): number {
  let best = -1
  for (const term of terms) {
    const index = lower.indexOf(term)
    if (index >= 0 && (best < 0 || index < best)) best = index
  }
  return Math.max(0, best)
}

function extractTitle(content: string, file: string): string {
  const heading = content
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('# '))
  if (heading) return heading.replace(/^#\s*/u, '').slice(0, 80)
  return file.slice(file.lastIndexOf(sep) + 1)
}

function occurrences(text: string, term: string): number {
  if (term.length === 0) return 0
  let count = 0
  let index = text.indexOf(term)
  while (index >= 0) {
    count += 1
    index = text.indexOf(term, index + term.length)
  }
  return count
}

function walk(directory: string): string[] {
  const result: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === '.staging' || entry.name === 'backups') continue
    const full = join(directory, entry.name)
    if (entry.isDirectory()) result.push(...walk(full))
    else if (entry.isFile()) result.push(full)
  }
  return result
}

function extension(file: string): string {
  const index = file.lastIndexOf('.')
  return index < 0 ? '' : file.slice(index).toLowerCase()
}
