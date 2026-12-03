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
 */
export const naiveThemeTokens = {
  common: {
    primaryColor: darkTokens.accent,
    primaryColorHover: '#D4B06E',
    primaryColorPressed: '#B68F4A',
    infoColor: darkTokens.accent2,
    successColor: darkTokens.ok,
    warningColor: darkTokens.warn,
    errorColor: darkTokens.danger,
    bodyColor: darkTokens.bg0,
    cardColor: darkTokens.bg1,
    borderColor: darkTokens.line,
    textColorBase: darkTokens.text1,
    textColor1: darkTokens.text1,
    textColor2: darkTokens.text2,
    textColor3: darkTokens.text3,
  },
} as const
