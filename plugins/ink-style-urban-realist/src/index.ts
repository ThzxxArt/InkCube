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
  id: 'ink-plugin-style-urban-realist',
  name: '都市现实风格包',
  version: '0.2.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx, rawConfig) {
    const tolerance = toleranceOf(rawConfig)
    const scope = { panel: 'style-profile', stylePack: 'urban-realist', tolerance }
    ctx.registerUi('quality.column', {
      id: 'urban-realist-style',
      title: '风格偏差',
      description: `都市现实 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'urban-realist-style-view',
      title: '都市现实风格',
      description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
      kind: 'page',
      data: scope,
    })
    ctx.registerUi('theme.tokens', {
      id: 'urban-realist-theme',
      title: '都市现实 · 街灯',
      description: '暖金主色、城市蓝信息色与中性灰底。',
      kind: 'theme',
      data: { stylePack: 'urban-realist' },
      tokens: {
        '--ink-accent': '#C8A15A',
        '--ink-accent-2': '#5B8CFF',
        '--ink-ok': '#4FAE7A',
        '--ink-warn': '#D9A23B',
        '--ink-danger': '#D96A6A',
        '--ink-quote': '#7A8C9A',
      },
    })
    ctx.log(`urban-realist style profile + theme registered: tolerance=${tolerance}`)
  },
})
