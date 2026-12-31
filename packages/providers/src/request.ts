import { DEFAULT_LLM_CATALOG_TIMEOUT_MS, InkError } from '@inkcube/contract'
import type { ProviderAuthOptions, ProviderRequestPolicy } from './types.js'

const RETRYABLE_STATUS = new Set([408, 409, 425, 429])
const MAX_RETRY_DELAY_MS = 15_000

export function retryableStatus(status: number): boolean {
  return RETRYABLE_STATUS.has(status) || status >= 500
}

export function resolveAuthHeaders(
  auth: ProviderAuthOptions | undefined,
  apiKey: string,
  defaults: {
    scheme: 'bearer' | 'api-key'
    bearerHeader?: string
    apiKeyHeader?: string
  },
): Record<string, string> {
  if (auth?.scheme === 'none') return {}
  const scheme = auth?.scheme ?? defaults.scheme
  const header =
    auth?.header?.trim() ||
    (scheme === 'bearer'
      ? (defaults.bearerHeader ?? 'authorization')
      : (defaults.apiKeyHeader ?? 'api-key'))
  const prefix = auth?.prefix ?? (scheme === 'bearer' ? 'Bearer ' : '')
  return { [header]: `${prefix}${apiKey}` }
}

/**
 * 统一 fetch 策略：连接/响应头超时、瞬时错误重试、Retry-After、外部中止。
 *
 * 超时只覆盖 fetch 返回响应头之前；流式正文读取仍由 request.signal 控制。
 * 只有网络错误、408/409/425/429/5xx 会重试；401/403/400/404 等立即返回。
 */
export async function fetchWithRetry(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  policy: ProviderRequestPolicy = {},
  kind: 'completion' | 'catalog' = 'completion',
): Promise<Response> {
  const timeoutMs =
    kind === 'catalog'
      ? (policy.catalogTimeoutMs ?? DEFAULT_LLM_CATALOG_TIMEOUT_MS)
      : (policy.timeoutMs ?? 0)
  const maxRetries = Math.max(0, policy.maxRetries ?? 0)
  const baseDelay = Math.max(0, policy.retryDelayMs ?? 500)
  const externalSignal = init.signal
  const attempts = maxRetries + 1

  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (externalSignal?.aborted) throw abortError()
    const timeoutController = new AbortController()
    let timedOut = false
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true
            timeoutController.abort()
          }, timeoutMs)
        : undefined
    timer?.unref?.()
    const signal = externalSignal
      ? AbortSignal.any([externalSignal, timeoutController.signal])
      : timeoutController.signal

    try {
      const response = await fetchImpl(url, { ...init, signal })
      if (timer) clearTimeout(timer)
      if (!retryableStatus(response.status) || attempt >= maxRetries) {
        return withBodyReadTimeout(
          response,
          responseBodyIdleTimeout(response.headers.get('content-type'), timeoutMs),
          (response.headers.get('content-type') ?? '').toLowerCase().includes('text/event-stream'),
        )
      }
      await cancelBody(response)
      await sleep(retryDelay(attempt, baseDelay, response), externalSignal)
    } catch (error) {
      if (timer) clearTimeout(timer)
      lastError = error
      if (externalSignal?.aborted) throw abortError()
      if (attempt >= maxRetries) {
        if (timedOut) {
          throw new InkError(
            'INK_LLM_UNAVAILABLE',
            `模型请求超时（${timeoutMs}ms，已尝试 ${attempts} 次）`,
            { timeoutMs, attempts },
          )
        }
        if (error instanceof InkError) throw error
        const cause = (error as { cause?: { code?: unknown; message?: unknown } } | null)?.cause
        const causeCode = typeof cause?.code === 'string' ? cause.code : ''
        const causeMessage = typeof cause?.message === 'string' ? cause.message : ''
        const causeDetail = [causeCode, causeMessage].filter(Boolean).join(' / ')
        throw new InkError(
          'INK_LLM_UNAVAILABLE',
          `模型请求失败：${error instanceof Error ? error.message : String(error)}${
            causeDetail ? `（${causeDetail}）` : ''
          }`,
          { attempts, ...(causeDetail ? { cause: causeDetail } : {}) },
        )
      }
      await sleep(retryDelay(attempt, baseDelay), externalSignal)
    }
  }
  throw lastError instanceof InkError
    ? lastError
    : new InkError('INK_LLM_UNAVAILABLE', '模型请求失败', { attempts })
}

function retryDelay(attempt: number, baseDelay: number, response?: Response): number {
  const header = response?.headers.get('retry-after')
  if (header) {
    const seconds = Number(header)
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(MAX_RETRY_DELAY_MS, Math.round(seconds * 1000))
    }
    const at = Date.parse(header)
    if (Number.isFinite(at)) {
      return Math.min(MAX_RETRY_DELAY_MS, Math.max(0, at - Date.now()))
    }
  }
  return Math.min(MAX_RETRY_DELAY_MS, baseDelay * 2 ** attempt)
}

/**
 * 正文空闲超时。
 *
 * SSE 每个推理/正文增量都会重置计时，2 分钟没有数据可以视为连接挂死；
 * 非流式响应可能在响应头返回后长时间只思考不发送正文，不能套用 2 分钟，
 * 否则 `effort=max` 的长推理会被误杀。非流式使用请求总超时（桌面/CLI 默认 45 分钟）。
 */
export function responseBodyIdleTimeout(contentType: string | null, timeoutMs: number): number {
  const streaming = (contentType ?? '').toLowerCase().includes('text/event-stream')
  if (timeoutMs <= 0) return streaming ? 120_000 : 0
  return streaming ? Math.min(timeoutMs, 120_000) : timeoutMs
}

const MAX_ERROR_DETAIL = 600
const ERROR_DETAIL_TIMEOUT_MS = 500

/**
 * 读取非 2xx 响应的可行动错误摘要。
 *
 * 只用于诊断：优先 error.message，其次截断后的纯文本；不读取/回显请求头，
 * 因此不会把 API Key 写进错误或轨迹。响应体最多读取 600 字符，并且最多
 * 等待 500ms；错误响应体不结束时主动 cancel，避免诊断逻辑把连接挂死。
 */
export async function responseErrorDetail(response: Response): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      void reader.cancel().catch(() => undefined)
      resolve()
    }, ERROR_DETAIL_TIMEOUT_MS)
    timer.unref?.()
  })
  try {
    for (;;) {
      const read = reader.read()
      const { done, value } = await Promise.race([
        read,
        deadline.then(() => ({ done: true as const, value: undefined })),
      ])
      if (done) break
      if (value) raw += decoder.decode(value, { stream: true })
      if (raw.length >= MAX_ERROR_DETAIL) break
    }
  } catch {
    // 错误响应体读取失败时保留已读片段。
  } finally {
    if (timer) clearTimeout(timer)
    await reader.cancel().catch(() => undefined)
    try {
      reader.releaseLock()
    } catch {
      // 仍有未结算的 read 时释放锁会抛错；连接已 cancel，不影响诊断。
    }
  }
  const text = (raw + decoder.decode()).slice(0, MAX_ERROR_DETAIL).trim()
  if (!text) return ''
  try {
    const parsed = JSON.parse(text) as {
      error?: { message?: unknown; code?: unknown; type?: unknown }
      message?: unknown
    }
    const message =
      typeof parsed.error?.message === 'string'
        ? parsed.error.message
        : typeof parsed.message === 'string'
          ? parsed.message
          : ''
    const code =
      typeof parsed.error?.code === 'string'
        ? parsed.error.code
        : typeof parsed.error?.type === 'string'
          ? parsed.error.type
          : ''
    const detail = [message, code && !message.includes(code) ? `(${code})` : '']
      .filter(Boolean)
      .join(' ')
    if (detail) return detail.slice(0, MAX_ERROR_DETAIL)
  } catch {
    // 非 JSON 错误页按纯文本返回。
  }
  return text.replace(/\s+/gu, ' ').slice(0, MAX_ERROR_DETAIL)
}

/**
 * 响应头已返回但正文不结束时，`fetchWithRetry` 的 header timeout 已经失效。
 * SSE 使用空闲计时器：任意 chunk 都会重置计时，超时则 error；
 * 非流式使用覆盖整个响应体读取的总超时，慢速滴流不能无限续命。
 */
function withBodyReadTimeout(
  response: Response,
  timeoutMs: number,
  resetOnChunk: boolean,
): Response {
  if (!response.body || timeoutMs <= 0) return response
  let timer: NodeJS.Timeout | undefined
  let streamController: TransformStreamDefaultController<Uint8Array> | undefined
  const clear = (): void => {
    if (timer) clearTimeout(timer)
    timer = undefined
  }
  const startTimer = (): void => {
    clear()
    timer = setTimeout(() => {
      streamController?.error(
        new InkError(
          'INK_LLM_UNAVAILABLE',
          resetOnChunk
            ? `模型响应体读取超时（${timeoutMs}ms 无数据）`
            : `模型响应体读取超时（${timeoutMs}ms）`,
          { idleMs: timeoutMs, streaming: resetOnChunk },
        ),
      )
    }, timeoutMs)
    timer.unref?.()
  }
  const transform = new TransformStream<Uint8Array, Uint8Array>({
    start(controller) {
      streamController = controller
      startTimer()
    },
    transform(chunk, controller) {
      if (resetOnChunk) startTimer()
      controller.enqueue(chunk)
    },
    flush: clear,
    cancel: clear,
  })
  return new Response(response.body.pipeThrough(transform), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

export async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel()
  } catch {
    // 响应体已经释放或被网关断开；重试不依赖它。
  }
}

/** 非 2xx 响应统一错误分类：403 鉴权、上下文超限与其余不可用错误。 */
export function providerHttpError(
  status: number,
  detail: string,
  prefix = '模型调用失败',
): InkError {
  const message = detail ? `${prefix}：${status} ${detail}` : `${prefix}：${status}`
  const lower = detail.toLowerCase()
  const contextOverflow =
    [400, 413, 422].includes(status) &&
    /(context[_ ]length|maximum context|context window|too many tokens|token limit|prompt is too long|exceed.*context|context.*exceed)/u.test(
      lower,
    )
  if (contextOverflow) return new InkError('INK_LLM_CONTEXT_OVERFLOW', message, { status })
  if (status === 401 || status === 403) {
    return new InkError('INK_LLM_AUTH_FAILED', message, { status })
  }
  return new InkError('INK_LLM_UNAVAILABLE', message, { status })
}

/** 读取 2xx JSON 响应体；网关错误页/空 body 统一收敛为可重试的 InkError。 */
export async function readProviderJson<T>(response: Response, label = '模型响应'): Promise<T> {
  let raw: string
  try {
    raw = await response.text()
  } catch (error) {
    throw new InkError('INK_LLM_UNAVAILABLE', `${label}读取失败`, {
      status: response.status,
      cause: error instanceof Error ? error.message : String(error),
    })
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (!raw.trim()) {
    throw new InkError('INK_LLM_UNAVAILABLE', `${label}为空（HTTP ${response.status}）`, {
      status: response.status,
      contentType,
    })
  }
  try {
    return JSON.parse(raw) as T
  } catch {
    throw new InkError('INK_LLM_UNAVAILABLE', `${label}不是有效 JSON（HTTP ${response.status}）`, {
      status: response.status,
      contentType,
      preview: raw.slice(0, 160).replace(/\s+/gu, ' '),
    })
  }
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    // 退避计时必须保持进程存活；unref 会让只有重试任务的 CLI 直接退出。
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function abortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError')
}
