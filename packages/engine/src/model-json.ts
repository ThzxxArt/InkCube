import { InkError } from '@inkcube/contract'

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
