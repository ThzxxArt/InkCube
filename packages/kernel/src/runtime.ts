import { pathToFileURL } from 'node:url'
import type { Context, Fiber } from '@deepseek-ai/cordis'
import { InkError } from '@inkcube/contract'
import type { PermissionScope, PluginManifest, PluginRuntimeInfo } from '@inkcube/contract'
import { assertPluginDefinitionMatchesManifest, toolArgsPass } from '@inkcube/sdk'
import type {
  AgentDefinitionLike,
  GateDefinitionLike,
  NetRequestOptions,
  PluginContext,
  StageDefinitionLike,
  ToolDefinition,
  ToolResult,
} from '@inkcube/sdk'
import type { Logger } from 'pino'
import { frozenClone } from './immutable.js'
import { PermissionBroker, type AuditSink, type SecretStore } from './permissions.js'
import type { ContributionRegistry } from './registry.js'

export interface PluginModule {
  apply(ctx: PluginContext, config?: unknown): void | Promise<void>
}

export class PluginContextImpl implements PluginContext {
  readonly manifest: PluginManifest

  constructor(
    private readonly cordis: Context,
    private readonly registry: ContributionRegistry,
    private readonly broker: PermissionBroker,
    manifest: PluginManifest,
    private readonly logger: Logger,
    private readonly config: unknown,
  ) {
    this.manifest = frozenClone(manifest)
  }

  get pluginId(): string {
    return this.manifest.id
  }

  get permissions(): readonly PermissionScope[] {
    return this.broker.permissions.scopes
  }

  get fs(): PluginContext['fs'] {
    return {
      readFile: async (path) => this.broker.readFile(path),
      writeFile: async (path, content) => {
        this.broker.writeFile(path, content)
      },
      exists: async (path) => this.broker.exists(path),
      readJson: async <T>(path: string): Promise<T> => JSON.parse(this.broker.readFile(path)) as T,
      writeJson: async (path, value, space = 2) => {
        this.broker.writeFile(path, JSON.stringify(value, null, space))
      },
    }
  }

  get net(): PluginContext['net'] {
    return {
      fetchText: (url, options?: NetRequestOptions) => this.broker.fetchText(url, options),
      fetchJson: async <T>(url: string, options?: NetRequestOptions): Promise<T> =>
        JSON.parse(await this.broker.fetchText(url, options)) as T,
    }
  }

  get secrets(): PluginContext['secrets'] {
    return {
      get: (ref) => this.broker.getSecret(ref),
      has: async (ref) => this.broker.hasSecret(ref),
    }
  }

  get pluginConfig(): unknown {
    return this.config
  }

  effect(execute: () => void | (() => void)): void {
    this.cordis.effect(() => execute() ?? (() => {}))
  }

  log(message: string, fields?: Record<string, unknown>): void {
    this.logger.info({ ...fields, plugin: this.manifest.id }, message)
  }

  warn(message: string, fields?: Record<string, unknown>): void {
    this.logger.warn({ ...fields, plugin: this.manifest.id }, message)
  }

  error(message: string, fields?: Record<string, unknown>): void {
    this.logger.error({ ...fields, plugin: this.manifest.id }, message)
  }

  registerTool(tool: ToolDefinition): void {
    this.assertKind('tool')
    this.cordis.effect(() => this.registry.registerTool(tool, this.manifest.id))
  }

  registerAgent(agent: AgentDefinitionLike): void {
    this.assertKind('agent')
    this.cordis.effect(() => this.registry.registerAgent(agent, this.manifest.id))
  }

  registerGate(gate: GateDefinitionLike): void {
    this.assertKind('gate')
    this.cordis.effect(() => this.registry.registerGate(gate, this.manifest.id))
  }

  registerStage(stage: StageDefinitionLike): void {
    this.assertKind('stage')
    this.cordis.effect(() => this.registry.registerStage(stage, this.manifest.id))
  }

  private assertKind(kind: 'tool' | 'agent' | 'gate' | 'stage'): void {
    if (!this.manifest.kind.includes(kind)) {
      throw new Error(`插件清单 kind 未声明 ${kind}，拒绝注册对应贡献点`)
    }
  }

  registerUi(
    slot: Parameters<PluginContext['registerUi']>[0],
    contribution: Parameters<PluginContext['registerUi']>[1],
  ): void {
    // theme 插件通过 UI 贡献点注入 token，不要求再声明一个 ui kind。
    if (!this.manifest.kind.includes('ui') && !this.manifest.kind.includes('theme')) {
      throw new Error('插件清单 kind 未声明 ui/theme，拒绝注册 UI 插槽')
    }
    if (!(this.manifest.permissions.ui?.slots ?? []).includes(slot)) {
      throw new Error(`插件未获授权注入 UI 插槽：${slot}`)
    }
    this.cordis.effect(() => this.registry.registerUi(slot, contribution, this.manifest.id))
  }

  async invokeTool(
    name: string,
    args: unknown,
    ctx: Parameters<PluginContext['invokeTool']>[2],
  ): Promise<ToolResult> {
    const tool = this.registry.getTool(name)
    if (!tool) {
      return {
        ok: false,
        error: { code: 'INK_TOOL_NOT_FOUND', message: `工具不存在：${name}`, hint: '检查注册' },
      }
    }
    if (tool.validate) {
      try {
        if (!toolArgsPass(tool, args)) {
          return {
            ok: false,
            error: {
              code: 'INK_SCHEMA_FIELD_MISSING',
              message: `工具参数不符合 schema：${name}`,
              hint: '修正参数后重试',
            },
          }
        }
      } catch (error) {
        return {
          ok: false,
          error: {
            code: 'INK_SCHEMA_FIELD_MISSING',
            message: error instanceof Error ? error.message : String(error),
            hint: '修正参数后重试',
          },
        }
      }
    }
    return tool.handler(args, ctx)
  }
}

export interface PluginRuntimeOptions {
  hostVersion?: string
  projectRoot: string
  pluginRoot?: string
  audit?: AuditSink
  secrets?: SecretStore
  logger: Logger
}

export class PluginRuntime {
  readonly info: PluginRuntimeInfo
  private readonly fiber: Fiber

  private constructor(
    manifest: PluginManifest,
    fiber: Fiber,
    private readonly registry: ContributionRegistry,
  ) {
    this.fiber = fiber
    this.info = {
      id: manifest.id,
      version: manifest.version,
      status: 'active',
      kinds: manifest.kind,
      loadedAt: new Date().toISOString(),
    }
  }

  static async load(
    cordis: Context,
    registry: ContributionRegistry,
    manifest: PluginManifest,
    module: PluginModule,
    options: PluginRuntimeOptions,
    config?: unknown,
  ): Promise<PluginRuntime> {
    assertPluginDefinitionMatchesManifest(module, manifest)
    const broker = new PermissionBroker({
      manifest,
      projectRoot: options.projectRoot,
      pluginRoot: options.pluginRoot,
      audit: options.audit,
      secrets: options.secrets,
    })

    let fiber: Fiber | undefined
    try {
      fiber = await cordis.plugin({
        name: manifest.id,
        apply: async (inner: Context) => {
          const context = new PluginContextImpl(
            inner,
            registry,
            broker,
            manifest,
            options.logger,
            config,
          )
          await module.apply(context, config)
        },
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new InkError('INK_PLUGIN_CRASHED', `插件装载失败：${manifest.id}（${reason}）`, error)
    }

    return new PluginRuntime(manifest, fiber, registry)
  }

  async dispose(timeoutMs = 5000): Promise<void> {
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`插件卸载超时：${this.info.id}`)), timeoutMs)
      timer.unref?.()
    })
    try {
      await Promise.race([this.fiber.dispose(), timeout])
    } finally {
      clearTimeout(timer)
    }
  }
}

export async function importPluginModule(
  entryPath: string,
  bustCache = false,
): Promise<PluginModule> {
  const url = pathToFileURL(entryPath)
  if (bustCache) url.searchParams.set('reload', `${Date.now()}-${Math.random()}`)
  const module = (await import(url.href)) as {
    default?: PluginModule
    apply?: PluginModule['apply']
  }
  if (typeof module.default?.apply === 'function') return module.default
  if (typeof module.apply === 'function') return { apply: module.apply }
  throw new InkError('INK_PLUGIN_CRASHED', `入口未导出 apply：${entryPath}`)
}
