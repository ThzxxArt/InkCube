import { describe, expect, it } from 'vitest'
import { darkTokens, lightTokens, motion, naiveThemeTokens, radius, spacing } from '@inkcube/ui'

function luminance(hex: string): number {
  const value = hex.replace('#', '')
  const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255)
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0)
}

function contrast(a: string, b: string): number {
  const l1 = luminance(a)
  const l2 = luminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

describe('design tokens', () => {
  it('暗色 / 亮色令牌齐全', () => {
    expect(Object.keys(darkTokens)).toHaveLength(13)
    expect(Object.keys(lightTokens)).toHaveLength(13)
    expect(darkTokens.accent).toBe('#C8A15A')
    expect(lightTokens.accent).toBe('#9A6B2F')
  })

  it('正文对比度达到 AAA（≥ 7:1）', () => {
    expect(contrast(darkTokens.text1, darkTokens.bg0)).toBeGreaterThanOrEqual(7)
    expect(contrast(lightTokens.text1, lightTokens.bg0)).toBeGreaterThanOrEqual(7)
  })

  it('间距 / 圆角 / 动效 / Naive 主题映射', () => {
    expect(spacing).toEqual([4, 8, 12, 16, 24, 32, 48])
    expect(radius.card).toBe(10)
    expect(motion.hover).toContain('120ms')
    expect(naiveThemeTokens.common.primaryColor).toBe(darkTokens.accent)
  })
})
