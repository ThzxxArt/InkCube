import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  AnthropicCompatibleProvider,
  OpenAICompatibleProvider,
  mergeModelCatalog,
  parseModelInfo,
  providerHttpError,
  readProviderJson,
} from '@inkcube/providers'

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function sse(frames: string[], status = 200): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const frame of frames) controller.enqueue(encoder.encode(frame))
        controller.close()
      },
    }),
    { status, headers: { 'content-type': 'text/event-stream' } },
  )
}

const messages = [{ role: 'user' as const, content: 'hi' }]

describe('provider stream / HTTP / JSON hardening', () => {
  it('Chat 流提前 EOF 且没有结束标记时拒绝半截正文', async () => {
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      fetchImpl: (async () =>
        sse([
          'data: {"choices":[{"delta":{"content":"半截正文"},"finish_reason":null}]}\n\n',
        ])) as typeof fetch,
    })
    await expect(provider.complete({ model: 'm', messages, stream: true })).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
    })
  })

  it('Responses / Anthropic 流提前 EOF 时拒绝半截正文', async () => {
    const responses = new OpenAICompatibleProvider({
      apiKey: 'x',
      mode: 'responses',
      fetchImpl: (async () =>
        sse([
          'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"半截"}\n\n',
        ])) as typeof fetch,
    })
    await expect(responses.complete({ model: 'm', messages, stream: true })).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
    })
    const anthropic = new AnthropicCompatibleProvider({
      apiKey: 'x',
      fetchImpl: (async () =>
        sse([
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"半截"}}\n\n',
        ])) as typeof fetch,
    })
    await expect(anthropic.complete({ model: 'm', messages, stream: true })).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
    })
  })

  it('流式请求遇到非 SSE JSON 响应时回退解析正文', async () => {
    const chat = new OpenAICompatibleProvider({
      apiKey: 'x',
      fetchImpl: (async () =>
        json({
          choices: [{ message: { content: '回退' }, finish_reason: 'stop' }],
        })) as typeof fetch,
    })
    expect((await chat.complete({ model: 'm', messages, stream: true })).text).toBe('回退')

    const responses = new OpenAICompatibleProvider({
      apiKey: 'x',
      mode: 'responses',
      fetchImpl: (async () => json({ output_text: '回退R', status: 'completed' })) as typeof fetch,
    })
    expect((await responses.complete({ model: 'm', messages, stream: true })).text).toBe('回退R')

    const anthropic = new AnthropicCompatibleProvider({
      apiKey: 'x',
      fetchImpl: (async () =>
        json({
          content: [{ type: 'text', text: '回退A' }],
          stop_reason: 'end_turn',
        })) as typeof fetch,
    })
    expect((await anthropic.complete({ model: 'm', messages, stream: true })).text).toBe('回退A')
  })

  it('HTTP 403 鉴权、上下文超限与非 JSON 200 响应分类', async () => {
    const auth = new OpenAICompatibleProvider({
      apiKey: 'x',
      fetchImpl: (async () => json({ error: { message: 'forbidden key' } }, 403)) as typeof fetch,
    })
    await expect(auth.complete({ model: 'm', messages })).rejects.toMatchObject({
      code: 'INK_LLM_AUTH_FAILED',
    })
    const overflow = new OpenAICompatibleProvider({
      apiKey: 'x',
      fetchImpl: (async () =>
        json({ error: { message: 'maximum context length exceeded' } }, 400)) as typeof fetch,
    })
    await expect(overflow.complete({ model: 'm', messages })).rejects.toMatchObject({
      code: 'INK_LLM_CONTEXT_OVERFLOW',
    })
    const badJson = new OpenAICompatibleProvider({
      apiKey: 'x',
      fetchImpl: (async () =>
        new Response('<html>gateway</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })) as typeof fetch,
    })
    await expect(badJson.complete({ model: 'm', messages })).rejects.toBeInstanceOf(InkError)
    expect(providerHttpError(500, 'boom').code).toBe('INK_LLM_UNAVAILABLE')
    const parsed = await readProviderJson<{ ok?: number }>(json({ ok: 1 }) as Response, '测试响应')
    expect(parsed.ok).toBe(1)
  })

  it('目录缺缓存价时回退本地缓存价，effort.supported=false 不推断支持思考', () => {
    const info = parseModelInfo({
      id: 'no-cache-price',
      cost: { text: { input: { price: 1 }, output: { price: 2 } } },
      capabilities: { effort: { supported: false } },
    })
    expect(info?.supportsThinking).toBeUndefined()
    expect(info?.price).toEqual({
      inputPerMTok: 7.2,
      outputPerMTok: 14.4,
    })
    const merged = mergeModelCatalog(
      [
        {
          id: 'no-cache-price',
          price: { inputPerMTok: 7.2, outputPerMTok: 14.4 },
        },
      ],
      [],
      () => ({
        id: 'no-cache-price',
        context: 100_000,
        maxOutput: 8000,
        supportsTools: true,
        supportsJson: true,
        supportsThinking: false,
        price: { inputPerMTok: 2, outputPerMTok: 8, cacheHitPerMTok: 0.04 },
      }),
    )
    expect(merged[0]?.price).toEqual({
      inputPerMTok: 7.2,
      outputPerMTok: 14.4,
      cacheHitPerMTok: 0.04,
    })
  })

  it('Anthropic 目录翻页保留 modelsUrl 的查询参数', async () => {
    const urls: string[] = []
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'x',
      modelsUrl: 'https://gateway.example/models?api-version=2026',
      fetchImpl: (async (url: string) => {
        urls.push(url)
        return urls.length === 1
          ? json({ data: [{ id: 'm1' }], has_more: true, last_id: 'cursor-1' })
          : json({ data: [{ id: 'm2' }], has_more: false })
      }) as typeof fetch,
    })
    const models = await provider.listModels()
    expect(models).toEqual(['m1', 'm2'])
    expect(urls[1]).toContain('api-version=2026')
    expect(urls[1]).toContain('after_id=cursor-1')
  })
})
