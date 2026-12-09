import type { PluginManifest, UiSlot } from '@inkcube/contract'
import type {
  AgentDefinitionLike,
  GateDefinitionLike,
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

interface PermissionRequest {
  resolve(value: unknown): void
  reject(error: Error): void
}

export class SandboxContext implements PluginContext {
  readonly toolHandlers = new Map<string, ToolDefinition['handler']>()
  readonly contributions: SandboxContributions = {
    tools: [],
    agents: [],
    gates: [],
    stages: [],
    ui: [],
  }
  private readonly disposers: Array<() => void> = []
  private readonly permissionRequests = new Map<string, PermissionRequest>()
  private permissionSeq = 0

  constructor(
    readonly manifest: PluginManifest,
    private readonly scopes: string[],
    private readonly config: unknown,
    private readonly send: (message: SandboxToParent) => void,
    private readonly requestTimeoutMs = 15_000,
  ) {}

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
    }
  }

  get net(): PluginContext['net'] {
    return {
      fetchText: async (url) => String(await this.request('fetchText', [url])),
    }
  }

  get secrets(): PluginContext['secrets'] {
    return {
      get: (ref) => {
        if (!this.scopes.includes(`secrets:read:${ref}`)) {
          throw new Error(`未授权密钥：${ref}`)
        }
        return { ref, redacted: true }
      },
    }
  }

  effect(execute: () => void | (() => void)): void {
    const disposer = execute()
    if (typeof disposer === 'function') this.disposers.push(disposer)
  }

  log(message: string, fields?: Record<string, unknown>): void {
    this.send({ type: 'log', level: 'info', message, fields })
  }

  registerTool(tool: ToolDefinition): void {
    this.assertKind('tool')
    this.toolHandlers.set(tool.name, tool.handler)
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
    const handler = this.toolHandlers.get(name)
    if (!handler) {
      return {
        ok: false,
        error: { code: 'INK_TOOL_NOT_FOUND', message: `工具不存在：${name}`, hint: '检查注册' },
      }
    }
    return handler(args, ctx)
  }

  async invoke(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult> {
    return this.invokeTool(name, args, ctx)
  }

  resolvePermission(id: string, ok: boolean, value?: unknown, error?: string): void {
    const pending = this.permissionRequests.get(id)
    if (!pending) return
    this.permissionRequests.delete(id)
    if (ok) pending.resolve(value)
    else pending.reject(new Error(error ?? 'permission denied'))
  }

  dispose(): void {
    for (const disposer of [...this.disposers].reverse()) disposer()
    this.disposers.length = 0
    this.toolHandlers.clear()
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
