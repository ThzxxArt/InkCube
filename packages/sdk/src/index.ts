import type {
  AgentId,
  GateId,
  PermissionScope,
  PluginKind,
  PluginManifest,
  Stage,
  UiSlot,
} from '@inkcube/contract'
import {
  validateAgentDefinition,
  validateGateDefinition,
  validatePluginDefinition,
  validateStageDefinition,
  validateToolDefinition,
  validateUiContribution,
} from '../validation.js'

export type NetRequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'

export interface NetRequestOptions {
  method?: NetRequestMethod
  headers?: Record<string, string>
  body?: string
  /** 宿主代填的密钥引用；插件永远不会拿到明文。 */
  secretRef?: string
  /** 密钥头名称，默认 Authorization。 */
  secretHeader?: string
  /** 密钥值前缀，例如 `Bearer `；默认空字符串。 */
  secretPrefix?: string
}

export interface PluginContext<TConfig = unknown> {
  readonly pluginId: string
  readonly manifest: PluginManifest
  readonly permissions: readonly PermissionScope[]
  readonly fs: {
    readFile(path: string): Promise<string>
    writeFile(path: string, content: string): Promise<void>
    exists(path: string): Promise<boolean>
    readJson<T = unknown>(path: string): Promise<T>
    writeJson(path: string, value: unknown, space?: number): Promise<void>
  }
  readonly net: {
    fetchText(url: string, options?: NetRequestOptions): Promise<string>
    fetchJson<T = unknown>(url: string, options?: NetRequestOptions): Promise<T>
  }
  readonly secrets: {
    get(ref: string): { readonly ref: string; readonly redacted: true }
    /** 检查引用是否已授权且密钥真实存在；只返回布尔值，不返回明文。 */
    has(ref: string): Promise<boolean>
  }
  readonly pluginConfig: TConfig
  effect(execute: () => void | (() => void)): void
  log(message: string, fields?: Record<string, unknown>): void
  warn(message: string, fields?: Record<string, unknown>): void
  error(message: string, fields?: Record<string, unknown>): void
  registerTool(tool: ToolDefinition): void
  registerAgent(agent: AgentDefinitionLike): void
  registerGate(gate: GateDefinitionLike): void
  registerStage(stage: StageDefinitionLike): void
  registerUi(slot: UiSlot, contribution: UiContribution): void
  invokeTool(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult>
}

export interface PluginDefinition<TConfig = unknown> {
  id: string
  name: string
  version: string
  kinds: PluginKind[]
  apply(ctx: PluginContext<TConfig>, config?: TConfig): void | Promise<void>
}

export interface ToolDefinition {
  name: string
  title: string
  description: string
  scopes: string[]
  idempotent?: boolean
  validate?(args: unknown): boolean
  handler(args: unknown, ctx: ToolContext): Promise<ToolResult>
}

export interface ToolContext {
  projectId: string
  chapterNo?: number
  traceId: string
}

export interface ToolResult<T = unknown> {
  ok: boolean
  value?: T
  render?: string
  error?: { code: string; message: string; hint: string }
  meta?: { truncated?: boolean; total?: number; fetchHint?: string }
}

export interface AgentDefinitionLike {
  id: AgentId | string
  title: string
  modelRole: string
  allowedTools: string[]
  temperature: number
  maxOutputTokens: number
  budget: { maxCallsPerChapter: number; maxTokensPerChapter: number }
}

export interface GateRuleLike {
  code: string
  pattern?: string
  flags?: string
  message: string
  severity?: 'blocking' | 'advisory'
  minMatches?: number
  /** pov-absent: 章卡 pov 必须出现在正文中；regex: 默认规则 */
  kind?: 'regex' | 'pov-absent'
  /** 仅在指定平台项目上求值；为空表示所有平台。 */
  platforms?: string[]
}

export interface GateDefinitionLike {
  id: GateId
  title: string
  severity: 'blocking' | 'advisory'
  order: number
  appliesTo: Stage[]
  /** 可被宿主同步求值的声明式规则；插件无需依赖引擎内部实现。 */
  rules?: GateRuleLike[]
}

export interface StageDefinitionLike {
  id: string
  title: string
  after: Stage
  produces: string[]
}

export interface UiContribution {
  id: string
  title: string
  /** 渲染侧以声明式只读面板呈现；不执行插件提供的任意组件代码。 */
  component?: unknown
  description?: string
  kind?: string
  tokens?: Record<string, string>
  data?: Record<string, string | number | boolean | null>
}

export function definePlugin<TConfig = unknown>(
  definition: PluginDefinition<TConfig>,
): PluginDefinition<TConfig> {
  validatePluginDefinition(definition)
  return definition
}

export function defineTool(tool: ToolDefinition): ToolDefinition {
  validateToolDefinition(tool)
  return tool
}

/**
 * 统一执行工具参数校验：validate 必须是同步返回严格 true；
 * async/Promise、truthy 非布尔值与抛错都视为校验失败。
 */
export function toolArgsPass(tool: Pick<ToolDefinition, 'validate'>, args: unknown): boolean {
  if (!tool.validate) return true
  const result: unknown = tool.validate(args)
  if (
    result &&
    (typeof result === 'object' || typeof result === 'function') &&
    typeof (result as { then?: unknown }).then === 'function'
  ) {
    // 异步 validate 不支持；吞掉其可能的 rejection，避免未处理 Promise 拒绝。
    void Promise.resolve(result).catch(() => undefined)
    return false
  }
  return result === true
}

export function defineAgent(agent: AgentDefinitionLike): AgentDefinitionLike {
  validateAgentDefinition(agent)
  return agent
}

export function defineGate(gate: GateDefinitionLike): GateDefinitionLike {
  validateGateDefinition(gate)
  return gate
}

export function defineStage(stage: StageDefinitionLike): StageDefinitionLike {
  validateStageDefinition(stage)
  return stage
}

export function defineUi(contribution: UiContribution): UiContribution {
  validateUiContribution(contribution)
  return contribution
}

export { assertPluginDefinitionMatchesManifest } from '../validation.js'
