import { describe, expect, it } from 'vitest'
import {
  AnthropicCompatibleProvider,
  OpenAICompatibleProvider,
  fetchWithRetry,
} from '@inkcube/providers'

function json(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

describe('provider request resilience', () => {
  it('响应头已返回但正文永远不结束时，按空闲超时失败', async () => {
    const hanging = (async () =>
      new Response(
        new ReadableStream({
          start() {
            // 故意不 enqueue / close，模拟服务端握手后挂死。
          },
        }),
        { status: 200 },
      )) as typeof fetch
    const response = await fetchWithRetry(
      hanging,
      'https://example.test/chat',
      {},
      { timeoutMs: 50 },
    )
    await expect(response.text()).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
    })
  })

  it('retries 5xx and then succeeds', async () => {
    let calls = 0
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-test',
      baseUrl: 'https://llm.example/v1',
      requestPolicy: { maxRetries: 2, retryDelayMs: 1 },
      fetchImpl: (async () => {
        calls += 1
        if (calls < 3) return json({ error: { message: 'busy' } }, 503)
        return json({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] })
      }) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'demo',
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(result.text).toBe('ok')
    expect(calls).toBe(3)
  })

  it('does not retry auth or client errors', async () => {
    let calls = 0
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-test',
      requestPolicy: { maxRetries: 3, retryDelayMs: 1 },
      fetchImpl: (async () => {
        calls += 1
        return json({ error: { message: 'unauthorized' } }, 401)
      }) as typeof fetch,
    })
    await expect(
      provider.complete({ model: 'demo', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toMatchObject({ code: 'INK_LLM_AUTH_FAILED' })
    expect(calls).toBe(1)
  })

  it('non-2xx 响应先取消 body 再抛错，避免悬挂连接', async () => {
    let cancelled = false
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-test',
      requestPolicy: { maxRetries: 0, retryDelayMs: 1 },
      fetchImpl: (async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('error'))
              // 保持打开，模拟服务端错误响应体未结束；cancel 必须被调用。
            },
            cancel() {
              cancelled = true
            },
          }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        )) as typeof fetch,
    })
    await expect(
      provider.complete({ model: 'demo', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
    expect(cancelled).toBe(true)
  })

  it('respects Retry-After on 429', async () => {
    let calls = 0
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-test',
      requestPolicy: { maxRetries: 1, retryDelayMs: 5000 },
      fetchImpl: (async () => {
        calls += 1
        if (calls === 1) return json({ error: { message: 'rate' } }, 429, { 'retry-after': '0' })
        return json({ choices: [{ message: { content: 'ok' } }] })
      }) as typeof fetch,
    })
    const started = Date.now()
    expect(
      (
        await provider.complete({
          model: 'demo',
          messages: [{ role: 'user', content: 'hi' }],
        })
      ).text,
    ).toBe('ok')
    expect(calls).toBe(2)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('times out hanging responses and reports attempts', async () => {
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-test',
      requestPolicy: { timeoutMs: 20, maxRetries: 0 },
      fetchImpl: ((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'))
          })
        })
      }) as typeof fetch,
    })
    await expect(
      provider.complete({ model: 'demo', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
      message: expect.stringContaining('模型请求超时'),
    })
  })

  it('aborts immediately when the caller signal is already aborted', async () => {
    let calls = 0
    const controller = new AbortController()
    controller.abort()
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-test',
      fetchImpl: (async () => {
        calls += 1
        return json({ choices: [{ message: { content: 'ok' } }] })
      }) as typeof fetch,
    })
    await expect(
      provider.complete({
        model: 'demo',
        messages: [{ role: 'user', content: 'hi' }],
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toBe(0)
  })

  it('propagates caller aborts while a request is in flight', async () => {
    const controller = new AbortController()
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-test',
      fetchImpl: ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        })) as typeof fetch,
    })
    const pending = provider.complete({
      model: 'demo',
      messages: [{ role: 'user', content: 'hi' }],
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 10)
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('retries network errors and then reports a stable failure', async () => {
    let calls = 0
    await expect(
      fetchWithRetry(
        (async () => {
          calls += 1
          throw new Error('ECONNRESET')
        }) as typeof fetch,
        'https://llm.example/v1/chat/completions',
        {},
        { maxRetries: 2, retryDelayMs: 1 },
      ),
    ).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
      message: expect.stringContaining('ECONNRESET'),
    })
    expect(calls).toBe(3)
  })

  it('retries a timeout before giving up', async () => {
    let calls = 0
    await expect(
      fetchWithRetry(
        ((_url: string, init?: RequestInit) => {
          calls += 1
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            )
          })
        }) as typeof fetch,
        'https://llm.example/v1/chat/completions',
        {},
        { timeoutMs: 10, maxRetries: 1, retryDelayMs: 1 },
      ),
    ).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
      message: expect.stringContaining('已尝试 2 次'),
    })
    expect(calls).toBe(2)
  })

  it('parses Retry-After HTTP dates and aborts during retry sleeps', async () => {
    let calls = 0
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-test',
      requestPolicy: { maxRetries: 1, retryDelayMs: 1 },
      fetchImpl: (async () => {
        calls += 1
        if (calls === 1) {
          return json({ error: { message: 'rate' } }, 429, {
            'retry-after': new Date(Date.now() + 20).toUTCString(),
          })
        }
        return json({ choices: [{ message: { content: 'ok' } }] })
      }) as typeof fetch,
    })
    expect(
      (
        await provider.complete({
          model: 'demo',
          messages: [{ role: 'user', content: 'hi' }],
        })
      ).text,
    ).toBe('ok')

    const controller = new AbortController()
    await expect(
      fetchWithRetry(
        (async () => {
          controller.abort()
          return json({}, 500)
        }) as typeof fetch,
        'https://llm.example/v1/chat/completions',
        { signal: controller.signal },
        { maxRetries: 1, retryDelayMs: 1000 },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' })

    const duringTimer = new AbortController()
    const pending = fetchWithRetry(
      (async () => json({}, 500)) as typeof fetch,
      'https://llm.example/v1/chat/completions',
      { signal: duringTimer.signal },
      { maxRetries: 1, retryDelayMs: 1000 },
    )
    setTimeout(() => duringTimer.abort(), 5)
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('cancels retry bodies that have already been consumed', async () => {
    let calls = 0
    const body = new ReadableStream({
      cancel() {
        throw new Error('already gone')
      },
    })
    await expect(
      fetchWithRetry(
        (async () => {
          calls += 1
          if (calls === 1) return new Response(body, { status: 503 })
          return json({ choices: [{ message: { content: 'ok' } }] })
        }) as typeof fetch,
        'https://llm.example/v1/chat/completions',
        {},
        { maxRetries: 1, retryDelayMs: 1 },
      ),
    ).resolves.toBeInstanceOf(Response)
    expect(calls).toBe(2)
  })

  it('supports custom auth headers and no-auth local endpoints', async () => {
    const calls: Array<Record<string, string>> = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'local-key',
      auth: { scheme: 'api-key', header: 'api-key', prefix: '' },
      fetchImpl: (async (_url: string, init?: RequestInit) => {
        calls.push(init?.headers as Record<string, string>)
        return json({ choices: [{ message: { content: 'ok' } }] })
      }) as typeof fetch,
    })
    await provider.complete({ model: 'demo', messages: [] })
    expect(calls[0]).toMatchObject({ 'api-key': 'local-key' })
    expect(calls[0]?.authorization).toBeUndefined()

    const anthropicCalls: Array<Record<string, string>> = []
    const anthropic = new AnthropicCompatibleProvider({
      apiKey: '',
      auth: { scheme: 'none' },
      fetchImpl: (async (_url: string, init?: RequestInit) => {
        anthropicCalls.push(init?.headers as Record<string, string>)
        return json({ content: [{ type: 'text', text: 'ok' }] })
      }) as typeof fetch,
    })
    await anthropic.complete({ model: 'local', messages: [], maxTokens: 8 })
    expect(anthropicCalls[0]?.['x-api-key']).toBeUndefined()
    expect(anthropicCalls[0]?.authorization).toBeUndefined()
  })

  it('fetchWithRetry surfaces catalog timeouts separately', async () => {
    const controller = new AbortController()
    const promise = fetchWithRetry(
      ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        })) as typeof fetch,
      'https://llm.example/v1/models',
      { signal: controller.signal },
      { catalogTimeoutMs: 12, maxRetries: 0 },
      'catalog',
    )
    await expect(promise).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
  })
})
