import { InkError } from '@inkcube/contract'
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
    kind === 'catalog' ? (policy.catalogTimeoutMs ?? 30_000) : (policy.timeoutMs ?? 0)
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
        return withBodyIdleTimeout(response, bodyIdleTimeout(timeoutMs))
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
        throw new InkError(
          'INK_LLM_UNAVAILABLE',
          `模型请求失败：${error instanceof Error ? error.message : String(error)}`,
          { attempts },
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

function bodyIdleTimeout(timeoutMs: number): number {
  // 请求总超时可能很长；正文空闲超过 2 分钟仍未收到数据就视为挂死。
  return timeoutMs > 0 ? Math.min(timeoutMs, 120_000) : 120_000
}

/**
 * 响应头已返回但正文不结束时，`fetchWithRetry` 的 header timeout 已经失效。
 * 这里用流式空闲计时器包住 body：任意 chunk 都会重置计时，超时则 error。
 */
function withBodyIdleTimeout(response: Response, idleMs: number): Response {
  if (!response.body || idleMs <= 0) return response
  let timer: NodeJS.Timeout | undefined
  let streamController: TransformStreamDefaultController<Uint8Array> | undefined
  const clear = (): void => {
    if (timer) clearTimeout(timer)
    timer = undefined
  }
  const reset = (): void => {
    clear()
    timer = setTimeout(() => {
      streamController?.error(
        new InkError('INK_LLM_UNAVAILABLE', `模型响应体读取超时（${idleMs}ms 无数据）`, { idleMs }),
      )
    }, idleMs)
    timer.unref?.()
  }
  const transform = new TransformStream<Uint8Array, Uint8Array>({
    start(controller) {
      streamController = controller
      reset()
    },
    transform(chunk, controller) {
      reset()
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
    timer.unref?.()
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
