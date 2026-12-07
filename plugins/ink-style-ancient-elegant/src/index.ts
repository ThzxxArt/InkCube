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
  id: 'ink-plugin-style-ancient-elegant',
  name: '古风雅致风格包',
  version: '0.2.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx, rawConfig) {
    const tolerance = toleranceOf(rawConfig)
    const scope = { panel: 'style-profile', stylePack: 'ancient-elegant', tolerance }
    ctx.registerUi('quality.column', {
      id: 'ancient-elegant-style',
      title: '风格偏差',
      description: `古风雅致 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'ancient-elegant-style-view',
      title: '古风雅致风格',
      description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
      kind: 'page',
      data: scope,
    })
    ctx.registerUi('theme.tokens', {
      id: 'ancient-elegant-theme',
      title: '古风雅致 · 青瓷',
      description: '青瓷绿、旧金与克制的朱砂警示。',
      kind: 'theme',
      data: { stylePack: 'ancient-elegant' },
      tokens: {
        '--ink-accent': '#B08A4F',
        '--ink-accent-2': '#7C9A8A',
        '--ink-ok': '#6F8F72',
        '--ink-warn': '#C49A5A',
        '--ink-danger': '#A85E5E',
        '--ink-quote': '#7B6D9A',
      },
    })
    ctx.log(`ancient-elegant style profile + theme registered: tolerance=${tolerance}`)
  },
})
