import type { LlmReasoningEffort, ModelCapability } from '@inkcube/contract'
import type { ProviderModelInfo } from './types.js'

/** Provider 目录价格按美元计价，内部统一折算为人民币元/百万 token。 */
const USD_TO_CNY = 7.2

const REASONING_EFFORTS = new Set<string>([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
])

/**
 * 模型目录候选地址。
 *
 * 标准位置是 `{baseUrl}/models`；部分网关把模型目录放在根路径，或把
 * Anthropic/OpenAI 兼容入口挂在 `/anthropic`、`/openai`、`/v1` 下，因此
 * 逐级去掉协议后缀再尝试。显式 modelsUrl 存在时只使用它。
 */
export function modelCatalogUrls(baseUrl: string, modelsUrl?: string): string[] {
  const explicit = modelsUrl?.trim()
  if (explicit) return [explicit]
  const trimmed = baseUrl.replace(/\/+$/u, '')
  if (/\/models$/u.test(trimmed)) return [trimmed]
  const candidates = [`${trimmed}/models`]
  try {
    const url = new URL(trimmed)
    const segments = url.pathname.split('/').filter(Boolean)
    while (
      segments.length > 0 &&
      ['v1', 'v1beta', 'openai', 'anthropic', 'responses', 'messages'].includes(
        segments[segments.length - 1]!,
      )
    ) {
      segments.pop()
    }
    if (segments.length > 0) {
      candidates.push(`${url.origin}/${segments.join('/')}/models`)
    }
    candidates.push(`${url.origin}/models`)
  } catch {
    // 非标准 URL 只保留字符串拼接结果
  }
  return [...new Set(candidates)]
}

/**
 * 解析 OpenAI / Anthropic / OpenCode 的模型目录。
 * 只读取真实存在的字段；没有能力字段时仍返回 id，供列表展示并回退本地配置。
 */
export function parseModelCatalogPayload(payload: unknown): ProviderModelInfo[] {
  if (!payload || typeof payload !== 'object') return []
  const record = payload as Record<string, unknown>
  const data = Array.isArray(record.data)
    ? record.data
    : Array.isArray(record.models)
      ? record.models
      : []
  return data
    .map((item) => parseModelInfo(item))
    .filter((item): item is ProviderModelInfo => item !== null)
}

export function parseModelInfo(raw: unknown): ProviderModelInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const id = typeof value.id === 'string' ? value.id.trim() : ''
  if (!id) return null
  const capabilities = objectOf(value.capabilities)
  const tools = objectOf(capabilities?.tools)
  const toolUse = objectOf(capabilities?.tool_use)
  const reasoning = objectOf(capabilities?.reasoning)
  const thinking = objectOf(capabilities?.thinking)
  const structured = objectOf(capabilities?.structured_outputs)
  const effortCapability = objectOf(capabilities?.effort)
  const limit = objectOf(value.limit)
  const textCost = objectOf(objectOf(value.cost)?.text)
  const inputCost = objectOf(textCost?.input)
  const outputCost = objectOf(textCost?.output)
  const cacheCost = objectOf(inputCost?.cache)
  const inputPrice = numberOf(inputCost?.price)
  const outputPrice = numberOf(outputCost?.price)
  const cachePrice = numberOf(cacheCost?.read)
  // Provider 目录（OpenCode / OpenRouter / LiteLLM）价格是美元/百万 token；
  // InkCube 内部统一用人民币元/百万 token。DeepSeek 官方价直接写在 models.yaml。
  const toCny = (value: number): number => Math.round(value * USD_TO_CNY * 10_000) / 10_000
  const context = firstNumber(
    limit?.context,
    value.context_window,
    value.context_length,
    value.max_context_tokens,
    value.max_input_tokens,
  )
  const maxOutput = firstNumber(
    limit?.output,
    value.max_output_tokens,
    value.max_output,
    value.output_tokens,
    value.max_tokens,
  )
  const supportsTools = firstBoolean(
    tools?.supported,
    toolUse?.supported,
    typeof capabilities?.tools === 'boolean' ? capabilities.tools : undefined,
    value.supports_tools,
    value.tool_use,
  )
  const supportsJson = firstBoolean(
    capabilities?.structured_output,
    structured?.supported,
    typeof capabilities?.json === 'boolean' ? capabilities.json : undefined,
    value.supports_json,
    value.structured_outputs,
  )
  const reasoningMarker = firstBoolean(
    reasoning?.supported,
    thinking?.supported,
    typeof capabilities?.reasoning === 'boolean' ? capabilities.reasoning : undefined,
    typeof capabilities?.thinking === 'boolean' ? capabilities.thinking : undefined,
    value.supports_thinking,
    value.supports_reasoning,
  )
  const reasoningEfforts =
    firstStringArray(
      reasoning?.effort,
      reasoning?.efforts,
      thinking?.effort,
      thinking?.efforts,
      objectOf(value.effort)?.supported_levels,
      value.reasoning_efforts,
    ) ?? effortLevels(effortCapability)
  const supportsThinking =
    reasoningMarker ??
    (reasoningEfforts && reasoningEfforts.length > 0
      ? true
      : effortCapability?.supported === true
        ? true
        : undefined)
  return {
    id,
    ...(typeof value.type === 'string' ? { type: value.type } : {}),
    ...(context !== undefined ? { context } : {}),
    ...(maxOutput !== undefined ? { maxOutput } : {}),
    ...(supportsTools !== undefined ? { supportsTools } : {}),
    ...(supportsJson !== undefined ? { supportsJson } : {}),
    ...(supportsThinking !== undefined ? { supportsThinking } : {}),
    ...(reasoningEfforts !== undefined ? { reasoningEfforts } : {}),
    ...(inputPrice !== undefined && outputPrice !== undefined
      ? {
          price: {
            inputPerMTok: toCny(inputPrice),
            outputPerMTok: toCny(outputPrice),
            ...(cachePrice !== undefined ? { cacheHitPerMTok: toCny(cachePrice) } : {}),
          },
        }
      : {}),
  }
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function booleanOf(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function firstNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const parsed = numberOf(value)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

function firstBoolean(...values: unknown[]): boolean | undefined {
  for (const value of values) {
    const parsed = booleanOf(value)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

function firstStringArray(...values: unknown[]): string[] | undefined {
  for (const value of values) {
    if (!Array.isArray(value)) continue
    return value.filter((item): item is string => typeof item === 'string')
  }
  return undefined
}

/** Anthropic 用 { low: { supported }, high: { supported }, ... } 表示档位。 */
function effortLevels(capability: Record<string, unknown> | undefined): string[] | undefined {
  if (!capability) return undefined
  const levels: string[] = []
  for (const level of ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']) {
    const support = objectOf(capability[level])
    if (support?.supported === true) levels.push(level)
  }
  if (levels.length) return levels
  if (capability.supported === true) return []
  return undefined
}

/**
 * 把实时模型目录与本地配置合并。
 *
 * - 实时目录决定“模型是否支持思考、有哪些推理强度、真实上下文/价格”。
 * - 本地配置只作为上限：不会把真实上下文或输出能力放大，避免预算失控。
 * - 目录没有提供的字段才回退到本地配置。
 */
export function mergeModelCatalog(
  catalog: ProviderModelInfo[],
  configured: ModelCapability[],
  fallback: (id: string) => ModelCapability,
): ModelCapability[] {
  const seen = new Set<string>()
  const models: ModelCapability[] = []
  for (const entry of catalog) {
    const id = entry.id.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const local = configured.find((model) => model.id === id)
    const base = local ?? fallback(id)
    const context = entry.context ?? base.context
    const maxOutput = entry.maxOutput ?? base.maxOutput
    const supportsThinking = entry.supportsThinking ?? base.supportsThinking
    const efforts = reasoningEfforts(entry, base, supportsThinking)
    const catalogPrice = entry.price
    const price = catalogPrice
      ? {
          inputPerMTok: catalogPrice.inputPerMTok,
          outputPerMTok: catalogPrice.outputPerMTok,
          cacheHitPerMTok: catalogPrice.cacheHitPerMTok ?? base.price.cacheHitPerMTok,
        }
      : base.price
    models.push({
      id,
      context: local ? Math.min(context, local.context) : context,
      maxOutput: local ? Math.min(maxOutput, local.maxOutput) : maxOutput,
      supportsTools: entry.supportsTools ?? base.supportsTools,
      supportsJson: entry.supportsJson ?? base.supportsJson,
      supportsThinking,
      ...(efforts !== undefined ? { reasoningEfforts: efforts } : {}),
      price,
    })
  }
  return models
}

function reasoningEfforts(
  entry: ProviderModelInfo,
  base: ModelCapability,
  supportsThinking: boolean,
): LlmReasoningEffort[] | undefined {
  if (!supportsThinking) return []
  if (entry.reasoningEfforts !== undefined) {
    return entry.reasoningEfforts.filter((effort): effort is LlmReasoningEffort =>
      REASONING_EFFORTS.has(effort),
    )
  }
  // 目录明确说支持思考、但没有强度列表：说明只有开/关。
  if (entry.supportsThinking === true) return []
  return base.reasoningEfforts
}

/** 该模型是否应发送 reasoning_effort；未收录时保持向后兼容。 */
export function supportsReasoningEffort(models: ModelCapability[], modelId: string): boolean {
  const model = models.find((item) => item.id === modelId)
  if (!model) return true
  if (!model.supportsThinking) return false
  if (model.reasoningEfforts === undefined) return true
  return model.reasoningEfforts.length > 0
}
