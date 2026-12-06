import type { GlobalThemeOverrides } from 'naive-ui'
import { createInkThemeOverrides } from '@inkcube/ui'

/**
 * Naive UI 主题必须跟随应用主题与字号实时重建。
 *
 * 之前这里固定使用暗色令牌，导致设置页切到亮色后只有自定义 CSS 变量变化，
 * Naive UI 的按钮、输入框、卡片和弹框仍然保持暗色。把主题令牌与字号收敛到
 * 一个纯函数后，App.vue 可以直接 computed，切换主题无需重启。
 */
export function createThemeOverrides(dark: boolean, fontScale = 100): GlobalThemeOverrides {
  return createInkThemeOverrides(dark, fontScale) as GlobalThemeOverrides
}

export const themeOverrides: GlobalThemeOverrides = createThemeOverrides(true)
