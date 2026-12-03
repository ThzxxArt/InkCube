import { InkError } from '@inkcube/contract'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface CompletionRequest {
  model: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
}

export interface CompletionResponse {
  text: string
  finishReason: string | null
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
}

export interface DeepSeekProviderOptions {
  apiKey: string
  baseUrl?: string
  fetchImpl?: typeof fetch
}

interface ChatCompletionPayload {
  choices?: Array<{
    message?: { content?: string | null }
    finish_reason?: string | null
  }>
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
  }
  error?: { message?: string }
}

export class DeepSeekProvider {
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch

  constructor(options: DeepSeekProviderOptions) {
    this.apiKey = options.apiKey
    this.baseUrl = (options.baseUrl ?? 'https://api.deepseek.com').replace(/\/$/, '')
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.apiKey}`,
    }
  }

  async listModels(): Promise<string[]> {
    const response = await this.fetchImpl(`${this.baseUrl}/models`, {
      headers: this.headers(),
    })
    if (response.status === 401) throw new InkError('INK_LLM_AUTH_FAILED')
    if (!response.ok)
      throw new InkError('INK_LLM_UNAVAILABLE', `模型列表请求失败：${response.status}`)
    const payload = (await response.json()) as { data?: Array<{ id?: string }> }
    return (payload.data ?? [])
      .map((item) => item.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        temperature: request.temperature,
        max_tokens: request.maxTokens,
        stream: false,
      }),
    })

    if (response.status === 401) throw new InkError('INK_LLM_AUTH_FAILED')
    if (!response.ok) {
      throw new InkError('INK_LLM_UNAVAILABLE', `模型调用失败：${response.status}`)
    }

    const payload = (await response.json()) as ChatCompletionPayload
    if (payload.error?.message) {
      throw new InkError('INK_LLM_UNAVAILABLE', payload.error.message)
    }

    const choice = payload.choices?.[0]
    const text = choice?.message?.content ?? ''
    if (!text.trim()) throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容')

    return {
      text,
      finishReason: choice?.finish_reason ?? null,
      usage: payload.usage
        ? {
            promptTokens: payload.usage.prompt_tokens ?? 0,
            completionTokens: payload.usage.completion_tokens ?? 0,
            totalTokens: payload.usage.total_tokens ?? 0,
          }
        : undefined,
    }
  }
}

export function createDeepSeekProvider(options: DeepSeekProviderOptions): DeepSeekProvider {
  return new DeepSeekProvider(options)
}
