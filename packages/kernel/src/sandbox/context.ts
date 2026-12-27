import type { PluginManifest, UiSlot } from '@inkcube/contract'
import type {
  AgentDefinitionLike,
  GateDefinitionLike,
  NetRequestOptions,
  PluginContext,
  StageDefinitionLike,
  ToolContext,
  ToolDefinition,
  ToolResult,
  UiContribution,
} from '@inkcube/sdk'
import type {
  SandboxContributions,
  SandboxPermissionMethod,
  SandboxToParent,
  UiMetadata,
} from './protocol.js'
import { frozenClone } from '../immutable.js'

interface PermissionRequest {
  resolve(value: unknown): void
  reject(error: Error): void
}

export class SandboxContext implements PluginContext {
  readonly manifest: PluginManifest
  readonly toolHandlers = new Map<string, ToolDefinition>()
  readonly contributions: SandboxContributions = {
    tools: [],
    agents: [],
    gates: [],
    stages: [],
    ui: [],
  }
  private readonly scopes: readonly string[]
  private readonly disposers: Array<() => void> = []
  private readonly uiKeys = new Set<string>()
  private readonly permissionRequests = new Map<string, PermissionRequest>()
  private permissionSeq = 0

  constructor(
    manifest: PluginManifest,
    scopes: string[],
    private readonly config: unknown,
    private readonly send: (message: SandboxToParent) => void,
    private readonly requestTimeoutMs = 15_000,
    private readonly availableSecrets?: ReadonlySet<string>,
  ) {
    this.manifest = frozenClone(manifest)
    this.scopes = Object.freeze([...scopes])
  }

  get pluginId(): string {
    return this.manifest.id
  }

  get permissions(): readonly string[] {
    return this.scopes
  }

  get pluginConfig(): unknown {
    return this.config
  }

  get fs(): PluginContext['fs'] {
    return {
      readFile: async (path) => String(await this.request('readFile', [path])),
      writeFile: async (path, content) => {
        await this.request('writeFile', [path, content])
      },
      exists: async (path) => Boolean(await this.request('exists', [path])),
      readJson: async <T>(path: string): Promise<T> =>
        JSON.parse(String(await this.request('readFile', [path]))) as T,
      writeJson: async (path, value, space = 2) => {
        await this.request('writeFile', [path, JSON.stringify(value, null, space)])
      },
    }
  }

  get net(): PluginContext['net'] {
    return {
      fetchText: async (url, options) =>
        String(await this.request('fetchText', options === undefined ? [url] : [url, options])),
      fetchJson: async <T>(url: string, options?: NetRequestOptions): Promise<T> =>
        JSON.parse(
          String(await this.request('fetchText', options === undefined ? [url] : [url, options])),
        ) as T,
    }
  }

  get secrets(): PluginContext['secrets'] {
    return {
      get: (ref) => {
        if (!this.scopes.includes(`secrets:read:${ref}`)) {
          throw new Error(`未授权密钥：${ref}`)
        }
        if (this.availableSecrets && !this.availableSecrets.has(ref)) {
          throw new Error(`密钥不存在：${ref}`)
        }
        return { ref, redacted: true }
      },
      has: async (ref) => {
        if (!this.scopes.includes(`secrets:read:${ref}`)) {
          throw new Error(`未授权密钥：${ref}`)
        }
        return Boolean(await this.request('hasSecret', [ref]))
      },
    }
  }

  effect(execute: () => void | (() => void)): void {
    const disposer = execute()
    if (typeof disposer === 'function') this.disposers.push(disposer)
  }

  log(message: string, fields?: Record<string, unknown>): void {
    this.sendLog('info', message, fields)
  }

  warn(message: string, fields?: Record<string, unknown>): void {
    this.sendLog('warn', message, fields)
  }

  error(message: string, fields?: Record<string, unknown>): void {
    this.sendLog('error', message, fields)
  }

  private sendLog(
    level: 'info' | 'warn' | 'error',
    message: string,
    fields?: Record<string, unknown>,
  ): void {
    try {
      this.send({ type: 'log', level, message, fields })
    } catch {
      // 插件卸载或 IPC 已断开时日志不能反过来打断业务清理。
    }
  }

  registerTool(tool: ToolDefinition): void {
    this.assertKind('tool')
    if (this.toolHandlers.has(tool.name)) {
      throw new Error(`工具重复注册：${tool.name}`)
    }
    this.toolHandlers.set(tool.name, tool)
    this.contributions.tools.push({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      scopes: tool.scopes,
      idempotent: tool.idempotent,
    })
  }

  registerAgent(agent: AgentDefinitionLike): void {
    this.assertKind('agent')
    this.contributions.agents.push(agent)
  }

  registerGate(gate: GateDefinitionLike): void {
    this.assertKind('gate')
    this.contributions.gates.push(gate)
  }

  registerStage(stage: StageDefinitionLike): void {
    this.assertKind('stage')
    this.contributions.stages.push(stage)
  }

  private assertKind(kind: 'tool' | 'agent' | 'gate' | 'stage'): void {
    if (!this.manifest.kind.includes(kind)) {
      throw new Error(`插件清单 kind 未声明 ${kind}，拒绝注册对应贡献点`)
    }
  }

  registerUi(slot: UiSlot, contribution: UiContribution): void {
    // 与宿主内插件保持一致：UI 贡献点必须由 ui/theme 插件声明，
    // 防止只有 tool kind 的插件绕过清单意图注入界面。
    if (!this.manifest.kind.includes('ui') && !this.manifest.kind.includes('theme')) {
      throw new Error('插件清单 kind 未声明 ui/theme，拒绝注册 UI 插槽')
    }
    this.assertUiSlot(slot)
    const key = `${slot}:${contribution.id}`
    if (this.uiKeys.has(key)) throw new Error(`UI 贡献点重复：${key}`)
    this.uiKeys.add(key)
    const metadata: UiMetadata = {
      slot,
      id: contribution.id,
      title: contribution.title,
      ...(contribution.description ? { description: contribution.description } : {}),
      ...(contribution.kind ? { kind: contribution.kind } : {}),
      ...(contribution.tokens ? { tokens: contribution.tokens } : {}),
      ...(contribution.data ? { data: contribution.data } : {}),
    }
    this.contributions.ui.push(metadata)
  }

  private assertUiSlot(slot: UiSlot): void {
    const allowed = this.manifest.permissions.ui?.slots ?? []
    if (!allowed.includes(slot)) {
      throw new Error(`插件未获授权注入 UI 插槽：${slot}`)
    }
  }

  async invokeTool(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult> {
    const local = this.toolHandlers.get(name)
    if (local) return this.runTool(local, args, ctx)
    // 沙箱内只能看到本插件注册的工具；跨插件调用必须回到宿主注册表。
    return (await this.request('invokeTool', [name, args, ctx])) as ToolResult
  }

  async invoke(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult> {
    const tool = this.toolHandlers.get(name)
    if (!tool) {
      return {
        ok: false,
        error: { code: 'INK_TOOL_NOT_FOUND', message: `工具不存在：${name}`, hint: '检查注册' },
      }
    }
    return this.runTool(tool, args, ctx)
  }

  private async runTool(
    tool: ToolDefinition,
    args: unknown,
    ctx: ToolContext,
  ): Promise<ToolResult> {
    if (tool.validate) {
      try {
        if (!tool.validate(args)) {
          return {
            ok: false,
            error: {
              code: 'INK_SCHEMA_FIELD_MISSING',
              message: `工具参数不符合 schema：${tool.name}`,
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

  resolvePermission(id: string, ok: boolean, value?: unknown, error?: string): void {
    const pending = this.permissionRequests.get(id)
    if (!pending) return
    this.permissionRequests.delete(id)
    if (ok) pending.resolve(value)
    else pending.reject(new Error(error ?? 'permission denied'))
  }

  dispose(): void {
    for (const disposer of [...this.disposers].reverse()) {
      try {
        disposer()
      } catch (error) {
        this.error(
          `插件 effect 清理失败：${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    this.disposers.length = 0
    this.toolHandlers.clear()
    this.uiKeys.clear()
    this.contributions.tools.length = 0
    this.contributions.agents.length = 0
    this.contributions.gates.length = 0
    this.contributions.stages.length = 0
    this.contributions.ui.length = 0
    for (const pending of this.permissionRequests.values()) {
      pending.reject(new Error('插件已卸载'))
    }
    this.permissionRequests.clear()
  }

  private async request(method: SandboxPermissionMethod, args: unknown[]): Promise<unknown> {
    const id = String(++this.permissionSeq)
    const promise = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.permissionRequests.delete(id)
        reject(new Error(`权限请求超时：${method}`))
      }, this.requestTimeoutMs)
      timer.unref?.()
      this.permissionRequests.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
    })
    try {
      this.send({ type: 'permission', id, method, args })
    } catch (error) {
      const pending = this.permissionRequests.get(id)
      this.permissionRequests.delete(id)
      pending?.reject(error instanceof Error ? error : new Error(String(error)))
    }
    return promise
  }
}
