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
  id: 'ink-plugin-style-hot-xuanhuan',
  name: '热血玄幻风格包',
  version: '0.2.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx, rawConfig) {
    const tolerance = toleranceOf(rawConfig)
    const scope = { panel: 'style-profile', stylePack: 'hot-xuanhuan', tolerance }
    ctx.registerUi('quality.column', {
      id: 'hot-xuanhuan-style',
      title: '风格偏差',
      description: `热血玄幻 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'hot-xuanhuan-style-view',
      title: '热血玄幻风格',
      description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
      kind: 'page',
      data: scope,
    })
    ctx.registerUi('theme.tokens', {
      id: 'hot-xuanhuan-theme',
      title: '热血玄幻 · 赤霄',
      description: '赤金主色、炽橙信息色与高对比警示。',
      kind: 'theme',
      data: { stylePack: 'hot-xuanhuan' },
      tokens: {
        '--ink-accent': '#D97A3A',
        '--ink-accent-2': '#E0A23B',
        '--ink-ok': '#6FA98C',
        '--ink-warn': '#D9A23B',
        '--ink-danger': '#C95A4A',
        '--ink-quote': '#B56A3C',
      },
    })
    ctx.log(`hot-xuanhuan style profile + theme registered: tolerance=${tolerance}`)
  },
})
