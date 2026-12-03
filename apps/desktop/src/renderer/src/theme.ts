import type { GlobalThemeOverrides } from 'naive-ui'
import { naiveThemeTokens } from '@inkcube/ui'

export const themeOverrides: GlobalThemeOverrides = {
  common: {
    ...naiveThemeTokens.common,
    borderRadius: '8px',
    borderRadiusSmall: '6px',
    fontFamily: "'Inter', 'PingFang SC', 'Microsoft YaHei', system-ui, -apple-system, sans-serif",
    fontFamilyMono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
  },
  Card: {
    borderRadius: '10px',
  },
  Button: {
    borderRadiusMedium: '8px',
  },
}
