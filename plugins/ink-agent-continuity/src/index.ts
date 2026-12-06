import { defineAgent, definePlugin } from '@inkcube/sdk'

export const continuityAgent = defineAgent({
  id: 'continuity',
  title: '连续性审计',
  modelRole: 'continuity',
  allowedTools: ['chapter.read', 'ledger.read', 'rules.lint', 'ledger.reconcile'],
  temperature: 0.2,
  maxOutputTokens: 48000,
  budget: { maxCallsPerChapter: 10, maxTokensPerChapter: 256000 },
})

export default definePlugin({
  id: 'ink-plugin-agent-continuity',
  name: '连续性审计',
  version: '0.1.0',
  kinds: ['agent'],
  apply(ctx) {
    ctx.registerAgent(continuityAgent)
    ctx.registerUi('manuscript.right.tab', {
      id: 'continuity-auditor',
      title: '连续性审计',
      description: 'SEM-01..05 与八类账本对账由 P6 语义检查执行；本面板提示当前章审计入口。',
      kind: 'panel',
      data: { agent: 'continuity', stage: 'P6' },
    })
    ctx.log('continuity agent + manuscript tab registered')
  },
})
