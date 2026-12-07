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
  id: 'ink-plugin-style-sci-fi-hard',
  name: '硬科幻风格包',
  version: '0.2.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx, rawConfig) {
    const tolerance = toleranceOf(rawConfig)
    const scope = { panel: 'style-profile', stylePack: 'sci-fi-hard', tolerance }
    ctx.registerUi('quality.column', {
      id: 'sci-fi-hard-style',
      title: '风格偏差',
      description: `硬科幻 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'sci-fi-hard-style-view',
      title: '硬科幻风格',
      description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
      kind: 'page',
      data: scope,
    })
    ctx.registerUi('theme.tokens', {
      id: 'sci-fi-hard-theme',
      title: '硬科幻 · 轨道',
      description: '冷蓝主色、靛紫信息色与仪器式对比。',
      kind: 'theme',
      data: { stylePack: 'sci-fi-hard' },
      tokens: {
        '--ink-accent': '#6FA8C9',
        '--ink-accent-2': '#7A8CFF',
        '--ink-ok': '#5FA89A',
        '--ink-warn': '#C9A15A',
        '--ink-danger': '#C96B6B',
        '--ink-quote': '#8A7AC9',
      },
    })
    ctx.log(`sci-fi-hard style profile + theme registered: tolerance=${tolerance}`)
  },
})
