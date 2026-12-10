import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, InMemorySecretStore, PluginLoader } from '@inkcube/kernel'
import { manifest, tempProject, logger } from './helpers.js'

describe('plugin runtime context', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('context 暴露 fs/net/secrets/权限/配置/effect/日志/工具调用', async () => {
    const root = tempProject()
    mkdirSync(join(root, 'outline'), { recursive: true })
    writeFileSync(join(root, 'outline/seed.txt'), 'seed')
    const audit = {
      entries: [] as unknown[],
      record(entry: unknown) {
        this.entries.push(entry)
      },
    }
    const secrets = new InMemorySecretStore()
    secrets.set('keychain://demo', 'value')
    let fetchInit: RequestInit | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        fetchInit = init
        return new Response(String(url).endsWith('/json') ? '{"ok":true}' : 'net-ok')
      }),
    )
    let disposed = 0
    let invoked: unknown
    const loader = new PluginLoader({
      cordis: new Context(),
      projectRoot: root,
      logger,
      audit,
      secrets,
    })
    const pluginManifest = manifest(
      'ink-plugin-context-01',
      {
        fs: { read: ['$project/**'], write: ['$project/outline/**'] },
        net: ['api.deepseek.com'],
        secrets: ['keychain://demo', 'keychain://missing'],
        ui: { slots: ['drawer.cards'] },
      },
      ['tool', 'stage', 'ui'],
    )

    const info = await loader.install(
      pluginManifest,
      {
        async apply(ctx) {
          expect(ctx.pluginId).toBe('ink-plugin-context-01')
          expect(Object.isFrozen(ctx.manifest)).toBe(true)
          expect(Object.isFrozen(ctx.manifest.permissions)).toBe(true)
          expect(() => (ctx.manifest.kind as string[]).push('ui')).toThrow()
          expect(() => (ctx.manifest.permissions.net as string[]).push('evil.test')).toThrow()
          expect(ctx.permissions.length).toBeGreaterThan(0)
          expect(ctx.pluginConfig).toEqual({ demo: true })
          ctx.log('hello', { a: 1 })
          ctx.effect(() => () => {
            disposed += 1
          })
          ctx.effect(() => {})
          ctx.registerTool({
            name: 'ctx.tool',
            title: 'Ctx',
            description: 'ctx',
            scopes: [],
            validate: (args) => (args as { ok?: boolean }).ok === true,
            async handler() {
              return { ok: true, value: 'ctx' }
            },
          })
          ctx.registerStage({ id: 'P2.5', title: '考据', after: 'P2', produces: [] })
          ctx.registerUi('drawer.cards', { id: 'ctx-card', title: 'Ctx', component: {} })
          ctx.fs.writeFile('$project/outline/out.txt', 'written')
          expect(await ctx.fs.readFile('$project/outline/out.txt')).toBe('written')
          await ctx.fs.writeJson('$project/outline/config.json', { demo: true })
          expect(await ctx.fs.exists('$project/outline/config.json')).toBe(true)
          expect(await ctx.fs.exists('$project/outline/missing.json')).toBe(false)
          expect(await ctx.fs.readJson('$project/outline/config.json')).toEqual({ demo: true })
          expect(await ctx.net.fetchText('https://api.deepseek.com')).toBe('net-ok')
          expect(await ctx.net.fetchJson('https://api.deepseek.com/json')).toEqual({ ok: true })
          expect(
            await ctx.net.fetchText('https://api.deepseek.com/secure', {
              method: 'POST',
              headers: { 'X-Demo': '1' },
              body: 'payload',
              secretRef: 'keychain://demo',
              secretPrefix: 'Bearer ',
            }),
          ).toBe('net-ok')
          expect(fetchInit?.method).toBe('POST')
          expect(fetchInit?.body).toBe('payload')
          expect(fetchInit?.headers).toMatchObject({
            'X-Demo': '1',
            Authorization: 'Bearer value',
          })
          expect(ctx.secrets.get('keychain://demo').redacted).toBe(true)
          expect(await ctx.secrets.has('keychain://demo')).toBe(true)
          expect(await ctx.secrets.has('keychain://missing')).toBe(false)
          const invalid = await ctx.invokeTool(
            'ctx.tool',
            { ok: false },
            { projectId: 'p1', traceId: 't1' },
          )
          expect(invalid).toMatchObject({
            ok: false,
            error: { code: 'INK_SCHEMA_FIELD_MISSING' },
          })
          invoked = await ctx.invokeTool(
            'ctx.tool',
            { ok: true },
            { projectId: 'p1', traceId: 't1' },
          )
          expect((await ctx.invokeTool('missing', {}, { projectId: 'p1', traceId: 't1' })).ok).toBe(
            false,
          )
        },
      },
      { demo: true },
    )

    expect(info.status).toBe('active')
    expect(invoked).toEqual({ ok: true, value: 'ctx' })
    expect(loader.registry.getTool('ctx.tool')).toBeDefined()
    expect(loader.registry.getStage('P2.5')).toBeDefined()
    expect(loader.registry.listUi('drawer.cards')).toHaveLength(1)
    expect(
      (audit.entries as Array<{ result: string }>).every((entry) => entry.result === 'allowed'),
    ).toBe(true)
    await loader.unload('ink-plugin-context-01')
    expect(disposed).toBe(1)
    loader.assertNoResidue()
  })

  it('入口 definePlugin 身份与 plugin.yaml 不一致时失败', async () => {
    const root = tempProject()
    const loader = new PluginLoader({ cordis: new Context(), projectRoot: root, logger })
    const info = await loader.install(manifest('ink-plugin-runtime-mismatch'), {
      id: 'ink-plugin-runtime-other',
      name: 'Other',
      version: '9.9.9',
      kinds: ['tool'],
      apply() {},
    } as never)
    expect(info.status).toBe('failed')
    expect(info.error).toContain('不一致')
    await loader.disposeAll()
    loader.assertNoResidue()
  })

  it('日志字段不能覆盖插件归属，warn/error 使用对应级别', async () => {
    const root = tempProject()
    const entries: Array<{ level: string; fields: Record<string, unknown>; message: string }> = []
    const fakeLogger = {
      info: (fields: Record<string, unknown>, message: string) =>
        entries.push({ level: 'info', fields, message }),
      warn: (fields: Record<string, unknown>, message: string) =>
        entries.push({ level: 'warn', fields, message }),
      error: (fields: Record<string, unknown>, message: string) =>
        entries.push({ level: 'error', fields, message }),
      debug: () => undefined,
    } as unknown as typeof logger
    const loader = new PluginLoader({
      cordis: new Context(),
      projectRoot: root,
      logger: fakeLogger,
    })
    const info = await loader.install(manifest('ink-plugin-log-01'), {
      apply(ctx) {
        ctx.log('info', { plugin: 'spoofed' })
        ctx.warn('warn')
        ctx.error('error')
      },
    })
    expect(info.status).toBe('active')
    expect(entries.map((entry) => entry.level)).toEqual(['info', 'warn', 'error'])
    expect(entries.map((entry) => entry.fields.plugin)).toEqual([
      'ink-plugin-log-01',
      'ink-plugin-log-01',
      'ink-plugin-log-01',
    ])
    await loader.unload('ink-plugin-log-01')
    loader.assertNoResidue()
  })

  it('清单 kind 与 UI 权限未授权时装载失败', async () => {
    const root = tempProject()
    const loader = new PluginLoader({ cordis: new Context(), projectRoot: root, logger })
    const wrongKind = await loader.install(manifest('ink-plugin-wrong-kind'), {
      apply(ctx) {
        ctx.registerStage({ id: 'P2.5', title: '越权', after: 'P2', produces: [] })
      },
    })
    expect(wrongKind.status).toBe('failed')
    expect(wrongKind.error).toContain('kind 未声明 stage')
    const wrongUi = await loader.install(manifest('ink-plugin-wrong-ui', {}, ['ui']), {
      apply(ctx) {
        ctx.registerUi('drawer.cards', { id: 'x', title: 'X', component: {} })
      },
    })
    expect(wrongUi.status).toBe('failed')
    expect(wrongUi.error).toContain('未获授权注入 UI 插槽')
    await loader.disposeAll()
    loader.assertNoResidue()
  })
})
