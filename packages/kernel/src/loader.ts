import type { Context } from '@deepseek-ai/cordis'
import { InkError } from '@inkcube/contract'
import type { PluginManifest, PluginRuntimeInfo } from '@inkcube/contract'
import type { Logger } from 'pino'
import { ContributionRegistry } from './registry.js'
import { PluginRuntime, importPluginModule, type PluginModule } from './runtime.js'
import { SandboxRuntime } from './sandbox/host.js'
import type { AuditSink, SecretStore } from './permissions.js'

export interface PluginLoaderOptions {
  cordis: Context
  projectRoot: string
  pluginRoot?: string
  hostVersion?: string
  logger: Logger
  audit?: AuditSink
  secrets?: SecretStore
  registry?: ContributionRegistry
  onPluginStatus?: (info: PluginRuntimeInfo) => void
}

interface RuntimeLike {
  info: PluginRuntimeInfo
  dispose(): Promise<void>
}

interface LoadedPlugin {
  manifest: PluginManifest
  runtime?: RuntimeLike
  failures: number
  disabled: boolean
  error?: string
}

export class PluginLoader {
  readonly registry: ContributionRegistry
  private readonly plugins = new Map<string, LoadedPlugin>()
  private readonly options: PluginLoaderOptions

  constructor(options: PluginLoaderOptions) {
    this.options = options
    this.registry = options.registry ?? new ContributionRegistry()
  }

  async install(
    manifest: PluginManifest,
    module: PluginModule,
    config?: unknown,
  ): Promise<PluginRuntimeInfo> {
    if (this.plugins.has(manifest.id)) {
      throw new Error(`插件已安装：${manifest.id}`)
    }

    try {
      const runtime = await PluginRuntime.load(
        this.options.cordis,
        this.registry,
        manifest,
        module,
        {
          hostVersion: this.options.hostVersion,
          projectRoot: this.options.projectRoot,
          pluginRoot: this.options.pluginRoot,
          audit: this.options.audit,
          secrets: this.options.secrets,
          logger: this.options.logger,
        },
        config,
      )
      this.plugins.set(manifest.id, {
        manifest,
        runtime,
        failures: 0,
        disabled: false,
      })
      return runtime.info
    } catch (error) {
      const info: PluginRuntimeInfo = {
        id: manifest.id,
        version: manifest.version,
        status: 'failed',
        kinds: manifest.kind,
        error: error instanceof Error ? error.message : String(error),
      }
      this.plugins.set(manifest.id, {
        manifest,
        failures: 1,
        disabled: false,
        error: info.error,
      })
      return info
    }
  }

  async installFromPath(
    manifest: PluginManifest,
    entryPath: string,
    config?: unknown,
  ): Promise<PluginRuntimeInfo> {
    const module = await importPluginModule(entryPath)
    return this.install(manifest, module, config)
  }

  async installSandboxed(
    manifest: PluginManifest,
    entryPath: string,
    config?: unknown,
    sandboxOptions: {
      timeoutMs?: number
      invokeTimeoutMs?: number
      /** 当前插件自己的安装目录；用于把 $plugin 绑定到插件私有根。 */
      pluginRoot?: string
    } = {},
  ): Promise<PluginRuntimeInfo> {
    if (this.plugins.has(manifest.id)) throw new Error(`插件已安装：${manifest.id}`)
    try {
      const runtime = await SandboxRuntime.load(manifest, entryPath, config, {
        projectRoot: this.options.projectRoot,
        pluginRoot: sandboxOptions.pluginRoot ?? this.options.pluginRoot,
        audit: this.options.audit,
        secrets: this.options.secrets,
        logger: this.options.logger,
        registry: this.registry,
        timeoutMs: sandboxOptions.timeoutMs,
        invokeTimeoutMs: sandboxOptions.invokeTimeoutMs,
        onStatusChange: this.options.onPluginStatus,
      })
      this.plugins.set(manifest.id, { manifest, runtime, failures: 0, disabled: false })
      return runtime.info
    } catch (error) {
      const info: PluginRuntimeInfo = {
        id: manifest.id,
        version: manifest.version,
        status: 'failed',
        kinds: manifest.kind,
        error: error instanceof Error ? error.message : String(error),
      }
      this.plugins.set(manifest.id, {
        manifest,
        failures: 1,
        disabled: false,
        error: info.error,
      })
      return info
    }
  }

  async unload(id: string): Promise<void> {
    const loaded = this.plugins.get(id)
    if (!loaded) return
    if (loaded.runtime) {
      try {
        await loaded.runtime.dispose()
      } catch (error) {
        loaded.error = error instanceof Error ? error.message : String(error)
      }
    }
    // 运行时 dispose 可能超时/失败；贡献点不能跟着插件一起留在注册表里。
    this.registry.disposePlugin(id)
    this.plugins.delete(id)
  }

  async reload(id: string, module: PluginModule, config?: unknown): Promise<PluginRuntimeInfo> {
    const loaded = this.plugins.get(id)
    if (!loaded) throw new Error(`插件不存在：${id}`)
    if (loaded.disabled) {
      return {
        id,
        version: loaded.manifest.version,
        status: 'disabled',
        kinds: loaded.manifest.kind,
        error: loaded.error,
      }
    }
    await this.unload(id)
    const info = await this.install(loaded.manifest, module, config)
    this.finishReload(loaded, info)
    return info
  }

  async reloadFromPath(
    id: string,
    entryPath: string,
    config?: unknown,
  ): Promise<PluginRuntimeInfo> {
    const module = await importPluginModule(entryPath, true)
    return this.reload(id, module, config)
  }

  private finishReload(loaded: LoadedPlugin, info: PluginRuntimeInfo): void {
    if (info.status !== 'failed') return
    const failures = loaded.failures + 1
    const next = this.plugins.get(loaded.manifest.id)
    if (!next) throw new Error(`内部错误：重载失败后找不到插件 ${loaded.manifest.id}`)
    next.failures = failures
    if (failures >= 3) {
      next.disabled = true
      next.error = '连续 3 次重载失败，已禁用'
      info.status = 'disabled'
      info.error = next.error
    }
  }

  list(): PluginRuntimeInfo[] {
    return [...this.plugins.values()].map((loaded) => {
      if (loaded.runtime) return loaded.runtime.info
      return {
        id: loaded.manifest.id,
        version: loaded.manifest.version,
        status: loaded.disabled ? 'disabled' : 'failed',
        kinds: loaded.manifest.kind,
        error: loaded.error,
      }
    })
  }

  get(id: string): PluginRuntimeInfo | undefined {
    return this.list().find((info) => info.id === id)
  }

  getRegistry(): ContributionRegistry {
    return this.registry
  }

  assertRequiredProviders(): void {
    const kinds = new Set(
      this.list()
        .filter((info) => info.status === 'active')
        .flatMap((info) => info.kinds),
    )
    if (!kinds.has('provider:llm') || !kinds.has('provider:store')) {
      throw new InkError(
        'INK_PLUGIN_REQUIRED_MISSING',
        '至少需要启用 1 个 provider:llm 与 1 个 provider:store',
      )
    }
  }

  async disposeAll(): Promise<void> {
    for (const id of [...this.plugins.keys()].reverse()) {
      await this.unload(id)
    }
  }

  assertNoResidue(): void {
    if (this.plugins.size !== 0) throw new Error(`仍有插件未卸载：${this.plugins.size}`)
    this.registry.assertEmpty()
  }
}
