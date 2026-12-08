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
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('net-ok')),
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
        secrets: ['keychain://demo'],
        ui: { slots: ['drawer.cards'] },
      },
      ['tool', 'stage', 'ui'],
    )

    const info = await loader.install(
      pluginManifest,
      {
        async apply(ctx) {
          expect(ctx.pluginId).toBe('ink-plugin-context-01')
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
            async handler() {
              return { ok: true, value: 'ctx' }
            },
          })
          ctx.registerStage({ id: 'P2.5', title: '考据', after: 'P2', produces: [] })
          ctx.registerUi('drawer.cards', { id: 'ctx-card', title: 'Ctx', component: {} })
          ctx.fs.writeFile('$project/outline/out.txt', 'written')
          expect(await ctx.fs.readFile('$project/outline/out.txt')).toBe('written')
          expect(await ctx.net.fetchText('https://api.deepseek.com')).toBe('net-ok')
          expect(ctx.secrets.get('keychain://demo').redacted).toBe(true)
          invoked = await ctx.invokeTool('ctx.tool', {}, { projectId: 'p1', traceId: 't1' })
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
