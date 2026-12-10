import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PluginRuntimeInfo } from '@inkcube/contract'
import { Context, InMemorySecretStore, PluginLoader, createLogger } from '@inkcube/kernel'
import { manifest, tempProject } from './helpers.js'

function sandboxLoader(
  root: string,
  onPluginStatus?: (info: PluginRuntimeInfo) => void,
): PluginLoader {
  return new PluginLoader({
    cordis: new Context(),
    projectRoot: root,
    logger: createLogger('error'),
    ...(onPluginStatus ? { onPluginStatus } : {}),
  })
}

describe('sandbox plugin host', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('独立进程装载、权限 RPC、工具调用与卸载', async () => {
    const root = tempProject()
    mkdirSync(join(root, 'outline'), { recursive: true })
    writeFileSync(join(root, 'outline/data.txt'), 'sandbox-data', 'utf8')
    const entry = join(root, 'plugin.ts')
    writeFileSync(
      entry,
      `export default {
        async apply(ctx) {
          const value = await ctx.fs.readFile('$project/outline/data.txt')
          ctx.registerTool({
            name: 'sandbox.tool',
            title: 'Sandbox',
            description: 'sandbox tool',
            scopes: [],
            async handler() { return { ok: true, value } },
          })
        },
      }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    const info = await loader.installSandboxed(
      manifest('ink-plugin-sandbox-01', { fs: { read: ['$project/outline/**'] } }),
      entry,
    )
    expect(info.status).toBe('active')
    const tool = loader.getRegistry().getTool('sandbox.tool')
    expect(tool).toBeDefined()
    const result = await tool?.handler({}, { projectId: 'p1', traceId: 't1' })
    expect(result).toEqual({ ok: true, value: 'sandbox-data' })
    await loader.unload('ink-plugin-sandbox-01')
    loader.assertNoResidue()
  })

  it('入口 definePlugin 身份与 plugin.yaml 不一致时拒绝装载', async () => {
    const root = tempProject()
    const entry = join(root, 'mismatch.ts')
    writeFileSync(
      entry,
      `export default {
        id: 'ink-plugin-sandbox-other',
        name: 'Other',
        version: '9.9.9',
        kinds: ['tool'],
        apply() {},
      }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    const info = await loader.installSandboxed(manifest('ink-plugin-sandbox-mismatch'), entry)
    expect(info.status).toBe('failed')
    expect(info.error).toContain('不一致')
    await loader.unload('ink-plugin-sandbox-mismatch')
    loader.assertNoResidue()
  })

  it('沙箱 fs.exists/readJson/writeJson 与 net.fetchJson', async () => {
    const root = tempProject()
    mkdirSync(join(root, 'outline'), { recursive: true })
    writeFileSync(join(root, 'outline/seed.json'), '{"seed":true}', 'utf8')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"remote":true}')),
    )
    const entry = join(root, 'json.ts')
    writeFileSync(
      entry,
      `export default {
        async apply(ctx) {
          const exists = await ctx.fs.exists('$project/outline/seed.json')
          const seed = await ctx.fs.readJson('$project/outline/seed.json')
          await ctx.fs.writeJson('$project/outline/out.json', { ok: true })
          const written = await ctx.fs.readJson('$project/outline/out.json')
          const remote = await ctx.net.fetchJson('https://api.deepseek.com/json')
          ctx.registerTool({
            name: 'sandbox.json',
            title: 'JSON',
            description: 'json helpers',
            scopes: [],
            async handler() { return { ok: true, value: { exists, seed, written, remote } } },
          })
        },
      }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    const info = await loader.installSandboxed(
      manifest('ink-plugin-sandbox-json', {
        fs: { read: ['$project/outline/**'], write: ['$project/outline/**'] },
        net: ['api.deepseek.com'],
      }),
      entry,
    )
    expect(info.status).toBe('active')
    const tool = loader.getRegistry().getTool('sandbox.json')
    expect(await tool?.handler({}, { projectId: 'p1', traceId: 't1' })).toEqual({
      ok: true,
      value: {
        exists: true,
        seed: { seed: true },
        written: { ok: true },
        remote: { remote: true },
      },
    })
    await loader.unload('ink-plugin-sandbox-json')
    loader.assertNoResidue()
  })

  it('沙箱 net 请求选项与宿主密钥代填', async () => {
    const root = tempProject()
    const secrets = new InMemorySecretStore()
    secrets.set('keychain://demo', 'secret')
    let captured: RequestInit | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL, init?: RequestInit) => {
        captured = init
        return new Response('secure-ok')
      }),
    )
    const entry = join(root, 'secure.ts')
    writeFileSync(
      entry,
      `export default {
        async apply(ctx) {
          const hasDemo = await ctx.secrets.has('keychain://demo')
          const hasMissing = await ctx.secrets.has('keychain://missing')
          const text = await ctx.net.fetchText('https://api.deepseek.com/secure', {
            method: 'POST',
            body: 'payload',
            secretRef: 'keychain://demo',
            secretHeader: 'X-Api-Key',
            secretPrefix: 'Bearer ',
          })
          ctx.registerTool({
            name: 'sandbox.secure',
            title: 'Secure',
            description: 'secure fetch',
            scopes: [],
            async handler() { return { ok: true, value: { hasDemo, hasMissing, text } } },
          })
        },
      }`,
      'utf8',
    )
    const loader = new PluginLoader({
      cordis: new Context(),
      projectRoot: root,
      logger: createLogger('error'),
      secrets,
    })
    const info = await loader.installSandboxed(
      manifest('ink-plugin-sandbox-secure', {
        net: ['api.deepseek.com'],
        secrets: ['keychain://demo', 'keychain://missing'],
      }),
      entry,
    )
    expect(info.status).toBe('active')
    const tool = loader.getRegistry().getTool('sandbox.secure')
    expect(await tool?.handler({}, { projectId: 'p1', traceId: 't1' })).toEqual({
      ok: true,
      value: { hasDemo: true, hasMissing: false, text: 'secure-ok' },
    })
    expect(captured).toMatchObject({
      method: 'POST',
      body: 'payload',
      headers: { 'X-Api-Key': 'Bearer secret' },
      redirect: 'manual',
    })
    await loader.unload('ink-plugin-sandbox-secure')
    loader.assertNoResidue()
  })

  it('沙箱插件可以通过 ctx.invokeTool 调用其它插件工具', async () => {
    const root = tempProject()
    const providerEntry = join(root, 'provider.ts')
    writeFileSync(
      providerEntry,
      `export default {
        apply(ctx) {
          ctx.registerTool({
            name: 'sandbox.provider',
            title: 'Provider',
            description: 'provider',
            scopes: [],
            async handler(args) { return { ok: true, value: args } },
          })
        },
      }`,
      'utf8',
    )
    const consumerEntry = join(root, 'consumer.ts')
    writeFileSync(
      consumerEntry,
      `export default {
        async apply(ctx) {
          const result = await ctx.invokeTool(
            'sandbox.provider',
            { from: 'consumer' },
            { projectId: 'p1', traceId: 't1' },
          )
          const missing = await ctx.invokeTool(
            'sandbox.missing',
            {},
            { projectId: 'p1', traceId: 't1' },
          )
          const badContext = await ctx.invokeTool('sandbox.provider', {}, {})
          ctx.registerTool({
            name: 'sandbox.consumer',
            title: 'Consumer',
            description: 'consumer',
            scopes: [],
            async handler() { return { ok: true, value: { result, missing, badContext } } },
          })
        },
      }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    const provider = await loader.installSandboxed(
      manifest('ink-plugin-sandbox-provider'),
      providerEntry,
    )
    expect(provider.status).toBe('active')
    const consumer = await loader.installSandboxed(
      manifest('ink-plugin-sandbox-consumer'),
      consumerEntry,
    )
    expect(consumer.status).toBe('active')
    const tool = loader.getRegistry().getTool('sandbox.consumer')
    expect(await tool?.handler({}, { projectId: 'p1', traceId: 't1' })).toMatchObject({
      ok: true,
      value: {
        result: { ok: true, value: { from: 'consumer' } },
        missing: { ok: false, error: { code: 'INK_TOOL_NOT_FOUND' } },
        badContext: { ok: false, error: { code: 'INK_SCHEMA_FIELD_MISSING' } },
      },
    })
    await loader.unload('ink-plugin-sandbox-consumer')
    await loader.unload('ink-plugin-sandbox-provider')
    loader.assertNoResidue()
  })

  it('沙箱子进程不继承宿主敏感环境变量', async () => {
    const root = tempProject()
    const entry = join(root, 'env.ts')
    process.env['INKCUBE_TEST_SECRET'] = 'must-not-leak'
    writeFileSync(
      entry,
      `export default {
        apply(ctx) {
          ctx.registerTool({
            name: 'sandbox.env',
            title: 'Env',
            description: 'env probe',
            scopes: [],
            async handler() {
              return { ok: true, value: {
                secret: process.env.INKCUBE_TEST_SECRET ?? null,
                home: typeof process.env.HOME === 'string',
              } }
            },
          })
        },
      }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    try {
      const info = await loader.installSandboxed(manifest('ink-plugin-sandbox-env'), entry)
      expect(info.status).toBe('active')
      const result = await loader
        .getRegistry()
        .getTool('sandbox.env')
        ?.handler({}, { projectId: 'p1', traceId: 't1' })
      expect(result?.ok).toBe(true)
      expect(result?.value).toMatchObject({ secret: null })
    } finally {
      delete process.env['INKCUBE_TEST_SECRET']
      await loader.unload('ink-plugin-sandbox-env')
      loader.assertNoResidue()
    }
  })

  it('宿主注册冲突时清理沙箱并标记 failed', async () => {
    const root = tempProject()
    const entry = join(root, 'duplicate.ts')
    writeFileSync(
      entry,
      `export default { apply(ctx) {
        const tool = { name: 'dup.tool', title: 'Dup', description: 'dup', scopes: [], async handler() { return { ok: true } } }
        ctx.registerTool(tool)
        ctx.registerTool(tool)
      } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    const info = await loader.installSandboxed(manifest('ink-plugin-sandbox-dup'), entry)
    expect(info.status).toBe('failed')
    expect(info.error).toContain('工具重复注册')
    await loader.unload('ink-plugin-sandbox-dup')
    loader.assertNoResidue()
  })

  it('沙箱崩溃不影响宿主，并标记 failed', async () => {
    const root = tempProject()
    const entry = join(root, 'crash.ts')
    writeFileSync(entry, 'export default { apply() { process.exit(1) } }', 'utf8')
    const loader = sandboxLoader(root)
    const info = await loader.installSandboxed(manifest('ink-plugin-sandbox-02'), entry)
    expect(info.status).toBe('failed')
    await loader.unload('ink-plugin-sandbox-02')
    loader.assertNoResidue()
  })

  it('注册全部贡献点，写入与网络权限走 RPC', async () => {
    const root = tempProject()
    mkdirSync(join(root, 'outline'), { recursive: true })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('net-ok')),
    )
    const entry = join(root, 'all.ts')
    writeFileSync(
      entry,
      `export default {
        async apply(ctx) {
          ctx.log('all-plugin', { phase: 'apply' })
          ctx.registerTool({ name: 'sandbox.all.tool', title: 'All', description: 'all', scopes: [], async handler() { return { ok: true } } })
          ctx.registerTool({ name: 'sandbox.net.tool', title: 'Net', description: 'net', scopes: [], async handler() { return { ok: true, value: await ctx.net.fetchText('https://api.deepseek.com') } } })
          ctx.registerAgent({ id: 'sandbox-agent', title: 'A', modelRole: 'drafter', allowedTools: [], temperature: 1, maxOutputTokens: 1, budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 1 } })
          ctx.registerGate({ id: 'XG-sandbox-host', title: 'G', severity: 'advisory', order: 1, appliesTo: ['P3'] })
          ctx.registerStage({ id: 'P2.5', title: 'S', after: 'P2', produces: [] })
          ctx.registerUi('drawer.cards', { id: 'sandbox-card', title: 'C', description: 'card', kind: 'card', tokens: { '--ink-accent': '#fff' }, data: { value: 1 }, component: {} })
          ctx.registerUi('drawer.cards', { id: 'sandbox-minimal', title: 'Minimal', component: {} })
          await ctx.fs.writeFile('$project/outline/out.txt', 'written')
          await ctx.fs.readFile('$project/outline/out.txt')
        },
      }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    const info = await loader.installSandboxed(
      manifest(
        'ink-plugin-sandbox-03',
        {
          fs: { read: ['$project/outline/**'], write: ['$project/outline/**'] },
          net: ['api.deepseek.com'],
          ui: { slots: ['drawer.cards'] },
        },
        ['tool', 'agent', 'gate', 'stage', 'ui'],
      ),
      entry,
    )
    expect(info.status).toBe('active')
    const snapshot = loader.getRegistry().snapshot()
    expect(snapshot).toEqual({ tools: 2, agents: 1, gates: 1, stages: 1, ui: 2 })
    expect(readFileSync(join(root, 'outline/out.txt'), 'utf8')).toBe('written')
    const netTool = loader.getRegistry().getTool('sandbox.net.tool')
    expect(await netTool?.handler({}, { projectId: 'p', traceId: 't' })).toEqual({
      ok: true,
      value: 'net-ok',
    })
    await loader.unload('ink-plugin-sandbox-03')
    loader.assertNoResidue()
  })

  it('沙箱运行中崩溃会移除贡献点、通知宿主并拒绝未完成调用', async () => {
    const root = tempProject()
    const entry = join(root, 'late-crash.ts')
    writeFileSync(
      entry,
      `export default { apply(ctx) {
        ctx.registerTool({ name: 'sandbox.late', title: 'Late', description: 'late', scopes: [], async handler() { return { ok: true } } })
        setTimeout(() => process.exit(1), 80)
      } }`,
      'utf8',
    )
    const statuses: PluginRuntimeInfo[] = []
    const loader = sandboxLoader(root, (info) => statuses.push(info))
    await loader.installSandboxed(manifest('ink-plugin-sandbox-late-crash'), entry)
    const tool = loader.getRegistry().getTool('sandbox.late')
    const runtime = (
      loader as unknown as {
        plugins: Map<
          string,
          {
            runtime?: {
              registerContributions(contributions: unknown, options: unknown): void
            }
          }
        >
      }
    ).plugins.get('ink-plugin-sandbox-late-crash')?.runtime
    expect(tool).toBeDefined()
    // 子进程退出是异步事件；固定 sleep 在 Windows/满载 CI 上会偶发早于 exit。
    // 这里等待状态真正落到 failed，再断言贡献点与调用都被回收。
    await vi.waitFor(
      () => {
        expect(loader.get('ink-plugin-sandbox-late-crash')?.status).toBe('failed')
        expect(statuses.at(-1)?.status).toBe('failed')
      },
      { timeout: 5000, interval: 50 },
    )
    expect(statuses.some((info) => info.id === 'ink-plugin-sandbox-late-crash')).toBe(true)
    expect(loader.getRegistry().getTool('sandbox.late')).toBeUndefined()
    expect(() =>
      runtime?.registerContributions({ tools: [], agents: [], gates: [], stages: [], ui: [] }, {}),
    ).toThrow('已退出')
    await expect(tool?.handler({}, { projectId: 'p', traceId: 't' })).rejects.toThrow('插件不可用')
    await loader.unload('ink-plugin-sandbox-late-crash')
    loader.assertNoResidue()
  })

  it('ready 前正常退出也会立即标记 failed', async () => {
    const root = tempProject()
    const entry = join(root, 'early-exit.ts')
    writeFileSync(entry, 'export default { apply() { process.exit(0) } }', 'utf8')
    const loader = sandboxLoader(root)
    const started = Date.now()
    const info = await loader.installSandboxed(
      manifest('ink-plugin-sandbox-early-exit'),
      entry,
      undefined,
      {
        timeoutMs: 10_000,
      },
    )
    expect(info.status).toBe('failed')
    // 子进程启动在满载 macOS/Windows CI 上可能达到数秒；阈值仍明显小于
    // timeoutMs，证明是“提前退出立即失败”而不是等到启动超时。
    expect(Date.now() - started).toBeLessThan(5000)
    await loader.unload('ink-plugin-sandbox-early-exit')
    loader.assertNoResidue()
  })

  it('插件持续写 stdout 时沙箱不会因管道背压卡死', async () => {
    const root = tempProject()
    const entry = join(root, 'stdout.ts')
    writeFileSync(
      entry,
      `export default { async apply(ctx) {
        const chunk = 'x'.repeat(64 * 1024)
        await new Promise((resolve, reject) => {
          let left = 40
          const write = () => {
            if (left-- === 0) return resolve()
            process.stdout.write(chunk, (error) => error ? reject(error) : write())
          }
          write()
        })
        ctx.registerTool({ name: 'sandbox.stdout', title: 'Stdout', description: 'stdout', scopes: [], async handler() { return { ok: true } } })
      } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    const info = await loader.installSandboxed(
      manifest('ink-plugin-sandbox-stdout'),
      entry,
      undefined,
      { timeoutMs: 6000 },
    )
    expect(info.status).toBe('active')
    expect(loader.getRegistry().getTool('sandbox.stdout')).toBeDefined()
    await loader.unload('ink-plugin-sandbox-stdout')
    loader.assertNoResidue()
  })

  it('未授权 UI 插槽在宿主注册阶段被拒绝，stderr 不阻塞启动', async () => {
    const root = tempProject()
    const entry = join(root, 'unauthorized-ui.ts')
    writeFileSync(
      entry,
      `export default { apply(ctx) {
        console.error('sandbox-stderr-probe')
        ctx.registerTool({ name: 'sandbox.ui.tool', title: 'UI', description: 'ui', scopes: [], async handler() { return { ok: true } } })
        ctx.registerUi('drawer.cards', { id: 'unauthorized', title: 'Unauthorized' })
      } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    const info = await loader.installSandboxed(
      manifest('ink-plugin-sandbox-ui-denied', {}, ['tool', 'ui']),
      entry,
    )
    expect(info.status).toBe('failed')
    expect(info.error).toContain('未获授权')
    expect(loader.getRegistry().getTool('sandbox.ui.tool')).toBeUndefined()
    await loader.unload('ink-plugin-sandbox-ui-denied')
    loader.assertNoResidue()
  })

  it('fatal 消息会拒绝待处理调用并移除贡献点', async () => {
    const root = tempProject()
    const entry = join(root, 'fatal.ts')
    writeFileSync(
      entry,
      `export default { apply(ctx) { ctx.registerTool({ name: 'sandbox.fatal', title: 'Fatal', description: 'fatal', scopes: [], async handler() { return new Promise(() => {}) } }) } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-fatal'), entry, undefined, {
      invokeTimeoutMs: 5000,
    })
    const tool = loader.getRegistry().getTool('sandbox.fatal')
    const pending = tool?.handler({}, { projectId: 'p', traceId: 't' })
    const runtime = (
      loader as unknown as {
        plugins: Map<string, { runtime?: { handleMessage(message: unknown): void } }>
      }
    ).plugins.get('ink-plugin-sandbox-fatal')?.runtime
    runtime?.handleMessage({ type: 'fatal', message: 'boom' })
    await expect(pending).rejects.toThrow('插件已失败')
    expect(loader.getRegistry().getTool('sandbox.fatal')).toBeUndefined()
    await loader.unload('ink-plugin-sandbox-fatal')
    loader.assertNoResidue()
  })

  it('权限拒绝与启动超时都标记 failed', async () => {
    const root = tempProject()
    const denied = join(root, 'denied.ts')
    writeFileSync(
      denied,
      `export default { async apply(ctx) { await ctx.fs.readFile('$project/secret.txt') } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    expect((await loader.installSandboxed(manifest('ink-plugin-sandbox-04'), denied)).status).toBe(
      'failed',
    )
    await loader.unload('ink-plugin-sandbox-04')

    const hanging = join(root, 'hanging.ts')
    writeFileSync(hanging, 'export default { apply() { return new Promise(() => {}) } }', 'utf8')
    const timeoutLoader = sandboxLoader(root)
    expect(
      (
        await timeoutLoader.installSandboxed(
          manifest('ink-plugin-sandbox-05'),
          hanging,
          undefined,
          {
            timeoutMs: 50,
          },
        )
      ).status,
    ).toBe('failed')
    await timeoutLoader.unload('ink-plugin-sandbox-05')
  })

  it('工具调用超时被拒绝', async () => {
    const root = tempProject()
    const entry = join(root, 'slow.ts')
    writeFileSync(
      entry,
      `export default { apply(ctx) { ctx.registerTool({ name: 'sandbox.slow', title: 'Slow', description: 'slow', scopes: [], async handler() { return new Promise(() => {}) } }) } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-06'), entry, undefined, {
      invokeTimeoutMs: 20,
    })
    const tool = loader.getRegistry().getTool('sandbox.slow')
    await expect(tool?.handler({}, { projectId: 'p', traceId: 't' })).rejects.toThrow('超时')
    await loader.unload('ink-plugin-sandbox-06')
  })

  it('卸载时拒绝未完成的工具调用', async () => {
    const root = tempProject()
    const entry = join(root, 'pending.ts')
    writeFileSync(
      entry,
      `export default { apply(ctx) { ctx.registerTool({ name: 'sandbox.pending', title: 'Pending', description: 'pending', scopes: [], async handler() { return new Promise(() => {}) } }) } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-07'), entry, undefined, {
      invokeTimeoutMs: 5000,
    })
    const tool = loader.getRegistry().getTool('sandbox.pending')
    const pending = tool?.handler({}, { projectId: 'p', traceId: 't' })
    await loader.unload('ink-plugin-sandbox-07')
    await expect(pending).rejects.toThrow('已卸载')
  })

  it('dispose 超时强杀子进程', async () => {
    const root = tempProject()
    const entry = join(root, 'interval.ts')
    writeFileSync(entry, 'export default { apply() { setInterval(() => {}, 1000) } }', 'utf8')
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-09'), entry)
    const internals = loader as unknown as {
      plugins: Map<
        string,
        {
          runtime?: {
            handlePermission(id: string, method: string, args: unknown[]): Promise<void>
            dispose(timeout?: number): Promise<void>
          }
        }
      >
    }
    const runtime = internals.plugins.get('ink-plugin-sandbox-09')?.runtime
    await runtime?.dispose(10)
    await loader.unload('ink-plugin-sandbox-09')
    loader.assertNoResidue()
  })

  it('非法 IPC 消息不会击穿宿主，插件立即 failed', async () => {
    const root = tempProject()
    const entry = join(root, 'invalid-message.ts')
    writeFileSync(
      entry,
      `export default { apply(ctx) {
        ctx.registerTool({ name: 'sandbox.invalid-message', title: 'Invalid', description: 'invalid', scopes: [], async handler() { return { ok: true } } })
      } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-invalid-message'), entry)
    const runtime = (
      loader as unknown as {
        plugins: Map<string, { runtime?: { handleMessage(message: unknown): void } }>
      }
    ).plugins.get('ink-plugin-sandbox-invalid-message')?.runtime
    expect(() => runtime?.handleMessage(null)).not.toThrow()
    expect(loader.get('ink-plugin-sandbox-invalid-message')?.status).toBe('failed')
    expect(loader.getRegistry().getTool('sandbox.invalid-message')).toBeUndefined()
    await loader.unload('ink-plugin-sandbox-invalid-message')
    loader.assertNoResidue()
  })

  it('非法工具结果被归一化为 INK_PLUGIN_CRASHED', async () => {
    const root = tempProject()
    const entry = join(root, 'invalid-result.ts')
    writeFileSync(
      entry,
      `export default { apply(ctx) {
        ctx.registerTool({ name: 'sandbox.invalid-result', title: 'Invalid', description: 'invalid', scopes: [], async handler() { return new Promise(() => {}) } })
      } }`,
      'utf8',
    )
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-invalid-result'), entry)
    const runtime = (
      loader as unknown as {
        plugins: Map<string, { runtime?: { handleMessage(message: unknown): void } }>
      }
    ).plugins.get('ink-plugin-sandbox-invalid-result')?.runtime
    const pending = loader
      .getRegistry()
      .getTool('sandbox.invalid-result')
      ?.handler({}, { projectId: 'p', traceId: 't' })
    runtime?.handleMessage({ type: 'invoked', id: '1', result: { ok: false } })
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: 'INK_PLUGIN_CRASHED' },
    })
    await loader.unload('ink-plugin-sandbox-invalid-result')
    loader.assertNoResidue()
  })

  it('宿主拒绝绕过 SDK 直接发送未声明 kind 的贡献点', async () => {
    const root = tempProject()
    const entry = join(root, 'kind-bypass.ts')
    writeFileSync(entry, 'export default { apply() {} }', 'utf8')
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-kind-bypass', {}, ['gate']), entry)
    const runtime = (
      loader as unknown as {
        plugins: Map<
          string,
          { runtime?: { registerContributions(contributions: unknown, options: unknown): void } }
        >
      }
    ).plugins.get('ink-plugin-sandbox-kind-bypass')?.runtime
    expect(() =>
      runtime?.registerContributions(
        {
          tools: [
            {
              name: 'bypass.tool',
              title: 'Bypass',
              description: 'bypass',
              scopes: [],
            },
          ],
          agents: [],
          gates: [],
          stages: [],
          ui: [],
        },
        {},
      ),
    ).toThrow('kind 未声明 tool')
    expect(() =>
      runtime?.registerContributions(
        {
          tools: [],
          agents: [],
          gates: [],
          stages: [],
          ui: [{ slot: 'drawer.cards', id: 'bypass-ui', title: 'Bypass' }],
        },
        {},
      ),
    ).toThrow('kind 未声明 ui/theme')
    await loader.unload('ink-plugin-sandbox-kind-bypass')
    loader.assertNoResidue()
  })

  it('宿主 RPC 的未知消息/未知调用/非法参数都安全收敛', async () => {
    const root = tempProject()
    const entry = join(root, 'rpc-branches.ts')
    writeFileSync(entry, 'export default { apply() {} }', 'utf8')
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-rpc-branches'), entry)
    const runtime = (
      loader as unknown as {
        plugins: Map<
          string,
          {
            runtime?: {
              handleMessage(message: unknown): void
              handlePermission(id: string, method: string, args: unknown[]): Promise<void>
              send(message: unknown): boolean
              dispose(timeout?: number): Promise<void>
            }
          }
        >
      }
    ).plugins.get('ink-plugin-sandbox-rpc-branches')?.runtime
    expect(() =>
      runtime?.handleMessage({ type: 'invoked', id: 'missing', result: { ok: true } }),
    ).not.toThrow()
    expect(() =>
      runtime?.handleMessage({ type: 'log', level: 'info', message: 'no-fields' }),
    ).not.toThrow()
    await runtime?.handlePermission('p1', 'readFile', [123])
    await runtime?.handlePermission('p2', 'writeFile', ['$project/x', 123])
    await runtime?.dispose()
    expect(() => runtime?.handleMessage(null)).not.toThrow()
    expect(runtime?.send({ type: 'dispose' })).toBe(false)
    await loader.unload('ink-plugin-sandbox-rpc-branches')
    loader.assertNoResidue()
  })

  it('宿主拒绝未授权 UI 插槽的直连 ready 消息', async () => {
    const root = tempProject()
    const entry = join(root, 'ui-host.ts')
    writeFileSync(entry, 'export default { apply() {} }', 'utf8')
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-ui-host', {}, ['ui']), entry)
    const runtime = (
      loader as unknown as {
        plugins: Map<
          string,
          { runtime?: { registerContributions(contributions: unknown, options: unknown): void } }
        >
      }
    ).plugins.get('ink-plugin-sandbox-ui-host')?.runtime
    expect(() =>
      runtime?.registerContributions(
        {
          tools: [],
          agents: [],
          gates: [],
          stages: [],
          ui: [{ slot: 'drawer.cards', id: 'bypass-ui', title: 'Bypass' }],
        },
        {},
      ),
    ).toThrow('未获授权')
    await loader.unload('ink-plugin-sandbox-ui-host')
    loader.assertNoResidue()
  })

  it('getSecret / 未知权限请求分支', async () => {
    const root = tempProject()
    const entry = join(root, 'secret.ts')
    writeFileSync(entry, 'export default { apply() {} }', 'utf8')
    const loader = sandboxLoader(root)
    await loader.installSandboxed(manifest('ink-plugin-sandbox-08'), entry)
    const internals = loader as unknown as {
      plugins: Map<
        string,
        {
          runtime?: {
            handlePermission(id: string, method: string, args: unknown[]): Promise<void>
            dispose(timeout?: number): Promise<void>
          }
        }
      >
    }
    const runtime = internals.plugins.get('ink-plugin-sandbox-08')?.runtime
    await runtime?.handlePermission('1', 'getSecret', ['keychain://missing'])
    await runtime?.handlePermission('2', 'unknown', [])
    await runtime?.handlePermission('3', 'invokeTool', [
      'missing.tool',
      {},
      { projectId: 'p1', traceId: 't1' },
    ])
    await runtime?.handlePermission('4', 'invokeTool', ['missing.tool', {}, { projectId: 1 }])
    await runtime?.dispose(10)
    await loader.unload('ink-plugin-sandbox-08')
    expect(loader.list()).toHaveLength(0)
  })
})
