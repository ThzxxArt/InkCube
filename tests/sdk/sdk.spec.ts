import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  defineAgent,
  defineGate,
  definePlugin,
  defineStage,
  defineTool,
  defineUi,
  toolArgsPass,
} from '@inkcube/sdk'
import type { PluginDefinition, ToolDefinition } from '@inkcube/sdk'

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

  it('definePlugin 支持泛型配置类型', () => {
    const plugin = definePlugin<{ threshold: number }>({
      id: 'ink-plugin-sdk-config',
      name: 'SDK Config',
      version: '0.1.0',
      kinds: ['tool'],
      apply(ctx, config) {
        expectTypeOf(ctx.pluginConfig.threshold).toBeNumber()
        expectTypeOf(config?.threshold).toEqualTypeOf<number | undefined>()
      },
    })
    expect(plugin.apply).toBeTypeOf('function')
  })

  it('definePlugin 拒绝空名称、非法版本、未知 kind 与缺失 apply', () => {
    const base: PluginDefinition = {
      id: 'ink-plugin-sdk-validation',
      name: 'SDK',
      version: '0.1.0',
      kinds: ['tool'],
      apply() {},
    }
    expect(() => definePlugin({ ...base, name: '' })).toThrow('plugin.name')
    expect(() => definePlugin({ ...base, version: 'latest' })).toThrow('semver')
    expect(() => definePlugin({ ...base, kinds: [] })).toThrow('plugin.kinds')
    expect(() => definePlugin({ ...base, kinds: ['unknown' as never] })).toThrow('未知值')
    expect(() => definePlugin({ ...base, apply: undefined as never })).toThrow('plugin.apply')
  })

  it('toolArgsPass 严格校验布尔结果并在运行时入口导出', async () => {
    expect(toolArgsPass(tool, {})).toBe(true)
    expect(toolArgsPass({ validate: () => true }, {})).toBe(true)
    expect(toolArgsPass({ validate: () => 1 as unknown as boolean }, {})).toBe(false)
    expect(toolArgsPass({ validate: async () => true }, {})).toBe(false)
    const runtime = (await import(
      new URL('../../packages/sdk/index.js', import.meta.url).href
    )) as { toolArgsPass?: typeof toolArgsPass }
    expect(typeof runtime.toolArgsPass).toBe('function')
    expect(runtime.toolArgsPass?.({ validate: () => true }, {})).toBe(true)
  })

  it('defineTool 拒绝重复/缺失字段与非法 validate', () => {
    expect(() => defineTool({ ...tool, name: '' })).toThrow('tool.name')
    expect(() => defineTool({ ...tool, scopes: undefined as never })).toThrow('tool.scopes')
    expect(() => defineTool({ ...tool, handler: undefined as never })).toThrow('tool.handler')
    expect(() => defineTool({ ...tool, validate: true as never })).toThrow('tool.validate')
  })

  it('defineAgent / defineGate / defineStage / defineUi 拒绝越界定义', () => {
    const agent = {
      id: 'drafter',
      title: '执笔',
      modelRole: 'drafter',
      allowedTools: [],
      temperature: 1,
      maxOutputTokens: 100,
      budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 100 },
    }
    expect(() => defineAgent({ ...agent, temperature: 3 })).toThrow('agent.temperature')
    expect(() => defineAgent({ ...agent, maxOutputTokens: -1 })).toThrow('agent.maxOutputTokens')
    expect(() => defineAgent({ ...agent, budget: { maxCallsPerChapter: -1 } as never })).toThrow(
      'agent.budget.maxCallsPerChapter',
    )
    const gate = {
      id: 'XG-demo' as const,
      title: 'G',
      severity: 'advisory' as const,
      order: 1,
      appliesTo: ['P3' as const],
    }
    expect(() => defineGate({ ...gate, id: 'PG-01' as never })).toThrow('XG-')
    expect(() => defineGate({ ...gate, severity: 'fatal' as never })).toThrow('gate.severity')
    expect(() =>
      defineGate({ ...gate, rules: [{ code: 'R-X-01', message: 'x', kind: 'bad' as never }] }),
    ).toThrow('gate.rules[].kind')
    const stage = { id: 'P2.5', title: 'S', after: 'P2' as const, produces: [] }
    expect(() => defineStage({ ...stage, produces: undefined as never })).toThrow('stage.produces')
    const ui = { id: 'u', title: 'U', component: {} }
    expect(() => defineUi({ ...ui, data: { bad: {} as never } })).toThrow('ui.data.bad')
    expect(() => defineUi({ ...ui, tokens: { '--x': 1 as never } })).toThrow('ui.tokens.--x')
  })
})
