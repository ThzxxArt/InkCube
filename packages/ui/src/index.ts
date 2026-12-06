export interface InkColorTokens {
  bg0: string
  bg1: string
  bg2: string
  line: string
  text1: string
  text2: string
  text3: string
  accent: string
  accent2: string
  ok: string
  warn: string
  danger: string
  quote: string
}

export const darkTokens: InkColorTokens = {
  bg0: '#0E1013',
  bg1: '#14171C',
  bg2: '#1B1F25',
  line: '#262B33',
  text1: '#E8E6E1',
  text2: '#A7A69F',
  text3: '#6F6E68',
  accent: '#C8A15A',
  accent2: '#5B8CFF',
  ok: '#4FAE7A',
  warn: '#D9A23B',
  danger: '#D96A6A',
  quote: '#7E6BD9',
}

export const lightTokens: InkColorTokens = {
  bg0: '#FBFAF7',
  bg1: '#FFFFFF',
  bg2: '#F2F0EA',
  line: '#E4E0D6',
  text1: '#1B1A17',
  text2: '#5C5A52',
  text3: '#8C8A80',
  accent: '#9A6B2F',
  accent2: '#2F6BE0',
  ok: '#2F8C5B',
  warn: '#A9761C',
  danger: '#B23B3B',
  quote: '#5A45B8',
}

export const spacing = [4, 8, 12, 16, 24, 32, 48] as const
export const radius = { card: 10, button: 8, input: 8, pill: 999 } as const
export const motion = {
  hover: '120ms cubic-bezier(.2,.8,.2,1)',
  panel: '180ms cubic-bezier(.2,.8,.2,1)',
} as const

export const fontWeight = { regular: 400, medium: 500, semibold: 600 } as const

/**
 * Naive UI themeOverrides 的结构化镜像。
 * 具体接入见 apps/desktop/src/renderer/src/theme.ts。
 *
 * 亮色与暗色共用同一组语义令牌，避免切换主题后 Naive UI 组件仍使用暗色
 * 背景/文字（CSS 变量已切换、组件主题未切换）的割裂状态。
 */
export function naiveThemeTokensFor(dark: boolean) {
  const tokens = dark ? darkTokens : lightTokens
  return {
    common: {
      primaryColor: tokens.accent,
      primaryColorHover: dark ? '#D4B06E' : '#B07C3C',
      primaryColorPressed: dark ? '#B68F4A' : '#7F5722',
      primaryColorSuppl: dark ? '#D4B06E' : '#B07C3C',
      infoColor: tokens.accent2,
      successColor: tokens.ok,
      warningColor: tokens.warn,
      errorColor: tokens.danger,
      bodyColor: tokens.bg0,
      cardColor: tokens.bg1,
      modalColor: tokens.bg1,
      popoverColor: tokens.bg1,
      tableColor: tokens.bg1,
      inputColor: tokens.bg2,
      actionColor: tokens.bg2,
      borderColor: tokens.line,
      dividerColor: tokens.line,
      textColorBase: tokens.text1,
      textColor1: tokens.text1,
      textColor2: tokens.text2,
      textColor3: tokens.text3,
      placeholderColor: tokens.text3,
      placeholderColorDisabled: tokens.text3,
    },
  }
}

export const naiveThemeTokens = naiveThemeTokensFor(true)

export function createInkThemeOverrides(dark: boolean, fontScale = 100) {
  const scale = Math.min(140, Math.max(90, Math.round(fontScale))) / 100
  const fontSize = Math.round(14 * scale)
  return {
    common: {
      ...naiveThemeTokensFor(dark).common,
      borderRadius: '8px',
      borderRadiusSmall: '6px',
      fontFamily: "'Inter', 'PingFang SC', 'Microsoft YaHei', system-ui, -apple-system, sans-serif",
      fontFamilyMono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
      fontSize: `${fontSize}px`,
      fontSizeMini: `${Math.max(10, fontSize - 4)}px`,
      fontSizeSmall: `${Math.max(11, fontSize - 3)}px`,
      fontSizeMedium: `${fontSize}px`,
      fontSizeLarge: `${fontSize + 2}px`,
      fontSizeHuge: `${fontSize + 6}px`,
    },
    Card: { borderRadius: '10px' },
    Button: { borderRadiusMedium: '8px' },
  }
}
