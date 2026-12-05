import { defineGate, definePlugin } from '@inkcube/sdk'

export const webnovelGate = defineGate({
  id: 'XG-webnovel-platform',
  title: '网文平台合规附加检查',
  severity: 'advisory',
  order: 100,
  appliesTo: ['P3', 'P5'],
  rules: [
    {
      code: 'R-X-01',
      pattern: '政治|色情|赌博|毒品',
      flags: 'u',
      message: '网文平台禁词命中',
      severity: 'advisory',
    },
  ],
})

export default definePlugin({
  id: 'ink-plugin-gatepack-webnovel',
  name: '网文门控包',
  version: '0.1.0',
  kinds: ['gate', 'rulepack'],
  apply(ctx) {
    ctx.registerGate(webnovelGate)
    ctx.log('webnovel advisory gate registered')
  },
})
