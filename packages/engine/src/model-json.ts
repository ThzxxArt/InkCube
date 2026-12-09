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
export function parseModelJson(text: string, label = '模型输出'): unknown {
  const start = text.indexOf('{')
  if (start < 0) throw new InkError('INK_SCHEMA_PARSE_FAILED', `${label}缺少 JSON 对象`)
  const source = text.slice(start)
  const lastBrace = source.lastIndexOf('}')
  const candidates = lastBrace > 0 ? [source.slice(0, lastBrace + 1), source] : [source]
  for (const candidate of candidates) {
    for (const value of [candidate, repairJson(candidate)]) {
      try {
        return JSON.parse(value) as unknown
      } catch {
        // 尝试下一种修复方式。
      }
    }
  }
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
  return { summary, handoff: handoffValue as Record<string, unknown> }
}

/**
 * 仅做结构收尾：删除闭括号前的尾逗号，并补齐未闭合的 `]` / `}`。
 * 不补全缺失的键值，避免把截断内容伪装成完整数据。
 */
export function repairJson(source: string): string {
  let text = source.trim().replace(/,\s*([}\]])/gu, '$1')
  const stack: string[] = []
  let inString = false
  let escaped = false
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{' || char === '[') stack.push(char)
    else if (char === '}' || char === ']') stack.pop()
  }
  if (inString) text += '"'
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    text += stack[index] === '{' ? '}' : ']'
  }
  return text.replace(/,\s*([}\]])/gu, '$1')
}
