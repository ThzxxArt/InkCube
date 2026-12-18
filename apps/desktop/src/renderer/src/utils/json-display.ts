/**
 * 归档抽查弹框的 JSON/摘要展示工具。
 *
 * handoff / 嵌套摘要字段必须以可读缩进展示，不能再把对象直接扔成单行
 * JSON.stringify 文本。
 */
export function formatJson(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === undefined) return ''
  try {
    const formatted = JSON.stringify(value, null, 2)
    return formatted ?? String(value)
  } catch {
    return String(value)
  }
}

export function formatInlineValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) {
    if (value.every((item) => item === null || typeof item !== 'object')) {
      return value.map((item) => String(item ?? '')).join('、')
    }
    return formatJson(value)
  }
  if (typeof value === 'object') return formatJson(value)
  return String(value)
}

export function isStructuredValue(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (Array.isArray(value)) return value.some((item) => item !== null && typeof item === 'object')
  return typeof value === 'object'
}
