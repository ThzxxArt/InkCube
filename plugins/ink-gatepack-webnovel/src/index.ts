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
    ctx.registerUi('quality.column', {
      id: 'webnovel-compliance',
      title: '平台合规',
      description: 'R-X 平台禁词与网文规则包；advisory 命中时在质量台提示。',
      kind: 'badge',
      data: { gate: 'XG-webnovel-platform', severity: 'advisory' },
    })
    ctx.registerUi('stage.views', {
      id: 'webnovel-compliance-view',
      title: '平台合规',
      description: '查看网文平台禁词 XG-webnovel-platform 的逐章命中、P3/P5 适用范围与质量台入口。',
      kind: 'page',
      data: { gate: 'XG-webnovel-platform', appliesTo: 'P3 / P5', severity: 'advisory' },
    })
    ctx.log('webnovel advisory gate + quality column + stage view registered')
  },
})
