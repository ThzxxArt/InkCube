import { describe, expect, it } from 'vitest'
import {
  formatLocalDate,
  formatLocalDateTime,
  formatLocalShortDateTime,
  formatLocalTime,
} from '../../apps/desktop/src/renderer/src/utils/time-format.js'

describe('本地时间展示', () => {
  it('把带时区 ISO 时间按本地时区格式化，而不是截取 UTC 字符串', () => {
    const iso = '2026-12-27T01:02:03.000Z'
    const date = new Date(iso)
    const pad = (value: number) => String(value).padStart(2, '0')
    expect(formatLocalDate(iso)).toBe(
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    )
    expect(formatLocalTime(iso)).toBe(
      `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
    )
    expect(formatLocalDateTime(iso)).toBe(
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
        date.getHours(),
      )}:${pad(date.getMinutes())}`,
    )
    expect(formatLocalShortDateTime(iso)).toBe(
      `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
        date.getMinutes(),
      )}`,
    )
  })

  it('非法时间字符串原样回退，不显示空白', () => {
    expect(formatLocalDate('not-a-date')).toBe('not-a-date')
    expect(formatLocalTime('not-a-date')).toBe('not-a-date')
    expect(formatLocalDateTime('not-a-date')).toBe('not-a-date')
    expect(formatLocalShortDateTime('not-a-date')).toBe('not-a-date')
  })
})
