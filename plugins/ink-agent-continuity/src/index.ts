import { defineAgent, definePlugin } from '@inkcube/sdk'

export const continuityAgent = defineAgent({
  id: 'continuity',
  title: '连续性审计',
  modelRole: 'continuity',
  allowedTools: ['chapter.read', 'ledger.read', 'rules.lint', 'ledger.reconcile'],
  temperature: 0.2,
  maxOutputTokens: 6000,
  budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 6000 },
})

export default definePlugin({
  id: 'ink-plugin-agent-continuity',
  name: '连续性审计',
  version: '0.1.0',
  kinds: ['agent'],
  apply(ctx) {
    ctx.registerAgent(continuityAgent)
    ctx.log('continuity agent registered')
  },
})
