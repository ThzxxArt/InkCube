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
})
