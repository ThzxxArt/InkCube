import type { LlmThinkingSettings } from '@inkcube/contract'
import { InkError } from '@inkcube/contract'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ProviderDelta {
  type: 'text' | 'reasoning'
  text: string
}

export interface CompletionRequest {
  model: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
  /** 使用 SSE；显式 false 时即使提供 onDelta 也必须走非流式。 */
  stream?: boolean
  /** 思考/推理控制；auto 表示不发送，交给提供商默认值 */
  thinking?: LlmThinkingSettings
  /** false 时不发送 effort（只保留 none 关闭）；用于无推理分级的模型 */
  includeEffort?: boolean
  /**
   * 稳定前缀缓存标识；OpenAI 兼容网关会用它改善缓存路由。
   * 只包含项目与角色，不包含章号/正文，保证同书跨章一致。
   */
  cacheKey?: string
  /** 结构化阶段启用 JSON 输出约束；Markdown 正文阶段不要开启。 */
  jsonMode?: boolean
  onDelta?: (event: ProviderDelta) => void
}

export interface CompletionResponse {
  text: string
  reasoning?: string
  finishReason: string | null
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
    reasoningTokens?: number
    cachedTokens?: number
  }
}

export interface ProviderModelInfo {
  id: string
  type?: string
  context?: number
  maxOutput?: number
  supportsTools?: boolean
  supportsJson?: boolean
  supportsThinking?: boolean
  reasoningEfforts?: string[]
  price?: {
    inputPerMTok: number
    outputPerMTok: number
    /** 目录未返回缓存价时缺省，合并本地能力配置时再回退。 */
    cacheHitPerMTok?: number
  }
}

export interface ProviderTransport {
  listModels(): Promise<string[]>
  /** 可选的实时能力目录；无法从 /models 获取时为 undefined */
  listModelCatalog?(): Promise<ProviderModelInfo[]>
  complete(request: CompletionRequest): Promise<CompletionResponse>
}

export interface BaseProviderOptions {
  apiKey: string
  baseUrl?: string
  fetchImpl?: typeof fetch
  headers?: Record<string, string>
  /** 显式模型目录 URL；留空时按 Base URL 自动推导并回退 */
  modelsUrl?: string
  /** 认证头覆盖；缺省按 provider 默认（Bearer 或 x-api-key） */
  auth?: ProviderAuthOptions
  /** 超时、重试与退避策略；缺省不重试、不超时（由调用方统一配置） */
  requestPolicy?: ProviderRequestPolicy
}

export interface ProviderAuthOptions {
  scheme?: 'bearer' | 'api-key' | 'none'
  header?: string
  prefix?: string
}

export interface ProviderRequestPolicy {
  timeoutMs?: number
  catalogTimeoutMs?: number
  maxRetries?: number
  retryDelayMs?: number
}

export interface SseEvent {
  event: string | null
  data: string
}

export function trimBaseUrl(value: string): string {
  return value.replace(/\/+$/u, '')
}

/**
 * 只有显式 stream=false 才保证非流式。
 * 兼容旧调用：stream 缺省且提供 onDelta 时仍视为流式。
 */
export function useStreamingTransport(
  request: Pick<CompletionRequest, 'stream' | 'onDelta'>,
): boolean {
  return request.stream ?? request.onDelta !== undefined
}

export function modelIds(payload: unknown): string[] {
  const data = (payload as { data?: unknown }).data
  if (!Array.isArray(data)) return []
  return data
    .map((item) =>
      item && typeof item === 'object' ? String((item as { id?: unknown }).id ?? '') : '',
    )
    .filter((id) => id.length > 0)
}

/**
 * 逐帧读取 SSE。只按空行分帧，块内 data: 多行按规范用换行拼接；
 * 注释、ping 与空 data 会被忽略。
 */
export async function consumeSse(
  response: Response,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  if (!response.body) {
    throw new InkError('INK_LLM_UNAVAILABLE', '流式响应缺少 body')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  // 统一把 CRLF / CR / LF 归一化为 LF 后再按空行分帧；跨 chunk 的 \r\n
  // 需要把尾部 \r 留到下一块再判断，否则会把一个换行误拆成两个空行。
  let buffer = ''
  let carry = ''
  const appendNormalized = (text: string): void => {
    const combined = carry + text
    carry = ''
    let normalized = combined.replace(/\r\n|\r/gu, '\n')
    if (combined.endsWith('\r')) {
      normalized = normalized.slice(0, -1)
      carry = '\r'
    }
    buffer += normalized
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      appendNormalized(decoder.decode(value, { stream: true }))
      for (;;) {
        const boundary = buffer.indexOf('\n\n')
        if (boundary < 0) break
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        emitFrame(frame, onEvent)
      }
    }
    appendNormalized(decoder.decode())
    if (carry) {
      buffer += '\n'
      carry = ''
    }
    if (buffer.trim()) emitFrame(buffer, onEvent)
  } catch (error) {
    // 业务回调（例如流内 error 帧）抛错时必须主动取消响应体；
    // 只 releaseLock 会把连接留在半开状态，长会话里逐渐耗尽连接池。
    await reader.cancel().catch(() => undefined)
    throw error
  } finally {
    reader.releaseLock()
  }
}

function emitFrame(frame: string, onEvent: (event: SseEvent) => void): void {
  const lines = frame.split(/\r\n|\n|\r/u)
  let event: string | null = null
  const data: string[] = []
  for (const line of lines) {
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) {
      event = line.slice(6).trim() || null
    } else if (line.startsWith('data:')) {
      data.push(line.slice(5).replace(/^ /u, ''))
    }
  }
  if (data.length > 0) onEvent({ event, data: data.join('\n') })
}

export function applyReasoningEffort(
  thinking: LlmThinkingSettings | undefined,
  fallback?: string,
): string | undefined {
  if (!thinking) return fallback
  if (thinking.effort !== 'default') return thinking.effort
  return fallback
}
