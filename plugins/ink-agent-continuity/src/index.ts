import { defineAgent, definePlugin, type PluginContext } from '@inkcube/sdk'

interface ContinuityConfig {
  maxCallsPerChapter?: unknown
  maxTokensPerChapter?: unknown
  temperature?: unknown
}

function readConfig(value: unknown): {
  maxCallsPerChapter: number
  maxTokensPerChapter: number
  temperature: number
} {
  const config = (value && typeof value === 'object' ? value : {}) as ContinuityConfig
  const calls =
    typeof config.maxCallsPerChapter === 'number' &&
    Number.isInteger(config.maxCallsPerChapter) &&
    config.maxCallsPerChapter >= 1 &&
    config.maxCallsPerChapter <= 50
      ? config.maxCallsPerChapter
      : 10
  const tokens =
    typeof config.maxTokensPerChapter === 'number' &&
    Number.isInteger(config.maxTokensPerChapter) &&
    config.maxTokensPerChapter >= 10_000 &&
    config.maxTokensPerChapter <= 2_000_000
      ? config.maxTokensPerChapter
      : 256_000
  const temperature =
    typeof config.temperature === 'number' && config.temperature >= 0 && config.temperature <= 2
      ? config.temperature
      : 0.2
  return { maxCallsPerChapter: calls, maxTokensPerChapter: tokens, temperature }
}

export function buildContinuityAgent(rawConfig: unknown = {}) {
  const config = readConfig(rawConfig)
  return defineAgent({
    id: 'continuity',
    title: '连续性审计',
    modelRole: 'continuity',
    allowedTools: ['chapter.read', 'ledger.read', 'rules.lint', 'ledger.reconcile'],
    temperature: config.temperature,
    maxOutputTokens: 256_000,
    budget: {
      maxCallsPerChapter: config.maxCallsPerChapter,
      maxTokensPerChapter: config.maxTokensPerChapter,
    },
  })
}

export const continuityAgent = buildContinuityAgent()

export default definePlugin({
  id: 'ink-plugin-agent-continuity',
  name: '连续性审计',
  version: '0.2.0',
  kinds: ['agent', 'ui'],
  apply(ctx: PluginContext, rawConfig?: unknown) {
    const config = readConfig(rawConfig)
    ctx.registerAgent(buildContinuityAgent(rawConfig))
    ctx.registerUi('manuscript.right.tab', {
      id: 'continuity-auditor',
      title: '连续性审计',
      description: 'SEM-01..05 与八类账本对账由 P6 语义检查执行；本面板提示当前章审计入口。',
      kind: 'panel',
      data: {
        panel: 'continuity-audit',
        agent: 'continuity',
        stage: 'P6',
        maxCallsPerChapter: config.maxCallsPerChapter,
      },
    })
    ctx.registerUi('stage.views', {
      id: 'continuity-audit-view',
      title: '连续性审计',
      description: '按章查看 R-C-01..12 与 SEM-01..05 命中、锁定设定和账本风险。',
      kind: 'page',
      data: {
        panel: 'continuity-audit',
        agent: 'continuity',
        stage: 'P6',
        semantic: 'SEM-01..05',
        maxCallsPerChapter: config.maxCallsPerChapter,
        maxTokensPerChapter: config.maxTokensPerChapter,
      },
    })
    ctx.log(
      `continuity agent + dashboard registered: calls=${config.maxCallsPerChapter} tokens=${config.maxTokensPerChapter}`,
    )
  },
})
