import { describe, expect, it } from 'vitest'
import {
  createInkThemeOverrides,
  darkTokens,
  lightTokens,
  motion,
  naiveThemeTokens,
  naiveThemeTokensFor,
  radius,
  spacing,
} from '@inkcube/ui'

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
    expect(lightTokens.accent).toBe('#8A5C22')
  })

  it('正文对比度达到 AAA（≥ 7:1）', () => {
    expect(contrast(darkTokens.text1, darkTokens.bg0)).toBeGreaterThanOrEqual(7)
    expect(contrast(lightTokens.text1, lightTokens.bg0)).toBeGreaterThanOrEqual(7)
  })

  it('亮色次级文字与状态色达到 AA（≥ 4.5:1）', () => {
    for (const token of [
      lightTokens.text2,
      lightTokens.text3,
      lightTokens.accent,
      lightTokens.ok,
      lightTokens.warn,
      lightTokens.danger,
    ]) {
      expect(contrast(token, lightTokens.bg0)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(token, lightTokens.bg2)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('间距 / 圆角 / 动效 / Naive 主题映射', () => {
    expect(spacing).toEqual([4, 8, 12, 16, 24, 32, 48])
    expect(radius.card).toBe(10)
    expect(motion.hover).toContain('120ms')
    expect(naiveThemeTokens.common.primaryColor).toBe(darkTokens.accent)
    const light = naiveThemeTokensFor(false)
    expect(light.common.primaryColor).toBe(lightTokens.accent)
    expect(light.common.bodyColor).toBe(lightTokens.bg0)
    expect(light.common.cardColor).toBe(lightTokens.bg1)
    expect(light.common.textColor1).toBe(lightTokens.text1)
    expect(light.common.modalColor).toBe(lightTokens.bg1)
  })

  it('渲染层主题函数按亮/暗与字号重建 Naive 覆盖', () => {
    const light = createInkThemeOverrides(false, 140)
    expect(light.common?.bodyColor).toBe(lightTokens.bg0)
    expect(light.common?.cardColor).toBe(lightTokens.bg1)
    expect(light.common?.fontSize).toBe('20px')
    const dark = createInkThemeOverrides(true, 90)
    expect(dark.common?.bodyColor).toBe(darkTokens.bg0)
    expect(dark.common?.fontSize).toBe('13px')
  })
})
