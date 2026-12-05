import { defineGate, definePlugin } from '@inkcube/sdk'

export const dialogueGate = defineGate({
  id: 'XG-market-dialogue',
  title: '对话节奏与信息密度检查',
  severity: 'advisory',
  order: 111,
  appliesTo: ['P3', 'P4', 'P5'],
  rules: [
    {
      code: 'R-L-09',
      pattern: '[“"][^”"\\n]{80,}[”"]',
      flags: 'u',
      message: '单段对话过长，建议拆分动作与停顿',
      severity: 'advisory',
    },
  ],
})

export default definePlugin({
  id: 'ink-plugin-market-dialogue-rhythm',
  name: '对话节奏检查',
  version: '0.1.0',
  kinds: ['gate'],
  apply(ctx) {
    ctx.registerGate(dialogueGate)
    ctx.log('market dialogue gate registered')
  },
})
