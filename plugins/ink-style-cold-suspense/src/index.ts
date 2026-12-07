import { definePlugin } from '@inkcube/sdk'

function readTolerance(value: unknown): number {
  const config = (value && typeof value === 'object' ? value : {}) as { tolerance?: unknown }
  return typeof config.tolerance === 'number' &&
    Number.isFinite(config.tolerance) &&
    config.tolerance >= 0.5 &&
    config.tolerance <= 5
    ? config.tolerance
    : 2.0
}

export default definePlugin({
  id: 'ink-plugin-style-cold-suspense',
  name: '冷硬悬疑风格包',
  version: '0.2.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx, rawConfig) {
    const tolerance = readTolerance(rawConfig)
    const scope = { panel: 'style-profile', stylePack: 'cold-suspense', tolerance }
    ctx.registerUi('quality.column', {
      id: 'cold-suspense-style',
      title: '风格偏差',
      description: `冷硬悬疑 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'cold-suspense-style-view',
      title: '冷硬悬疑风格',
      description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
      kind: 'page',
      data: scope,
    })
    ctx.registerUi('theme.tokens', {
      id: 'cold-suspense-theme',
      title: '冷硬悬疑 · 雾灯',
      description: '低饱和金属灰、雾蓝信息色与朱批警示；只覆盖 --ink-* 令牌。',
      kind: 'theme',
      data: { stylePack: 'cold-suspense' },
      tokens: {
        '--ink-accent': '#C8A15A',
        '--ink-accent-2': '#6E8FA8',
        '--ink-ok': '#6FA98C',
        '--ink-warn': '#C79A55',
        '--ink-danger': '#C46B6B',
        '--ink-quote': '#8276B8',
      },
    })
    ctx.log(`cold-suspense style profile + theme registered: tolerance=${tolerance}`)
  },
})
