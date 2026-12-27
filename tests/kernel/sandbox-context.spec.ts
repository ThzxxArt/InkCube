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
    expect(Object.isFrozen(context.manifest)).toBe(true)
    expect(Object.isFrozen(context.manifest.permissions)).toBe(true)
    expect(Object.isFrozen(context.permissions)).toBe(true)
    expect(() => (context.manifest.kind as string[]).push('tool')).toThrow()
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

    const exists = context.fs.exists('$project/a.txt')
    const existsMessage = sent.at(-1)
    if (existsMessage?.type !== 'permission') throw new Error('expected permission message')
    expect(existsMessage.method).toBe('exists')
    context.resolvePermission(existsMessage.id, true, true)
    expect(await exists).toBe(true)

    const readJson = context.fs.readJson('$project/config.json')
    const readJsonMessage = sent.at(-1)
    if (readJsonMessage?.type !== 'permission') throw new Error('expected permission message')
    context.resolvePermission(readJsonMessage.id, true, '{"ok":true}')
    expect(await readJson).toEqual({ ok: true })

    const writeJson = context.fs.writeJson('$project/config.json', { ok: true })
    const writeJsonMessage = sent.at(-1)
    if (writeJsonMessage?.type !== 'permission') throw new Error('expected permission message')
    expect(writeJsonMessage.args[1]).toBe('{\n  "ok": true\n}')
    context.resolvePermission(writeJsonMessage.id, true, true)
    await writeJson

    const fetchJson = context.net.fetchJson('https://api.deepseek.com/json')
    const fetchJsonMessage = sent.at(-1)
    if (fetchJsonMessage?.type !== 'permission') throw new Error('expected permission message')
    context.resolvePermission(fetchJsonMessage.id, true, '{"ok":true}')
    expect(await fetchJson).toEqual({ ok: true })

    const fetchWithOptions = context.net.fetchText('https://api.deepseek.com/secure', {
      method: 'POST',
      headers: { 'X-Demo': '1' },
      body: 'payload',
    })
    const fetchOptionsMessage = sent.at(-1)
    if (fetchOptionsMessage?.type !== 'permission') throw new Error('expected permission message')
    expect(fetchOptionsMessage.args[1]).toEqual({
      method: 'POST',
      headers: { 'X-Demo': '1' },
      body: 'payload',
    })
    context.resolvePermission(fetchOptionsMessage.id, true, 'ok')
    expect(await fetchWithOptions).toBe('ok')

    const hasSecret = context.secrets.has('keychain://demo')
    const hasSecretMessage = sent.at(-1)
    if (hasSecretMessage?.type !== 'permission') throw new Error('expected permission message')
    expect(hasSecretMessage.method).toBe('hasSecret')
    context.resolvePermission(hasSecretMessage.id, true, true)
    expect(await hasSecret).toBe(true)

    context.resolvePermission('unknown', true)
  })

  it('密钥句柄、存在性与未授权/不存在密钥', async () => {
    const { context } = makeContext()
    expect(context.secrets.get('keychain://demo')).toEqual({
      ref: 'keychain://demo',
      redacted: true,
    })
    expect(() => context.secrets.get('other')).toThrow()
    await expect(context.secrets.has('other')).rejects.toThrow('未授权')
    const restrictedSent: SandboxToParent[] = []
    const restricted = new SandboxContext(
      manifest('ink-plugin-secret-list-01', { secrets: ['keychain://demo', 'keychain://other'] }),
      ['secrets:read:keychain://demo', 'secrets:read:keychain://other'],
      {},
      (message) => restrictedSent.push(message),
      15_000,
      new Set(['keychain://demo']),
    )
    expect(restricted.secrets.get('keychain://demo')).toEqual({
      ref: 'keychain://demo',
      redacted: true,
    })
    // get 只返回 redacted 句柄；密钥可能在沙箱启动后新增/删除，实际存在性由 has/宿主解析。
    expect(restricted.secrets.get('keychain://other')).toEqual({
      ref: 'keychain://other',
      redacted: true,
    })
    const secretPromise = restricted.secrets.has('keychain://other')
    const secretMessage = restrictedSent.at(-1)
    if (secretMessage?.type !== 'permission') throw new Error('expected permission message')
    restricted.resolvePermission(secretMessage.id, true, false)
    await expect(secretPromise).resolves.toBe(false)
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
    expect(await context.invoke('missing', {}, { projectId: 'p', traceId: 't' })).toMatchObject({
      ok: false,
    })

    const remote = context.invokeTool('remote.tool', { x: 1 }, { projectId: 'p', traceId: 't' })
    const remoteMessage = sent.at(-1)
    if (remoteMessage?.type !== 'permission') throw new Error('expected permission message')
    expect(remoteMessage.method).toBe('invokeTool')
    context.resolvePermission(remoteMessage.id, true, { ok: true, value: 'remote' })
    expect(await remote).toEqual({ ok: true, value: 'remote' })

    context.warn('warn-log')
    context.error('error-log')
    expect(sent.some((message) => message.type === 'log' && message.level === 'warn')).toBe(true)
    expect(sent.some((message) => message.type === 'log' && message.level === 'error')).toBe(true)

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

  it('工具 validate 生效，重复工具与重复 UI 拒绝注册', async () => {
    const { context } = makeContext()
    context.registerTool({
      name: 'sandbox.validated',
      title: 'Validated',
      description: 'validated',
      scopes: [],
      validate: (args) => (args as { ok?: boolean }).ok === true,
      async handler() {
        return { ok: true, value: 'validated' }
      },
    })
    const rejected = await context.invoke(
      'sandbox.validated',
      { ok: false },
      { projectId: 'p', traceId: 't' },
    )
    expect(rejected).toMatchObject({
      ok: false,
      error: { code: 'INK_SCHEMA_FIELD_MISSING' },
    })
    expect(
      await context.invoke('sandbox.validated', { ok: true }, { projectId: 'p', traceId: 't' }),
    ).toEqual({ ok: true, value: 'validated' })
    expect(() =>
      context.registerTool({
        name: 'sandbox.validated',
        title: 'Duplicate',
        description: 'duplicate',
        scopes: [],
        async handler() {
          return { ok: true }
        },
      }),
    ).toThrow('工具重复注册')

    context.registerUi('drawer.cards', { id: 'duplicate-ui', title: 'U', component: {} })
    expect(() =>
      context.registerUi('drawer.cards', { id: 'duplicate-ui', title: 'U', component: {} }),
    ).toThrow('UI 贡献点重复')
  })

  it('effect disposer 抛错不会中断后续清理', () => {
    const { context } = makeContext()
    const order: string[] = []
    context.effect(() => () => order.push('first'))
    context.effect(() => () => {
      throw new Error('disposer boom')
    })
    context.registerTool({
      name: 'sandbox.cleanup',
      title: 'Cleanup',
      description: 'cleanup',
      scopes: [],
      async handler() {
        return { ok: true }
      },
    })
    context.dispose()
    // disposer 逆序执行：抛错的那个先跑，前面的仍然要执行。
    expect(order).toEqual(['first'])
    expect(context.toolHandlers.size).toBe(0)
    expect(context.contributions.tools).toHaveLength(0)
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
    expect(
      normalizeSandboxToolResult({
        ok: true,
        error: { code: 'INK_DEMO', message: 'demo', hint: 'hint' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'INK_PLUGIN_CRASHED' } })
    expect(normalizeSandboxToolResult({ ok: false, value: 1 })).toMatchObject({
      ok: false,
      error: { code: 'INK_PLUGIN_CRASHED' },
    })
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

  it('本地工具直调、validate 抛错与权限发送失败都收敛为结构化结果', async () => {
    const { context, sent } = makeContext()
    context.registerTool({
      name: 'sandbox.local',
      title: 'Local',
      description: 'local',
      scopes: [],
      async handler() {
        return { ok: true, value: 'local' }
      },
    })
    expect(await context.invokeTool('sandbox.local', {}, { projectId: 'p', traceId: 't' })).toEqual(
      { ok: true, value: 'local' },
    )
    expect(sent).toHaveLength(0)

    context.registerTool({
      name: 'sandbox.throw',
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
    expect(
      await context.invoke('sandbox.throw', {}, { projectId: 'p', traceId: 't' }),
    ).toMatchObject({
      ok: false,
      error: { code: 'INK_SCHEMA_FIELD_MISSING', message: 'validate boom' },
    })

    const failing = new SandboxContext(
      manifest('ink-plugin-send-fail-01', { fs: { read: ['$project/**'] } }),
      ['fs:read:$project/**'],
      {},
      () => {
        throw 'transport down'
      },
    )
    await expect(failing.fs.readFile('$project/a.txt')).rejects.toThrow('transport down')
  })
})
