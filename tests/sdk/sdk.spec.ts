import { describe, expect, it } from 'vitest'
import {
  defineAgent,
  defineGate,
  definePlugin,
  defineStage,
  defineTool,
  defineUi,
} from '@inkcube/sdk'
import type { ToolDefinition } from '@inkcube/sdk'

const tool: ToolDefinition = {
  name: 'demo',
  title: 'Demo',
  description: 'demo',
  scopes: [],
  async handler() {
    return { ok: true }
  },
}

describe('plugin SDK', () => {
  it('definePlugin 校验 id 并原样返回', () => {
    const plugin = definePlugin({
      id: 'ink-plugin-sdk-01',
      name: 'SDK',
      version: '0.1.0',
      kinds: ['tool'],
      apply() {},
    })
    expect(plugin.id).toBe('ink-plugin-sdk-01')
    expect(() =>
      definePlugin({
        id: 'bad-id',
        name: 'Bad',
        version: '0.1.0',
        kinds: ['tool'],
        apply() {},
      }),
    ).toThrow()
  })

  it('所有 define 辅助函数返回原对象', () => {
    expect(defineTool(tool)).toBe(tool)
    const agent = {
      id: 'drafter',
      title: '执笔',
      modelRole: 'drafter',
      allowedTools: [],
      temperature: 1,
      maxOutputTokens: 100,
      budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 100 },
    }
    expect(defineAgent(agent)).toBe(agent)
    const gate = {
      id: 'XG-demo' as const,
      title: 'G',
      severity: 'advisory' as const,
      order: 1,
      appliesTo: ['P3' as const],
    }
    expect(defineGate(gate)).toBe(gate)
    const stage = { id: 'P2.5', title: 'S', after: 'P2' as const, produces: [] }
    expect(defineStage(stage)).toBe(stage)
    const ui = { id: 'u', title: 'U', component: {} }
    expect(defineUi(ui)).toBe(ui)
  })
})
