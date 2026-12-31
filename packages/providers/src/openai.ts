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
  type CompletionRequest,
  type CompletionResponse,
  type ProviderModelInfo,
  type ProviderTransport,
} from './types.js'

export interface OpenAICompatibleOptions extends BaseProviderOptions {
  /** chat = /v1/chat/completions；responses = /v1/responses */
  mode?: 'chat' | 'responses'
  /**
   * openai：reasoning_effort / reasoning.effort，max_completion_tokens；
   * deepseek：额外发送 thinking.type，并继续使用 max_tokens。
   */
  style?: 'openai' | 'deepseek'
  /** 兼容网关使用的输出上限字段；默认按 style 选择 */
  maxTokensField?: 'max_tokens' | 'max_completion_tokens'
}

interface ChatPayload {
  choices?: Array<{
    message?: {
      content?: string | null
      reasoning_content?: string | null
      reasoning?: string | null
    }
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      reasoning?: string | null
    }
    finish_reason?: string | null
  }>
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
    prompt_tokens_details?: { cached_tokens?: number }
    /** DeepSeek 兼容字段：缓存命中/未命中的输入 token。 */
    prompt_cache_hit_tokens?: number
    prompt_cache_miss_tokens?: number
    completion_tokens_details?: { reasoning_tokens?: number }
  }
  error?: { message?: string }
}

interface ResponsesPayload {
  output_text?: string
  output?: Array<{
    type?: string
    content?: Array<{ type?: string; text?: string }>
    summary?: Array<{ type?: string; text?: string }>
  }>
  status?: string
  incomplete_details?: { reason?: string }
  usage?: {
    input_tokens?: number
    output_tokens?: number
    total_tokens?: number
    input_tokens_details?: { cached_tokens?: number }
    output_tokens_details?: { reasoning_tokens?: number }
  }
  error?: { message?: string }
}

export class OpenAICompatibleProvider implements ProviderTransport {
  protected readonly baseUrl: string
  protected readonly fetchImpl: typeof fetch
  private readonly mode: 'chat' | 'responses'
  private readonly style: 'openai' | 'deepseek'
  private readonly maxTokensField: 'max_tokens' | 'max_completion_tokens'
  private readonly catalogUrls: string[]
  private readonly extraHeaders: Record<string, string>
  private readonly authHeaders: Record<string, string>
  private readonly requestPolicy: BaseProviderOptions['requestPolicy']

  constructor(options: OpenAICompatibleOptions) {
    this.baseUrl = trimBaseUrl(options.baseUrl ?? 'https://api.openai.com/v1')
    this.fetchImpl = options.fetchImpl ?? fetch
    this.mode = options.mode ?? 'chat'
    this.style = options.style ?? 'openai'
    this.maxTokensField =
      options.maxTokensField ?? (this.style === 'deepseek' ? 'max_tokens' : 'max_completion_tokens')
    this.catalogUrls = modelCatalogUrls(this.baseUrl, options.modelsUrl)
    this.extraHeaders = options.headers ?? {}
    this.authHeaders = resolveAuthHeaders(options.auth, options.apiKey, {
      scheme: 'bearer',
      bearerHeader: 'authorization',
      apiKeyHeader: 'api-key',
    })
    this.requestPolicy = options.requestPolicy
  }

  protected headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      ...this.authHeaders,
      ...this.extraHeaders,
    }
  }

  async listModels(): Promise<string[]> {
    return (await this.listModelCatalog()).map((model) => model.id)
  }

  async listModelCatalog(): Promise<ProviderModelInfo[]> {
    return parseModelCatalogPayload(await this.fetchModelsPayload())
  }

  protected async fetchModelsPayload(): Promise<unknown> {
    let lastStatus = 0
    for (const url of this.catalogUrls) {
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
      if (response.ok) return readProviderJson<unknown>(response, '模型列表响应')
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
    return this.mode === 'responses' ? this.completeResponses(request) : this.completeChat(request)
  }

  private async completeChat(request: CompletionRequest): Promise<CompletionResponse> {
    const stream = useStreamingTransport(request)
    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages,
      stream,
    }
    if (this.style === 'deepseek') {
      if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens
    } else if (request.maxTokens !== undefined) {
      body[this.maxTokensField] = request.maxTokens
    }
    if (request.temperature !== undefined && shouldSendTemperature(request.thinking)) {
      body.temperature = request.temperature
    }
    const effort =
      request.includeEffort === false
        ? request.thinking?.mode === 'off'
          ? 'none'
          : undefined
        : reasoningEffort(request.thinking)
    if (effort) body.reasoning_effort = effort
    if (this.style === 'deepseek') {
      const thinking = deepSeekThinking(request.thinking)
      if (thinking) body.thinking = thinking
    }
    // OpenAI 自动前缀缓存按内容匹配；prompt_cache_key 只用于改善网关路由，
    // 不改变缓存语义。DeepSeek 自带上下文缓存，不发送该字段。
    if (request.cacheKey && this.style !== 'deepseek') {
      body.prompt_cache_key = request.cacheKey
    }
    if (request.jsonMode) body.response_format = { type: 'json_object' }
    if (stream) body.stream_options = { include_usage: true }

    const response = await fetchWithRetry(
      this.fetchImpl,
      `${this.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: this.headers(),
        signal: request.signal,
        body: JSON.stringify(body),
      },
      this.requestPolicy,
      'completion',
    )
    await this.assertOk(response)
    if (stream) return this.readChatStream(response, request)
    const payload = await readProviderJson<ChatPayload>(response, '模型响应')
    return this.finishChatPayload(payload, request)
  }

  private finishChatPayload(payload: ChatPayload, request: CompletionRequest): CompletionResponse {
    if (payload.error?.message) throw new InkError('INK_LLM_UNAVAILABLE', payload.error.message)
    const choice = payload.choices?.[0]
    const text = choice?.message?.content ?? ''
    const reasoning = choice?.message?.reasoning_content ?? choice?.message?.reasoning ?? undefined
    if (!text.trim()) {
      throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容', {
        finishReason: choice?.finish_reason ?? null,
        reasoningChars: (reasoning ?? '').length,
        usage: payload.usage ? mapChatUsage(payload.usage) : null,
      })
    }
    // 非流式也回放一次聚合增量，界面不需要区分 transport 就能显示完成内容。
    if (reasoning) request.onDelta?.({ type: 'reasoning', text: reasoning })
    request.onDelta?.({ type: 'text', text })
    return {
      text,
      reasoning,
      finishReason: choice?.finish_reason ?? null,
      usage: payload.usage ? mapChatUsage(payload.usage) : undefined,
    }
  }

  private async readChatStream(
    response: Response,
    request: CompletionRequest,
  ): Promise<CompletionResponse> {
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (!contentType.includes('text/event-stream')) {
      const payload = await readProviderJson<ChatPayload>(response, '模型响应')
      return this.finishChatPayload(payload, request)
    }
    let text = ''
    let reasoning = ''
    let finishReason: string | null = null
    let sawDone = false
    let usage: CompletionResponse['usage']
    await consumeSse(response, ({ data }) => {
      if (!data) return
      if (data === '[DONE]') {
        sawDone = true
        return
      }
      const payload = parseSseJson<ChatPayload>(data)
      if (payload?.error?.message) {
        throw new InkError('INK_LLM_UNAVAILABLE', payload.error.message)
      }
      const choice = payload?.choices?.[0]
      const delta = choice?.delta
      const content = delta?.content ?? ''
      const reasoningDelta = delta?.reasoning_content ?? delta?.reasoning ?? ''
      if (content) {
        text += content
        request.onDelta?.({ type: 'text', text: content })
      }
      if (reasoningDelta) {
        reasoning += reasoningDelta
        request.onDelta?.({ type: 'reasoning', text: reasoningDelta })
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason
      if (payload?.usage) usage = mapChatUsage(payload.usage)
    })
    if (text.trim() && !sawDone && !finishReason) {
      throw new InkError('INK_LLM_UNAVAILABLE', '模型流式响应提前中断：未收到结束标记', {
        textChars: text.length,
        reasoningChars: reasoning.length,
        usage: usage ?? null,
      })
    }
    if (!text.trim()) {
      throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容', {
        finishReason,
        reasoningChars: reasoning.length,
        usage: usage ?? null,
      })
    }
    return { text, reasoning: reasoning || undefined, finishReason, usage }
  }

  private async completeResponses(request: CompletionRequest): Promise<CompletionResponse> {
    const stream = useStreamingTransport(request)
    const body: Record<string, unknown> = {
      model: request.model,
      input: request.messages.map((message) => ({
        role: message.role,
        content: [
          {
            type: message.role === 'assistant' ? 'output_text' : 'input_text',
            text: message.content,
          },
        ],
      })),
      stream,
    }
    if (request.maxTokens !== undefined) body.max_output_tokens = request.maxTokens
    if (request.temperature !== undefined && shouldSendTemperature(request.thinking)) {
      body.temperature = request.temperature
    }
    const effort =
      request.includeEffort === false
        ? request.thinking?.mode === 'off'
          ? 'none'
          : undefined
        : reasoningEffort(request.thinking)
    if (effort) body.reasoning = { effort }
    if (this.style === 'deepseek' && request.thinking?.mode === 'off' && !effort) {
      body.reasoning = { effort: 'none' }
    }
    if (request.cacheKey && this.style !== 'deepseek') {
      body.prompt_cache_key = request.cacheKey
    }
    if (request.jsonMode) {
      // Responses API 的结构化输出约束放在 text.format；不支持的网关会忽略。
      body.text = { format: { type: 'json_object' } }
    }

    const response = await fetchWithRetry(
      this.fetchImpl,
      `${this.baseUrl}/responses`,
      {
        method: 'POST',
        headers: this.headers(),
        signal: request.signal,
        body: JSON.stringify(body),
      },
      this.requestPolicy,
      'completion',
    )
    await this.assertOk(response)
    if (stream) return this.readResponsesStream(response, request)
    const payload = await readProviderJson<ResponsesPayload>(response, '模型响应')
    const parsed = parseResponsesPayload(payload)
    if (parsed.reasoning) request.onDelta?.({ type: 'reasoning', text: parsed.reasoning })
    request.onDelta?.({ type: 'text', text: parsed.text })
    return parsed
  }

  private async readResponsesStream(
    response: Response,
    request: CompletionRequest,
  ): Promise<CompletionResponse> {
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (!contentType.includes('text/event-stream')) {
      const payload = await readProviderJson<ResponsesPayload>(response, '模型响应')
      const parsed = parseResponsesPayload(payload)
      if (parsed.reasoning) request.onDelta?.({ type: 'reasoning', text: parsed.reasoning })
      request.onDelta?.({ type: 'text', text: parsed.text })
      return parsed
    }
    let text = ''
    let reasoning = ''
    let refusal = ''
    let sawTextDelta = false
    let sawReasoningDelta = false
    let sawTerminal = false
    let final: ResponsesPayload | undefined
    await consumeSse(response, ({ data, event }) => {
      if (!data || data === '[DONE]') return
      const payload = parseSseJson<Record<string, unknown>>(data)
      if (!payload) return
      const type = String(payload.type ?? event ?? '')
      if (type === 'error') {
        const message = (payload.error as { message?: string } | undefined)?.message
        throw new InkError('INK_LLM_UNAVAILABLE', message ?? '流式响应错误')
      }
      if (type === 'response.output_text.delta') {
        const delta = typeof payload.delta === 'string' ? payload.delta : ''
        if (delta) {
          sawTextDelta = true
          text += delta
          request.onDelta?.({ type: 'text', text: delta })
        }
        return
      }
      // 某些网关只发送 done 事件而不发送 delta；按内容块逐个 done 累积，
      // 已有 delta 时不重复追加。多个 done 片段不能丢掉后续内容。
      if (type === 'response.output_text.done') {
        const doneText = typeof payload.text === 'string' ? payload.text : ''
        if (!sawTextDelta && doneText) {
          text += doneText
          request.onDelta?.({ type: 'text', text: doneText })
        }
        return
      }
      if (type === 'response.refusal.delta') {
        const delta = typeof payload.delta === 'string' ? payload.delta : ''
        refusal += delta
        return
      }
      if (
        type === 'response.reasoning_text.delta' ||
        type === 'response.reasoning_summary_text.delta'
      ) {
        const delta = typeof payload.delta === 'string' ? payload.delta : ''
        if (delta) {
          sawReasoningDelta = true
          reasoning += delta
          request.onDelta?.({ type: 'reasoning', text: delta })
        }
        return
      }
      if (
        type === 'response.reasoning_text.done' ||
        type === 'response.reasoning_summary_text.done'
      ) {
        const doneReasoning = typeof payload.text === 'string' ? payload.text : ''
        if (!sawReasoningDelta && doneReasoning) {
          reasoning += doneReasoning
          request.onDelta?.({ type: 'reasoning', text: doneReasoning })
        }
        return
      }
      if (
        type === 'response.completed' ||
        type === 'response.incomplete' ||
        type === 'response.failed'
      ) {
        sawTerminal = true
        final = (payload.response as ResponsesPayload | undefined) ?? (payload as ResponsesPayload)
      }
    })
    if (text.trim() && !sawTerminal) {
      throw new InkError('INK_LLM_UNAVAILABLE', '模型流式响应提前中断：未收到结束事件', {
        textChars: text.length,
        reasoningChars: reasoning.length,
      })
    }
    if (final?.error?.message) throw new InkError('INK_LLM_UNAVAILABLE', final.error.message)
    if (!text.trim() && refusal.trim()) {
      throw new InkError('INK_LLM_UNAVAILABLE', `模型拒绝回答：${refusal.trim().slice(0, 200)}`)
    }
    const parsed = final ? parseResponsesPayload(final, false) : undefined
    if (!text.trim() && parsed?.text) text = parsed.text
    if (!reasoning && parsed?.reasoning) reasoning = parsed.reasoning
    if (!text.trim()) {
      throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容', {
        usage: parsed?.usage ?? null,
      })
    }
    return {
      text,
      reasoning: reasoning || undefined,
      finishReason: parsed?.finishReason ?? final?.status ?? null,
      usage: parsed?.usage,
    }
  }

  private async assertOk(response: Response): Promise<void> {
    if (response.status === 401) {
      await cancelBody(response)
      throw new InkError('INK_LLM_AUTH_FAILED')
    }
    if (!response.ok) {
      const detail = await responseErrorDetail(response)
      throw providerHttpError(response.status, detail)
    }
  }
}

export type DeepSeekProviderOptions = BaseProviderOptions & {
  mode?: 'chat' | 'responses'
}

export class DeepSeekProvider extends OpenAICompatibleProvider {
  constructor(options: DeepSeekProviderOptions) {
    super({
      ...options,
      baseUrl: options.baseUrl ?? 'https://api.deepseek.com',
      mode: options.mode ?? 'chat',
      style: 'deepseek',
    })
  }
}

export function createOpenAICompatibleProvider(
  options: OpenAICompatibleOptions,
): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider(options)
}

export function createDeepSeekProvider(options: DeepSeekProviderOptions): DeepSeekProvider {
  return new DeepSeekProvider(options)
}

function shouldSendTemperature(thinking: LlmThinkingSettings | undefined): boolean {
  // OpenAI 推理模型在推理开启时拒绝 temperature；DeepSeek 会忽略它。
  // 只要思考模式明确关闭（无论 effort 字段是否保留旧值），就应当发送 temperature。
  if (!thinking) return true
  return thinking.mode === 'off'
}

function reasoningEffort(thinking: LlmThinkingSettings | undefined): string | undefined {
  if (!thinking) return undefined
  if (thinking.mode === 'off') return 'none'
  if (thinking.effort !== 'default') return thinking.effort
  // 兼容只认 reasoning_effort、不认 thinking 对象的 OpenAI 兼容网关。
  if (thinking.mode === 'on') return 'high'
  return undefined
}

function deepSeekThinking(thinking: LlmThinkingSettings | undefined): { type: string } | undefined {
  if (!thinking || thinking.mode === 'auto') return undefined
  return { type: thinking.mode === 'off' ? 'disabled' : 'enabled' }
}

function mapChatUsage(payload: NonNullable<ChatPayload['usage']>): CompletionResponse['usage'] {
  const prompt = payload.prompt_tokens ?? 0
  const completion = payload.completion_tokens ?? 0
  const cachedTokens =
    payload.prompt_tokens_details?.cached_tokens ?? payload.prompt_cache_hit_tokens
  return {
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: payload.total_tokens ?? prompt + completion,
    ...(cachedTokens !== undefined ? { cachedTokens } : {}),
    ...(payload.completion_tokens_details?.reasoning_tokens !== undefined
      ? { reasoningTokens: payload.completion_tokens_details.reasoning_tokens }
      : {}),
  }
}

function parseResponsesPayload(payload: ResponsesPayload, requireText = true): CompletionResponse {
  if (payload.error?.message) throw new InkError('INK_LLM_UNAVAILABLE', payload.error.message)
  const text =
    payload.output_text ??
    (payload.output ?? [])
      .flatMap((item) => item.content ?? [])
      .filter((item) => item.type === 'output_text' && typeof item.text === 'string')
      .map((item) => item.text)
      .join('')
  const reasoning = (payload.output ?? [])
    .filter((item) => item.type === 'reasoning')
    .flatMap((item) => [...(item.summary ?? []), ...(item.content ?? [])])
    .map((item) => item.text)
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .join('')
  const input = payload.usage?.input_tokens ?? 0
  const output = payload.usage?.output_tokens ?? 0
  const usage: CompletionResponse['usage'] = payload.usage
    ? {
        promptTokens: input,
        completionTokens: output,
        totalTokens: payload.usage.total_tokens ?? input + output,
        ...(payload.usage.input_tokens_details?.cached_tokens !== undefined
          ? { cachedTokens: payload.usage.input_tokens_details.cached_tokens }
          : {}),
        ...(payload.usage.output_tokens_details?.reasoning_tokens !== undefined
          ? { reasoningTokens: payload.usage.output_tokens_details.reasoning_tokens }
          : {}),
      }
    : undefined
  if (requireText && !text.trim()) {
    throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容', { usage: usage ?? null })
  }
  return {
    text,
    reasoning: reasoning || undefined,
    finishReason: payload.incomplete_details?.reason ?? payload.status ?? null,
    usage,
  }
}

function parseSseJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T
  } catch {
    return null
  }
}
