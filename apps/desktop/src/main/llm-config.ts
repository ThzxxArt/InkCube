import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import {
  DEFAULT_LLM_CATALOG_TIMEOUT_MS,
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_REQUEST_TIMEOUT_MS,
  DEFAULT_LLM_RETRY_DELAY_MS,
  InkError,
} from '@inkcube/contract'
import type {
  LlmAuthSettings,
  LlmModelOverride,
  LlmProviderId,
  LlmReasoningEffort,
  LlmRequestPolicy,
  LlmSettings,
  LlmThinkingMode,
  ModelCapabilitySnapshot,
} from '@inkcube/contract'
import {
  createAnthropicCompatibleProvider,
  createDeepSeekProvider,
  createOpenAICompatibleProvider,
  createOpenCodeProvider,
  type ProviderAuthOptions,
  type ProviderRequestPolicy,
  type ProviderTransport,
} from '@inkcube/providers'

export const LLM_SECRET_REF = 'keychain://inkcube/llm'

const DEFAULT_REQUEST_POLICY: LlmRequestPolicy = {
  // max effort 的长推理可能超过 20 分钟；响应头超时必须覆盖完整推理窗口。
  // 用户仍可随时取消，这里只防止把仍在工作的请求误判为挂死。
  timeoutMs: DEFAULT_LLM_REQUEST_TIMEOUT_MS,
  catalogTimeoutMs: DEFAULT_LLM_CATALOG_TIMEOUT_MS,
  maxRetries: DEFAULT_LLM_MAX_RETRIES,
  retryDelayMs: DEFAULT_LLM_RETRY_DELAY_MS,
}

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
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    headers: {},
    request: { ...DEFAULT_REQUEST_POLICY },
    modelOverrides: [],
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
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    headers: {},
    request: { ...DEFAULT_REQUEST_POLICY },
    modelOverrides: [],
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
    auth: { scheme: 'x-api-key', header: 'x-api-key', prefix: '' },
    headers: {},
    request: { ...DEFAULT_REQUEST_POLICY },
    modelOverrides: [],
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
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    headers: {},
    request: { ...DEFAULT_REQUEST_POLICY },
    modelOverrides: [],
  },
}

function cloneDefaults(provider: LlmProviderId): LlmSettings {
  const defaults = LLM_DEFAULTS[provider]
  return {
    ...defaults,
    models: { ...defaults.models },
    thinking: { ...defaults.thinking },
    limits: {
      drafter: defaults.limits?.drafter ? { ...defaults.limits.drafter } : null,
      reviewer: defaults.limits?.reviewer ? { ...defaults.limits.reviewer } : null,
    },
    auth: defaults.auth ? { ...defaults.auth } : undefined,
    headers: { ...(defaults.headers ?? {}) },
    request: { ...(defaults.request ?? DEFAULT_REQUEST_POLICY) },
    modelOverrides: [],
  }
}

function readLlmSettingsFile(path: string): LlmSettings | null {
  if (!existsSync(path)) return null
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<LlmSettings>
    const provider = isProvider(raw.provider) ? raw.provider : 'deepseek'
    const defaults = cloneDefaults(provider)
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
      auth: normalizeAuth(raw.auth, provider, defaults.auth),
      headers: normalizeHeaders(raw.headers),
      request: normalizeRequestPolicy(raw.request, defaults.request),
      modelOverrides: normalizeModelOverrides(raw.modelOverrides, false),
    }
  } catch {
    return null
  }
}

export function loadLlmSettings(path: string): LlmSettings {
  // 与 app settings 一致：主文件损坏时回退上一次成功写入的 .bak，
  // 不再静默切回 DeepSeek 默认配置。
  return (
    readLlmSettingsFile(path) ?? readLlmSettingsFile(`${path}.bak`) ?? cloneDefaults('deepseek')
  )
}

/** 原子写 JSON，并在覆盖前保留可解析的 `.bak`。 */
export function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 })
  try {
    try {
      if (existsSync(path)) {
        JSON.parse(readFileSync(path, 'utf8'))
        copyFileSync(path, `${path}.bak`)
      }
    } catch {
      // 旧文件已损坏时保留上一份健康备份。
    }
    try {
      renameSync(temporary, path)
    } catch {
      copyFileSync(temporary, path)
      rmSync(temporary, { force: true })
    }
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

export function validateLlmSettings(settings: LlmSettings): LlmSettings {
  if (!isProvider(settings.provider)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '未知 LLM provider')
  }
  if (!settings.models.drafter.trim() || !settings.models.reviewer.trim()) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', 'drafter/reviewer 模型不能为空')
  }
  if (!settings.thinking || !THINKING_MODES.has(settings.thinking.mode)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '思考模式非法')
  }
  if (!isHttpUrl(settings.baseUrl.trim())) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', 'Base URL 必须是 http(s) 地址')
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
  return {
    ...settings,
    baseUrl: settings.baseUrl.trim(),
    modelsUrl: settings.modelsUrl?.trim() ?? '',
    apiVersion: settings.apiVersion.trim() || '2026-10-21',
    auth: validateAuth(settings.auth, settings.provider),
    headers: validateHeaders(settings.headers),
    request: validateRequestPolicy(settings.request),
    modelOverrides: validateModelOverrides(settings.modelOverrides),
  }
}

export function saveLlmSettings(path: string, settings: LlmSettings): void {
  writeJsonAtomic(path, validateLlmSettings(settings))
}

export function openCodeBaseUrlForFamily(family: LlmSettings['opencodeFamily'], go = true): string {
  const scope = go ? 'go/' : ''
  return family === 'anthropic'
    ? `https://opencode.ai/inference/${scope}anthropic/v1`
    : `https://opencode.ai/inference/${scope}openai/v1`
}

export function openCodeBaseUrl(family: LlmSettings['opencodeFamily']): string {
  return openCodeBaseUrlForFamily(family, true)
}

export function providerAuth(settings: LlmSettings): ProviderAuthOptions | undefined {
  const auth = settings.auth
  if (!auth || auth.scheme === 'none') return auth ? { scheme: 'none' } : undefined
  const header = auth.header?.trim()
  if (auth.scheme === 'bearer') {
    return { scheme: 'bearer', header: header || 'authorization', prefix: auth.prefix ?? 'Bearer ' }
  }
  if (auth.scheme === 'x-api-key') {
    return { scheme: 'api-key', header: header || 'x-api-key', prefix: auth.prefix ?? '' }
  }
  if (auth.scheme === 'custom') {
    return { scheme: 'api-key', header: header || 'authorization', prefix: auth.prefix ?? '' }
  }
  return {
    scheme: 'api-key',
    header: header || (settings.provider === 'anthropic' ? 'x-api-key' : 'api-key'),
    prefix: auth.prefix ?? '',
  }
}

/**
 * 已存密钥只能复用于同一 provider + 端点 + 模型目录 + 认证方式。
 * 否则设置页的“测试连接/探测”会变成把钥匙串里的 Key 发往任意 baseUrl 的通道。
 */
export function llmCredentialIdentity(settings: LlmSettings): string {
  return JSON.stringify({
    provider: settings.provider,
    baseUrl: settings.baseUrl,
    modelsUrl: settings.modelsUrl?.trim() ?? '',
    auth: providerAuth(settings) ?? null,
    opencodeFamily: settings.opencodeFamily,
  })
}

/**
 * 环境变量密钥只在明确匹配 provider 时使用：
 * `DEEPSEEK_API_KEY` 不得在 OpenAI/Anthropic/OpenCode provider 下被复用；
 * `OPENCODE_API_KEY` 同理只对 OpenCode provider 生效；
 * `INKCUBE_LLM_API_KEY` 是用户显式选择的通用覆盖。
 */
export function envApiKey(
  provider: LlmProviderId,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const explicit = env['INKCUBE_LLM_API_KEY']?.trim()
  if (explicit) return explicit
  if (provider === 'deepseek') return env['DEEPSEEK_API_KEY']?.trim() || undefined
  if (provider === 'opencode') return env['OPENCODE_API_KEY']?.trim() || undefined
  return undefined
}

export function resolveLlmCredentialValue(
  settings: LlmSettings,
  explicit: string | undefined,
  savedSettings: LlmSettings,
  storedKey: string | undefined,
): string {
  const value = explicit?.trim()
  if (value) return value
  if ((settings.auth?.scheme ?? defaultAuthScheme(settings.provider)) === 'none') return ''
  if (llmCredentialIdentity(settings) !== llmCredentialIdentity(savedSettings)) {
    throw new InkError('INK_LLM_AUTH_FAILED', '模型端点或认证方式已变更，请重新输入 API Key')
  }
  if (storedKey?.trim()) return storedKey.trim()
  throw new InkError('INK_LLM_AUTH_FAILED', '未配置模型 API Key')
}

export function providerRequestPolicy(settings: LlmSettings): ProviderRequestPolicy {
  const request = settings.request ?? DEFAULT_REQUEST_POLICY
  return {
    timeoutMs: request.timeoutMs,
    catalogTimeoutMs: request.catalogTimeoutMs,
    maxRetries: request.maxRetries,
    retryDelayMs: request.retryDelayMs,
  }
}

export function llmConfigured(settings: LlmSettings, apiKey: string | undefined): boolean {
  const scheme = settings.auth?.scheme ?? defaultAuthScheme(settings.provider)
  return scheme === 'none' || Boolean(apiKey?.trim())
}

export function createLlmProvider(settings: LlmSettings, apiKey: string): ProviderTransport {
  const modelsUrl = settings.modelsUrl?.trim() || undefined
  const common = {
    apiKey,
    modelsUrl,
    headers: settings.headers,
    auth: providerAuth(settings),
    requestPolicy: providerRequestPolicy(settings),
  }
  switch (settings.provider) {
    case 'deepseek':
      return createDeepSeekProvider({
        ...common,
        baseUrl: settings.baseUrl,
        mode: settings.openaiMode,
      })
    case 'openai':
      return createOpenAICompatibleProvider({
        ...common,
        baseUrl: settings.baseUrl,
        mode: settings.openaiMode,
        maxTokensField:
          settings.maxTokensField === 'max_tokens' ||
          settings.maxTokensField === 'max_completion_tokens'
            ? settings.maxTokensField
            : undefined,
      })
    case 'anthropic':
      return createAnthropicCompatibleProvider({
        ...common,
        baseUrl: settings.baseUrl,
        apiVersion: settings.apiVersion,
      })
    case 'opencode':
      return createOpenCodeProvider({
        ...common,
        baseUrl: settings.baseUrl || openCodeBaseUrl(settings.opencodeFamily),
        family: settings.opencodeFamily,
        apiVersion: settings.apiVersion,
        maxTokensField:
          settings.maxTokensField === 'max_tokens' ||
          settings.maxTokensField === 'max_completion_tokens'
            ? settings.maxTokensField
            : undefined,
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

const AUTH_SCHEMES = new Set<LlmAuthSettings['scheme']>([
  'bearer',
  'api-key',
  'x-api-key',
  'none',
  'custom',
])
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u
const BLOCKED_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'upgrade',
  'cookie',
  'set-cookie',
  'content-type',
  'anthropic-version',
  '__proto__',
  'prototype',
  'constructor',
])
const UNSAFE_AUTH_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'upgrade',
  'cookie',
  'set-cookie',
  'content-type',
  'anthropic-version',
  '__proto__',
  'prototype',
  'constructor',
])

function defaultAuthScheme(provider: LlmProviderId): LlmAuthSettings['scheme'] {
  return provider === 'anthropic' ? 'x-api-key' : 'bearer'
}

function defaultAuthHeader(provider: LlmProviderId, scheme: LlmAuthSettings['scheme']): string {
  if (scheme === 'none') return ''
  if (scheme === 'bearer') return 'authorization'
  if (scheme === 'x-api-key') return 'x-api-key'
  if (scheme === 'api-key') return provider === 'anthropic' ? 'x-api-key' : 'api-key'
  return 'authorization'
}

function defaultAuthPrefix(scheme: LlmAuthSettings['scheme']): string {
  return scheme === 'bearer' ? 'Bearer ' : ''
}

function normalizeAuth(
  raw: Partial<LlmAuthSettings> | undefined,
  provider: LlmProviderId,
  fallback?: LlmAuthSettings,
): LlmAuthSettings {
  const scheme =
    raw?.scheme && AUTH_SCHEMES.has(raw.scheme)
      ? raw.scheme
      : (fallback?.scheme ?? defaultAuthScheme(provider))
  const header =
    typeof raw?.header === 'string' && raw.header.trim()
      ? raw.header.trim()
      : (fallback?.header ?? defaultAuthHeader(provider, scheme))
  const prefix =
    typeof raw?.prefix === 'string' ? raw.prefix : (fallback?.prefix ?? defaultAuthPrefix(scheme))
  return scheme === 'none' ? { scheme, header: '', prefix: '' } : { scheme, header, prefix }
}

function validateAuth(raw: LlmAuthSettings | undefined, provider: LlmProviderId): LlmAuthSettings {
  const auth = normalizeAuth(raw, provider)
  if (auth.scheme === 'none') return { scheme: 'none', header: '', prefix: '' }
  const header = auth.header?.trim() || defaultAuthHeader(provider, auth.scheme)
  if (!HEADER_NAME.test(header) || UNSAFE_AUTH_HEADERS.has(header.toLowerCase())) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', `认证头非法：${header}`)
  }
  const prefix = auth.prefix ?? ''
  if (prefix.length > 200 || /[\r\n]/u.test(prefix)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '认证前缀不能包含换行或超过 200 字符')
  }
  return { scheme: auth.scheme, header, prefix }
}

function normalizeHeaders(raw: LlmSettings['headers']): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(raw)) {
    const key = name.trim()
    if (
      !HEADER_NAME.test(key) ||
      BLOCKED_HEADERS.has(key.toLowerCase()) ||
      typeof value !== 'string' ||
      value.length > 4096 ||
      /[\r\n]/u.test(value)
    ) {
      continue
    }
    headers[key] = value
  }
  return headers
}

function validateHeaders(raw: LlmSettings['headers']): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const entries = Object.entries(raw)
  if (entries.length > 50) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '自定义请求头最多 50 个')
  }
  const headers: Record<string, string> = {}
  for (const [name, value] of entries) {
    const key = name.trim()
    if (!HEADER_NAME.test(key)) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', `请求头名称非法：${name}`)
    }
    if (BLOCKED_HEADERS.has(key.toLowerCase())) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        `请求头 ${key} 由认证/传输层管理，请在认证设置中配置`,
      )
    }
    if (typeof value !== 'string' || value.length > 4096 || /[\r\n]/u.test(value)) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', `请求头 ${key} 的值非法`)
    }
    headers[key] = value
  }
  return headers
}

function normalizeRequestPolicy(
  raw: Partial<LlmRequestPolicy> | undefined,
  fallback: LlmRequestPolicy = DEFAULT_REQUEST_POLICY,
): LlmRequestPolicy {
  return {
    timeoutMs: inRange(raw?.timeoutMs, 5_000, 3_600_000) ? raw.timeoutMs : fallback.timeoutMs,
    catalogTimeoutMs: inRange(raw?.catalogTimeoutMs, 1_000, 120_000)
      ? raw.catalogTimeoutMs
      : fallback.catalogTimeoutMs,
    maxRetries: inRange(raw?.maxRetries, 0, 5) ? raw.maxRetries : fallback.maxRetries,
    retryDelayMs: inRange(raw?.retryDelayMs, 100, 10_000)
      ? raw.retryDelayMs
      : fallback.retryDelayMs,
  }
}

function validateRequestPolicy(raw: LlmRequestPolicy | undefined): LlmRequestPolicy {
  const value = normalizeRequestPolicy(raw)
  if (!raw) return value
  if (!inRange(raw.timeoutMs, 5_000, 3_600_000)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '请求超时必须在 5–3600 秒之间')
  }
  if (!inRange(raw.catalogTimeoutMs, 1_000, 120_000)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '模型目录超时必须在 1–120 秒之间')
  }
  if (!inRange(raw.maxRetries, 0, 5)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '重试次数必须在 0–5 之间')
  }
  if (!inRange(raw.retryDelayMs, 100, 10_000)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '重试退避必须在 100–10000 毫秒之间')
  }
  return value
}

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function normalizeModelOverrides(
  raw: LlmModelOverride[] | undefined,
  strict: boolean,
): LlmModelOverride[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    if (!strict) return []
    throw new InkError('INK_PROJECT_INVALID_FIELD', '模型覆盖必须是数组')
  }
  if (strict) return validateModelOverrides(raw)
  const overrides: LlmModelOverride[] = []
  for (const item of raw) {
    try {
      overrides.push(...validateModelOverrides([item]))
    } catch {
      // 旧配置里损坏的覆盖项直接忽略，不拖垮整个设置页。
    }
  }
  return overrides
}

function validateModelOverrides(raw: LlmModelOverride[] | undefined): LlmModelOverride[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '模型覆盖必须是数组')
  }
  if (raw.length > 200) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '模型覆盖最多 200 条')
  }
  const seen = new Set<string>()
  return raw.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '模型覆盖项非法')
    }
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    if (!id || id.length > 200) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '模型覆盖 id 不能为空')
    }
    if (seen.has(id)) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', `模型覆盖重复：${id}`)
    }
    seen.add(id)
    const context = optionalInt(item.context, 1, 10_000_000, `${id} 的 context`)
    const maxOutput = optionalInt(item.maxOutput, 1, 10_000_000, `${id} 的 maxOutput`)
    if (context !== undefined && maxOutput !== undefined && maxOutput > context) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', `${id} 的最大输出必须 ≤ 上下文`)
    }
    const efforts =
      item.reasoningEfforts === undefined
        ? undefined
        : Array.isArray(item.reasoningEfforts)
          ? [...new Set(item.reasoningEfforts)].filter((effort): effort is LlmReasoningEffort =>
              EFFORTS.has(effort),
            )
          : (() => {
              throw new InkError('INK_PROJECT_INVALID_FIELD', `${id} 的 reasoningEfforts 非法`)
            })()
    if (item.supportsThinking === false && efforts && efforts.length > 0) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', `${id} 不支持思考时不能声明推理强度`)
    }
    const price =
      item.price === undefined
        ? undefined
        : {
            inputPerMTok: finitePrice(item.price?.inputPerMTok, `${id} 的输入价格`),
            outputPerMTok: finitePrice(item.price?.outputPerMTok, `${id} 的输出价格`),
            cacheHitPerMTok: finitePrice(item.price?.cacheHitPerMTok, `${id} 的缓存价格`),
          }
    return {
      id,
      ...(context !== undefined ? { context } : {}),
      ...(maxOutput !== undefined ? { maxOutput } : {}),
      ...(typeof item.supportsTools === 'boolean' ? { supportsTools: item.supportsTools } : {}),
      ...(typeof item.supportsJson === 'boolean' ? { supportsJson: item.supportsJson } : {}),
      ...(typeof item.supportsThinking === 'boolean'
        ? { supportsThinking: item.supportsThinking }
        : {}),
      ...(efforts !== undefined ? { reasoningEfforts: efforts } : {}),
      ...(price ? { price } : {}),
    }
  })
}

function optionalInt(value: unknown, min: number, max: number, label: string): number | undefined {
  if (value === undefined) return undefined
  if (!inRange(value, min, max)) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', `${label} 必须在 ${min}–${max} 之间`)
  }
  return value
}

function finitePrice(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1_000_000) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', `${label} 非法`)
  }
  return Math.round(value * 10_000) / 10_000
}

/** 模型覆盖优先于实时目录与本地模型表；未收录的模型会补充为用户自定义模型。 */
export function applyModelOverrides(
  snapshot: ModelCapabilitySnapshot,
  overrides: LlmModelOverride[] | undefined,
): ModelCapabilitySnapshot {
  if (!overrides?.length) return snapshot
  const byId = new Map(overrides.map((item) => [item.id, item]))
  const seen = new Set<string>()
  const models = snapshot.models.map((model) => {
    const override = byId.get(model.id)
    if (!override) return model
    seen.add(model.id)
    return mergeModelOverride(model, override)
  })
  for (const override of overrides) {
    if (seen.has(override.id)) continue
    models.push(newModelFromOverride(override))
  }
  return { ...snapshot, models, available: models.map((model) => model.id) }
}

function mergeModelOverride(
  base: ModelCapabilitySnapshot['models'][number],
  override: LlmModelOverride,
): ModelCapabilitySnapshot['models'][number] {
  const context = override.context ?? base.context
  const maxOutput = Math.min(override.maxOutput ?? base.maxOutput, context)
  const supportsThinking =
    override.supportsThinking ?? (override.reasoningEfforts ? true : base.supportsThinking)
  return {
    ...base,
    context,
    maxOutput,
    supportsTools: override.supportsTools ?? base.supportsTools,
    supportsJson: override.supportsJson ?? base.supportsJson,
    supportsThinking,
    ...(override.reasoningEfforts !== undefined
      ? { reasoningEfforts: supportsThinking ? override.reasoningEfforts : [] }
      : supportsThinking === false
        ? { reasoningEfforts: [] }
        : {}),
    price: override.price ?? base.price,
  }
}

function newModelFromOverride(
  override: LlmModelOverride,
): ModelCapabilitySnapshot['models'][number] {
  const context = override.context ?? 1_000_000
  const supportsThinking = override.supportsThinking ?? Boolean(override.reasoningEfforts?.length)
  // 未显式给 maxOutput 时按“半个上下文 / 最多 384k”兜底，避免自定义模型又被 8k 卡死。
  const defaultMaxOutput = Math.min(384_000, Math.floor(context / 2))
  return {
    id: override.id,
    context,
    maxOutput: Math.min(override.maxOutput ?? defaultMaxOutput, context),
    supportsTools: override.supportsTools ?? false,
    supportsJson: override.supportsJson ?? false,
    supportsThinking,
    ...(override.reasoningEfforts !== undefined
      ? { reasoningEfforts: supportsThinking ? override.reasoningEfforts : [] }
      : {}),
    price: override.price ?? { inputPerMTok: 2, outputPerMTok: 8, cacheHitPerMTok: 0.04 },
  }
}
