<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  NAutoComplete,
  NButton,
  NInput,
  NInputNumber,
  NModal,
  NSelect,
  NSwitch,
  NTabPane,
  NTabs,
  NTag,
  useMessage,
} from 'naive-ui'
import {
  DEFAULT_LLM_CATALOG_TIMEOUT_MS,
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_REQUEST_TIMEOUT_MS,
  DEFAULT_LLM_RETRY_DELAY_MS,
} from '@inkcube/contract'
import type {
  LlmAuthScheme,
  LlmModelOverride,
  LlmProviderId,
  LlmReasoningEffort,
  LlmSettings,
  LlmStatus,
  LlmTestResult,
  ModelCapability,
  ModelCapabilitySnapshot,
  OpenCodeFamily,
} from '@inkcube/contract'
import { formatLocalDateTime } from '@/utils/time-format'

const message = useMessage()
const emit = defineEmits<{
  summary: [{ provider: LlmProviderId; drafter: string }]
}>()

const activeTab = ref<'connection' | 'roles' | 'request' | 'catalog'>('connection')
const loaded = ref(false)
const saving = ref(false)
const testing = ref(false)
const probing = ref(false)
const apiKey = ref('')
const keyConfigured = ref(false)
const keyTail = ref<string | null>(null)
const llmTestResult = ref<LlmTestResult | null>(null)
const capabilities = ref<ModelCapabilitySnapshot | null>(null)

const provider = ref<LlmProviderId>('deepseek')
const baseUrl = ref('https://api.deepseek.com')
const modelsUrl = ref('')
const apiVersion = ref('2026-10-21')
const openaiMode = ref<'chat' | 'responses'>('chat')
const opencodeFamily = ref<OpenCodeFamily>('openai')
const drafter = ref('deepseek-flash')
const reviewer = ref('deepseek-v4-pro')
const maxTokensField = ref<'auto' | 'max_tokens' | 'max_completion_tokens'>('auto')
const customDrafterLimit = ref(false)
const customReviewerLimit = ref(false)
const limits = ref({
  drafter: { context: 1_048_576, maxOutput: 393_216 },
  reviewer: { context: 1_048_576, maxOutput: 393_216 },
})
const stream = ref(false)
const thinkingMode = ref<'auto' | 'off' | 'on' | 'adaptive'>('auto')
const reasoningEffort = ref<LlmReasoningEffort>('default')
const thinkingBudget = ref<number | null>(null)
const thinkingDisplay = ref<'summarized' | 'omitted'>('summarized')

const authScheme = ref<LlmAuthScheme>('bearer')
const authHeader = ref('authorization')
const authPrefix = ref('Bearer ')
const headersText = ref('')
const timeoutSec = ref(Math.round(DEFAULT_LLM_REQUEST_TIMEOUT_MS / 1000))
const catalogTimeoutSec = ref(Math.round(DEFAULT_LLM_CATALOG_TIMEOUT_MS / 1000))
const maxRetries = ref(DEFAULT_LLM_MAX_RETRIES)
const retryDelayMs = ref(DEFAULT_LLM_RETRY_DELAY_MS)
const modelOverrides = ref<LlmModelOverride[]>([])

const modelSearch = ref('')
const modelFilter = ref<'all' | 'selected' | 'thinking' | 'tools'>('all')

const overrideModal = ref(false)
const overrideEditingId = ref<string | null>(null)
const overrideForm = ref({
  id: '',
  context: 1_000_000,
  maxOutput: 384_000,
  supportsTools: true,
  supportsJson: true,
  supportsThinking: true,
  efforts: '',
  inputPrice: 2,
  outputPrice: 8,
  cacheHitPrice: 0.04,
})

const providerOptions: Array<{ label: string; value: LlmProviderId }> = [
  { label: 'DeepSeek', value: 'deepseek' },
  { label: 'OpenAI 兼容（Chat / Responses）', value: 'openai' },
  { label: 'Anthropic 兼容（Messages）', value: 'anthropic' },
  { label: 'OpenCode Inference', value: 'opencode' },
]
const openaiModeOptions = [
  { label: 'Chat Completions', value: 'chat' },
  { label: 'Responses', value: 'responses' },
]
const opencodeFamilyOptions = [
  { label: 'OpenAI Chat', value: 'openai' },
  { label: 'OpenAI Responses', value: 'openai-responses' },
  { label: 'Anthropic Messages', value: 'anthropic' },
]
const maxTokensFieldOptions = [
  { label: '自动（按接口族默认）', value: 'auto' },
  { label: 'max_tokens', value: 'max_tokens' },
  { label: 'max_completion_tokens', value: 'max_completion_tokens' },
]
const thinkingModeOptions = [
  { label: '自动（不传，使用提供商默认）', value: 'auto' },
  { label: '关闭思考', value: 'off' },
  { label: '开启思考', value: 'on' },
  { label: '自适应思考', value: 'adaptive' },
]
const reasoningEffortOptions: Array<{ label: string; value: LlmReasoningEffort }> = [
  { label: '默认（不传）', value: 'default' },
  { label: 'none', value: 'none' },
  { label: 'minimal', value: 'minimal' },
  { label: 'low', value: 'low' },
  { label: 'medium', value: 'medium' },
  { label: 'high', value: 'high' },
  { label: 'xhigh', value: 'xhigh' },
  { label: 'max', value: 'max' },
]
const thinkingDisplayOptions = [
  { label: '摘要（summarized）', value: 'summarized' },
  { label: '省略（omitted）', value: 'omitted' },
]
const authSchemeOptions: Array<{ label: string; value: LlmAuthScheme }> = [
  { label: 'Bearer（Authorization）', value: 'bearer' },
  { label: 'API Key 头（api-key）', value: 'api-key' },
  { label: 'Anthropic x-api-key', value: 'x-api-key' },
  { label: '无认证（本地 / 内网）', value: 'none' },
  { label: '自定义认证头', value: 'custom' },
]
const filterOptions = [
  { label: '全部模型', value: 'all' },
  { label: '当前执笔/评审', value: 'selected' },
  { label: '支持思考', value: 'thinking' },
  { label: '支持工具', value: 'tools' },
]

interface ProviderDefault {
  baseUrl: string
  models: { drafter: string; reviewer: string }
  opencodeFamily: OpenCodeFamily
  auth: { scheme: LlmAuthScheme; header: string; prefix: string }
  limits: {
    drafter: { context: number; maxOutput: number }
    reviewer: { context: number; maxOutput: number }
  }
}

const providerDefaults: Record<LlmProviderId, ProviderDefault> = {
  deepseek: {
    baseUrl: 'https://api.deepseek.com',
    models: { drafter: 'deepseek-flash', reviewer: 'deepseek-v4-pro' },
    opencodeFamily: 'openai',
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    limits: {
      drafter: { context: 1_048_576, maxOutput: 393_216 },
      reviewer: { context: 1_048_576, maxOutput: 393_216 },
    },
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    models: { drafter: 'gpt-6.1-sol', reviewer: 'gpt-6.1-sol' },
    opencodeFamily: 'openai',
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    limits: {
      drafter: { context: 1_000_000, maxOutput: 128_000 },
      reviewer: { context: 1_000_000, maxOutput: 128_000 },
    },
  },
  anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    models: { drafter: 'claude-sonnet-5-5', reviewer: 'claude-opus-5-5' },
    opencodeFamily: 'anthropic',
    auth: { scheme: 'x-api-key', header: 'x-api-key', prefix: '' },
    limits: {
      drafter: { context: 1_000_000, maxOutput: 128_000 },
      reviewer: { context: 1_000_000, maxOutput: 128_000 },
    },
  },
  opencode: {
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    models: { drafter: 'deepseek-v4.1-flash', reviewer: 'mimo-v2.6-pro' },
    opencodeFamily: 'openai',
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    limits: {
      drafter: { context: 1_000_000, maxOutput: 128_000 },
      reviewer: { context: 1_000_000, maxOutput: 128_000 },
    },
  },
}

interface Preset {
  id: string
  label: string
  description: string
  provider: LlmProviderId
  baseUrl: string
  opencodeFamily?: OpenCodeFamily
  openaiMode?: 'chat' | 'responses'
  auth: { scheme: LlmAuthScheme; header: string; prefix: string }
  models?: { drafter: string; reviewer: string }
  maxTokensField?: 'auto' | 'max_tokens' | 'max_completion_tokens'
}

const presets: Preset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek 官方',
    description: '1M 上下文 · 官方人民币价 · Chat/Responses/Anthropic',
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    models: { drafter: 'deepseek-flash', reviewer: 'deepseek-v4-pro' },
    maxTokensField: 'auto',
  },
  {
    id: 'openai',
    label: 'OpenAI 官方',
    description: 'Chat Completions / Responses 双协议',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    models: { drafter: 'gpt-6.1-sol', reviewer: 'gpt-6.1-sol' },
    maxTokensField: 'auto',
  },
  {
    id: 'anthropic',
    label: 'Anthropic 官方',
    description: 'Messages API · thinking + effort',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    opencodeFamily: 'anthropic',
    auth: { scheme: 'x-api-key', header: 'x-api-key', prefix: '' },
    models: { drafter: 'claude-sonnet-5-5', reviewer: 'claude-opus-5-5' },
    maxTokensField: 'auto',
  },
  {
    id: 'opencode',
    label: 'OpenCode Go',
    description: 'OpenAI / Responses / Anthropic 三接口族',
    provider: 'opencode',
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    opencodeFamily: 'openai',
    auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
    models: { drafter: 'deepseek-v4.1-flash', reviewer: 'mimo-v2.6-pro' },
    maxTokensField: 'max_tokens',
  },
  {
    id: 'local',
    label: '本地 / 自建',
    description: 'Ollama、LM Studio、vLLM 等 OpenAI 兼容端点',
    provider: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    auth: { scheme: 'none', header: '', prefix: '' },
    models: { drafter: 'llama3.1', reviewer: 'llama3.1' },
    maxTokensField: 'max_tokens',
  },
]

const modelOptions = computed(() => {
  const ids = new Set<string>()
  for (const model of capabilities.value?.models ?? []) ids.add(model.id)
  for (const override of modelOverrides.value) ids.add(override.id)
  ids.add(drafter.value)
  ids.add(reviewer.value)
  return [...ids].filter(Boolean).map((id) => ({ label: id, value: id }))
})

const availableEfforts = computed<string[] | null>(() => {
  const snapshot = capabilities.value
  if (!snapshot) return null
  const selected = [drafter.value, reviewer.value]
    .map((id) => snapshot.models.find((model) => model.id === id))
    .filter((model): model is NonNullable<typeof model> => model !== undefined)
  if (!selected.length) return null
  const efforts = new Set<string>(['none'])
  for (const model of selected) {
    if (!model.supportsThinking) continue
    if (model.reasoningEfforts === undefined) return null
    for (const effort of model.reasoningEfforts) efforts.add(effort)
  }
  return [...efforts]
})

const effortOptions = computed(() =>
  reasoningEffortOptions.filter(
    (option) =>
      option.value === 'default' ||
      availableEfforts.value === null ||
      availableEfforts.value.includes(option.value),
  ),
)

const capabilityHint = computed(() => {
  const snapshot = capabilities.value
  if (!snapshot) return ''
  const describe = (id: string): string => {
    const model = snapshot.models.find((item) => item.id === id)
    if (!model) return `${id}：能力未知`
    if (!model.supportsThinking) return `${id}：不支持思考`
    if (model.reasoningEfforts === undefined) return `${id}：强度未知`
    if (!model.reasoningEfforts.length) return `${id}：仅开/关`
    return `${id}：${model.reasoningEfforts.join(' / ')}`
  }
  return `${describe(drafter.value)}；${describe(reviewer.value)}`
})

const selectedModelIds = computed(() => new Set([drafter.value, reviewer.value]))

const effectiveModels = computed<ModelCapability[]>(() => {
  const overrides = new Map(modelOverrides.value.map((item) => [item.id, item]))
  const seen = new Set<string>()
  const models = (capabilities.value?.models ?? []).map((model) => {
    seen.add(model.id)
    const override = overrides.get(model.id)
    if (!override) return model
    const context = override.context ?? model.context
    const supportsThinking =
      override.supportsThinking ?? (override.reasoningEfforts ? true : model.supportsThinking)
    return {
      ...model,
      context,
      maxOutput: Math.min(override.maxOutput ?? model.maxOutput, context),
      supportsTools: override.supportsTools ?? model.supportsTools,
      supportsJson: override.supportsJson ?? model.supportsJson,
      supportsThinking,
      ...(override.reasoningEfforts !== undefined
        ? { reasoningEfforts: supportsThinking ? override.reasoningEfforts : [] }
        : supportsThinking === false
          ? { reasoningEfforts: [] }
          : {}),
      price: override.price ?? model.price,
    }
  })
  for (const override of modelOverrides.value) {
    if (seen.has(override.id)) continue
    const context = override.context ?? 1_000_000
    const supportsThinking = override.supportsThinking ?? Boolean(override.reasoningEfforts?.length)
    models.push({
      id: override.id,
      context,
      maxOutput: Math.min(
        override.maxOutput ?? Math.min(384_000, Math.floor(context / 2)),
        context,
      ),
      supportsTools: override.supportsTools ?? false,
      supportsJson: override.supportsJson ?? false,
      supportsThinking,
      ...(override.reasoningEfforts !== undefined
        ? { reasoningEfforts: supportsThinking ? override.reasoningEfforts : [] }
        : {}),
      price: override.price ?? { inputPerMTok: 2, outputPerMTok: 8, cacheHitPerMTok: 0.04 },
    })
  }
  return models
})

const filteredModels = computed(() => {
  const keyword = modelSearch.value.trim().toLowerCase()
  return effectiveModels.value.filter((model) => {
    if (keyword && !model.id.toLowerCase().includes(keyword)) return false
    if (modelFilter.value === 'selected') return selectedModelIds.value.has(model.id)
    if (modelFilter.value === 'thinking') return model.supportsThinking
    if (modelFilter.value === 'tools') return model.supportsTools
    return true
  })
})

const activePreset = computed(
  () =>
    presets.find(
      (preset) =>
        preset.provider === provider.value &&
        preset.baseUrl.replace(/\/+$/u, '') === baseUrl.value.trim().replace(/\/+$/u, ''),
    )?.id ?? '',
)

const authVisible = computed(() => authScheme.value !== 'none')
const maxTokensFieldVisible = computed(
  () =>
    (provider.value === 'openai' && openaiMode.value === 'chat') ||
    (provider.value === 'opencode' && opencodeFamily.value === 'openai'),
)

function hasOverride(id: string): boolean {
  return modelOverrides.value.some((item) => item.id === id)
}

function capabilityFor(id: string): ModelCapability | undefined {
  return capabilities.value?.models.find((model) => model.id === id)
}

function defaultAuthHeader(providerId: LlmProviderId, scheme: LlmAuthScheme): string {
  if (scheme === 'none') return ''
  if (scheme === 'bearer') return 'authorization'
  if (scheme === 'x-api-key') return 'x-api-key'
  if (scheme === 'api-key') return providerId === 'anthropic' ? 'x-api-key' : 'api-key'
  return 'authorization'
}

function defaultAuthPrefix(scheme: LlmAuthScheme): string {
  return scheme === 'bearer' ? 'Bearer ' : ''
}

function setAuthScheme(scheme: LlmAuthScheme): void {
  authScheme.value = scheme
  authHeader.value = defaultAuthHeader(provider.value, scheme)
  authPrefix.value = defaultAuthPrefix(scheme)
}

const OPENCODE_OFFICIAL_BASE_URL =
  /^https:\/\/opencode\.ai\/inference\/(go\/)?(openai|anthropic)\/v1\/?$/u

function openCodeFamilyBaseUrl(family: OpenCodeFamily, go: boolean): string {
  const scope = go ? 'go/' : ''
  return family === 'anthropic'
    ? `https://opencode.ai/inference/${scope}anthropic/v1`
    : `https://opencode.ai/inference/${scope}openai/v1`
}

/** 切换 OpenCode 接口族时同步官方 Base URL；自定义网关地址保持不变。 */
function setOpenCodeFamily(next: OpenCodeFamily): void {
  opencodeFamily.value = next
  llmTestResult.value = null
  if (provider.value !== 'opencode') return
  const current = baseUrl.value.trim().replace(/\/+$/u, '')
  if (current && !OPENCODE_OFFICIAL_BASE_URL.test(baseUrl.value.trim())) return
  const keepGo = !current || current.includes('/inference/go/')
  baseUrl.value = openCodeFamilyBaseUrl(next, keepGo)
}

function setProvider(next: LlmProviderId): void {
  provider.value = next
  const defaults = providerDefaults[next]
  baseUrl.value = defaults.baseUrl
  modelsUrl.value = ''
  drafter.value = defaults.models.drafter
  reviewer.value = defaults.models.reviewer
  opencodeFamily.value = defaults.opencodeFamily
  maxTokensField.value = 'auto'
  customDrafterLimit.value = false
  customReviewerLimit.value = false
  limits.value = {
    drafter: { ...defaults.limits.drafter },
    reviewer: { ...defaults.limits.reviewer },
  }
  authScheme.value = defaults.auth.scheme
  authHeader.value = defaults.auth.header
  authPrefix.value = defaults.auth.prefix
  llmTestResult.value = null
}

function applyPreset(preset: Preset): void {
  provider.value = preset.provider
  baseUrl.value = preset.baseUrl
  modelsUrl.value = ''
  if (preset.opencodeFamily) opencodeFamily.value = preset.opencodeFamily
  if (preset.openaiMode) openaiMode.value = preset.openaiMode
  if (preset.models) {
    drafter.value = preset.models.drafter
    reviewer.value = preset.models.reviewer
  }
  if (preset.maxTokensField) maxTokensField.value = preset.maxTokensField
  authScheme.value = preset.auth.scheme
  authHeader.value = preset.auth.header
  authPrefix.value = preset.auth.prefix
  const defaults = providerDefaults[preset.provider]
  customDrafterLimit.value = false
  customReviewerLimit.value = false
  limits.value = {
    drafter: { ...defaults.limits.drafter },
    reviewer: { ...defaults.limits.reviewer },
  }
  llmTestResult.value = null
}

function fillLimitsFromCapabilities(force = false): void {
  for (const role of ['drafter', 'reviewer'] as const) {
    const custom = role === 'drafter' ? customDrafterLimit : customReviewerLimit
    if (!force && custom.value) continue
    const id = role === 'drafter' ? drafter.value : reviewer.value
    const model = capabilityFor(id)
    if (model) limits.value[role] = { context: model.context, maxOutput: model.maxOutput }
  }
}

function formatHeaders(headers?: Record<string, string>): string {
  return Object.entries(headers ?? {})
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n')
}

function parseHeaders(): { headers: Record<string, string>; error?: string } {
  const headers: Record<string, string> = {}
  for (const raw of headersText.value.split(/\r?\n/u)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const index = line.indexOf(':')
    if (index <= 0) return { headers, error: `请求头格式应为 Name: Value：${line}` }
    const name = line.slice(0, index).trim()
    const value = line.slice(index + 1).trim()
    if (!name || !value) return { headers, error: `请求头名称或值为空：${line}` }
    headers[name] = value
  }
  return { headers }
}

function parseEfforts(value: string): LlmReasoningEffort[] {
  return value
    .split(/[,，\s]+/u)
    .map((item) => item.trim())
    .filter(Boolean) as LlmReasoningEffort[]
}

function buildSettings(): LlmSettings {
  const parsed = parseHeaders()
  if (parsed.error) throw new Error(parsed.error)
  return {
    provider: provider.value,
    baseUrl: baseUrl.value.trim(),
    modelsUrl: modelsUrl.value.trim() || undefined,
    apiVersion: apiVersion.value.trim() || '2026-10-21',
    openaiMode: openaiMode.value,
    opencodeFamily: opencodeFamily.value,
    models: { drafter: drafter.value.trim(), reviewer: reviewer.value.trim() },
    maxTokensField: maxTokensField.value,
    stream: stream.value,
    thinking: {
      mode: thinkingMode.value,
      effort: reasoningEffort.value,
      budgetTokens: thinkingBudget.value,
      display: thinkingDisplay.value,
    },
    limits: {
      drafter: customDrafterLimit.value ? { ...limits.value.drafter } : null,
      reviewer: customReviewerLimit.value ? { ...limits.value.reviewer } : null,
    },
    auth: {
      scheme: authScheme.value,
      ...(authVisible.value ? { header: authHeader.value.trim(), prefix: authPrefix.value } : {}),
    },
    headers: parsed.headers,
    request: {
      timeoutMs: Math.round(Number(timeoutSec.value) * 1000),
      catalogTimeoutMs: Math.round(Number(catalogTimeoutSec.value) * 1000),
      maxRetries: Number(maxRetries.value),
      retryDelayMs: Number(retryDelayMs.value),
    },
    modelOverrides: modelOverrides.value.map((item) => ({ ...item })),
  }
}

function validateLimits(settings: LlmSettings): boolean {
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
      message.error(`${role === 'drafter' ? '执笔' : '评审'}模型：最大输出必须 ≤ 上下文`)
      return false
    }
  }
  return true
}

function applyStatus(status: LlmStatus): void {
  provider.value = status.provider
  baseUrl.value = status.baseUrl
  modelsUrl.value = status.modelsUrl ?? ''
  apiVersion.value = status.apiVersion
  openaiMode.value = status.openaiMode
  opencodeFamily.value = status.opencodeFamily
  drafter.value = status.models.drafter
  reviewer.value = status.models.reviewer
  maxTokensField.value = status.maxTokensField ?? 'auto'
  customDrafterLimit.value = Boolean(status.limits?.drafter)
  customReviewerLimit.value = Boolean(status.limits?.reviewer)
  if (status.limits?.drafter) limits.value.drafter = { ...status.limits.drafter }
  if (status.limits?.reviewer) limits.value.reviewer = { ...status.limits.reviewer }
  stream.value = status.stream
  thinkingMode.value = status.thinking.mode
  reasoningEffort.value = status.thinking.effort
  thinkingBudget.value = status.thinking.budgetTokens
  thinkingDisplay.value = status.thinking.display
  authScheme.value =
    status.auth?.scheme ?? (status.provider === 'anthropic' ? 'x-api-key' : 'bearer')
  authHeader.value = status.auth?.header ?? defaultAuthHeader(status.provider, authScheme.value)
  authPrefix.value = status.auth?.prefix ?? defaultAuthPrefix(authScheme.value)
  headersText.value = formatHeaders(status.headers)
  timeoutSec.value = Math.round(
    (status.request?.timeoutMs ?? DEFAULT_LLM_REQUEST_TIMEOUT_MS) / 1000,
  )
  catalogTimeoutSec.value = Math.round(
    (status.request?.catalogTimeoutMs ?? DEFAULT_LLM_CATALOG_TIMEOUT_MS) / 1000,
  )
  maxRetries.value = status.request?.maxRetries ?? DEFAULT_LLM_MAX_RETRIES
  retryDelayMs.value = status.request?.retryDelayMs ?? DEFAULT_LLM_RETRY_DELAY_MS
  modelOverrides.value = (status.modelOverrides ?? []).map((item) => ({ ...item }))
  keyConfigured.value = status.configured
  keyTail.value = status.keyTail
  emit('summary', { provider: status.provider, drafter: status.models.drafter })
}

async function load(): Promise<boolean> {
  if (!window.ink) return true
  loaded.value = false
  try {
    applyStatus(await window.ink.llm.status())
    capabilities.value = await window.ink.llm.capabilities()
    fillLimitsFromCapabilities()
    loaded.value = true
    return true
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
    return false
  }
}

async function save(): Promise<boolean> {
  if (!window.ink || saving.value) return false
  if (!loaded.value) {
    message.warning('模型配置尚未加载完成，暂时不能保存')
    return false
  }
  saving.value = true
  try {
    const settings = buildSettings()
    if (!validateLimits(settings)) return false
    const status = await window.ink.llm.save({
      ...settings,
      apiKey: apiKey.value.trim() || undefined,
    })
    keyConfigured.value = status.configured
    keyTail.value = status.keyTail
    apiKey.value = ''
    llmTestResult.value = null
    capabilities.value = await window.ink.llm.capabilities()
    fillLimitsFromCapabilities()
    emit('summary', { provider: status.provider, drafter: status.models.drafter })
    return true
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
    return false
  } finally {
    saving.value = false
  }
}

async function testConnection(): Promise<void> {
  if (!window.ink || testing.value) return
  testing.value = true
  llmTestResult.value = null
  try {
    const settings = buildSettings()
    if (!validateLimits(settings)) return
    llmTestResult.value = await window.ink.llm.test({
      ...settings,
      apiKey: apiKey.value.trim() || undefined,
    })
    message[llmTestResult.value.ok ? 'success' : 'warning'](
      llmTestResult.value.ok
        ? `连接成功 · ${llmTestResult.value.latencyMs ?? 0}ms`
        : `连接失败 · ${llmTestResult.value.error ?? '未知错误'}`,
    )
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    testing.value = false
  }
}

async function probe(): Promise<void> {
  if (!window.ink || probing.value) return
  probing.value = true
  try {
    const settings = buildSettings()
    if (!validateLimits(settings)) return
    capabilities.value = await window.ink.llm.probe({
      ...settings,
      apiKey: apiKey.value.trim() || undefined,
    })
    fillLimitsFromCapabilities()
    message.success(`已读取 ${capabilities.value.models.length} 个模型`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    probing.value = false
  }
}

async function clearKey(): Promise<void> {
  if (!window.ink) return
  await window.ink.secrets.clear()
  keyConfigured.value = false
  keyTail.value = null
  apiKey.value = ''
  message.success('已清除系统钥匙串中的 API Key')
}

function openOverride(model?: ModelCapability): void {
  const existing = model ? modelOverrides.value.find((item) => item.id === model.id) : undefined
  overrideEditingId.value = model?.id ?? null
  overrideForm.value = {
    id: existing?.id ?? model?.id ?? '',
    context: existing?.context ?? model?.context ?? 1_000_000,
    maxOutput: existing?.maxOutput ?? model?.maxOutput ?? 384_000,
    supportsTools: existing?.supportsTools ?? model?.supportsTools ?? true,
    supportsJson: existing?.supportsJson ?? model?.supportsJson ?? true,
    supportsThinking: existing?.supportsThinking ?? model?.supportsThinking ?? true,
    efforts: (existing?.reasoningEfforts ?? model?.reasoningEfforts ?? []).join(','),
    inputPrice: existing?.price?.inputPerMTok ?? model?.price.inputPerMTok ?? 2,
    outputPrice: existing?.price?.outputPerMTok ?? model?.price.outputPerMTok ?? 8,
    cacheHitPrice: existing?.price?.cacheHitPerMTok ?? model?.price.cacheHitPerMTok ?? 0.04,
  }
  overrideModal.value = true
}

function saveOverride(): void {
  const id = overrideForm.value.id.trim()
  if (!id) {
    message.error('模型 ID 不能为空')
    return
  }
  if (overrideForm.value.context < 1 || overrideForm.value.maxOutput < 1) {
    message.error('上下文与最大输出必须大于 0')
    return
  }
  if (overrideForm.value.maxOutput > overrideForm.value.context) {
    message.error('最大输出必须 ≤ 上下文')
    return
  }
  const override: LlmModelOverride = {
    id,
    context: Number(overrideForm.value.context),
    maxOutput: Number(overrideForm.value.maxOutput),
    supportsTools: overrideForm.value.supportsTools,
    supportsJson: overrideForm.value.supportsJson,
    supportsThinking: overrideForm.value.supportsThinking,
    ...(overrideForm.value.supportsThinking
      ? { reasoningEfforts: parseEfforts(overrideForm.value.efforts) }
      : {}),
    price: {
      inputPerMTok: Number(overrideForm.value.inputPrice),
      outputPerMTok: Number(overrideForm.value.outputPrice),
      cacheHitPerMTok: Number(overrideForm.value.cacheHitPrice),
    },
  }
  const index = modelOverrides.value.findIndex(
    (item) => item.id === (overrideEditingId.value ?? id),
  )
  if (index >= 0) modelOverrides.value.splice(index, 1, override)
  else if (!modelOverrides.value.some((item) => item.id === id)) modelOverrides.value.push(override)
  else
    modelOverrides.value.splice(
      modelOverrides.value.findIndex((item) => item.id === id),
      1,
      override,
    )
  overrideModal.value = false
}

function removeOverride(): void {
  const id = overrideEditingId.value
  if (!id) return
  modelOverrides.value = modelOverrides.value.filter((item) => item.id !== id)
  overrideModal.value = false
}

defineExpose({ load, save })
</script>

<template>
  <div class="settings-model-panel model-settings">
    <section class="panel model-hero">
      <div class="model-hero-main">
        <div class="model-identity">
          <span class="model-orb" aria-hidden="true" />
          <div>
            <p class="eyebrow">Model Connection</p>
            <h2>{{ providerOptions.find((item) => item.value === provider)?.label }}</h2>
            <p class="ink-muted">
              {{ baseUrl || '尚未填写 Base URL' }} ·
              {{ keyConfigured ? '凭证已就绪' : '等待 API Key' }}
            </p>
          </div>
        </div>
        <div class="model-status-chips">
          <span class="ink-chip" :class="{ good: keyConfigured }">
            {{ authScheme === 'none' ? '无需 Key' : keyConfigured ? 'Key 已配置' : 'Key 未配置' }}
          </span>
          <span class="ink-chip">{{ authScheme === 'none' ? '无认证' : authScheme }}</span>
          <span class="ink-chip">{{ stream ? '流式' : '非流式' }}</span>
          <span class="ink-chip">{{ timeoutSec }}s · 重试 {{ maxRetries }}</span>
          <span class="ink-chip">
            {{ effectiveModels.length }} 个模型 · {{ capabilities?.source ?? '—' }}
          </span>
        </div>
      </div>
      <div class="page-actions wrap">
        <n-button secondary :loading="testing" @click="testConnection">测试连接</n-button>
        <n-button secondary :loading="probing" @click="probe">刷新目录</n-button>
      </div>
    </section>

    <div class="model-preset-grid">
      <button
        v-for="preset in presets"
        :key="preset.id"
        type="button"
        class="model-preset-card"
        :class="{ active: activePreset === preset.id }"
        @click="applyPreset(preset)"
      >
        <strong>{{ preset.label }}</strong>
        <span>{{ preset.description }}</span>
      </button>
    </div>

    <n-tabs v-model:value="activeTab" type="line" animated class="model-tabs">
      <n-tab-pane name="connection" tab="连接与认证">
        <div class="settings-grid">
          <section class="panel">
            <div class="panel-head">
              <h2>连接参数</h2>
              <span class="ink-muted">兼容任意 OpenAI / Anthropic 端点</span>
            </div>
            <label class="field">
              <span>Provider</span>
              <n-select
                :value="provider"
                :options="providerOptions"
                @update:value="(value: LlmProviderId) => setProvider(value)"
              />
            </label>
            <label class="field">
              <span>Base URL</span>
              <n-input v-model:value="baseUrl" placeholder="https://api.example.com/v1" />
            </label>
            <label class="field">
              <span>模型目录 URL（可选）</span>
              <n-input
                v-model:value="modelsUrl"
                placeholder="留空自动：Base URL/models，失败再回退根目录"
              />
            </label>
            <div class="model-field-grid">
              <label v-if="provider === 'openai' || provider === 'deepseek'" class="field">
                <span>{{ provider === 'deepseek' ? 'DeepSeek 接口族' : 'OpenAI 模式' }}</span>
                <n-select v-model:value="openaiMode" :options="openaiModeOptions" />
              </label>
              <label v-if="provider === 'opencode'" class="field">
                <span>OpenCode 接口族</span>
                <n-select
                  :value="opencodeFamily"
                  :options="opencodeFamilyOptions"
                  @update:value="(value: OpenCodeFamily) => setOpenCodeFamily(value)"
                />
              </label>
              <label v-if="provider === 'anthropic' || provider === 'opencode'" class="field">
                <span>Anthropic-Version</span>
                <n-input v-model:value="apiVersion" placeholder="2026-10-21" />
              </label>
              <label v-if="maxTokensFieldVisible" class="field">
                <span>Chat 输出上限字段</span>
                <n-select v-model:value="maxTokensField" :options="maxTokensFieldOptions" />
              </label>
            </div>

            <div class="panel-head limit-head">
              <h2>认证头</h2>
              <span class="ink-muted">Azure / 自建网关 / 本地端点</span>
            </div>
            <label class="field">
              <span>认证方式</span>
              <n-select
                :value="authScheme"
                :options="authSchemeOptions"
                @update:value="(value: LlmAuthScheme) => setAuthScheme(value)"
              />
            </label>
            <div v-if="authVisible" class="model-field-grid">
              <label class="field">
                <span>认证头名称</span>
                <n-input v-model:value="authHeader" placeholder="authorization / x-api-key" />
              </label>
              <label class="field">
                <span>认证值前缀</span>
                <n-input v-model:value="authPrefix" placeholder="Bearer " />
              </label>
            </div>
            <label class="field">
              <span>自定义请求头（每行 Name: Value）</span>
              <n-input
                v-model:value="headersText"
                type="textarea"
                :rows="4"
                placeholder="x-tenant: ink&#10;x-region: cn"
              />
            </label>
            <p class="panel-note">
              自定义请求头以明文保存在本地 llm.json，不要放密钥；密钥请使用右侧 API Key。
              Authorization、x-api-key、host、content-length 等认证/传输头由连接层管理。
            </p>
          </section>

          <section class="panel">
            <div class="panel-head">
              <h2>API Key</h2>
              <span class="ink-muted">只显示尾号</span>
            </div>
            <label class="field">
              <span>Provider API Key</span>
              <n-input
                v-model:value="apiKey"
                type="password"
                show-password-on="click"
                :placeholder="
                  authScheme === 'none'
                    ? '无需 Key（本地 / 内网端点）'
                    : keyConfigured
                      ? `已配置 · 尾号 ${keyTail ?? '—'}`
                      : 'sk-...'
                "
              />
            </label>
            <div class="page-actions wrap">
              <n-button secondary :loading="testing" @click="testConnection">测试连接</n-button>
              <n-button v-if="keyConfigured" secondary type="error" @click="clearKey"
                >清除 Key</n-button
              >
            </div>
            <p class="panel-note">
              Key 存系统钥匙串；测试连接使用当前表单，不会保存配置或新 Key。
              认证方式为“无认证”时（本地 Ollama / 内网网关）可以留空。
            </p>

            <div v-if="llmTestResult" class="llm-test-result">
              <div
                class="llm-test-item"
                :class="{ ok: llmTestResult.catalogOk, fail: !llmTestResult.catalogOk }"
              >
                <span>模型目录</span>
                <strong>{{ llmTestResult.catalogOk ? '通过' : '未通过' }}</strong>
                <em
                  >{{ llmTestResult.catalogLatencyMs ?? 0 }}ms ·
                  {{ llmTestResult.models.length }} 个</em
                >
              </div>
              <div
                class="llm-test-item"
                :class="{ ok: llmTestResult.completionOk, fail: !llmTestResult.completionOk }"
              >
                <span>非流式补全</span>
                <strong>{{ llmTestResult.completionOk ? '通过' : '失败' }}</strong>
                <em>{{ llmTestResult.completionLatencyMs ?? 0 }}ms</em>
              </div>
              <div
                class="llm-test-item"
                :class="{ ok: llmTestResult.streamOk, fail: !llmTestResult.streamOk }"
              >
                <span>流式补全</span>
                <strong>{{ llmTestResult.streamOk ? '通过' : '失败' }}</strong>
                <em>{{ llmTestResult.streamLatencyMs ?? 0 }}ms</em>
              </div>
              <p v-if="llmTestResult.error" class="ink-danger">
                {{ llmTestResult.error }}
              </p>
              <p v-else-if="llmTestResult.completionText" class="ink-muted">
                返回：{{ llmTestResult.completionText }}
              </p>
            </div>
          </section>
        </div>
      </n-tab-pane>

      <n-tab-pane name="roles" tab="角色与模型">
        <div class="model-role-grid">
          <article class="panel model-role-card">
            <div class="panel-head">
              <h2>执笔 · Drafter</h2>
              <n-tag size="small" :bordered="false" type="success">正文生成</n-tag>
            </div>
            <label class="field">
              <span>模型 ID</span>
              <n-auto-complete
                v-model:value="drafter"
                :options="modelOptions"
                placeholder="输入或从目录选择"
              />
            </label>
            <div class="model-role-meta">
              <span>{{ capabilityFor(drafter)?.context.toLocaleString() ?? '—' }} ctx</span>
              <span>{{ capabilityFor(drafter)?.maxOutput.toLocaleString() ?? '—' }} out</span>
              <span>{{
                capabilityFor(drafter)?.supportsThinking ? 'thinking' : 'no thinking'
              }}</span>
            </div>
            <div class="switch-row">
              <span>自定义上下文 / 输出上限</span>
              <n-switch v-model:value="customDrafterLimit" />
            </div>
            <div class="limit-grid">
              <label class="field">
                <span>上下文</span>
                <n-input-number
                  v-model:value="limits.drafter.context"
                  :min="1"
                  :max="10000000"
                  :step="1024"
                  :disabled="!customDrafterLimit"
                />
              </label>
              <label class="field">
                <span>最大输出</span>
                <n-input-number
                  v-model:value="limits.drafter.maxOutput"
                  :min="1"
                  :max="10000000"
                  :step="256"
                  :disabled="!customDrafterLimit"
                />
              </label>
            </div>
            <n-button size="tiny" secondary @click="fillLimitsFromCapabilities(true)"
              >按目录填充两个角色</n-button
            >
          </article>

          <article class="panel model-role-card">
            <div class="panel-head">
              <h2>评审 · Reviewer</h2>
              <n-tag size="small" :bordered="false" type="warning">评审 / 语义 / 账本</n-tag>
            </div>
            <label class="field">
              <span>模型 ID</span>
              <n-auto-complete
                v-model:value="reviewer"
                :options="modelOptions"
                placeholder="输入或从目录选择"
              />
            </label>
            <div class="model-role-meta">
              <span>{{ capabilityFor(reviewer)?.context.toLocaleString() ?? '—' }} ctx</span>
              <span>{{ capabilityFor(reviewer)?.maxOutput.toLocaleString() ?? '—' }} out</span>
              <span>{{
                capabilityFor(reviewer)?.supportsThinking ? 'thinking' : 'no thinking'
              }}</span>
            </div>
            <div class="switch-row">
              <span>自定义上下文 / 输出上限</span>
              <n-switch v-model:value="customReviewerLimit" />
            </div>
            <div class="limit-grid">
              <label class="field">
                <span>上下文</span>
                <n-input-number
                  v-model:value="limits.reviewer.context"
                  :min="1"
                  :max="10000000"
                  :step="1024"
                  :disabled="!customReviewerLimit"
                />
              </label>
              <label class="field">
                <span>最大输出</span>
                <n-input-number
                  v-model:value="limits.reviewer.maxOutput"
                  :min="1"
                  :max="10000000"
                  :step="256"
                  :disabled="!customReviewerLimit"
                />
              </label>
            </div>
            <p class="panel-note">
              评审模型固定使用审批角色；若与执笔相同，仍会按评审温度与输出上限调用。
            </p>
          </article>
        </div>
        <p class="panel-note">
          模型 ID 可直接输入，不依赖目录；目录只用于补全上下文、输出、价格与思考能力。
          自定义上限只作用于当前角色，不修改本地 models.yaml。
        </p>
      </n-tab-pane>

      <n-tab-pane name="request" tab="请求与容错">
        <div class="settings-grid">
          <section class="panel">
            <div class="panel-head">
              <h2>生成行为</h2>
              <span class="ink-muted">流式 / 思考</span>
            </div>
            <div class="switch-row">
              <span>流式响应（SSE，最终仍聚合为完整文本）</span>
              <n-switch v-model:value="stream" />
            </div>
            <label class="field">
              <span>思考模式</span>
              <n-select v-model:value="thinkingMode" :options="thinkingModeOptions" />
            </label>
            <label class="field">
              <span>推理强度 / reasoning effort</span>
              <n-select v-model:value="reasoningEffort" :options="effortOptions" />
            </label>
            <p v-if="capabilityHint" class="panel-note">{{ capabilityHint }}</p>
            <label v-if="thinkingMode === 'on'" class="field">
              <span>Anthropic 手动思考预算（token，留空则 adaptive）</span>
              <n-input-number v-model:value="thinkingBudget" :min="1024" :step="1024" clearable />
            </label>
            <label v-if="thinkingMode === 'on' || thinkingMode === 'adaptive'" class="field">
              <span>Anthropic 思考展示</span>
              <n-select v-model:value="thinkingDisplay" :options="thinkingDisplayOptions" />
            </label>
          </section>

          <section class="panel">
            <div class="panel-head">
              <h2>超时与重试</h2>
              <span class="ink-muted">瞬时故障自动恢复</span>
            </div>
            <div class="model-field-grid">
              <label class="field">
                <span>请求超时（秒）</span>
                <n-input-number v-model:value="timeoutSec" :min="5" :max="3600" :step="30" />
              </label>
              <label class="field">
                <span>模型目录超时（秒）</span>
                <n-input-number v-model:value="catalogTimeoutSec" :min="1" :max="120" />
              </label>
              <label class="field">
                <span>最大重试次数</span>
                <n-input-number v-model:value="maxRetries" :min="0" :max="5" />
              </label>
              <label class="field">
                <span>重试退避（毫秒）</span>
                <n-input-number v-model:value="retryDelayMs" :min="100" :max="10000" :step="100" />
              </label>
            </div>
            <p class="panel-note">
              仅网络错误、408 / 409 / 425 / 429 / 5xx 会重试；401 / 403 / 400 / 404 立即失败。429
              优先遵循 Retry-After，单次退避最多 15 秒。 请求超时默认 45 分钟（2700
              秒），只覆盖连接与响应头，不截断已经开始的流式正文。
            </p>
            <p class="panel-note">
              自动 = 不发送思考字段。DeepSeek 默认开启思考；关闭时发送 thinking.disabled。 OpenAI
              使用 reasoning_effort；Anthropic 使用 thinking + output_config.effort。 不同模型支持的
              effort 值不同，none/minimal 可能被部分模型拒绝。
            </p>
          </section>
        </div>
      </n-tab-pane>

      <n-tab-pane name="catalog" tab="模型目录">
        <section class="panel">
          <div class="panel-head">
            <h2>模型能力表</h2>
            <span class="ink-muted">
              {{ capabilities?.source ?? '—' }} · {{ effectiveModels.length }} 个
              <template v-if="capabilities?.probedAt">
                · {{ formatLocalDateTime(capabilities.probedAt) }}</template
              >
            </span>
          </div>
          <div class="model-toolbar">
            <n-input v-model:value="modelSearch" clearable placeholder="搜索模型 ID、能力或角色" />
            <n-select v-model:value="modelFilter" :options="filterOptions" />
            <n-button secondary :loading="probing" @click="probe">刷新模型目录</n-button>
            <n-button secondary @click="openOverride()">添加自定义模型</n-button>
          </div>
          <p class="panel-note">
            实时目录优先；没有返回的能力字段回退本地模型表，最后才使用保守默认。
            点击模型卡片的“覆盖”可以为任意模型补全上下文、输出、思考、工具与价格元数据。
          </p>
          <div class="model-table-wrap">
            <div class="model-table model-card-list">
              <article
                v-for="model in filteredModels"
                :key="model.id"
                class="model-card"
                :class="{ selected: selectedModelIds.has(model.id) }"
              >
                <div class="model-card-head">
                  <div class="model-card-title">
                    <strong class="mono">{{ model.id }}</strong>
                    <n-tag
                      v-if="selectedModelIds.has(model.id)"
                      size="tiny"
                      :bordered="false"
                      type="success"
                      >已选</n-tag
                    >
                    <n-tag v-if="hasOverride(model.id)" size="tiny" :bordered="false" type="warning"
                      >覆盖</n-tag
                    >
                  </div>
                  <span class="ink-muted"
                    >{{ model.context.toLocaleString() }} ctx ·
                    {{ model.maxOutput.toLocaleString() }} out</span
                  >
                </div>
                <div class="model-capability-row">
                  <span>tools {{ model.supportsTools ? '✓' : '×' }}</span>
                  <span>json {{ model.supportsJson ? '✓' : '×' }}</span>
                  <span>thinking {{ model.supportsThinking ? '✓' : '×' }}</span>
                  <span>{{ model.reasoningEfforts?.join(' / ') || '仅开/关' }}</span>
                </div>
                <p class="mono ink-muted">
                  价格（元 / 百万 tok）入 {{ model.price.inputPerMTok }} / 出
                  {{ model.price.outputPerMTok }} / 命中 {{ model.price.cacheHitPerMTok }}
                </p>
                <div class="model-card-actions">
                  <n-button size="tiny" secondary @click="drafter = model.id">设为执笔</n-button>
                  <n-button size="tiny" secondary @click="reviewer = model.id">设为评审</n-button>
                  <n-button size="tiny" quaternary @click="openOverride(model)">覆盖</n-button>
                </div>
              </article>
            </div>
          </div>
          <p v-if="filteredModels.length === 0" class="panel-note">
            没有匹配的模型；可直接在角色页输入模型 ID，或添加自定义模型覆盖。
          </p>
        </section>
      </n-tab-pane>
    </n-tabs>

    <n-modal
      v-model:show="overrideModal"
      preset="card"
      class="model-override-modal"
      :title="overrideEditingId ? `覆盖模型能力 · ${overrideEditingId}` : '添加自定义模型'"
    >
      <div class="model-field-grid">
        <label class="field">
          <span>模型 ID</span>
          <n-input
            v-model:value="overrideForm.id"
            :disabled="Boolean(overrideEditingId)"
            placeholder="例如 llama3.1:8b"
          />
        </label>
        <label class="field">
          <span>上下文</span>
          <n-input-number v-model:value="overrideForm.context" :min="1" :max="10000000" />
        </label>
        <label class="field">
          <span>最大输出</span>
          <n-input-number v-model:value="overrideForm.maxOutput" :min="1" :max="10000000" />
        </label>
      </div>
      <div class="model-role-meta">
        <span>能力覆盖</span>
        <label class="model-check"
          ><n-switch v-model:value="overrideForm.supportsThinking" /> 支持思考</label
        >
        <label class="model-check"
          ><n-switch v-model:value="overrideForm.supportsTools" /> 支持工具</label
        >
        <label class="model-check"
          ><n-switch v-model:value="overrideForm.supportsJson" /> 支持 JSON</label
        >
      </div>
      <label v-if="overrideForm.supportsThinking" class="field">
        <span>推理强度（逗号分隔，留空表示仅开/关）</span>
        <n-input v-model:value="overrideForm.efforts" placeholder="low,high,max" />
      </label>
      <div class="model-field-grid">
        <label class="field">
          <span>输入价格（元 / 百万 tok）</span>
          <n-input-number v-model:value="overrideForm.inputPrice" :min="0" :step="0.1" />
        </label>
        <label class="field">
          <span>输出价格</span>
          <n-input-number v-model:value="overrideForm.outputPrice" :min="0" :step="0.1" />
        </label>
        <label class="field">
          <span>缓存命中价格</span>
          <n-input-number v-model:value="overrideForm.cacheHitPrice" :min="0" :step="0.01" />
        </label>
      </div>
      <template #footer>
        <div class="page-actions wrap">
          <n-button
            v-if="overrideEditingId && hasOverride(overrideEditingId)"
            secondary
            type="error"
            @click="removeOverride"
            >移除覆盖</n-button
          >
          <n-button secondary @click="overrideModal = false">取消</n-button>
          <n-button type="primary" @click="saveOverride">保存覆盖</n-button>
        </div>
      </template>
    </n-modal>
  </div>
</template>
