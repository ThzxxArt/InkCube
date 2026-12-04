import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { InkError } from '@inkcube/contract'
import type { LlmProviderId, LlmSettings } from '@inkcube/contract'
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
    models: { drafter: 'deepseek-v4-flash', reviewer: 'deepseek-v4-pro' },
  },
  openai: {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'openai',
    models: { drafter: 'gpt-6.1-sol', reviewer: 'gpt-6.1-sol' },
  },
  anthropic: {
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'anthropic',
    models: { drafter: 'claude-sonnet-5-5', reviewer: 'claude-opus-5-5' },
  },
  opencode: {
    provider: 'opencode',
    baseUrl: 'https://opencode.ai/inference/openai/v1',
    apiVersion: '2026-10-21',
    openaiMode: 'chat',
    opencodeFamily: 'openai',
    models: { drafter: 'kimi-k3', reviewer: 'claude-sonnet-5-5' },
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
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(settings, null, 2), 'utf8')
}

export function openCodeBaseUrl(family: LlmSettings['opencodeFamily']): string {
  return family === 'anthropic'
    ? 'https://opencode.ai/inference/anthropic/v1'
    : 'https://opencode.ai/inference/openai/v1'
}

export function createLlmProvider(settings: LlmSettings, apiKey: string): ProviderTransport {
  switch (settings.provider) {
    case 'deepseek':
      return createDeepSeekProvider({ apiKey, baseUrl: settings.baseUrl })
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
