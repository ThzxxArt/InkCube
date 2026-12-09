import { describe, expect, it } from 'vitest'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { Context, PluginLoader, createKernel, loadPluginManifest } from '@inkcube/kernel'
import { manifest, tempProject, toolPlugin, twentyPlugins, logger } from './helpers.js'

function makeLoader(root: string): PluginLoader {
  return new PluginLoader({
    cordis: new Context(),
    projectRoot: root,
    logger,
  })
}

describe('plugin lifecycle', () => {
  it('20 个示例插件 × 3 轮装卸零残留', async () => {
    const root = tempProject()
    const exampleRoot = fileURLToPath(new URL('../../examples/plugins', import.meta.url))
    const dirs = readdirSync(exampleRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== 'shared')
      .map((entry) => entry.name)
      .sort()

    for (let round = 0; round < 3; round += 1) {
      const loader = makeLoader(root)
      for (const dir of dirs) {
        const parsed = loadPluginManifest(join(exampleRoot, dir, 'plugin.yaml'), {
          hostVersion: '0.1.0',
          nodeVersion: process.versions.node,
        })
        const info = await loader.installFromPath(
          parsed.manifest,
          parsed.entryPath,
          parsed.manifest.config?.defaults,
        )
        expect(info.status, dir).toBe('active')
      }
      expect(loader.list()).toHaveLength(20)
      loader.assertRequiredProviders()
      await loader.disposeAll()
      loader.assertNoResidue()
    }
  })

  it('20 个插件 × 3 轮装卸零残留', async () => {
    const root = tempProject()
    const plugins = twentyPlugins()

    for (let round = 0; round < 3; round += 1) {
      const loader = makeLoader(root)
      for (const plugin of plugins) {
        const info = await loader.install(plugin.manifest, plugin.module)
        expect(info.status).toBe('active')
      }
      expect(loader.list()).toHaveLength(20)
      expect(loader.getRegistry().snapshot().tools).toBe(7)
      expect(loader.getRegistry().snapshot().agents).toBe(7)
      expect(loader.getRegistry().snapshot().gates).toBe(6)
      await loader.disposeAll()
      loader.assertNoResidue()
    }
  })

  it('装载失败标记 failed，卸载后无残留', async () => {
    const loader = makeLoader(tempProject())
    const info = await loader.install(manifest('ink-plugin-broken-01'), {
      apply() {
        throw new Error('boom')
      },
    })
    expect(info.status).toBe('failed')
    expect(info.error).toContain('boom')
    expect(loader.list()[0]?.status).toBe('failed')
    await loader.unload('ink-plugin-broken-01')
    loader.assertNoResidue()
  })

  it('runtime dispose 失败时仍按 pluginId 回收贡献点', async () => {
    const loader = makeLoader(tempProject())
    const id = 'ink-plugin-dispose-fallback'
    const info = await loader.install(manifest(id), toolPlugin('fallback.tool'))
    expect(info.status).toBe('active')
    const loaded = (
      loader as unknown as {
        plugins: Map<string, { runtime?: { dispose(): Promise<void> } }>
      }
    ).plugins.get(id)
    if (!loaded?.runtime) throw new Error('runtime missing')
    loaded.runtime.dispose = async () => {
      throw new Error('dispose timeout')
    }
    await loader.unload(id)
    expect(loader.getRegistry().getTool('fallback.tool')).toBeUndefined()
    loader.assertNoResidue()
  })

  it('未声明 ui kind 的插件不能注入 UI 插槽', async () => {
    const loader = makeLoader(tempProject())
    const info = await loader.install(
      manifest('ink-plugin-ui-denied-01', { ui: { slots: ['drawer.cards'] } }, ['tool']),
      {
        apply(ctx) {
          ctx.registerUi('drawer.cards', { id: 'card', title: 'Card', component: {} })
        },
      },
    )
    expect(info.status).toBe('failed')
    expect(info.error).toContain('未声明 ui')
    await loader.disposeAll()
    loader.assertNoResidue()
  })

  it('非 Error 抛出与 named apply 导出', async () => {
    const loader = makeLoader(tempProject())
    const stringFailure = await loader.install(manifest('ink-plugin-broken-02'), {
      apply() {
        throw 'string-boom'
      },
    })
    expect(stringFailure.error).toContain('string-boom')
    await loader.unload('ink-plugin-broken-02')

    const root = tempProject()
    const entry = `${root}/named.mjs`
    const { writeFileSync } = await import('node:fs')
    writeFileSync(
      entry,
      `export function apply(ctx) { ctx.registerTool({ name: 'named.tool', title: 'Named', description: 'named', scopes: [], async handler() { return { ok: true } } }) }`,
      'utf8',
    )
    const info = await loader.installFromPath(manifest('ink-plugin-named-01'), entry)
    expect(info.status).toBe('active')
    expect(loader.getRegistry().getTool('named.tool')).toBeDefined()
    await loader.disposeAll()
    loader.assertNoResidue()
  })

  it('连续 3 次重载失败后禁用', async () => {
    const loader = makeLoader(tempProject())
    await loader.install(manifest('ink-plugin-reload-01'), toolPlugin('reload.tool'))
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await loader.reload('ink-plugin-reload-01', {
        apply() {
          throw new Error('reload boom')
        },
      })
    }
    expect(loader.get('ink-plugin-reload-01')?.status).toBe('disabled')
    const again = await loader.reload('ink-plugin-reload-01', toolPlugin('reload.tool'))
    expect(again.status).toBe('disabled')
    await loader.disposeAll()
    loader.assertNoResidue()
  })

  it('卸载 disposer 抛错被吞掉并继续卸载', async () => {
    const loader = makeLoader(tempProject())
    await loader.install(manifest('ink-plugin-dispose-01'), {
      apply(ctx) {
        ctx.effect(() => () => {
          throw new Error('dispose boom')
        })
      },
    })
    await expect(loader.unload('ink-plugin-dispose-01')).resolves.toBeUndefined()
    expect(loader.list()).toHaveLength(0)
  })

  it('重复安装与未知卸载/重载', async () => {
    const loader = makeLoader(tempProject())
    await loader.install(manifest('ink-plugin-dup-01'), toolPlugin('dup.tool'))
    await expect(
      loader.install(manifest('ink-plugin-dup-01'), toolPlugin('dup.tool')),
    ).rejects.toThrow()
    await loader.unload('missing-plugin')
    await expect(loader.reload('missing-plugin', toolPlugin('x'))).rejects.toThrow()
    await loader.disposeAll()
  })

  it('必需 provider 缺失时拒绝', async () => {
    const loader = makeLoader(tempProject())
    await loader.install(manifest('ink-plugin-only-tool'), toolPlugin('only.tool'))
    expect(() => loader.assertRequiredProviders()).toThrow()
    await loader.disposeAll()
  })

  it('从入口文件热重载', async () => {
    const root = tempProject()
    const entry = `${root}/reload.mjs`
    const { writeFileSync } = await import('node:fs')
    writeFileSync(
      entry,
      `export default { apply(ctx) { ctx.registerTool({ name: 'reload.file', title: 'Reload', description: 'reload', scopes: [], async handler() { return { ok: true } } }) } }`,
      'utf8',
    )
    const loader = makeLoader(root)
    await loader.installFromPath(manifest('ink-plugin-reload-file'), entry)
    const info = await loader.reloadFromPath('ink-plugin-reload-file', entry)
    expect(info.status).toBe('active')
    expect(loader.getRegistry().getTool('reload.file')).toBeDefined()
    await loader.disposeAll()
  })

  it('重载成功替换贡献点，残留断言可失败', async () => {
    const loader = makeLoader(tempProject())
    await loader.install(manifest('ink-plugin-reload-ok'), toolPlugin('old.tool'))
    await loader.reload('ink-plugin-reload-ok', toolPlugin('new.tool'))
    expect(loader.getRegistry().getTool('old.tool')).toBeUndefined()
    expect(loader.getRegistry().getTool('new.tool')).toBeDefined()
    expect(() => loader.assertNoResidue()).toThrow()
    await loader.disposeAll()
    loader.assertNoResidue()
  })

  it('从入口文件动态装载', async () => {
    const root = tempProject()
    const entry = `${root}/index.mjs`
    const { writeFileSync } = await import('node:fs')
    writeFileSync(
      entry,
      `export default { apply(ctx) { ctx.registerTool({ name: 'file.tool', title: 'File', description: 'from file', scopes: [], async handler() { return { ok: true } } }) } }`,
      'utf8',
    )
    const loader = makeLoader(root)
    const info = await loader.installFromPath(manifest('ink-plugin-file-01'), entry)
    expect(info.status).toBe('active')
    expect(loader.getRegistry().getTool('file.tool')).toBeDefined()
    await loader.disposeAll()
    loader.assertNoResidue()
  })

  it('无效入口抛出 INK_PLUGIN_CRASHED', async () => {
    const root = tempProject()
    const entry = `${root}/bad.mjs`
    const { writeFileSync } = await import('node:fs')
    writeFileSync(entry, 'export const nope = true', 'utf8')
    const loader = makeLoader(root)
    await expect(loader.installFromPath(manifest('ink-plugin-bad-01'), entry)).rejects.toThrow()
    await loader.disposeAll()
  })

  it('createKernel 统一释放', async () => {
    const kernel = createKernel({ projectRoot: tempProject(), logLevel: 'silent' })
    await kernel.loader.install(manifest('ink-plugin-kernel-01'), toolPlugin('kernel.tool'))
    expect(kernel.registry.getTool('kernel.tool')).toBeDefined()
    await kernel.dispose()
    kernel.loader.assertNoResidue()
  })

  it('createKernel 默认日志级别', () => {
    const kernel = createKernel({ projectRoot: tempProject() })
    expect(kernel.logger.level).toBe('info')
  })

  it('disposer 抛非 Error 也不阻断卸载', async () => {
    const loader = makeLoader(tempProject())
    await loader.install(manifest('ink-plugin-dispose-02'), {
      apply(ctx) {
        ctx.effect(() => () => {
          throw 'string-dispose'
        })
      },
    })
    await expect(loader.unload('ink-plugin-dispose-02')).resolves.toBeUndefined()
    expect(loader.list()).toHaveLength(0)
  })

  it('runtime.dispose 抛 Error / 非 Error 都记录并继续', async () => {
    for (const thrown of [new Error('dispose-error'), 'dispose-string']) {
      const loader = makeLoader(tempProject())
      await loader.install(manifest('ink-plugin-dispose-03'), toolPlugin('dispose.tool'))
      const internals = loader as unknown as {
        plugins: Map<string, { runtime?: { dispose: () => Promise<void> } }>
      }
      const entry = internals.plugins.get('ink-plugin-dispose-03')
      if (entry) entry.runtime = { dispose: async () => Promise.reject(thrown) }
      await expect(loader.unload('ink-plugin-dispose-03')).resolves.toBeUndefined()
      expect(loader.list()).toHaveLength(0)
    }
  })
})
