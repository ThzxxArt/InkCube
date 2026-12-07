import { definePlugin } from '@inkcube/sdk'

function toleranceOf(value: unknown): number {
  const config = (value && typeof value === 'object' ? value : {}) as { tolerance?: unknown }
  return typeof config.tolerance === 'number' &&
    Number.isFinite(config.tolerance) &&
    config.tolerance >= 0.5 &&
    config.tolerance <= 5
    ? config.tolerance
    : 2
}

export default definePlugin({
  id: 'ink-plugin-style-wuxia-classic',
  name: '武侠古典风格包',
  version: '0.2.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx, rawConfig) {
    const tolerance = toleranceOf(rawConfig)
    const scope = { panel: 'style-profile', stylePack: 'wuxia-classic', tolerance }
    ctx.registerUi('quality.column', {
      id: 'wuxia-classic-style',
      title: '风格偏差',
      description: `武侠古典 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'wuxia-classic-style-view',
      title: '武侠古典风格',
      description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
      kind: 'page',
      data: scope,
    })
    ctx.registerUi('theme.tokens', {
      id: 'wuxia-classic-theme',
      title: '武侠古典 · 青锋',
      description: '旧金主色、青锋信息色与克制警示。',
      kind: 'theme',
      data: { stylePack: 'wuxia-classic' },
      tokens: {
        '--ink-accent': '#B08A4F',
        '--ink-accent-2': '#5F8A6A',
        '--ink-ok': '#6F8F72',
        '--ink-warn': '#C49A5A',
        '--ink-danger': '#A85E5E',
        '--ink-quote': '#8A6A4F',
      },
    })
    ctx.log(`wuxia-classic style profile + theme registered: tolerance=${tolerance}`)
  },
})
