import { definePlugin } from '@inkcube/sdk'

export default definePlugin({
  id: 'ink-plugin-style-cold-suspense',
  name: '冷硬悬疑风格包',
  version: '0.1.0',
  kinds: ['rulepack', 'theme'],
  apply(ctx) {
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
    ctx.log('cold-suspense style tokens registered')
  },
})
