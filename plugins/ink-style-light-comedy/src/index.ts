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
  id: 'ink-plugin-style-light-comedy',
  name: '轻喜日常风格包',
  version: '0.2.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx, rawConfig) {
    const tolerance = toleranceOf(rawConfig)
    const scope = { panel: 'style-profile', stylePack: 'light-comedy', tolerance }
    ctx.registerUi('quality.column', {
      id: 'light-comedy-style',
      title: '风格偏差',
      description: `轻喜日常 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'light-comedy-style-view',
      title: '轻喜日常风格',
      description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
      kind: 'page',
      data: scope,
    })
    ctx.registerUi('theme.tokens', {
      id: 'light-comedy-theme',
      title: '轻喜日常 · 晴窗',
      description: '暖黄主色、晴空蓝信息色与轻快警示。',
      kind: 'theme',
      data: { stylePack: 'light-comedy' },
      tokens: {
        '--ink-accent': '#D9B85A',
        '--ink-accent-2': '#6FB3C9',
        '--ink-ok': '#6FAE7A',
        '--ink-warn': '#D9A23B',
        '--ink-danger': '#D96A6A',
        '--ink-quote': '#9A8AC9',
      },
    })
    ctx.log(`light-comedy style profile + theme registered: tolerance=${tolerance}`)
  },
})
