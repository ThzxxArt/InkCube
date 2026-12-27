import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { ToolRegistry, createBuiltinTools } from '@inkcube/tools'
import type { ToolDefinition } from '@inkcube/sdk'

const context = { projectId: 'p1', traceId: 't1' }

describe('tool registry branches', () => {
  it('重复注册、注销与过滤', async () => {
    const registry = new ToolRegistry()
    const tool: ToolDefinition = {
      name: 'demo.tool',
      title: 'Demo',
      description: 'demo',
      scopes: [],
      async handler() {
        return { ok: true }
      },
    }
    const dispose = registry.register(tool)
    expect(registry.list()).toHaveLength(1)
    expect(registry.listFor(['demo.tool'])).toHaveLength(1)
    expect(registry.listFor([])).toHaveLength(0)
    expect(() => registry.register(tool)).toThrow()
    dispose()
    expect(registry.get('demo.tool')).toBeUndefined()
  })

  it('缺失工具与非法输入', async () => {
    const registry = new ToolRegistry()
    for (const tool of createBuiltinTools()) registry.register(tool)
    const missing = await registry.invoke('missing', {}, context)
    expect(missing.ok).toBe(false)
    expect(missing.error?.code).toBe('INK_TOOL_NOT_FOUND')
    const empty = await registry.invoke('text.countChars', null, context)
    expect(empty.value).toEqual({ count: 0 })
    const text = await registry.invoke('text.countChars', { text: '你好' }, context)
    expect(text.value).toEqual({ count: 2 })
    await expect(registry.invoke('chapter.write', {}, context)).rejects.toThrow(InkError)
  })

  it('工具 validate 必须是同步严格 true，异步/false/非布尔都不执行 handler', async () => {
    const registry = new ToolRegistry()
    let ran = 0
    const make = (name: string, validate: ToolDefinition['validate']): ToolDefinition => ({
      name,
      title: name,
      description: name,
      scopes: [],
      validate,
      async handler() {
        ran += 1
        return { ok: true, value: 'ran' }
      },
    })
    registry.register(make('async-false', (async () => false) as unknown as () => boolean))
    registry.register(make('truthy-string', (() => 'false') as unknown as () => boolean))
    registry.register(make('truthy-object', (() => ({})) as unknown as () => boolean))
    registry.register(make('returns-false', () => false))
    registry.register(make('returns-true', () => true))
    for (const name of ['async-false', 'truthy-string', 'truthy-object', 'returns-false']) {
      const result = await registry.invoke(name, {}, context)
      expect(result.ok, name).toBe(false)
      expect(result.error?.code).toBe('INK_SCHEMA_FIELD_MISSING')
    }
    expect(ran).toBe(0)
    expect((await registry.invoke('returns-true', {}, context)).ok).toBe(true)
    expect(ran).toBe(1)
  })
})
