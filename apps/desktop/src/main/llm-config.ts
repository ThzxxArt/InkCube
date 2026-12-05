import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { InkError } from '@inkcube/contract'
import type {
  LlmProviderId,
  LlmReasoningEffort,
  LlmSettings,
  LlmThinkingMode,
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
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'openai',
    models: { drafter: 'deepseek-flash', reviewer: 'deepseek-v4-pro' },
    stream: false,
    thinking: {
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
    },
  },
  openai: {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'openai',
    models: { drafter: 'gpt-6.1-sol', reviewer: 'gpt-6.1-sol' },
    stream: false,
    thinking: {
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
    },
  },
  anthropic: {
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'anthropic',
    models: { drafter: 'claude-sonnet-5-5', reviewer: 'claude-opus-5-5' },
    stream: false,
    thinking: {
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
    },
  },
  opencode: {
    provider: 'opencode',
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'openai',
    models: { drafter: 'deepseek-v4.1-flash', reviewer: 'mimo-v2.6-pro' },
    stream: false,
    thinking: {
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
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
      stream: raw.stream === true,
      thinking: normalizeThinking(raw.thinking, defaults.thinking),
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
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(settings, null, 2), 'utf8')
}

export function openCodeBaseUrl(family: LlmSettings['opencodeFamily']): string {
  return family === 'anthropic'
    ? 'https://opencode.ai/inference/go/anthropic/v1'
    : 'https://opencode.ai/inference/go/openai/v1'
}

export function createLlmProvider(settings: LlmSettings, apiKey: string): ProviderTransport {
  switch (settings.provider) {
    case 'deepseek':
      return createDeepSeekProvider({
        apiKey,
        baseUrl: settings.baseUrl,
        mode: settings.openaiMode,
      })
    case 'openai':
      return createOpenAICompatibleProvider({
        apiKey,
        baseUrl: settings.baseUrl,
        mode: settings.openaiMode,
      })
    case 'anthropic':
      return createAnthropicCompatibleProvider({
        apiKey,
        baseUrl: settings.baseUrl,
        apiVersion: settings.apiVersion,
      })
    case 'opencode':
      return createOpenCodeProvider({
        apiKey,
        baseUrl: settings.baseUrl || openCodeBaseUrl(settings.opencodeFamily),
        family: settings.opencodeFamily,
        apiVersion: settings.apiVersion,
      })
  }
}

function isProvider(value: unknown): value is LlmProviderId {
  return value === 'deepseek' || value === 'openai' || value === 'anthropic' || value === 'opencode'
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
