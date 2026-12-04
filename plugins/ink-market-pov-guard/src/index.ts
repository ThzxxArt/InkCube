import { defineGate, definePlugin } from '@inkcube/sdk'

export const povGate = defineGate({
  id: 'XG-market-pov',
  title: '视角人物在场检查',
  severity: 'advisory',
  order: 110,
  appliesTo: ['P3', 'P5'],
})

export default definePlugin({
  id: 'ink-plugin-market-pov-guard',
  name: '视角守卫',
  version: '0.1.0',
  kinds: ['gate'],
  apply(ctx) {
    ctx.registerGate(povGate)
    ctx.log('market pov gate registered')
  },
})
