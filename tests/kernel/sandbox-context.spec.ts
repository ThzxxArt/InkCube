import { describe, expect, it } from 'vitest'
import { SandboxContext, normalizeSandboxToolResult } from '@inkcube/kernel'
import type { SandboxToParent } from '@inkcube/kernel'
import { manifest } from './helpers.js'

function makeContext(): { context: SandboxContext; sent: SandboxToParent[] } {
  const sent: SandboxToParent[] = []
  const context = new SandboxContext(
    manifest(
      'ink-plugin-context-01',
      {
        fs: { read: ['$project/**'], write: ['$project/outline/**'] },
        net: ['api.deepseek.com'],
        secrets: ['keychain://demo'],
        ui: { slots: ['drawer.cards'] },
      },
      ['tool', 'agent', 'gate', 'stage', 'ui'],
    ),
    [
      'fs:read:$project/**',
      'fs:write:$project/**',
      'net:api.deepseek.com',
      'secrets:read:keychain://demo',
    ],
    { demo: true },
    (message) => sent.push(message),
  )
  return { context, sent }
}

describe('sandbox context', () => {
  it('暴露基础属性与权限', () => {
    const { context } = makeContext()
    expect(context.pluginId).toBe('ink-plugin-context-01')
    expect(context.pluginConfig).toEqual({ demo: true })
    expect(context.permissions).toContain('net:api.deepseek.com')
  })

  it('fs / net 通过权限 RPC，成功与失败', async () => {
    const { context, sent } = makeContext()
    const read = context.fs.readFile('$project/a.txt')
    const readMessage = sent[0]
    if (readMessage?.type !== 'permission') throw new Error('expected permission message')
    context.resolvePermission(readMessage.id, true, 'alpha')
    expect(await read).toBe('alpha')

    const write = context.fs.writeFile('$project/b.txt', 'beta')
    const writeMessage = sent[1]
    if (writeMessage?.type !== 'permission') throw new Error('expected permission message')
    context.resolvePermission(writeMessage.id, true, true)
    await write

    const fetch = context.net.fetchText('https://api.deepseek.com')
    const fetchMessage = sent[2]
    if (fetchMessage?.type !== 'permission') throw new Error('expected permission message')
    context.resolvePermission(fetchMessage.id, false, undefined, 'denied')
    await expect(fetch).rejects.toThrow('denied')

    const fetchWithoutError = context.net.fetchText('https://api.deepseek.com')
    const pending = sent.at(-1)
    if (pending?.type !== 'permission') throw new Error('expected permission message')
    context.resolvePermission(pending.id, false)
    await expect(fetchWithoutError).rejects.toThrow('permission denied')

    context.resolvePermission('unknown', true)
  })

  it('密钥句柄与未授权密钥', () => {
    const { context } = makeContext()
    expect(context.secrets.get('keychain://demo')).toEqual({
      ref: 'keychain://demo',
      redacted: true,
    })
    expect(() => context.secrets.get('other')).toThrow()
  })

  it('effect 逆序释放，register 各贡献点，log 发送', async () => {
    const { context, sent } = makeContext()
    const order: number[] = []
    context.effect(() => () => order.push(1))
    context.effect(() => {})
    context.registerTool({
      name: 'sandbox.context.tool',
      title: 'T',
      description: 't',
      scopes: [],
      async handler() {
        return { ok: true, value: 'v' }
      },
    })
    context.registerAgent({
      id: 'sandbox-agent',
      title: 'A',
      modelRole: 'drafter',
      allowedTools: [],
      temperature: 1,
      maxOutputTokens: 1,
      budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 1 },
    })
    context.registerGate({
      id: 'XG-sandbox',
      title: 'G',
      severity: 'advisory',
      order: 1,
      appliesTo: ['P3'],
    })
    context.registerStage({ id: 'P2.5', title: 'S', after: 'P2', produces: [] })
    context.registerUi('drawer.cards', {
      id: 'u',
      title: 'U',
      component: {},
      description: 'declarative card',
      kind: 'card',
      tokens: { '--ink-accent': '#fff' },
      data: { value: 1 },
    })
    context.registerUi('drawer.cards', { id: 'minimal', title: 'Minimal', component: {} })
    context.log('hello', { a: 1 })

    expect(context.contributions.tools).toHaveLength(1)
    expect(context.contributions.agents).toHaveLength(1)
    expect(context.contributions.gates).toHaveLength(1)
    expect(context.contributions.stages).toHaveLength(1)
    expect(context.contributions.ui).toHaveLength(2)
    expect(context.contributions.ui[0]).toMatchObject({
      description: 'declarative card',
      kind: 'card',
      tokens: { '--ink-accent': '#fff' },
      data: { value: 1 },
    })
    expect(context.contributions.ui[1]).toEqual({
      slot: 'drawer.cards',
      id: 'minimal',
      title: 'Minimal',
    })
    expect(sent.some((message) => message.type === 'log')).toBe(true)

    expect(
      await context.invoke('sandbox.context.tool', {}, { projectId: 'p', traceId: 't' }),
    ).toEqual({ ok: true, value: 'v' })
    expect(await context.invokeTool('missing', {}, { projectId: 'p', traceId: 't' })).toMatchObject(
      {
        ok: false,
      },
    )

    context.dispose()
    expect(order).toEqual([1])
    expect(context.toolHandlers.size).toBe(0)
  })

  it('未授权的 UI 插槽与未声明 ui kind 都拒绝注册', () => {
    const { context } = makeContext()
    expect(() =>
      context.registerUi('quality.column', { id: 'q', title: 'Q', component: {} }),
    ).toThrow('未获授权')
    const noKindContext = new SandboxContext(
      manifest('ink-plugin-no-ui-01', { ui: { slots: ['drawer.cards'] } }, ['tool']),
      ['ui:inject:drawer.cards'],
      {},
      () => undefined,
    )
    expect(() =>
      noKindContext.registerUi('drawer.cards', { id: 'q', title: 'Q', component: {} }),
    ).toThrow('kind 未声明 ui/theme')
    const noSlotContext = new SandboxContext(
      manifest('ink-plugin-no-ui-02', {}, ['ui']),
      [],
      {},
      () => undefined,
    )
    expect(() =>
      noSlotContext.registerUi('drawer.cards', { id: 'q', title: 'Q', component: {} }),
    ).toThrow('未获授权')
  })

  it('权限 RPC 超时与卸载都会拒绝挂起请求', async () => {
    const timeoutContext = new SandboxContext(
      manifest('ink-plugin-timeout-01', { fs: { read: ['$project/**'] } }),
      ['fs:read:$project/**'],
      {},
      () => undefined,
      25,
    )
    await expect(timeoutContext.fs.readFile('$project/a.txt')).rejects.toThrow('权限请求超时')

    const disposeContext = new SandboxContext(
      manifest('ink-plugin-timeout-02', { fs: { read: ['$project/**'] } }),
      ['fs:read:$project/**'],
      {},
      () => undefined,
      5000,
    )
    const pending = disposeContext.fs.readFile('$project/b.txt')
    disposeContext.dispose()
    await expect(pending).rejects.toThrow('插件已卸载')
  })

  it('工具结果协议归一化拒绝非法返回', () => {
    expect(normalizeSandboxToolResult(null)).toMatchObject({
      ok: false,
      error: { code: 'INK_PLUGIN_CRASHED' },
    })
    expect(normalizeSandboxToolResult({ ok: false })).toMatchObject({
      ok: false,
      error: { code: 'INK_PLUGIN_CRASHED' },
    })
    expect(
      normalizeSandboxToolResult({
        ok: false,
        error: { code: 'INK_DEMO', message: 'demo', hint: 'hint' },
      }),
    ).toEqual({ ok: false, error: { code: 'INK_DEMO', message: 'demo', hint: 'hint' } })
    expect(normalizeSandboxToolResult({ ok: true, value: 1 })).toEqual({ ok: true, value: 1 })
  })

  it('清单 kind 未声明的贡献点拒绝注册', () => {
    const context = new SandboxContext(manifest('ink-plugin-kind-01'), [], {}, () => undefined)
    expect(() =>
      context.registerGate({
        id: 'XG-kind',
        title: 'G',
        severity: 'advisory',
        order: 1,
        appliesTo: ['P3'],
      }),
    ).toThrow('kind 未声明 gate')
  })
})
