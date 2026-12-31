import type { LlmSaveRequest, LlmThinkingMode, LlmReasoningEffort } from '@inkcube/contract'

export type DeepseekFamily = 'chat' | 'responses' | 'anthropic'

export interface DeepseekTestConfig {
  family: DeepseekFamily
  stream: boolean
  thinkingMode: LlmThinkingMode
  effort: LlmReasoningEffort
  model: string
  reviewerModel: string
  minScore: number
  autoRevise: boolean
  maxReviseRounds: number
  baseUrl: string
  anthropicBaseUrl: string
}

function familyFromEnv(): DeepseekFamily {
  const value = process.env['DEEPSEEK_TEST_FAMILY']?.trim()
  if (value === 'responses' || value === 'anthropic') return value
  return 'chat'
}

function providerFromEnv(): 'deepseek' | 'opencode' {
  return process.env['DEEPSEEK_TEST_PROVIDER']?.trim() === 'opencode' ? 'opencode' : 'deepseek'
}

/** 与主进程 envApiKey 一致的解析顺序，供真实 Electron opt-in 测试判断是否跳过。 */
export function deepseekTestApiKey(): string | undefined {
  const explicit = process.env['INKCUBE_LLM_API_KEY']?.trim()
  if (explicit) return explicit
  return providerFromEnv() === 'opencode'
    ? process.env['OPENCODE_API_KEY']?.trim() || undefined
    : process.env['DEEPSEEK_API_KEY']?.trim() || undefined
}

function thinkingModeFromEnv(): LlmThinkingMode {
  const value = process.env['DEEPSEEK_TEST_THINKING']?.trim()
  if (value === 'off' || value === 'on' || value === 'adaptive') return value
  return 'auto'
}

export function deepseekTestConfig(): DeepseekTestConfig {
  const family = familyFromEnv()
  const thinkingMode = thinkingModeFromEnv()
  const defaultEffort = thinkingMode === 'off' ? 'none' : 'low'
  return {
    family,
    stream: process.env['DEEPSEEK_TEST_STREAM'] !== '0',
    thinkingMode,
    effort: (process.env['DEEPSEEK_TEST_EFFORT']?.trim() as LlmReasoningEffort) || defaultEffort,
    model: process.env['DEEPSEEK_TEST_MODEL']?.trim() || 'deepseek-flash',
    reviewerModel:
      process.env['DEEPSEEK_TEST_REVIEWER_MODEL']?.trim() ||
      process.env['DEEPSEEK_TEST_MODEL']?.trim() ||
      'deepseek-flash',
    minScore: Number(process.env['DEEPSEEK_TEST_MIN_SCORE'] ?? 90),
    autoRevise: process.env['DEEPSEEK_TEST_AUTO_REVISE'] !== '0',
    maxReviseRounds: Number(process.env['DEEPSEEK_TEST_MAX_REVISE_ROUNDS'] ?? 2),
    baseUrl: process.env['DEEPSEEK_TEST_BASE_URL']?.trim() || 'https://api.deepseek.com',
    anthropicBaseUrl:
      process.env['DEEPSEEK_TEST_ANTHROPIC_BASE_URL']?.trim() ||
      'https://api.deepseek.com/anthropic',
  }
}

export function deepseekSettings(config: DeepseekTestConfig): LlmSaveRequest {
  const thinking = {
    mode: config.thinkingMode,
    effort: config.effort,
    budgetTokens: null,
    display: 'summarized' as const,
  }
  const request = {
    timeoutMs: 900_000,
    catalogTimeoutMs: 30_000,
    maxRetries: 2,
    retryDelayMs: 800,
  }
  const models = { drafter: config.model, reviewer: config.reviewerModel }
  if (providerFromEnv() === 'opencode') {
    const family =
      config.family === 'responses'
        ? 'openai-responses'
        : config.family === 'anthropic'
          ? 'anthropic'
          : 'openai'
    return {
      provider: 'opencode',
      baseUrl: family === 'anthropic' ? config.anthropicBaseUrl : config.baseUrl,
      modelsUrl: '',
      apiVersion: '2026-10-21',
      openaiMode: 'chat',
      opencodeFamily: family,
      models,
      maxTokensField: 'max_tokens',
      stream: config.stream,
      thinking,
      limits: { drafter: null, reviewer: null },
      auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
      headers: {},
      request,
      modelOverrides: [],
    }
  }
  if (config.family === 'anthropic') {
    return {
      provider: 'anthropic',
      baseUrl: config.anthropicBaseUrl,
      modelsUrl: '',
      apiVersion: '2026-10-21',
      openaiMode: 'chat',
      opencodeFamily: 'openai',
      models,
      maxTokensField: 'max_tokens',
      stream: config.stream,
      thinking,
      limits: { drafter: null, reviewer: null },
      auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
      headers: {},
      request,
      modelOverrides: [],
    }
  }
  return {
    provider: 'deepseek',
    baseUrl: config.baseUrl,
    modelsUrl: '',
    apiVersion: '2026-10-21',
    openaiMode: config.family,
    opencodeFamily: 'openai',
    models,
    maxTokensField: 'max_tokens',
    stream: config.stream,
    thinking,
    limits: { drafter: null, reviewer: null },
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    headers: {},
    request,
    modelOverrides: [],
  }
}

export function deepseekScenarioLabel(config: DeepseekTestConfig): string {
  return `${providerFromEnv()}/${config.family}/${config.stream ? 'stream' : 'non-stream'}/${config.thinkingMode}/${config.effort}`
}
