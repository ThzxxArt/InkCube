import type {
  AgentDefinitionLike,
  GateDefinitionLike,
  StageDefinitionLike,
  ToolDefinition,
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

export type SandboxPermissionMethod = 'readFile' | 'writeFile' | 'fetchText' | 'getSecret'

export type SandboxToChild =
  | {
      type: 'init'
      manifest: PluginManifest
      entryPath: string
      config: unknown
      projectRoot: string
      scopes: string[]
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

export type SandboxToolDefinition = ToolDefinition
export type SandboxUiContribution = UiContribution
