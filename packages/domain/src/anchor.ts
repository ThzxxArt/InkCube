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
  const paragraph = paragraphs[anchor.paragraph]
  if (paragraph) {
    const local = paragraph.text.indexOf(anchor.quote)
    if (local >= 0) {
      return {
        start: paragraph.start + local,
        end: paragraph.start + local + anchor.quote.length,
        valid: true,
        paragraph: anchor.paragraph,
      }
    }
  }
  const global = text.indexOf(anchor.quote)
  if (global >= 0) {
    const relocated = paragraphs.findIndex(
      (item) => global >= item.start && global < item.start + item.text.length,
    )
    return {
      start: global,
      end: global + anchor.quote.length,
      valid: false,
      paragraph: relocated,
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
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array.from({ length: b.length + 1 }, () => 0),
  )
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i]![j] =
        a[i] === b[j]
          ? (table[i + 1]![j + 1] ?? 0) + 1
          : Math.max(table[i + 1]![j] ?? 0, table[i]![j + 1] ?? 0)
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
    } else if ((table[i + 1]![j] ?? 0) >= (table[i]![j + 1] ?? 0)) {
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
