import { InkError } from '@inkcube/contract'
import {
  modelIds,
  trimBaseUrl,
  type BaseProviderOptions,
  type ChatMessage,
  type CompletionRequest,
  type CompletionResponse,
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
  content?: Array<{ type?: string; text?: string }> | string
  stop_reason?: string | null
  usage?: {
    input_tokens?: number
    output_tokens?: number
  }
  error?: { message?: string }
}

export class AnthropicCompatibleProvider implements ProviderTransport {
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly apiVersion: string
  private readonly authScheme: 'x-api-key' | 'bearer'
  private readonly sendSampling: boolean
  private readonly extraHeaders: Record<string, string>

  constructor(options: AnthropicCompatibleOptions) {
    this.apiKey = options.apiKey
    this.baseUrl = trimBaseUrl(options.baseUrl ?? 'https://api.anthropic.com/v1')
    this.fetchImpl = options.fetchImpl ?? fetch
    this.apiVersion = options.apiVersion ?? '2026-10-21'
    this.authScheme = options.authScheme ?? 'x-api-key'
    this.sendSampling = options.sendSampling ?? false
    this.extraHeaders = options.headers ?? {}
  }

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      'anthropic-version': this.apiVersion,
      ...(this.authScheme === 'bearer'
        ? { authorization: `Bearer ${this.apiKey}` }
        : { 'x-api-key': this.apiKey }),
      ...this.extraHeaders,
    }
  }

  async listModels(): Promise<string[]> {
    const response = await this.fetchImpl(`${this.baseUrl}/models`, {
      headers: this.headers(),
    })
    if (response.status === 401) throw new InkError('INK_LLM_AUTH_FAILED')
    if (!response.ok) {
      throw new InkError('INK_LLM_UNAVAILABLE', `模型列表请求失败：${response.status}`)
    }
    return modelIds(await response.json())
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const system = request.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n')
    const messages = request.messages
      .filter((message) => message.role !== 'system')
      .map((message: ChatMessage) => ({ role: message.role, content: message.content }))
    const body: Record<string, unknown> = {
      model: request.model,
      max_tokens: request.maxTokens ?? 4096,
      messages,
    }
    if (system) body.system = system
    if (this.sendSampling && request.temperature !== undefined) {
      body.temperature = request.temperature
    }

    const response = await this.fetchImpl(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: this.headers(),
      signal: request.signal,
      body: JSON.stringify(body),
    })
    if (response.status === 401) throw new InkError('INK_LLM_AUTH_FAILED')
    if (!response.ok) {
      throw new InkError('INK_LLM_UNAVAILABLE', `模型调用失败：${response.status}`)
    }
    const payload = (await response.json()) as AnthropicPayload
    if (payload.error?.message) throw new InkError('INK_LLM_UNAVAILABLE', payload.error.message)
    const text =
      typeof payload.content === 'string'
        ? payload.content
        : (payload.content ?? [])
            .filter((item) => item.type === 'text' && typeof item.text === 'string')
            .map((item) => item.text)
            .join('')
    if (!text.trim()) throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容')
    const input = payload.usage?.input_tokens ?? 0
    const output = payload.usage?.output_tokens ?? 0
    return {
      text,
      finishReason: payload.stop_reason ?? null,
      usage: payload.usage
        ? {
            promptTokens: input,
            completionTokens: output,
            totalTokens: input + output,
          }
        : undefined,
    }
  }
}

export function createAnthropicCompatibleProvider(
  options: AnthropicCompatibleOptions,
): AnthropicCompatibleProvider {
  return new AnthropicCompatibleProvider(options)
}
