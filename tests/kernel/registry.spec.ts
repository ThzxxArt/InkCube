import { describe, expect, it } from 'vitest'
import { ContributionRegistry } from '@inkcube/kernel'
import type { ToolDefinition } from '@inkcube/sdk'

const tool: ToolDefinition = {
  name: 'demo.tool',
  title: 'Demo',
  description: 'demo',
  scopes: [],
  async handler() {
    return { ok: true }
  },
}

describe('contribution registry', () => {
  it('注册、查询、快照与清空', () => {
    const registry = new ContributionRegistry()
    registry.registerTool(tool, 'ink-plugin-demo')
    registry.registerAgent({
      id: 'agent-1',
      title: 'Agent',
      modelRole: 'drafter',
      allowedTools: [],
      temperature: 1,
      maxOutputTokens: 100,
      budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 100 },
    })
    registry.registerGate({
      id: 'XG-demo',
      title: 'Demo',
      severity: 'advisory',
      order: 1,
      appliesTo: ['P3'],
    })
    registry.registerStage({ id: 'P2.5', title: 'Demo', after: 'P2', produces: [] })
    registry.registerUi('drawer.cards', { id: 'card', title: 'Card', component: {} })
    expect(registry.getTool('demo.tool')).toBe(tool)
    expect(registry.getToolOwner('demo.tool')).toBe('ink-plugin-demo')
    expect(registry.getToolOwner('missing.tool')).toBeUndefined()
    expect(registry.getAgent('agent-1')?.title).toBe('Agent')
    expect(registry.getGate('XG-demo')?.title).toBe('Demo')
    expect(registry.listGates().map((gate) => gate.id)).toEqual(['XG-demo'])
    expect(registry.getStage('P2.5')?.title).toBe('Demo')
    expect(registry.listUi('drawer.cards')).toHaveLength(1)
    expect(registry.listUi()).toHaveLength(1)
    expect(registry.listUiDetailed()).toHaveLength(1)
    expect(registry.listUiDetailed('drawer.cards')[0]?.pluginId).toBe('unknown')
    expect(registry.listUiDetailed('quality.column')).toHaveLength(0)
    expect(registry.snapshot()).toEqual({ tools: 1, agents: 1, gates: 1, stages: 1, ui: 1 })
    const details = registry.details()
    expect(details.tools[0]?.title).toBe('Demo')
    expect(details.gates[0]?.title).toBe('Demo')
    expect(details.stages[0]?.title).toBe('Demo')
    registry.disposeAll()
    registry.assertEmpty()
  })

  it('手动 dispose 后不残留闭包，dispose 可重复调用', () => {
    const registry = new ContributionRegistry()
    const disposer = registry.registerTool(tool)
    expect(registry.disposerCount()).toBe(1)
    disposer()
    expect(registry.disposerCount()).toBe(0)
    expect(() => disposer()).not.toThrow()
    expect(registry.disposerCount()).toBe(0)
    registry.assertEmpty()
  })

  it('重复注册被拒绝', () => {
    const registry = new ContributionRegistry()
    registry.registerTool(tool)
    expect(() => registry.registerTool(tool)).toThrow()
    registry.disposeAll()
  })

  it('空注册表 details 不产生伪造条目', () => {
    const registry = new ContributionRegistry()
    expect(registry.details()).toEqual({ tools: [], agents: [], gates: [], stages: [] })
    registry.assertEmpty()
  })

  it('覆盖 disposer 可重复调用，且不会误删后注册的条目', () => {
    const registry = new ContributionRegistry()
    const agent = (title: string) => ({
      id: 'continuity',
      title,
      modelRole: 'continuity',
      allowedTools: [],
      temperature: 0.2,
      maxOutputTokens: 100,
      budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 100 },
    })
    const first = registry.registerAgent(agent('旧'), 'ink-plugin-old')
    registry.registerAgent(agent('新'), 'ink-plugin-new')
    first()
    expect(registry.getAgent('continuity')?.title).toBe('新')
    expect(() => first()).not.toThrow()
    expect(registry.getAgent('continuity')?.title).toBe('新')
    registry.disposeAll()
    registry.assertEmpty()
  })

  it('assertEmpty 在残留时抛错', () => {
    const registry = new ContributionRegistry()
    registry.registerTool(tool)
    expect(() => registry.assertEmpty()).toThrow()
    registry.disposeAll()
  })

  it('重复 UI 贡献点被拒绝', () => {
    const registry = new ContributionRegistry()
    const contribution = { id: 'card', title: 'Card', component: {} }
    registry.registerUi('drawer.cards', contribution)
    expect(() => registry.registerUi('drawer.cards', contribution)).toThrow()
    registry.disposeAll()
  })

  it('旧 UI disposer 不会误删同 key 的新贡献', () => {
    const registry = new ContributionRegistry()
    const first = { id: 'card', title: '旧', component: {} }
    const second = { id: 'card', title: '新', component: {} }
    const disposeFirst = registry.registerUi('drawer.cards', first, 'ink-plugin-same')
    disposeFirst()
    registry.registerUi('drawer.cards', second, 'ink-plugin-same')
    disposeFirst()
    expect(registry.listUi('drawer.cards')).toEqual([second])
    registry.disposeAll()
    registry.assertEmpty()
  })

  it('agent / stage 允许后加载插件覆盖并记录覆盖关系', () => {
    const registry = new ContributionRegistry()
    const agent = (title: string) => ({
      id: 'continuity',
      title,
      modelRole: 'continuity',
      allowedTools: [],
      temperature: 0.2,
      maxOutputTokens: 100,
      budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 100 },
    })
    const first = registry.registerAgent(agent('旧审计'), 'ink-plugin-old')
    registry.registerAgent(agent('新审计'), 'ink-plugin-new')
    expect(registry.getAgent('continuity')?.title).toBe('新审计')
    // 旧插件卸载不得误删新插件贡献点
    first()
    expect(registry.getAgent('continuity')?.title).toBe('新审计')
    expect(registry.details().agents[0]).toMatchObject({
      id: 'continuity',
      pluginId: 'ink-plugin-new',
      overrides: ['ink-plugin-old'],
    })
    registry.disposeAll()
    registry.assertEmpty()
  })

  it('disposePlugin 只回收指定插件并保留覆盖回退', () => {
    const registry = new ContributionRegistry()
    const agent = (title: string) => ({
      id: 'continuity',
      title,
      modelRole: 'continuity',
      allowedTools: [],
      temperature: 0.2,
      maxOutputTokens: 100,
      budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 100 },
    })
    registry.registerAgent(agent('旧审计'), 'ink-plugin-old')
    registry.registerAgent(agent('新审计'), 'ink-plugin-new')
    registry.registerUi('drawer.cards', { id: 'new-card', title: 'New' }, 'ink-plugin-new')
    expect(registry.disposerCount()).toBe(3)
    registry.disposePlugin('ink-plugin-new')
    expect(registry.getAgent('continuity')?.title).toBe('旧审计')
    expect(registry.listUi('drawer.cards')).toHaveLength(0)
    expect(registry.disposerCount()).toBe(1)
    registry.disposePlugin('ink-plugin-missing')
    expect(registry.disposerCount()).toBe(1)
    registry.disposeAll()
    registry.assertEmpty()
  })

  it('覆盖者卸载后回退到仍存活的前一个贡献点', () => {
    const registry = new ContributionRegistry()
    const agent = (title: string) => ({
      id: 'continuity',
      title,
      modelRole: 'continuity',
      allowedTools: [],
      temperature: 0.2,
      maxOutputTokens: 100,
      budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 100 },
    })
    registry.registerAgent(agent('旧审计'), 'ink-plugin-old')
    const second = registry.registerAgent(agent('新审计'), 'ink-plugin-new')
    expect(registry.getAgent('continuity')?.title).toBe('新审计')
    second()
    expect(registry.getAgent('continuity')?.title).toBe('旧审计')
    expect(registry.details().agents[0]).toMatchObject({
      id: 'continuity',
      pluginId: 'ink-plugin-old',
    })
    expect(registry.details().agents[0]?.overrides).toBeUndefined()
    registry.disposeAll()
    registry.assertEmpty()
  })
})
