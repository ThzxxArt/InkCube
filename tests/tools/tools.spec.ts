import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { ToolRegistry, createBuiltinTools } from '@inkcube/tools'

const context = { projectId: 'p1', traceId: 't1' }

describe('工具注册表', () => {
  it('注册、查询与调用字数工具', async () => {
    const registry = new ToolRegistry()
    for (const tool of createBuiltinTools()) registry.register(tool)
    expect(registry.get('text.countChars')).toBeDefined()
    const result = await registry.invoke('text.countChars', { text: '你好' }, context)
    expect(result.ok).toBe(true)
    expect(result.value).toEqual({ count: 2 })
  })

  it('chapter.write 必须经 pipeline', async () => {
    const registry = new ToolRegistry()
    for (const tool of createBuiltinTools()) registry.register(tool)
    await expect(registry.invoke('chapter.write', {}, context)).rejects.toThrow(InkError)
  })
})
