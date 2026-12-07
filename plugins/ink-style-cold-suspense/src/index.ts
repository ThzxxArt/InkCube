import { definePlugin, type PluginContext } from '@inkcube/sdk'

const METRICS = {
  sentenceMin: 18,
  sentenceMax: 26,
  dialogueMin: 0.18,
  dialogueMax: 0.28,
  idiomMin: 2,
  idiomMax: 6,
  rhetoricMin: 3,
  rhetoricMax: 7,
  shortRunMin: 0.25,
  shortRunMax: 0.4,
  paragraphMin: 60,
  paragraphMax: 110,
} as const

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
  apply(ctx: PluginContext, rawConfig?: unknown) {
    const tolerance = readTolerance(rawConfig)
    const data = {
      panel: 'style-profile',
      stylePack: 'cold-suspense',
      tolerance,
      ...METRICS,
    }
    ctx.registerUi('quality.column', {
      id: 'cold-suspense-style',
      title: '风格偏差',
      description: `冷硬悬疑 8 项风格指标；容差 z ≤ ${tolerance}。`,
      kind: 'badge',
      data: { stylePack: 'cold-suspense', tolerance },
    })
    ctx.registerUi('stage.views', {
      id: 'cold-suspense-style-view',
      title: '冷硬悬疑风格',
      description: '查看 R-S-01..08 的逐章偏差、风格包目标区间与稿件台入口。',
      kind: 'page',
      data,
    })
    ctx.registerUi('theme.tokens', {
      id: 'cold-suspense-theme',
      title: '冷硬悬疑 · 雾灯',
      description: '低饱和金属灰、雾蓝信息色与朱批警示；只覆盖 --ink-* 令牌。',
      kind: 'theme',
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
