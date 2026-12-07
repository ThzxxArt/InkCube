import { describe, expect, it } from 'vitest'
import { contributionAppliesToStyle } from '../../apps/desktop/src/renderer/src/utils/plugin-visibility.js'

const entry = (stylePack?: string) => ({
  pluginId: 'ink-plugin-style-hot-xuanhuan',
  slot: 'stage.views' as const,
  id: 'hot-xuanhuan-style-view',
  title: '热血玄幻风格',
  ...(stylePack ? { data: { stylePack } } : {}),
})

describe('风格包插件展示过滤', () => {
  it('风格包贡献点只在当前项目风格匹配时展示', () => {
    const hot = entry('hot-xuanhuan')
    expect(contributionAppliesToStyle(hot, 'hot-xuanhuan')).toBe(true)
    expect(contributionAppliesToStyle(hot, 'cold-suspense')).toBe(false)
    expect(contributionAppliesToStyle(hot)).toBe(false)
  })

  it('非风格贡献点不受项目风格影响', () => {
    const generic = entry()
    expect(contributionAppliesToStyle(generic, 'cold-suspense')).toBe(true)
    expect(contributionAppliesToStyle(generic)).toBe(true)
  })
})
