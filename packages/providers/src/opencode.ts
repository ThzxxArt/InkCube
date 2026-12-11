import { InkError } from '@inkcube/contract'
import { AnthropicCompatibleProvider } from './anthropic.js'
import { parseModelCatalogPayload } from './catalog.js'
import { OpenAICompatibleProvider } from './openai.js'
import { cancelBody, fetchWithRetry, resolveAuthHeaders, responseErrorDetail } from './request.js'
import {
  modelIds,
  trimBaseUrl,
  type BaseProviderOptions,
  type CompletionRequest,
  type CompletionResponse,
  type ProviderModelInfo,
  type ProviderTransport,
} from './types.js'

export type OpenCodeFamily = 'openai' | 'openai-responses' | 'anthropic'

export interface OpenCodeProviderOptions extends BaseProviderOptions {
  family?: OpenCodeFamily
  apiVersion?: string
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
 * - Go: /inference/go/{openai,anthropic}/v1/...
 * 模型列表从 Base URL 推导：Go 走 /inference/go/v1/models，普通推理走 /inference/v1/models。
 */
export class OpenCodeProvider implements ProviderTransport {
  readonly family: OpenCodeFamily
  readonly sessionId: string
  private readonly delegate: ProviderTransport
  private readonly fetchImpl: typeof fetch
  private readonly modelsUrl: string
  private readonly extraHeaders: Record<string, string>
  private readonly authHeaders: Record<string, string>
  private readonly requestPolicy: BaseProviderOptions['requestPolicy']

  constructor(options: OpenCodeProviderOptions) {
    this.family = options.family ?? 'openai'
    this.fetchImpl = options.fetchImpl ?? fetch
    this.sessionId = options.sessionId ?? createSessionId()
    this.requestPolicy = options.requestPolicy
    this.extraHeaders = {
      ...options.headers,
      'x-opencode-session': this.sessionId,
    }
    this.authHeaders = resolveAuthHeaders(options.auth, options.apiKey, {
      scheme: 'bearer',
      bearerHeader: 'authorization',
      apiKeyHeader: 'api-key',
    })
    const baseUrl = trimBaseUrl(options.baseUrl ?? DEFAULT_BASE_URLS[this.family])
    this.modelsUrl = trimBaseUrl(options.modelsUrl ?? deriveModelsUrl(baseUrl))
    const delegateAuth =
      options.auth ?? (this.family === 'anthropic' ? { scheme: 'bearer' as const } : undefined)
    this.delegate =
      this.family === 'anthropic'
        ? new AnthropicCompatibleProvider({
            apiKey: options.apiKey,
            baseUrl,
            fetchImpl: options.fetchImpl,
            headers: this.extraHeaders,
            auth: delegateAuth,
            apiVersion: options.apiVersion,
            requestPolicy: options.requestPolicy,
          })
        : new OpenAICompatibleProvider({
            apiKey: options.apiKey,
            baseUrl,
            fetchImpl: options.fetchImpl,
            headers: this.extraHeaders,
            auth: delegateAuth,
            mode: this.family === 'openai-responses' ? 'responses' : 'chat',
            maxTokensField: options.maxTokensField ?? 'max_tokens',
            requestPolicy: options.requestPolicy,
          })
  }

  async listModels(): Promise<string[]> {
    return modelIds(await this.fetchModelsPayload())
  }

  /** 读取 /models 的实时能力元数据；无法解析时抛出，由调用方回退到 listModels。 */
  async listModelCatalog(): Promise<ProviderModelInfo[]> {
    return parseModelCatalogPayload(await this.fetchModelsPayload())
  }

  complete(request: CompletionRequest): Promise<CompletionResponse> {
    return this.delegate.complete(request)
  }

  private async fetchModelsPayload(): Promise<unknown> {
    const response = await fetchWithRetry(
      this.fetchImpl,
      this.modelsUrl,
      {
        headers: {
          ...this.authHeaders,
          ...this.extraHeaders,
        },
      },
      this.requestPolicy,
      'catalog',
    )
    if (response.status === 401) {
      await cancelBody(response)
      throw new InkError('INK_LLM_AUTH_FAILED')
    }
    if (!response.ok) {
      const detail = await responseErrorDetail(response)
      throw new InkError(
        'INK_LLM_UNAVAILABLE',
        detail
          ? `模型列表请求失败：${response.status} ${detail}`
          : `模型列表请求失败：${response.status}`,
      )
    }
    return response.json()
  }
}

export function createOpenCodeProvider(options: OpenCodeProviderOptions): OpenCodeProvider {
  return new OpenCodeProvider(options)
}

/** 从 OpenAI/Anthropic 接口族的 Base URL 推导模型目录地址。 */
export function deriveModelsUrl(baseUrl: string): string {
  const trimmed = trimBaseUrl(baseUrl)
  try {
    const url = new URL(trimmed)
    if (
      url.hostname === 'opencode.ai' &&
      /\/inference\/(?:go\/)?(?:openai|anthropic)\/v1$/u.test(url.pathname)
    ) {
      url.pathname = url.pathname.replace(
        /\/inference\/(go\/)?(?:openai|anthropic)\/v1$/u,
        '/inference/$1v1/models',
      )
      url.search = ''
      url.hash = ''
      return url.toString()
    }
    if (!/\/models$/u.test(url.pathname)) {
      url.pathname = `${url.pathname.replace(/\/+$/u, '')}/models`
    }
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    return `${trimmed}/models`
  }
}
