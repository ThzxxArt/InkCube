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

  it('未知工具返回结构化错误，非对象参数按空文本统计', async () => {
    const registry = new ToolRegistry()
    for (const tool of createBuiltinTools()) registry.register(tool)
    const missing = await registry.invoke('missing.tool', {}, context)
    expect(missing).toMatchObject({ ok: false, error: { code: 'INK_TOOL_NOT_FOUND' } })
    for (const args of [null, 42, 'text', { text: 1 }, { other: 'x' }]) {
      const result = await registry.invoke('text.countChars', args, context)
      expect(result).toEqual({ ok: true, value: { count: 0 } })
    }
  })

  it('listFor 支持通配符与白名单过滤', () => {
    const registry = new ToolRegistry()
    for (const tool of createBuiltinTools()) registry.register(tool)
    expect(registry.listFor(['*']).map((tool) => tool.name)).toEqual([
      'text.countChars',
      'chapter.write',
    ])
    expect(registry.listFor(['text.countChars']).map((tool) => tool.name)).toEqual([
      'text.countChars',
    ])
    expect(registry.listFor([])).toEqual([])
  })

  it('validate 返回 false 或抛错都拒绝调用，且兼容非 Error 抛出', async () => {
    const registry = new ToolRegistry()
    const reject = registry.register({
      name: 'demo.reject',
      title: 'Reject',
      description: 'reject',
      scopes: [],
      validate: () => false,
      async handler() {
        return { ok: true }
      },
    })
    expect(await registry.invoke('demo.reject', {}, context)).toMatchObject({
      ok: false,
      error: { code: 'INK_SCHEMA_FIELD_MISSING', message: '工具参数不符合 schema：demo.reject' },
    })
    registry.register({
      name: 'demo.throw',
      title: 'Throw',
      description: 'throw',
      scopes: [],
      validate: () => {
        throw new Error('validate boom')
      },
      async handler() {
        return { ok: true }
      },
    })
    expect(await registry.invoke('demo.throw', {}, context)).toMatchObject({
      ok: false,
      error: { code: 'INK_SCHEMA_FIELD_MISSING', message: 'validate boom' },
    })
    registry.register({
      name: 'demo.throw-string',
      title: 'ThrowString',
      description: 'throw string',
      scopes: [],
      validate: () => {
        throw 'raw validation failure'
      },
      async handler() {
        return { ok: true }
      },
    })
    expect(await registry.invoke('demo.throw-string', {}, context)).toMatchObject({
      ok: false,
      error: {
        code: 'INK_SCHEMA_FIELD_MISSING',
        message: '工具参数不符合 schema：demo.throw-string',
      },
    })
    // 旧 disposer 不能删除后来注册的同名新工具，当前 disposer 才能删除。
    reject()
    expect(registry.get('demo.reject')).toBeUndefined()
    registry.register({
      name: 'demo.reject',
      title: 'Replacement',
      description: 'replacement',
      scopes: [],
      async handler() {
        return { ok: true, value: 'new' }
      },
    })
    reject()
    expect(registry.get('demo.reject')?.title).toBe('Replacement')
    const disposeReplacement = registry.register({
      name: 'demo.reject2',
      title: 'Replacement2',
      description: 'replacement2',
      scopes: [],
      async handler() {
        return { ok: true }
      },
    })
    disposeReplacement()
    expect(registry.get('demo.reject2')).toBeUndefined()
  })
})
