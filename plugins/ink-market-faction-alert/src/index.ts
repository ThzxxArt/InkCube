import { defineGate, definePlugin } from '@inkcube/sdk'

export const factionGate = defineGate({
  id: 'XG-market-faction',
  title: '势力关系无过渡翻转提醒',
  severity: 'advisory',
  order: 112,
  appliesTo: ['P6', 'P9'],
})

export default definePlugin({
  id: 'ink-plugin-market-faction-alert',
  name: '势力关系提醒',
  version: '0.1.0',
  kinds: ['gate', 'rulepack'],
  apply(ctx) {
    ctx.registerGate(factionGate)
    ctx.log('market faction gate registered')
  },
})
