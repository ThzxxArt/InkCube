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
  id: 'ink-plugin-style-sweet-romance',
  name: '甜宠言情风格包',
  version: '0.2.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx, rawConfig) {
    const tolerance = toleranceOf(rawConfig)
    const scope = { panel: 'style-profile', stylePack: 'sweet-romance', tolerance }
    ctx.registerUi('quality.column', {
      id: 'sweet-romance-style',
      title: '风格偏差',
      description: `甜宠言情 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'sweet-romance-style-view',
      title: '甜宠言情风格',
      description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
      kind: 'page',
      data: scope,
    })
    ctx.registerUi('theme.tokens', {
      id: 'sweet-romance-theme',
      title: '甜宠言情 · 糖霜',
      description: '柔粉主色、藕紫信息色与低饱和警示。',
      kind: 'theme',
      data: { stylePack: 'sweet-romance' },
      tokens: {
        '--ink-accent': '#D98AA6',
        '--ink-accent-2': '#B77AD9',
        '--ink-ok': '#6FA98C',
        '--ink-warn': '#D9A23B',
        '--ink-danger': '#C96B7A',
        '--ink-quote': '#A67AC9',
      },
    })
    ctx.log(`sweet-romance style profile + theme registered: tolerance=${tolerance}`)
  },
})
