import { InkError } from '@inkcube/contract'
import { AnthropicCompatibleProvider } from './anthropic.js'
import { OpenAICompatibleProvider } from './openai.js'
import {
  modelIds,
  trimBaseUrl,
  type BaseProviderOptions,
  type CompletionRequest,
  type CompletionResponse,
  type ProviderTransport,
} from './types.js'

export type OpenCodeFamily = 'openai' | 'openai-responses' | 'anthropic'

export interface OpenCodeProviderOptions extends BaseProviderOptions {
  family?: OpenCodeFamily
  apiVersion?: string
  modelsUrl?: string
  /** 兼容网关的输出上限字段；OpenAI Chat 默认 max_tokens */
  maxTokensField?: 'max_tokens' | 'max_completion_tokens'
  /** OpenCode Go 要求的稳定会话 ID；缺省时按 provider 实例生成 */
  sessionId?: string
}

function createSessionId(): string {
  const value = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
  return `ses_${value.replace(/-/gu, '').slice(0, 26)}`
}

const DEFAULT_BASE_URLS: Record<OpenCodeFamily, string> = {
  openai: 'https://opencode.ai/inference/openai/v1',
  'openai-responses': 'https://opencode.ai/inference/openai/v1',
  anthropic: 'https://opencode.ai/inference/anthropic/v1',
}

/**
 * OpenCode Inference API：
 * - openai: /inference/openai/v1/chat/completions
 * - openai-responses: /inference/openai/v1/responses
 * - anthropic: /inference/anthropic/v1/messages
 * 模型列表统一走 /inference/v1/models。
 */
export class OpenCodeProvider implements ProviderTransport {
  readonly family: OpenCodeFamily
  readonly sessionId: string
  private readonly delegate: ProviderTransport
  private readonly apiKey: string
  private readonly fetchImpl: typeof fetch
  private readonly modelsUrl: string
  private readonly extraHeaders: Record<string, string>

  constructor(options: OpenCodeProviderOptions) {
    this.family = options.family ?? 'openai'
    this.apiKey = options.apiKey
    this.fetchImpl = options.fetchImpl ?? fetch
    this.modelsUrl = trimBaseUrl(options.modelsUrl ?? 'https://opencode.ai/inference/v1/models')
    this.sessionId = options.sessionId ?? createSessionId()
    this.extraHeaders = {
      ...options.headers,
      'x-opencode-session': this.sessionId,
    }
    const baseUrl = trimBaseUrl(options.baseUrl ?? DEFAULT_BASE_URLS[this.family])
    this.delegate =
      this.family === 'anthropic'
        ? new AnthropicCompatibleProvider({
            apiKey: options.apiKey,
            baseUrl,
            fetchImpl: options.fetchImpl,
            headers: this.extraHeaders,
            apiVersion: options.apiVersion,
            authScheme: 'bearer',
          })
        : new OpenAICompatibleProvider({
            apiKey: options.apiKey,
            baseUrl,
            fetchImpl: options.fetchImpl,
            headers: this.extraHeaders,
            mode: this.family === 'openai-responses' ? 'responses' : 'chat',
            maxTokensField: options.maxTokensField ?? 'max_tokens',
          })
  }

  async listModels(): Promise<string[]> {
    const response = await this.fetchImpl(this.modelsUrl, {
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        ...this.extraHeaders,
      },
    })
    if (response.status === 401) throw new InkError('INK_LLM_AUTH_FAILED')
    if (!response.ok) {
      throw new InkError('INK_LLM_UNAVAILABLE', `模型列表请求失败：${response.status}`)
    }
    return modelIds(await response.json())
  }

  complete(request: CompletionRequest): Promise<CompletionResponse> {
    return this.delegate.complete(request)
  }
}

export function createOpenCodeProvider(options: OpenCodeProviderOptions): OpenCodeProvider {
  return new OpenCodeProvider(options)
}
