export interface TextAnchor {
  paragraph: number
  offsetFrom: number
  offsetTo: number
  quote: string
}

export interface ResolvedAnchor {
  start: number
  end: number
  valid: boolean
  paragraph: number
}

function splitParagraphs(text: string): Array<{ start: number; text: string }> {
  const result: Array<{ start: number; text: string }> = []
  const regex = /\n\s*\n/g
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    result.push({ start: cursor, text: text.slice(cursor, match.index) })
    cursor = match.index + match[0].length
  }
  result.push({ start: cursor, text: text.slice(cursor) })
  return result
}

export function createAnchor(
  text: string,
  quote: string,
  paragraphHint?: number,
): TextAnchor | null {
  if (!quote) return null
  const paragraphs = splitParagraphs(text)
  for (const [index, paragraph] of paragraphs.entries()) {
    if (paragraphHint !== undefined && index !== paragraphHint) continue
    const local = paragraph.text.indexOf(quote)
    if (local >= 0) {
      return {
        paragraph: index,
        offsetFrom: local,
        offsetTo: local + quote.length,
        quote,
      }
    }
  }
  return null
}

export function resolveAnchor(text: string, anchor: TextAnchor): ResolvedAnchor {
  const paragraphs = splitParagraphs(text)
  const quote = anchor.quote
  if (!quote) {
    return { start: -1, end: -1, valid: false, paragraph: anchor.paragraph }
  }
  const paragraph = paragraphs[anchor.paragraph]
  if (paragraph) {
    const hintFrom = Number.isInteger(anchor.offsetFrom) ? anchor.offsetFrom : -1
    const hintTo = Number.isInteger(anchor.offsetTo) ? anchor.offsetTo : -1
    if (
      hintFrom >= 0 &&
      hintTo === hintFrom + quote.length &&
      paragraph.text.slice(hintFrom, hintTo) === quote
    ) {
      return {
        start: paragraph.start + hintFrom,
        end: paragraph.start + hintTo,
        valid: true,
        paragraph: anchor.paragraph,
      }
    }
    let local = -1
    if (hintFrom >= 0) {
      // 同段重复引文时优先选择离锚点记录偏移最近的一次，避免高亮错位。
      let cursor = 0
      let bestDistance = Number.POSITIVE_INFINITY
      while (cursor <= paragraph.text.length) {
        const found = paragraph.text.indexOf(quote, cursor)
        if (found < 0) break
        const distance = Math.abs(found - hintFrom)
        if (distance < bestDistance) {
          bestDistance = distance
          local = found
        }
        cursor = found + 1
      }
    } else {
      local = paragraph.text.indexOf(quote)
    }
    if (local >= 0) {
      return {
        start: paragraph.start + local,
        end: paragraph.start + local + quote.length,
        valid: true,
        paragraph: anchor.paragraph,
      }
    }
  }
  const candidates: Array<{ start: number; paragraph: number; local: number }> = []
  for (const [index, item] of paragraphs.entries()) {
    let cursor = 0
    while (cursor <= item.text.length) {
      const found = item.text.indexOf(quote, cursor)
      if (found < 0) break
      candidates.push({ start: item.start + found, paragraph: index, local: found })
      cursor = found + 1
    }
  }
  if (candidates.length > 0) {
    const hintParagraph = Number.isInteger(anchor.paragraph) ? anchor.paragraph : 0
    const hintOffset = Number.isInteger(anchor.offsetFrom) ? anchor.offsetFrom : 0
    let best = candidates[0]!
    let bestScore = Number.POSITIVE_INFINITY
    for (const candidate of candidates) {
      // 跨段重复引文按与原段号距离优先、原偏移次优选择最近一处，避免总跳回全文第一处。
      const score =
        Math.abs(candidate.paragraph - hintParagraph) * 1_000_000 +
        Math.abs(candidate.local - hintOffset)
      if (score < bestScore) {
        bestScore = score
        best = candidate
      }
    }
    return {
      start: best.start,
      end: best.start + quote.length,
      valid: false,
      paragraph: best.paragraph,
    }
  }
  return {
    start: -1,
    end: -1,
    valid: false,
    paragraph: anchor.paragraph,
  }
}

export interface DiffOperation {
  type: 'equal' | 'insert' | 'delete'
  value: string
}

/**
 * 轻量字符级 LCS diff，用于稿件台"红删绿增"建议模式。
 * 复杂度 O(n*m)，章节级文本建议先按段落切分再逐段 diff。
 */
export function diffText(before: string, after: string): DiffOperation[] {
  const a = [...before]
  const b = [...after]
  // 章节可能达到 5 万字；O(n*m) 字符级 LCS 会直接把渲染进程卡死。
  // 超过预算时退化为段落级 diff：仍然保留“红删绿增”的语义，但计算量只与
  // 段落数相关，不会随正文长度平方增长。
  if (a.length * b.length > 1_000_000) return diffTextByParagraph(before, after)
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array.from({ length: b.length + 1 }, () => 0),
  )
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i]![j] =
        a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
    }
  }
  const operations: DiffOperation[] = []
  let i = 0
  let j = 0
  const push = (type: DiffOperation['type'], value: string): void => {
    const last = operations.at(-1)
    if (last && last.type === type) last.value += value
    else operations.push({ type, value })
  }
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('equal', a[i]!)
      i += 1
      j += 1
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
      push('delete', a[i]!)
      i += 1
    } else {
      push('insert', b[j]!)
      j += 1
    }
  }
  while (i < a.length) {
    push('delete', a[i]!)
    i += 1
  }
  while (j < b.length) {
    push('insert', b[j]!)
    j += 1
  }
  return operations
}

export function applyDiff(before: string, operations: readonly DiffOperation[]): string {
  // 接受全部建议后的结果；逐段接受由 UI 在段落级调用。
  void before
  return operations
    .filter((operation) => operation.type !== 'delete')
    .map((operation) => operation.value)
    .join('')
}

function diffTextByParagraph(before: string, after: string): DiffOperation[] {
  const operations: DiffOperation[] = []
  const push = (type: DiffOperation['type'], value: string): void => {
    if (!value) return
    const last = operations.at(-1)
    if (last && last.type === type) last.value += value
    else operations.push({ type, value })
  }
  for (const hunk of diffParagraphs(before, after)) {
    if (!hunk.changed) {
      push('equal', hunk.afterTokens ? tokensText(hunk.afterTokens) : hunk.after.join('\n\n'))
      continue
    }
    push('delete', hunk.beforeTokens ? tokensText(hunk.beforeTokens) : hunk.before.join('\n\n'))
    push('insert', hunk.afterTokens ? tokensText(hunk.afterTokens) : hunk.after.join('\n\n'))
  }
  return operations
}

export interface ParagraphDiffToken {
  /** 原始段落文本（保留尾随空格/CRLF 等排版）。 */
  raw: string
  /** 用于比较的归一化段落文本。 */
  key: string
  /** 原文中紧跟在段落后面的分隔符（最后一段可为空或尾部空行）。 */
  separator: string
}

export interface ParagraphDiffHunk {
  before: string[]
  after: string[]
  changed: boolean
  /** 原始段落 token（含空白/换行），用于无损应用修订；展示仍用 before/after。 */
  beforeTokens?: ParagraphDiffToken[]
  afterTokens?: ParagraphDiffToken[]
}

function normalizeParagraphKey(raw: string): string {
  return raw.replace(/\r\n?/gu, '\n').trim()
}

function tokenizeParagraphs(text: string): ParagraphDiffToken[] {
  const tokens: ParagraphDiffToken[] = []
  const regex = /\n\s*\n/g
  let cursor = 0
  let match: RegExpExecArray | null
  const push = (raw: string, separator: string): void => {
    const key = normalizeParagraphKey(raw)
    if (key) tokens.push({ raw, key, separator })
  }
  while ((match = regex.exec(text)) !== null) {
    push(text.slice(cursor, match.index), match[0])
    cursor = match.index + match[0].length
  }
  push(text.slice(cursor), '')
  return tokens
}

export function splitParagraphTexts(text: string): string[] {
  return text
    .replace(/\r\n?/gu, '\n')
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
}

/**
 * 段落级 LCS diff：用于 P5 修订建议的逐段接受/拒绝。
 * changed=false 的段落两侧相同，不参与选择。
 */
export function diffParagraphs(before: string, after: string): ParagraphDiffHunk[] {
  const beforeTokens = tokenizeParagraphs(before)
  const afterTokens = tokenizeParagraphs(after)
  const a = beforeTokens.map((token) => token.key)
  const b = afterTokens.map((token) => token.key)
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array.from({ length: b.length + 1 }, () => 0),
  )
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i]![j] =
        a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
    }
  }
  const operations: Array<{
    type: 'equal' | 'delete' | 'insert'
    beforeIndex?: number
    afterIndex?: number
  }> = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      operations.push({ type: 'equal', beforeIndex: i, afterIndex: j })
      i += 1
      j += 1
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
      operations.push({ type: 'delete', beforeIndex: i })
      i += 1
    } else {
      operations.push({ type: 'insert', afterIndex: j })
      j += 1
    }
  }
  while (i < a.length) {
    operations.push({ type: 'delete', beforeIndex: i })
    i += 1
  }
  while (j < b.length) {
    operations.push({ type: 'insert', afterIndex: j })
    j += 1
  }

  const hunks: ParagraphDiffHunk[] = []
  let index = 0
  while (index < operations.length) {
    const operation = operations[index]!
    if (operation.type === 'equal') {
      const left = beforeTokens[operation.beforeIndex!]!
      const right = afterTokens[operation.afterIndex!]!
      hunks.push({
        before: [left.key],
        after: [right.key],
        changed: false,
        beforeTokens: [left],
        afterTokens: [right],
      })
      index += 1
      continue
    }
    const beforeParagraphs: string[] = []
    const afterParagraphs: string[] = []
    const beforeRaw: ParagraphDiffToken[] = []
    const afterRaw: ParagraphDiffToken[] = []
    while (index < operations.length && operations[index]!.type !== 'equal') {
      const current = operations[index]!
      if (current.type === 'delete') {
        const token = beforeTokens[current.beforeIndex!]!
        beforeParagraphs.push(token.key)
        beforeRaw.push(token)
      } else {
        const token = afterTokens[current.afterIndex!]!
        afterParagraphs.push(token.key)
        afterRaw.push(token)
      }
      index += 1
    }
    hunks.push({
      before: beforeParagraphs,
      after: afterParagraphs,
      changed: true,
      beforeTokens: beforeRaw,
      afterTokens: afterRaw,
    })
  }
  return hunks
}

function tokensText(tokens: readonly ParagraphDiffToken[]): string {
  return tokens.map((token) => `${token.raw}${token.separator}`).join('')
}

export function applyParagraphHunks(
  hunks: readonly ParagraphDiffHunk[],
  accepted: readonly boolean[],
): string {
  if (hunks.length === 0) return ''
  const allSeparators = hunks.flatMap((hunk) => [
    ...(hunk.beforeTokens ?? []).map((token) => token.separator),
    ...(hunk.afterTokens ?? []).map((token) => token.separator),
  ])
  const fallbackSeparator = allSeparators.some((separator) => separator.includes('\r\n'))
    ? '\r\n\r\n'
    : '\n\n'
  const selected: ParagraphDiffToken[] = []
  for (const [index, hunk] of hunks.entries()) {
    const useBefore = hunk.changed && accepted[index] === false
    const tokens = useBefore ? hunk.beforeTokens : hunk.afterTokens
    if (tokens) {
      selected.push(...tokens)
      continue
    }
    const paragraphs = useBefore ? hunk.before : hunk.after
    for (const paragraph of paragraphs) {
      selected.push({ raw: paragraph, key: paragraph, separator: '' })
    }
  }
  return selected
    .map((token, index) =>
      index === selected.length - 1
        ? token.raw
        : `${token.raw}${token.separator || fallbackSeparator}`,
    )
    .join('')
}
