import { describe, expect, it } from 'vitest'
import { SandboxContext } from '@inkcube/kernel'
import type { SandboxToParent } from '@inkcube/kernel'
import { manifest } from './helpers.js'

function makeContext(): { context: SandboxContext; sent: SandboxToParent[] } {
  const sent: SandboxToParent[] = []
  const context = new SandboxContext(
    manifest('ink-plugin-context-01', {
      fs: { read: ['$project/**'], write: ['$project/**'] },
      net: ['api.deepseek.com'],
      secrets: ['keychain://demo'],
    }),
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
    context.registerUi('drawer.cards', { id: 'u', title: 'U', component: {} })
    context.log('hello', { a: 1 })

    expect(context.contributions.tools).toHaveLength(1)
    expect(context.contributions.agents).toHaveLength(1)
    expect(context.contributions.gates).toHaveLength(1)
    expect(context.contributions.stages).toHaveLength(1)
    expect(context.contributions.ui).toHaveLength(1)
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
})
