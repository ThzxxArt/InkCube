import { definePlugin } from '@inkcube/sdk'

export default definePlugin({
  id: 'ink-plugin-style-cold-suspense',
  name: '冷硬悬疑风格包',
  version: '0.1.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx) {
    ctx.log('cold-suspense style tokens registered')
  },
})
