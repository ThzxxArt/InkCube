import { describe, expect, it } from 'vitest'
import {
  AnthropicCompatibleProvider,
  OpenAICompatibleProvider,
  OpenCodeProvider,
  createOpenAICompatibleProvider,
  createOpenCodeProvider,
} from '@inkcube/providers'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

interface Call {
  url: string
  init?: RequestInit
}

describe('OpenAI-compatible provider', () => {
  it('chat completions + custom base URL + custom headers', async () => {
    const calls: Call[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-openai',
      baseUrl: 'https://llm.example/v1/',
      headers: { 'x-tenant': 'ink' },
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({
          choices: [{ message: { content: '你好' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 },
        })
      }) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'gpt-test',
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.2,
      maxTokens: 64,
    })
    expect(result.text).toBe('你好')
    expect(result.usage?.totalTokens).toBe(10)
    expect(calls[0]?.url).toBe('https://llm.example/v1/chat/completions')
    const headers = calls[0]?.init?.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer sk-openai')
    expect(headers['x-tenant']).toBe('ink')
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      model: 'gpt-test',
      max_tokens: 64,
      temperature: 0.2,
      stream: false,
    })
  })

  it('responses mode parses output blocks and usage', async () => {
    const calls: Call[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk',
      baseUrl: 'https://api.openai.com/v1',
      mode: 'responses',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          output: [
            { content: [{ type: 'output_text', text: '第一段' }] },
            {
              content: [
                { type: 'reasoning', text: '忽略' },
                { type: 'output_text', text: '第二段' },
              ],
            },
          ],
          usage: { input_tokens: 12, output_tokens: 5 },
        })
      }) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'gpt-6.1-sol',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 32,
    })
    expect(result.text).toBe('第一段第二段')
    expect(result.finishReason).toBe('max_output_tokens')
    expect(result.usage).toEqual({ promptTokens: 12, completionTokens: 5, totalTokens: 17 })
    expect(calls[0]?.url).toBe('https://api.openai.com/v1/responses')
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      model: 'gpt-6.1-sol',
      max_output_tokens: 32,
    })
  })

  it('default base URL, missing choice/usage fields and factory', async () => {
    const calls: Call[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ choices: [{ message: { content: 'ok' } }], usage: {} })
      }) as typeof fetch,
    })
    const result = await provider.complete({ model: 'x', messages: [] })
    expect(result.text).toBe('ok')
    expect(result.usage).toEqual({ promptTokens: 0, completionTokens: 0, totalTokens: 0 })
    expect(calls[0]?.url).toBe('https://api.openai.com/v1/chat/completions')
    expect(createOpenAICompatibleProvider({ apiKey: 'x' })).toBeInstanceOf(OpenAICompatibleProvider)

    const noChoice = (async () => json({})) as typeof fetch
    await expect(
      new OpenAICompatibleProvider({ apiKey: 'x', fetchImpl: noChoice }).complete({
        model: 'x',
        messages: [],
      }),
    ).rejects.toMatchObject({ code: 'INK_LLM_OUTPUT_TRUNCATED' })
  })

  it('responses sparse payload branches', async () => {
    const make = (body: unknown) =>
      new OpenAICompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        mode: 'responses',
        fetchImpl: (async () => json(body)) as typeof fetch,
      })
    const textOnly = await make({
      output_text: 'x',
      usage: { input_tokens: 1 },
    }).complete({
      model: 'x',
      messages: [
        { role: 'system', content: 's' },
        { role: 'assistant', content: 'a' },
      ],
    })
    expect(textOnly.finishReason).toBeNull()
    expect(textOnly.usage?.totalTokens).toBe(1)

    const blocks = await make({
      output: [{ content: [{ type: 'output_text', text: 'y' }] }, {}],
      usage: { output_tokens: 2, total_tokens: 3 },
    }).complete({ model: 'x', messages: [] })
    expect(blocks.text).toBe('y')
    expect(blocks.usage).toEqual({ promptTokens: 0, completionTokens: 2, totalTokens: 3 })

    await expect(make({}).complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      code: 'INK_LLM_OUTPUT_TRUNCATED',
    })
    await expect(
      make({ error: { message: 'bad' } }).complete({ model: 'x', messages: [] }),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
  })

  it('responses auth / server errors', async () => {
    const make = (status: number) =>
      new OpenAICompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        mode: 'responses',
        fetchImpl: (async () => json({}, status)) as typeof fetch,
      })
    await expect(make(401).complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      code: 'INK_LLM_AUTH_FAILED',
    })
    await expect(make(500).complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
    })
  })

  it('auth / server / empty output / models', async () => {
    const make = (body: unknown, status = 200) =>
      new OpenAICompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        fetchImpl: (async () => json(body, status)) as typeof fetch,
      })
    await expect(make({}, 401).complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      code: 'INK_LLM_AUTH_FAILED',
    })
    await expect(make({}, 500).complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
    })
    await expect(
      make({ error: { message: 'bad' } }).complete({ model: 'x', messages: [] }),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
    await expect(
      make({ choices: [{ message: { content: ' ' } }] }).complete({ model: 'x', messages: [] }),
    ).rejects.toMatchObject({ code: 'INK_LLM_OUTPUT_TRUNCATED' })
    expect(await make({ data: [{ id: 'a' }, { id: '' }, {}] }).listModels()).toEqual(['a'])
  })
})

describe('Anthropic-compatible provider', () => {
  it('messages API headers, system split, no sampling by default', async () => {
    const calls: Call[] = []
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'sk-ant',
      baseUrl: 'https://api.anthropic.com/v1/',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({
          content: [
            { type: 'thinking', thinking: 'ignore' },
            { type: 'text', text: '你好' },
          ],
          stop_reason: 'end_turn',
          usage: { input_tokens: 10, output_tokens: 3 },
        })
      }) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'claude-opus-5-5',
      messages: [
        { role: 'system', content: '系统提示' },
        { role: 'user', content: 'hi' },
      ],
      maxTokens: 128,
      temperature: 0.9,
    })
    expect(result.text).toBe('你好')
    expect(result.finishReason).toBe('end_turn')
    expect(result.usage?.totalTokens).toBe(13)
    expect(calls[0]?.url).toBe('https://api.anthropic.com/v1/messages')
    const headers = calls[0]?.init?.headers as Record<string, string>
    expect(headers['x-api-key']).toBe('sk-ant')
    expect(headers['anthropic-version']).toBe('2026-10-21')
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 128,
      system: '系统提示',
    })
    expect(body.temperature).toBeUndefined()
  })

  it('bearer auth + legacy sampling + string content', async () => {
    const calls: Call[] = []
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'sk-compatible',
      baseUrl: 'https://gateway.example/anthropic',
      authScheme: 'bearer',
      sendSampling: true,
      apiVersion: '2025-01-01',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ content: 'plain', usage: { input_tokens: 1, output_tokens: 1 } })
      }) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'claude-legacy',
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.3,
    })
    expect(result.text).toBe('plain')
    const headers = calls[0]?.init?.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer sk-compatible')
    expect(headers['anthropic-version']).toBe('2025-01-01')
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>
    expect(body.max_tokens).toBe(4096)
    expect(body.temperature).toBe(0.3)
  })

  it('models + error branches', async () => {
    const make = (body: unknown, status = 200) =>
      new AnthropicCompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        fetchImpl: (async () => json(body, status)) as typeof fetch,
      })
    expect(await make({ data: [{ id: 'claude' }] }).listModels()).toEqual(['claude'])
    await expect(make({}, 401).listModels()).rejects.toMatchObject({
      code: 'INK_LLM_AUTH_FAILED',
    })
    await expect(make({}, 500).listModels()).rejects.toMatchObject({
      code: 'INK_LLM_UNAVAILABLE',
    })
    await expect(make({}, 401).complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      code: 'INK_LLM_AUTH_FAILED',
    })
    await expect(
      make({ error: { message: 'bad' } }).complete({ model: 'x', messages: [] }),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
    await expect(
      make({ content: [] }).complete({ model: 'x', messages: [] }),
    ).rejects.toMatchObject({ code: 'INK_LLM_OUTPUT_TRUNCATED' })
  })
})

describe('OpenCode provider', () => {
  it('openai family uses OpenCode inference endpoint', async () => {
    const calls: Call[] = []
    const provider = new OpenCodeProvider({
      apiKey: 'oc-key',
      family: 'openai',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        if (url.endsWith('/models')) return json({ data: [{ id: 'kimi-k3' }] })
        return json({ choices: [{ message: { content: 'oc' }, finish_reason: 'stop' }] })
      }) as typeof fetch,
    })
    expect(await provider.listModels()).toEqual(['kimi-k3'])
    expect((await provider.complete({ model: 'kimi-k3', messages: [] })).text).toBe('oc')
    expect(calls[0]?.url).toBe('https://opencode.ai/inference/v1/models')
    expect(calls[1]?.url).toBe('https://opencode.ai/inference/openai/v1/chat/completions')
    const headers = calls[1]?.init?.headers as Record<string, string>
    expect(headers['x-opencode-session']).toBe(provider.sessionId)
    expect(provider.sessionId).toMatch(/^ses_/u)
  })

  it('responses and anthropic families map to correct endpoints and auth', async () => {
    const calls: Call[] = []
    const responses = new OpenCodeProvider({
      apiKey: 'oc',
      family: 'openai-responses',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ output_text: 'resp', status: 'completed' })
      }) as typeof fetch,
    })
    expect((await responses.complete({ model: 'gpt', messages: [] })).text).toBe('resp')
    expect(calls[0]?.url).toBe('https://opencode.ai/inference/openai/v1/responses')

    const anthropic = new OpenCodeProvider({
      apiKey: 'oc',
      family: 'anthropic',
      sessionId: 'ses_custom',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ content: [{ type: 'text', text: 'claude' }] })
      }) as typeof fetch,
    })
    expect((await anthropic.complete({ model: 'claude', messages: [] })).text).toBe('claude')
    expect(calls[1]?.url).toBe('https://opencode.ai/inference/anthropic/v1/messages')
    const headers = calls[1]?.init?.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer oc')
    expect(headers['x-opencode-session']).toBe('ses_custom')
  })

  it('model list auth failure', async () => {
    const provider = new OpenCodeProvider({
      apiKey: 'x',
      fetchImpl: (async () => json({}, 401)) as typeof fetch,
    })
    await expect(provider.listModels()).rejects.toMatchObject({ code: 'INK_LLM_AUTH_FAILED' })
  })

  it('defaults, server failure and factory', async () => {
    const defaults = new OpenCodeProvider({ apiKey: 'x' })
    expect(defaults.family).toBe('openai')
    expect(createOpenCodeProvider({ apiKey: 'x' })).toBeInstanceOf(OpenCodeProvider)
    const failing = new OpenCodeProvider({
      apiKey: 'x',
      fetchImpl: (async () => json({}, 500)) as typeof fetch,
    })
    await expect(failing.listModels()).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
  })
})
