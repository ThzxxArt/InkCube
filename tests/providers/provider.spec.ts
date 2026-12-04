import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { DeepSeekProvider, createDeepSeekProvider } from '@inkcube/providers'

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function provider(fetchImpl: typeof fetch): DeepSeekProvider {
  return new DeepSeekProvider({
    apiKey: 'sk-test',
    baseUrl: 'https://api.deepseek.com/',
    fetchImpl,
  })
}

describe('DeepSeek provider', () => {
  it('complete 解析文本、finishReason 与 usage', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return response({
        choices: [{ message: { content: '你好' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      })
    }) as unknown as typeof fetch
    const result = await provider(fake).complete({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.7,
      maxTokens: 100,
    })
    expect(result.text).toBe('你好')
    expect(result.finishReason).toBe('stop')
    expect(result.usage?.totalTokens).toBe(14)
    expect(calls[0]?.url).toBe('https://api.deepseek.com/chat/completions')
    const headers = calls[0]?.init?.headers as Record<string, string>
    expect(headers.authorization).toContain('Bearer')
  })

  it('listModels 过滤空 id', async () => {
    const fake = (async () =>
      response({ data: [{ id: 'a' }, { id: '' }, {}] })) as unknown as typeof fetch
    expect(await provider(fake).listModels()).toEqual(['a'])
  })

  it('401 / 500 / error payload 映射错误码', async () => {
    await expect(
      provider((async () => response({}, 401)) as unknown as typeof fetch).complete({
        model: 'x',
        messages: [],
      }),
    ).rejects.toMatchObject({ code: 'INK_LLM_AUTH_FAILED' })
    await expect(
      provider((async () => response({}, 500)) as unknown as typeof fetch).complete({
        model: 'x',
        messages: [],
      }),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
    await expect(
      provider((async () =>
        response({ error: { message: 'bad' } })) as unknown as typeof fetch).complete({
        model: 'x',
        messages: [],
      }),
    ).rejects.toBeInstanceOf(InkError)
  })

  it('空内容判为截断', async () => {
    const fake = (async () =>
      response({ choices: [{ message: { content: '   ' } }] })) as unknown as typeof fetch
    await expect(provider(fake).complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      code: 'INK_LLM_OUTPUT_TRUNCATED',
    })
  })

  it('DeepSeek Responses 使用 reasoning.effort 与 max_output_tokens', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const provider = new DeepSeekProvider({
      apiKey: 'x',
      mode: 'responses',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return response({ output_text: 'ok', status: 'completed' })
      }) as unknown as typeof fetch,
    })
    await provider.complete({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 64,
      thinking: {
        mode: 'off',
        effort: 'default',
        budgetTokens: null,
        display: 'summarized',
      },
    })
    expect(calls[0]?.url).toBe('https://api.deepseek.com/responses')
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      model: 'deepseek-flash',
      max_output_tokens: 64,
      reasoning: { effort: 'none' },
    })
  })

  it('listModels 的 401/500', async () => {
    await expect(
      provider((async () => response({}, 401)) as unknown as typeof fetch).listModels(),
    ).rejects.toMatchObject({ code: 'INK_LLM_AUTH_FAILED' })
    await expect(
      provider((async () => response({}, 500)) as unknown as typeof fetch).listModels(),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
  })

  it('空 data、缺 usage / finishReason / choice 的默认值', async () => {
    const emptyModels = (async () => response({})) as unknown as typeof fetch
    expect(await provider(emptyModels).listModels()).toEqual([])
    const noUsage = (async () =>
      response({ choices: [{ message: { content: 'x' } }] })) as unknown as typeof fetch
    const result = await provider(noUsage).complete({ model: 'x', messages: [] })
    expect(result.finishReason).toBeNull()
    expect(result.usage).toBeUndefined()

    const emptyError = (async () =>
      response({ error: {}, choices: [{ message: { content: 'ok' } }] })) as unknown as typeof fetch
    expect((await provider(emptyError).complete({ model: 'x', messages: [] })).text).toBe('ok')
  })

  it('不传 fetchImpl 时使用全局 fetch', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () =>
      response({ choices: [{ message: { content: 'global' } }] })) as typeof fetch
    try {
      const result = await new DeepSeekProvider({ apiKey: 'x' }).complete({
        model: 'x',
        messages: [],
      })
      expect(result.text).toBe('global')
    } finally {
      globalThis.fetch = original
    }
  })

  it('工厂函数', () => {
    expect(createDeepSeekProvider({ apiKey: 'x' })).toBeInstanceOf(DeepSeekProvider)
  })
})
