/**
 * 本地时间展示工具。
 *
 * ISO 字符串通常带 UTC 时区；直接 slice 会把时间显示成 UTC（东八区慢 8 小时）。
 * 统一解析为 Date 后按本地时区格式化，非法值回退原始字符串避免显示空白。
 */
function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function parse(value: string): Date | null {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatLocalDate(value: string): string {
  const date = parse(value)
  if (!date) return value
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function formatLocalTime(value: string): string {
  const date = parse(value)
  if (!date) return value
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function formatLocalDateTime(value: string): string {
  const date = parse(value)
  if (!date) return value
  return `${formatLocalDate(value)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatLocalShortDateTime(value: string): string {
  const date = parse(value)
  if (!date) return value
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`
}
