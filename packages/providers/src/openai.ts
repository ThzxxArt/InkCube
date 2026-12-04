import { InkError } from '@inkcube/contract'
import {
  modelIds,
  trimBaseUrl,
  type BaseProviderOptions,
  type CompletionRequest,
  type CompletionResponse,
  type ProviderTransport,
} from './types.js'

export interface OpenAICompatibleOptions extends BaseProviderOptions {
  /** chat = /v1/chat/completions；responses = /v1/responses（GPT 新接口） */
  mode?: 'chat' | 'responses'
}

interface ChatPayload {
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

interface ResponsesPayload {
  output_text?: string
  output?: Array<{
    content?: Array<{ type?: string; text?: string }>
  }>
  status?: string
  incomplete_details?: { reason?: string }
  usage?: {
    input_tokens?: number
    output_tokens?: number
    total_tokens?: number
  }
  error?: { message?: string }
}

export class OpenAICompatibleProvider implements ProviderTransport {
  protected readonly apiKey: string
  protected readonly baseUrl: string
  protected readonly fetchImpl: typeof fetch
  private readonly mode: 'chat' | 'responses'
  private readonly extraHeaders: Record<string, string>

  constructor(options: OpenAICompatibleOptions) {
    this.apiKey = options.apiKey
    this.baseUrl = trimBaseUrl(options.baseUrl ?? 'https://api.openai.com/v1')
    this.fetchImpl = options.fetchImpl ?? fetch
    this.mode = options.mode ?? 'chat'
    this.extraHeaders = options.headers ?? {}
  }

  protected headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.apiKey}`,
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
    return this.mode === 'responses' ? this.completeResponses(request) : this.completeChat(request)
  }

  private async completeChat(request: CompletionRequest): Promise<CompletionResponse> {
    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      signal: request.signal,
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        temperature: request.temperature,
        max_tokens: request.maxTokens,
        stream: false,
      }),
    })
    await this.assertOk(response)
    const payload = (await response.json()) as ChatPayload
    if (payload.error?.message) throw new InkError('INK_LLM_UNAVAILABLE', payload.error.message)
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

  private async completeResponses(request: CompletionRequest): Promise<CompletionResponse> {
    const response = await this.fetchImpl(`${this.baseUrl}/responses`, {
      method: 'POST',
      headers: this.headers(),
      signal: request.signal,
      body: JSON.stringify({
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
        temperature: request.temperature,
        max_output_tokens: request.maxTokens,
      }),
    })
    await this.assertOk(response)
    const payload = (await response.json()) as ResponsesPayload
    if (payload.error?.message) throw new InkError('INK_LLM_UNAVAILABLE', payload.error.message)
    const text =
      payload.output_text ??
      (payload.output ?? [])
        .flatMap((item) => item.content ?? [])
        .filter((item) => item.type === 'output_text' && typeof item.text === 'string')
        .map((item) => item.text)
        .join('')
    if (!text.trim()) throw new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容')
    return {
      text,
      finishReason: payload.incomplete_details?.reason ?? payload.status ?? null,
      usage: payload.usage
        ? {
            promptTokens: payload.usage.input_tokens ?? 0,
            completionTokens: payload.usage.output_tokens ?? 0,
            totalTokens:
              payload.usage.total_tokens ??
              (payload.usage.input_tokens ?? 0) + (payload.usage.output_tokens ?? 0),
          }
        : undefined,
    }
  }

  private async assertOk(response: Response): Promise<void> {
    if (response.status === 401) throw new InkError('INK_LLM_AUTH_FAILED')
    if (!response.ok) {
      throw new InkError('INK_LLM_UNAVAILABLE', `模型调用失败：${response.status}`)
    }
  }
}

export type DeepSeekProviderOptions = BaseProviderOptions

export class DeepSeekProvider extends OpenAICompatibleProvider {
  constructor(options: DeepSeekProviderOptions) {
    super({ ...options, baseUrl: options.baseUrl ?? 'https://api.deepseek.com', mode: 'chat' })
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
