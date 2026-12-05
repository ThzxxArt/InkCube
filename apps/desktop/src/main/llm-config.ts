import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { InkError } from '@inkcube/contract'
import type {
  LlmProviderId,
  LlmReasoningEffort,
  LlmSettings,
  LlmThinkingMode,
  ModelCapabilitySnapshot,
} from '@inkcube/contract'
import {
  createAnthropicCompatibleProvider,
  createDeepSeekProvider,
  createOpenAICompatibleProvider,
  createOpenCodeProvider,
  type ProviderTransport,
} from '@inkcube/providers'

export const LLM_SECRET_REF = 'keychain://inkcube/llm'

export const LLM_DEFAULTS: Record<LlmProviderId, LlmSettings> = {
  deepseek: {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    modelsUrl: '',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'openai',
    models: { drafter: 'deepseek-flash', reviewer: 'deepseek-v4-pro' },
    maxTokensField: 'auto',
    stream: false,
    thinking: {
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
    },
    limits: {
      drafter: null,
      reviewer: null,
    },
  },
  openai: {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    modelsUrl: '',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'openai',
    models: { drafter: 'gpt-6.1-sol', reviewer: 'gpt-6.1-sol' },
    maxTokensField: 'auto',
    stream: false,
    thinking: {
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
    },
    limits: {
      drafter: null,
      reviewer: null,
    },
  },
  anthropic: {
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    modelsUrl: '',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'anthropic',
    models: { drafter: 'claude-sonnet-5-5', reviewer: 'claude-opus-5-5' },
    maxTokensField: 'auto',
    stream: false,
    thinking: {
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
    },
    limits: {
      drafter: null,
      reviewer: null,
    },
  },
  opencode: {
    provider: 'opencode',
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    modelsUrl: '',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'openai',
    models: { drafter: 'deepseek-v4.1-flash', reviewer: 'mimo-v2.6-pro' },
    maxTokensField: 'auto',
    stream: false,
    thinking: {
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
    },
    limits: {
      drafter: null,
      reviewer: null,
    },
  },
}

export function loadLlmSettings(path: string): LlmSettings {
  if (!existsSync(path)) return { ...LLM_DEFAULTS.deepseek }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<LlmSettings>
    const provider = isProvider(raw.provider) ? raw.provider : 'deepseek'
    const defaults = LLM_DEFAULTS[provider]
    return {
      provider,
      baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : defaults.baseUrl,
      modelsUrl: typeof raw.modelsUrl === 'string' ? raw.modelsUrl.trim() : '',
      apiVersion: typeof raw.apiVersion === 'string' ? raw.apiVersion : defaults.apiVersion,
      openaiMode: raw.openaiMode === 'responses' ? 'responses' : 'chat',
      opencodeFamily:
        raw.opencodeFamily === 'anthropic' || raw.opencodeFamily === 'openai-responses'
          ? raw.opencodeFamily
          : 'openai',
      models: {
        drafter:
          typeof raw.models?.drafter === 'string' && raw.models.drafter.trim()
            ? raw.models.drafter
            : defaults.models.drafter,
        reviewer:
          typeof raw.models?.reviewer === 'string' && raw.models.reviewer.trim()
            ? raw.models.reviewer
            : defaults.models.reviewer,
      },
      maxTokensField:
        raw.maxTokensField === 'max_tokens' || raw.maxTokensField === 'max_completion_tokens'
          ? raw.maxTokensField
          : 'auto',
      stream: raw.stream === true,
      thinking: normalizeThinking(raw.thinking, defaults.thinking),
      limits: normalizeLimits(raw.limits, defaults.limits),
    }
  } catch {
    return { ...LLM_DEFAULTS.deepseek }
  }
}

export function saveLlmSettings(path: string, settings: LlmSettings): void {
  if (!isProvider(settings.provider)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '未知 LLM provider')
  }
  if (!settings.models.drafter.trim() || !settings.models.reviewer.trim()) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', 'drafter/reviewer 模型不能为空')
  }
  if (!settings.thinking || !THINKING_MODES.has(settings.thinking.mode)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '思考模式非法')
  }
  if (settings.modelsUrl?.trim() && !isHttpUrl(settings.modelsUrl.trim())) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '模型目录 URL 必须是 http(s) 地址')
  }
  for (const role of ['drafter', 'reviewer'] as const) {
    const limit = settings.limits?.[role]
    if (!limit) continue
    if (
      !Number.isInteger(limit.context) ||
      !Number.isInteger(limit.maxOutput) ||
      limit.context < 1 ||
      limit.maxOutput < 1 ||
      limit.maxOutput > limit.context
    ) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        `${role} 的上下文/输出上限非法（最大输出必须 ≤ 上下文）`,
      )
    }
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(settings, null, 2), 'utf8')
}

export function openCodeBaseUrl(family: LlmSettings['opencodeFamily']): string {
  return family === 'anthropic'
    ? 'https://opencode.ai/inference/go/anthropic/v1'
    : 'https://opencode.ai/inference/go/openai/v1'
}

export function createLlmProvider(settings: LlmSettings, apiKey: string): ProviderTransport {
  const modelsUrl = settings.modelsUrl?.trim() || undefined
  switch (settings.provider) {
    case 'deepseek':
      return createDeepSeekProvider({
        apiKey,
        baseUrl: settings.baseUrl,
        modelsUrl,
        mode: settings.openaiMode,
      })
    case 'openai':
      return createOpenAICompatibleProvider({
        apiKey,
        baseUrl: settings.baseUrl,
        modelsUrl,
        mode: settings.openaiMode,
        maxTokensField:
          settings.maxTokensField === 'max_tokens' ||
          settings.maxTokensField === 'max_completion_tokens'
            ? settings.maxTokensField
            : undefined,
      })
    case 'anthropic':
      return createAnthropicCompatibleProvider({
        apiKey,
        baseUrl: settings.baseUrl,
        modelsUrl,
        apiVersion: settings.apiVersion,
      })
    case 'opencode':
      return createOpenCodeProvider({
        apiKey,
        baseUrl: settings.baseUrl || openCodeBaseUrl(settings.opencodeFamily),
        modelsUrl,
        family: settings.opencodeFamily,
        apiVersion: settings.apiVersion,
      })
  }
}

function isProvider(value: unknown): value is LlmProviderId {
  return value === 'deepseek' || value === 'openai' || value === 'anthropic' || value === 'opencode'
}

/**
 * 把设置页的上下文/输出覆盖应用到能力快照。
 * null 保持目录值；覆盖只作用于当前执笔/评审模型 ID。
 */
export function applyLlmLimits(
  snapshot: ModelCapabilitySnapshot,
  settings: LlmSettings,
): ModelCapabilitySnapshot {
  const overrides = new Map<string, { context: number; maxOutput: number }>()
  for (const role of ['drafter', 'reviewer'] as const) {
    const limit = settings.limits?.[role]
    if (limit) overrides.set(settings.models[role], limit)
  }
  if (!overrides.size) return snapshot
  return {
    ...snapshot,
    models: snapshot.models.map((model) => {
      const limit = overrides.get(model.id)
      return limit ? { ...model, context: limit.context, maxOutput: limit.maxOutput } : model
    }),
  }
}

const THINKING_MODES = new Set<LlmThinkingMode>(['auto', 'off', 'on', 'adaptive'])
const EFFORTS = new Set<LlmReasoningEffort>([
  'default',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
])

function normalizeLimits(
  raw: Partial<NonNullable<LlmSettings['limits']>> | undefined,
  fallback: LlmSettings['limits'],
): LlmSettings['limits'] {
  if (!raw) return fallback
  return {
    drafter:
      raw.drafter === null ? null : (normalizeLimit(raw.drafter) ?? fallback?.drafter ?? null),
    reviewer:
      raw.reviewer === null ? null : (normalizeLimit(raw.reviewer) ?? fallback?.reviewer ?? null),
  }
}

function normalizeLimit(value: unknown): { context: number; maxOutput: number } | null {
  if (!value || typeof value !== 'object') return null
  const record = value as { context?: unknown; maxOutput?: unknown }
  if (
    typeof record.context !== 'number' ||
    typeof record.maxOutput !== 'number' ||
    !Number.isInteger(record.context) ||
    !Number.isInteger(record.maxOutput) ||
    record.context < 1 ||
    record.maxOutput < 1 ||
    record.maxOutput > record.context
  ) {
    return null
  }
  return { context: record.context, maxOutput: record.maxOutput }
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function normalizeThinking(
  raw: Partial<LlmSettings['thinking']> | undefined,
  fallback: LlmSettings['thinking'],
): LlmSettings['thinking'] {
  return {
    mode: raw?.mode && THINKING_MODES.has(raw.mode) ? raw.mode : fallback.mode,
    effort: raw?.effort && EFFORTS.has(raw.effort) ? raw.effort : fallback.effort,
    budgetTokens:
      typeof raw?.budgetTokens === 'number' &&
      Number.isInteger(raw.budgetTokens) &&
      raw.budgetTokens >= 1024 &&
      raw.budgetTokens <= 1_000_000
        ? raw.budgetTokens
        : null,
    display: raw?.display === 'omitted' ? 'omitted' : 'summarized',
  }
}
