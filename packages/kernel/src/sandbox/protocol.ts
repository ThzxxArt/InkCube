import { z } from 'zod'
import type {
  AgentDefinitionLike,
  GateDefinitionLike,
  StageDefinitionLike,
  ToolDefinition,
  ToolResult,
  UiContribution,
} from '@inkcube/sdk'
import type { PluginManifest, UiSlot } from '@inkcube/contract'

export interface ToolMetadata {
  name: string
  title: string
  description: string
  scopes: string[]
  idempotent?: boolean
}

export interface UiMetadata {
  slot: UiSlot
  id: string
  title: string
  description?: string
  kind?: string
  tokens?: Record<string, string>
  data?: Record<string, string | number | boolean | null>
}

export interface SandboxContributions {
  tools: ToolMetadata[]
  agents: AgentDefinitionLike[]
  gates: GateDefinitionLike[]
  stages: StageDefinitionLike[]
  ui: UiMetadata[]
}

export type SandboxPermissionMethod =
  'readFile' | 'writeFile' | 'exists' | 'fetchText' | 'getSecret' | 'hasSecret' | 'invokeTool'

export type SandboxToChild =
  | {
      type: 'init'
      manifest: PluginManifest
      entryPath: string
      config: unknown
      projectRoot: string
      scopes: string[]
      /** 已授权且真实存在的密钥引用；沙箱内 secrets.get 用它做同步存在性校验。 */
      availableSecrets?: string[]
    }
  | {
      type: 'invoke'
      id: string
      tool: string
      args: unknown
      ctx: { projectId: string; chapterNo?: number; traceId: string }
    }
  | { type: 'dispose' }
  | { type: 'permission-result'; id: string; ok: boolean; value?: unknown; error?: string }

export type SandboxToParent =
  | { type: 'ready'; contributions: SandboxContributions }
  | { type: 'invoked'; id: string; result: unknown }
  | {
      type: 'permission'
      id: string
      method: SandboxPermissionMethod
      args: unknown[]
    }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string; fields?: unknown }
  | { type: 'fatal'; message: string }

/** 单个插件允许贡献的条目上限，防止恶意/失控插件用超大数组拖垮宿主。 */
export const SANDBOX_CONTRIBUTION_LIMITS = {
  tools: 200,
  agents: 100,
  gates: 200,
  stages: 100,
  ui: 500,
} as const

export const SANDBOX_PERMISSION_METHODS = [
  'readFile',
  'writeFile',
  'exists',
  'fetchText',
  'getSecret',
  'hasSecret',
  'invokeTool',
] as const satisfies readonly SandboxPermissionMethod[]

const identifierSchema = z.string().min(1).max(200)
const shortTextSchema = z.string().max(2_000)
const titleSchema = z.string().min(1).max(200)
const tokenSchema = z.string().max(200)

const toolSchema = z
  .object({
    name: identifierSchema,
    title: titleSchema,
    description: shortTextSchema,
    scopes: z.array(tokenSchema).max(50),
    idempotent: z.boolean().optional(),
  })
  .strict()

const agentSchema = z
  .object({
    id: identifierSchema,
    title: titleSchema,
    modelRole: identifierSchema,
    allowedTools: z.array(identifierSchema).max(200),
    temperature: z.number().finite(),
    maxOutputTokens: z.number().int().nonnegative(),
    budget: z
      .object({
        maxCallsPerChapter: z.number().int().nonnegative(),
        maxTokensPerChapter: z.number().int().nonnegative(),
      })
      .passthrough(),
  })
  .passthrough()

const gateRuleSchema = z
  .object({
    code: identifierSchema,
    pattern: z.string().max(10_000).optional(),
    flags: z.string().max(20).optional(),
    message: shortTextSchema,
    severity: z.enum(['blocking', 'advisory']).optional(),
    minMatches: z.number().int().nonnegative().optional(),
    kind: z.enum(['regex', 'pov-absent']).optional(),
    platforms: z.array(identifierSchema).max(50).optional(),
  })
  .passthrough()

const gateSchema = z
  .object({
    id: z.string().regex(/^XG-/u),
    title: titleSchema,
    severity: z.enum(['blocking', 'advisory']),
    order: z.number().int().nonnegative(),
    appliesTo: z.array(identifierSchema).max(20),
    rules: z.array(gateRuleSchema).max(200).optional(),
  })
  .passthrough()

const stageSchema = z
  .object({
    id: identifierSchema,
    title: titleSchema,
    after: identifierSchema,
    produces: z.array(identifierSchema).max(50),
  })
  .passthrough()

const uiSchema = z
  .object({
    slot: identifierSchema,
    id: identifierSchema,
    title: titleSchema,
    description: shortTextSchema.optional(),
    kind: z.string().max(80).optional(),
    tokens: z.record(z.string(), z.string().max(500)).optional(),
    data: z
      .record(z.string(), z.union([z.string().max(2_000), z.number(), z.boolean(), z.null()]))
      .optional(),
  })
  .strict()

const contributionsSchema = z
  .object({
    tools: z.array(toolSchema).max(SANDBOX_CONTRIBUTION_LIMITS.tools),
    agents: z.array(agentSchema).max(SANDBOX_CONTRIBUTION_LIMITS.agents),
    gates: z.array(gateSchema).max(SANDBOX_CONTRIBUTION_LIMITS.gates),
    stages: z.array(stageSchema).max(SANDBOX_CONTRIBUTION_LIMITS.stages),
    ui: z.array(uiSchema).max(SANDBOX_CONTRIBUTION_LIMITS.ui),
  })
  .strict()

const permissionMethods = new Set<string>(SANDBOX_PERMISSION_METHODS)

const sandboxToParentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), contributions: contributionsSchema }).strict(),
  z.object({ type: z.literal('invoked'), id: identifierSchema, result: z.unknown() }).strict(),
  z
    .object({
      type: z.literal('permission'),
      id: identifierSchema,
      method: z.string().refine((value) => permissionMethods.has(value), '未知权限方法'),
      args: z.array(z.unknown()).max(10),
    })
    .strict(),
  z
    .object({
      type: z.literal('log'),
      level: z.enum(['info', 'warn', 'error']),
      message: z.string().max(10_000),
      fields: z.unknown().optional(),
    })
    .strict(),
  z.object({ type: z.literal('fatal'), message: z.string().max(10_000) }).strict(),
])

/**
 * 校验子进程发回宿主的所有消息。
 *
 * 插件是可执行第三方代码，不能假设它一定按 SDK 协议发送消息；一条
 * `process.send(null)` 或超大贡献点数组都可能在宿主侧触发未捕获异常。
 * 返回 null 表示消息非法，由宿主按插件崩溃处理。
 */
export function parseSandboxToParent(raw: unknown): SandboxToParent | null {
  const parsed = sandboxToParentSchema.safeParse(raw)
  return parsed.success ? (parsed.data as SandboxToParent) : null
}

const toolResultSchema = z
  .object({
    ok: z.boolean(),
    value: z.unknown().optional(),
    render: z.string().optional(),
    error: z
      .object({
        code: z.string().min(1),
        message: z.string(),
        hint: z.string(),
      })
      .optional(),
    meta: z
      .object({
        truncated: z.boolean().optional(),
        total: z.number().optional(),
        fetchHint: z.string().optional(),
      })
      .optional(),
  })
  .passthrough()

/**
 * 把子进程返回的工具结果归一化为宿主可消费的 `ToolResult`。
 *
 * 返回值非法时不能把任意对象透传给 Agent/UI；统一转成
 * `INK_PLUGIN_CRASHED`，让调用方拿到可处理的错误。
 */
export function normalizeSandboxToolResult(raw: unknown): ToolResult {
  const parsed = toolResultSchema.safeParse(raw)
  if (parsed.success) {
    if (parsed.data.ok === true && !parsed.data.error) return parsed.data as ToolResult
    if (parsed.data.ok === false && parsed.data.error) return parsed.data as ToolResult
  }
  return {
    ok: false,
    error: {
      code: 'INK_PLUGIN_CRASHED',
      message: '插件工具返回了非法结果',
      hint: '检查工具 handler 是否返回 { ok, value/error }',
    },
  }
}

export type SandboxToolDefinition = ToolDefinition
export type SandboxUiContribution = UiContribution
