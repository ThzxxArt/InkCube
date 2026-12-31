import { InkError } from '@inkcube/contract'

/**
 * 语义检查的 pass 只接受布尔值；兼容模型偶发的 "true"/"false" 字符串。
 * 其他值一律拒绝，避免 Boolean("false") === true 把失败项放行。
 */
export function parseSemanticPass(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (value === 'true') return true
  if (value === 'false') return false
  throw new InkError('INK_SCHEMA_FIELD_MISSING', '语义检查 pass 必须是布尔值')
}

/**
 * 解析模型返回的 JSON 对象。
 *
 * 模型偶尔会在数组/对象结尾前被截断，或在末尾多一个逗号。这里先按原样解析，
 * 失败后只做“不改变已有字段”的收尾修复（去尾逗号、补齐未闭合括号），
 * 避免整条生成链路因为一个尾逗号或截断而中止。字段完整性仍由调用方校验。
 */
/**
 * 从 start 开始扫描第一个括号平衡的 JSON 值。
 *
 * 只按“最后一个 }/]”截取会把 JSON 后面的说明 `参考[1]` 误当成结尾，
 * 也会把 `[注意] {...}` 里的方括号当成 JSON 起点。这里做字符串感知的
 * 深度扫描，失败时再由调用方回退到截断修复。
 */
function scanBalancedJson(text: string, start: number): string | null {
  const opener = text[start]
  if (opener !== '{' && opener !== '[') return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{' || char === '[') depth += 1
    else if (char === '}' || char === ']') {
      depth -= 1
      if (depth === 0) return text.slice(start, index + 1)
    }
  }
  return null
}

function parseJsonAt(
  text: string,
  start: number,
): { ok: true; value: unknown; end: number } | { ok: false } {
  const balanced = scanBalancedJson(text, start)
  const source = text.slice(start)
  const ends = [source.lastIndexOf('}'), source.lastIndexOf(']')].filter((value) => value > 0)
  const lastEnd = ends.length > 0 ? Math.max(...ends) : -1
  const candidates = [
    ...(balanced ? [balanced] : []),
    lastEnd > 0 ? source.slice(0, lastEnd + 1) : source,
    source,
  ]
  for (const candidate of candidates) {
    for (const value of [candidate, repairJson(candidate)]) {
      try {
        const parsed = JSON.parse(value) as unknown
        return { ok: true, value: parsed, end: start + candidate.length }
      } catch {
        // 尝试下一种修复方式。
      }
    }
  }
  return { ok: false }
}

export function parseModelJson(text: string, label = '模型输出'): unknown {
  const positions: number[] = []
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '{' || char === '[') positions.push(index)
  }
  if (positions.length === 0) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `${label}缺少 JSON 值`)
  }
  let arrayFallback: unknown
  let hasArrayFallback = false
  const skipped = new Set<number>()
  let attempts = 0
  for (const start of positions) {
    if (skipped.has(start)) continue
    attempts += 1
    if (attempts > 200) break
    const parsed = parseJsonAt(text, start)
    if (!parsed.ok) continue
    if (parsed.value && typeof parsed.value === 'object' && !Array.isArray(parsed.value)) {
      return parsed.value
    }
    if (Array.isArray(parsed.value)) {
      if (!hasArrayFallback) {
        arrayFallback = parsed.value
        hasArrayFallback = true
      }
      // 已解析的数组内部对象不再是独立候选；否则 `[{"a":1}]` 会被内部对象抢占。
      for (const inner of positions) {
        if (inner > start && inner < parsed.end) skipped.add(inner)
      }
    }
  }
  if (hasArrayFallback) return arrayFallback
  throw new InkError('INK_SCHEMA_PARSE_FAILED', `${label} JSON 解析失败`)
}

/**
 * 归一化摘要卡结构。
 *
 * 真实模型偶尔会把 `handoff` 嵌进 `summary`，导致归档阶段明明生成了完整内容却
 * 因顶层缺 `handoff` 被拒绝。这里只在结构可安全还原时把嵌套 `handoff` 提升到
 * 顶层，不补造任何字段；其余缺失仍由调用方拒绝。
 */
export function normalizeSummaryPayload(raw: unknown): {
  summary: Record<string, unknown>
  handoff: Record<string, unknown>
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '摘要卡必须是对象')
  }
  const root = raw as Record<string, unknown>
  const summaryValue = root.summary
  if (!summaryValue || typeof summaryValue !== 'object' || Array.isArray(summaryValue)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '摘要卡缺 summary')
  }
  const summary = summaryValue as Record<string, unknown>
  let handoffValue = root.handoff
  if (
    (!handoffValue || typeof handoffValue !== 'object' || Array.isArray(handoffValue)) &&
    summary.handoff &&
    typeof summary.handoff === 'object' &&
    !Array.isArray(summary.handoff)
  ) {
    handoffValue = summary.handoff
    delete summary.handoff
  }
  if (!handoffValue || typeof handoffValue !== 'object' || Array.isArray(handoffValue)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '摘要卡缺 handoff')
  }
  if (Object.keys(handoffValue as Record<string, unknown>).length === 0) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', 'handoff 不能为空')
  }
  return { summary, handoff: handoffValue as Record<string, unknown> }
}

/**
 * 仅做结构收尾：删除闭括号前的尾逗号，并补齐未闭合的 `]` / `}`。
 * 不补全缺失的键值，避免把截断内容伪装成完整数据。
 */
export function repairJson(source: string): string {
  const text = source.trim()
  const output: string[] = []
  const stack: string[] = []
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? ''
    if (inString) {
      output.push(char)
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      output.push(char)
      continue
    }
    if (char === ',') {
      // 只在字符串外删除闭括号前（或截断末尾）的尾逗号；不能破坏字符串字面量内的 ",}" / ",]"。
      let lookahead = index + 1
      while (lookahead < text.length && /\s/u.test(text[lookahead] ?? '')) lookahead += 1
      const next = text[lookahead]
      if (lookahead >= text.length || next === '}' || next === ']') continue
    }
    if (char === '{' || char === '[') stack.push(char)
    else if (char === '}' || char === ']') stack.pop()
    output.push(char)
  }
  if (inString) {
    // 截断在转义符后时，末尾孤立反斜杠会把补上的引号转义掉，生成非法 JSON。
    if (escaped && output.at(-1) === '\\') output.pop()
    output.push('"')
  }
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    output.push(stack[index] === '{' ? '}' : ']')
  }
  return output.join('')
}
