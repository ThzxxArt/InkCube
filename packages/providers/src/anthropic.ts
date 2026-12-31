import type { LlmThinkingSettings } from '@inkcube/contract'
import { InkError } from '@inkcube/contract'
import { modelCatalogUrls, parseModelCatalogPayload } from './catalog.js'
import {
  cancelBody,
  fetchWithRetry,
  providerHttpError,
  readProviderJson,
  resolveAuthHeaders,
  responseErrorDetail,
} from './request.js'
import {
  consumeSse,
  trimBaseUrl,
  useStreamingTransport,
  type BaseProviderOptions,
  type ChatMessage,
  type CompletionRequest,
  type CompletionResponse,
  type ProviderModelInfo,
  type ProviderTransport,
} from './types.js'

export interface AnthropicCompatibleOptions extends BaseProviderOptions {
  /** 默认使用 2026-10-21；兼容旧代理时可覆盖 */
  apiVersion?: string
  /** 认证头：Anthropic 官方用 x-api-key，部分兼容网关用 Bearer */
  authScheme?: 'x-api-key' | 'bearer'
  /** 新模型不支持 temperature；默认不发送，旧网关可显式开启 */
  sendSampling?: boolean
}

interface AnthropicPayload {
  content?: Array<{ type?: string; text?: string; thinking?: string }> | string
  stop_reason?: string | null
  usage?: {
    input_tokens?: number
    output_tokens?: number
    cache_read_input_tokens?: number
    cache_creation_input_tokens?: number
    output_tokens_details?: { thinking_tokens?: number }
  }
  error?: { message?: string }
}

export class AnthropicCompatibleProvider implements ProviderTransport {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly apiVersion: string
  private readonly sendSampling: boolean
  private readonly catalogUrls: string[]
  private readonly extraHeaders: Record<string, string>
  private readonly authHeaders: Record<string, string>
  private readonly requestPolicy: BaseProviderOptions['requestPolicy']

  constructor(options: AnthropicCompatibleOptions) {
    this.baseUrl = trimBaseUrl(options.baseUrl ?? 'https://api.anthropic.com/v1')
    this.fetchImpl = options.fetchImpl ?? fetch
    this.apiVersion = options.apiVersion ?? '2026-10-21'
    this.sendSampling = options.sendSampling ?? false
    this.catalogUrls = modelCatalogUrls(this.baseUrl, options.modelsUrl)
    this.extraHeaders = options.headers ?? {}
    this.authHeaders = resolveAuthHeaders(
      options.auth ?? (options.authScheme === 'bearer' ? { scheme: 'bearer' as const } : undefined),
      options.apiKey,
      { scheme: 'api-key', bearerHeader: 'authorization', apiKeyHeader: 'x-api-key' },
    )
    this.requestPolicy = options.requestPolicy
  }

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      'anthropic-version': this.apiVersion,
      ...this.authHeaders,
      ...this.extraHeaders,
    }
  }

  async listModels(): Promise<string[]> {
    return (await this.listModelCatalog()).map((model) => model.id)
  }

  async listModelCatalog(): Promise<ProviderModelInfo[]> {
    const models: ProviderModelInfo[] = []
    let pageUrl: string | undefined
    let catalogUrl: string | undefined
    const seenPages = new Set<string>()
    for (let page = 0; page < 20; page += 1) {
      const result = await this.fetchModelsPayload(pageUrl)
      if (!catalogUrl) {
        try {
          const parsed = new URL(result.url)
          parsed.searchParams.delete('after_id')
          catalogUrl = parsed.toString()
        } catch {
          catalogUrl = result.url.split('?')[0]!
        }
      }
      models.push(...parseModelCatalogPayload(result.payload))
      const record =
        result.payload && typeof result.payload === 'object'
          ? (result.payload as Record<string, unknown>)
          : {}
      const lastId = typeof record.last_id === 'string' ? record.last_id : undefined
      if (record.has_more !== true || !lastId || seenPages.has(lastId)) break
      seenPages.add(lastId)
      if (catalogUrl) {
        try {
          const next = new URL(catalogUrl)
          next.searchParams.set('after_id', lastId)
          pageUrl = next.toString()
        } catch {
          pageUrl = `${catalogUrl}${catalogUrl.includes('?') ? '&' : '?'}after_id=${encodeURIComponent(lastId)}`
        }
      }
    }
    const seen = new Set<string>()
    return models.filter((model) => {
      if (seen.has(model.id)) return false
      seen.add(model.id)
      return true
    })
  }

  private async fetchModelsPayload(pageUrl?: string): Promise<{ payload: unknown; url: string }> {
    const candidates = pageUrl ? [pageUrl] : this.catalogUrls
    let lastStatus = 0
    for (const url of candidates) {
      const response = await fetchWithRetry(
        this.fetchImpl,
        url,
        { headers: this.headers() },
        this.requestPolicy,
        'catalog',
      )
      if (response.status === 401) {
        await cancelBody(response)
        throw providerHttpError(401, '', '模型列表请求失败')
      }
      if (response.ok) {
        return { payload: await readProviderJson<unknown>(response, '模型列表响应'), url }
      }
      lastStatus = response.status
      if (response.status !== 404 && response.status !== 405) {
        const detail = await responseErrorDetail(response)
        throw providerHttpError(response.status, detail, '模型列表请求失败')
      }
      await cancelBody(response)
    }
    throw new InkError(
      'INK_LLM_UNAVAILABLE',
      `模型列表请求失败：${lastStatus || '无可用模型目录地址'}`,
    )
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const system = request.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n')
    const messages = request.messages
      .filter((message) => message.role !== 'system')
      .map((message: ChatMessage) => ({ role: message.role, content: message.content }))
    const budget = thinkingBudget(request.thinking)
    const stream = useStreamingTransport(request)
    const body: Record<string, unknown> = {
      model: request.model,
      max_tokens: Math.max(request.maxTokens ?? 4096, budget ? budget + 1024 : 0),
      messages,
      stream,
    }
    if (system) {
      // Anthropic 的前缀缓存需要显式标记。system 在所有章节间稳定，
      // 标记 ephemeral 后同书跨章可直接读取缓存；不支持该字段的网关会忽略。
      body.system = request.cacheKey
        ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }]
        : system
    }
    if (
      this.sendSampling &&
      request.temperature !== undefined &&
      thinkingDisabled(request.thinking)
    ) {
      body.temperature = request.temperature
    }
    applyThinking(body, request.thinking)
    const effort = request.includeEffort === false ? undefined : thinkingEffort(request.thinking)
    if (effort) body.output_config = { effort }

    const response = await fetchWithRetry(
      this.fetchImpl,
      `${this.baseUrl}/messages`,
      {
        method: 'POST',
        headers: this.headers(),
        signal: request.signal,
        body: JSON.stringify(body),
      },
      this.requestPolicy,
      'completion',
    )
    if (response.status === 401) {
      await cancelBody(response)
      throw new InkError('INK_LLM_AUTH_FAILED')
    }
    if (!response.ok) {
      const detail = await responseErrorDetail(response)
      throw providerHttpError(response.status, detail)
    }
    if (stream) return this.readStream(response, request)
    const payload = await readProviderJson<AnthropicPayload>(response, '模型响应')
    return this.finishPayload(payload, request)
  }

  private finishPayload(payload: AnthropicPayload, request: CompletionRequest): CompletionResponse {
    if (payload.error?.message) throw new InkError('INK_LLM_UNAVAILABLE', payload.error.message)
    const text = textFromContent(payload.content)
    const reasoning = reasoningFromContent(payload.content)
    const usage = anthropicUsage(payload.usage)
    if (!text.trim()) {
      throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容', { usage: usage ?? null })
    }
    if (reasoning) request.onDelta?.({ type: 'reasoning', text: reasoning })
    request.onDelta?.({ type: 'text', text })
    return {
      text,
      reasoning,
      finishReason: payload.stop_reason ?? null,
      usage,
    }
  }

  private async readStream(
    response: Response,
    request: CompletionRequest,
  ): Promise<CompletionResponse> {
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (!contentType.includes('text/event-stream')) {
      const payload = await readProviderJson<AnthropicPayload>(response, '模型响应')
      return this.finishPayload(payload, request)
    }
    let text = ''
    let reasoning = ''
    let finishReason: string | null = null
    let sawStop = false
    let nonCachedInputTokens = 0
    let cacheReadTokens = 0
    let cacheCreationTokens = 0
    let outputTokens = 0
    let cachedTokens: number | undefined
    let reasoningTokens: number | undefined
    await consumeSse(response, ({ data, event }) => {
      if (!data) return
      let payload: Record<string, unknown>
      try {
        payload = JSON.parse(data) as Record<string, unknown>
      } catch {
        return
      }
      const type = String(payload.type ?? event ?? '')
      if (type === 'error') {
        const message = (payload.error as { message?: string } | undefined)?.message
        throw new InkError('INK_LLM_UNAVAILABLE', message ?? 'Anthropic 流式响应错误')
      }
      if (type === 'message_start') {
        const usage = (payload.message as { usage?: AnthropicPayload['usage'] } | undefined)?.usage
        // Anthropic 的 input_tokens 只含未缓存输入；缓存读写必须并回总量。
        // 这里分开保存，message_delta 可能只补发缓存字段。
        nonCachedInputTokens = usage?.input_tokens ?? 0
        cacheReadTokens = usage?.cache_read_input_tokens ?? 0
        cacheCreationTokens = usage?.cache_creation_input_tokens ?? 0
        cachedTokens = usage?.cache_read_input_tokens
        return
      }
      if (type === 'message_stop') {
        sawStop = true
        return
      }
      if (type === 'content_block_delta') {
        const delta = payload.delta as
          { type?: string; text?: string; thinking?: string } | undefined
        if (delta?.type === 'text_delta' && delta.text) {
          text += delta.text
          request.onDelta?.({ type: 'text', text: delta.text })
        }
        if (delta?.type === 'thinking_delta' && delta.thinking) {
          reasoning += delta.thinking
          request.onDelta?.({ type: 'reasoning', text: delta.thinking })
        }
        return
      }
      if (type === 'message_delta') {
        const delta = payload.delta as { stop_reason?: string | null } | undefined
        finishReason = delta?.stop_reason ?? finishReason
        const usage = payload.usage as AnthropicPayload['usage'] | undefined
        if (usage?.output_tokens !== undefined) outputTokens = usage.output_tokens
        // 部分兼容网关（含 OpenCode Go）在 message_start 返回全 0 usage，
        // 直到 message_delta 才给出真实输入 token；各字段按“最新总量”覆盖，
        // 不把 message_start 与 message_delta 相加，避免重复计费。
        if (usage?.input_tokens !== undefined) nonCachedInputTokens = usage.input_tokens
        if (usage?.cache_read_input_tokens !== undefined) {
          cacheReadTokens = usage.cache_read_input_tokens
          cachedTokens = usage.cache_read_input_tokens
        }
        if (usage?.cache_creation_input_tokens !== undefined) {
          cacheCreationTokens = usage.cache_creation_input_tokens
        }
        if (usage?.output_tokens_details?.thinking_tokens !== undefined) {
          reasoningTokens = usage.output_tokens_details.thinking_tokens
        }
      }
    })
    if (text.trim() && !sawStop && !finishReason) {
      throw new InkError('INK_LLM_UNAVAILABLE', '模型流式响应提前中断：未收到结束标记', {
        textChars: text.length,
        reasoningChars: reasoning.length,
      })
    }
    const inputTokens = nonCachedInputTokens + cacheReadTokens + cacheCreationTokens
    const usage: CompletionResponse['usage'] =
      inputTokens || outputTokens
        ? {
            promptTokens: inputTokens,
            completionTokens: outputTokens,
            totalTokens: inputTokens + outputTokens,
            ...(cachedTokens !== undefined ? { cachedTokens } : {}),
            ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
          }
        : undefined
    if (!text.trim()) {
      throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容', { usage: usage ?? null })
    }
    return { text, reasoning: reasoning || undefined, finishReason, usage }
  }
}

function anthropicUsage(usage: AnthropicPayload['usage']): CompletionResponse['usage'] {
  if (!usage) return undefined
  const input =
    (usage.input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0)
  const output = usage.output_tokens ?? 0
  if (!input && !output) return undefined
  return {
    promptTokens: input,
    completionTokens: output,
    totalTokens: input + output,
    ...(usage.cache_read_input_tokens !== undefined
      ? { cachedTokens: usage.cache_read_input_tokens }
      : {}),
    ...(usage.output_tokens_details?.thinking_tokens !== undefined
      ? { reasoningTokens: usage.output_tokens_details.thinking_tokens }
      : {}),
  }
}

function textFromContent(content: AnthropicPayload['content']): string {
  if (typeof content === 'string') return content
  return (content ?? [])
    .filter((item) => item.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text)
    .join('')
}

function reasoningFromContent(content: AnthropicPayload['content']): string | undefined {
  if (typeof content === 'string') return undefined
  const reasoning = (content ?? [])
    .filter((item) => item.type === 'thinking' && typeof item.thinking === 'string')
    .map((item) => item.thinking)
    .join('')
  return reasoning || undefined
}

function thinkingDisabled(thinking: LlmThinkingSettings | undefined): boolean {
  return !thinking || thinking.mode === 'off'
}

function thinkingBudget(thinking: LlmThinkingSettings | undefined): number | undefined {
  if (!thinking || thinking.mode !== 'on') return undefined
  if (!thinking.budgetTokens || thinking.budgetTokens <= 0) return undefined
  return Math.max(1024, Math.round(thinking.budgetTokens))
}

function thinkingEffort(thinking: LlmThinkingSettings | undefined): string | undefined {
  if (!thinking || thinking.mode === 'off' || thinking.effort === 'default') return undefined
  if (thinking.effort === 'none' || thinking.effort === 'minimal') return undefined
  return thinking.effort
}

function applyThinking(
  body: Record<string, unknown>,
  thinking: LlmThinkingSettings | undefined,
): void {
  if (!thinking || thinking.mode === 'auto') return
  if (thinking.mode === 'off') {
    body.thinking = { type: 'disabled' }
    return
  }
  const budget = thinkingBudget(thinking)
  body.thinking = budget
    ? { type: 'enabled', budget_tokens: budget }
    : { type: 'adaptive', display: thinking.display }
}

export function createAnthropicCompatibleProvider(
  options: AnthropicCompatibleOptions,
): AnthropicCompatibleProvider {
  return new AnthropicCompatibleProvider(options)
}
