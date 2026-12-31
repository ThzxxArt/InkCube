import { describe, expect, it } from 'vitest'
import {
  AnthropicCompatibleProvider,
  OpenAICompatibleProvider,
  OpenCodeProvider,
  createOpenAICompatibleProvider,
  createOpenCodeProvider,
  deriveModelsUrl,
  responseBodyIdleTimeout,
  responseErrorDetail,
} from '@inkcube/providers'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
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
      max_completion_tokens: 64,
      temperature: 0.2,
      stream: false,
    })
  })

  it('DeepSeek prompt_cache_hit_tokens 映射为缓存命中 token', async () => {
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://api.deepseek.com',
      fetchImpl: (async () =>
        json({
          choices: [{ message: { content: '正文' }, finish_reason: 'stop' }],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 2,
            prompt_cache_hit_tokens: 7,
            prompt_cache_miss_tokens: 3,
          },
        })) as typeof fetch,
    })
    expect(await provider.complete({ model: 'deepseek-flash', messages: [] })).toMatchObject({
      text: '正文',
      usage: { promptTokens: 10, completionTokens: 2, cachedTokens: 7 },
    })
  })

  it('uses the configured max_tokens field for compatible gateways', async () => {
    const calls: Call[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://api.deepseek.com',
      maxTokensField: 'max_tokens',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ choices: [{ message: { content: '好' }, finish_reason: 'stop' }] })
      }) as typeof fetch,
    })
    await provider.complete({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 123,
    })
    expect(calls[0]?.url).toBe('https://api.deepseek.com/chat/completions')
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      max_tokens: 123,
      stream: false,
    })
    expect(JSON.parse(String(calls[0]?.init?.body)).max_completion_tokens).toBeUndefined()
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

  it('chat 推理参数、流式 SSE 与 usage 聚合', async () => {
    const calls: Call[] = []
    const deltas: string[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk',
      baseUrl: 'https://x/v1',
      style: 'deepseek',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return sse([
          'data: {"choices":[{"delta":{"reasoning_content":"先想"},"finish_reason":null}]}\n\n',
          'data: {"choices":[{"delta":{"content":"你好"},"finish_reason":null}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5,"completion_tokens_details":{"reasoning_tokens":1}}}\n\n',
          'data: [DONE]\n\n',
        ])
      }) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 128,
      temperature: 0.7,
      stream: true,
      thinking: {
        mode: 'on',
        effort: 'high',
        budgetTokens: null,
        display: 'summarized',
      },
      onDelta: (delta) => deltas.push(`${delta.type}:${delta.text}`),
    })
    expect(result).toMatchObject({
      text: '你好',
      reasoning: '先想',
      finishReason: 'stop',
      usage: { promptTokens: 3, completionTokens: 2, totalTokens: 5, reasoningTokens: 1 },
    })
    expect(deltas).toEqual(['reasoning:先想', 'text:你好'])
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>
    expect(body).toMatchObject({
      model: 'deepseek-flash',
      max_tokens: 128,
      stream: true,
      stream_options: { include_usage: true },
      thinking: { type: 'enabled' },
      reasoning_effort: 'high',
    })
    expect(body.temperature).toBeUndefined()
  })

  it('显式 stream=false 时即使提供 onDelta 也走非流式，并回放一次聚合增量', async () => {
    const chatBodies: Array<Record<string, unknown>> = []
    const chatDeltas: string[] = []
    const chat = new OpenAICompatibleProvider({
      apiKey: 'sk',
      baseUrl: 'https://x/v1',
      style: 'deepseek',
      fetchImpl: (async (_url: string, init?: RequestInit) => {
        chatBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
        return json({
          choices: [
            {
              message: { content: '非流式正文', reasoning_content: '非流式推理' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
        })
      }) as typeof fetch,
    })
    const chatResult = await chat.complete({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
      onDelta: (delta) => chatDeltas.push(`${delta.type}:${delta.text}`),
    })
    expect(chatResult).toMatchObject({ text: '非流式正文', reasoning: '非流式推理' })
    expect(chatBodies[0]?.stream).toBe(false)
    expect(chatBodies[0]?.stream_options).toBeUndefined()
    expect(chatDeltas).toEqual(['reasoning:非流式推理', 'text:非流式正文'])

    const responsesBodies: Array<Record<string, unknown>> = []
    const responsesDeltas: string[] = []
    const responses = new OpenAICompatibleProvider({
      apiKey: 'sk',
      baseUrl: 'https://x/v1',
      mode: 'responses',
      fetchImpl: (async (_url: string, init?: RequestInit) => {
        responsesBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
        return json({
          status: 'completed',
          output: [
            { type: 'reasoning', summary: [{ type: 'summary_text', text: '推理块' }] },
            { type: 'message', content: [{ type: 'output_text', text: '响应正文' }] },
          ],
          usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 },
        })
      }) as typeof fetch,
    })
    await responses.complete({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
      onDelta: (delta) => responsesDeltas.push(`${delta.type}:${delta.text}`),
    })
    expect(responsesBodies[0]?.stream).toBe(false)
    expect(responsesDeltas).toEqual(['reasoning:推理块', 'text:响应正文'])

    const anthropicBodies: Array<Record<string, unknown>> = []
    const anthropicDeltas: string[] = []
    const anthropic = new AnthropicCompatibleProvider({
      apiKey: 'sk',
      baseUrl: 'https://x/v1',
      fetchImpl: (async (_url: string, init?: RequestInit) => {
        anthropicBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
        return json({
          content: [
            { type: 'thinking', thinking: ' Anthropic 推理' },
            { type: 'text', text: 'Anthropic 正文' },
          ],
          stop_reason: 'end_turn',
          usage: { input_tokens: 6, output_tokens: 5 },
        })
      }) as typeof fetch,
    })
    await anthropic.complete({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
      onDelta: (delta) => anthropicDeltas.push(`${delta.type}:${delta.text}`),
    })
    expect(anthropicBodies[0]?.stream).toBe(false)
    expect(anthropicDeltas).toEqual(['reasoning: Anthropic 推理', 'text:Anthropic 正文'])
  })

  it('Responses 流式 reasoning_text / output_text / completed', async () => {
    const calls: Call[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk',
      baseUrl: 'https://api.openai.com/v1',
      mode: 'responses',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return sse([
          'event: response.reasoning_text.delta\ndata: {"type":"response.reasoning_text.delta","delta":"推理"}\n\n',
          'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"正文"}\n\n',
          'event: response.completed\ndata: {"type":"response.completed","response":{"status":"completed","output":[],"usage":{"input_tokens":4,"output_tokens":3,"total_tokens":7}}}\n\n',
        ])
      }) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'gpt-6.1-sol',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 64,
      stream: true,
      thinking: {
        mode: 'on',
        effort: 'high',
        budgetTokens: null,
        display: 'summarized',
      },
    })
    expect(result).toMatchObject({
      text: '正文',
      reasoning: '推理',
      finishReason: 'completed',
      usage: { promptTokens: 4, completionTokens: 3, totalTokens: 7 },
    })
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>
    expect(body).toMatchObject({
      max_output_tokens: 64,
      stream: true,
      reasoning: { effort: 'high' },
    })
    expect(body.temperature).toBeUndefined()
  })

  it('covers thinking toggles, reasoning fields and stream error paths', async () => {
    const bodyFor = async (
      options: Partial<ConstructorParameters<typeof OpenAICompatibleProvider>[0]>,
      request: Parameters<OpenAICompatibleProvider['complete']>[0],
    ): Promise<Record<string, unknown>> => {
      let body: Record<string, unknown> = {}
      const provider = new OpenAICompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        fetchImpl: (async (_url: string, init?: RequestInit) => {
          body = JSON.parse(String(init?.body)) as Record<string, unknown>
          return json({ choices: [{ message: { content: 'ok' } }] })
        }) as typeof fetch,
        ...options,
      })
      await provider.complete(request)
      return body
    }

    const thinking = {
      mode: 'off' as const,
      effort: 'none' as const,
      budgetTokens: null,
      display: 'summarized' as const,
    }
    const deepseekOff = await bodyFor(
      { style: 'deepseek' },
      {
        model: 'deepseek-flash',
        messages: [],
        maxTokens: 32,
        temperature: 0.5,
        thinking,
      },
    )
    expect(deepseekOff).toMatchObject({
      max_tokens: 32,
      temperature: 0.5,
      reasoning_effort: 'none',
      thinking: { type: 'disabled' },
    })

    const deepseekAdaptive = await bodyFor(
      { style: 'deepseek' },
      {
        model: 'deepseek-flash',
        messages: [],
        thinking: { ...thinking, mode: 'adaptive', effort: 'high' },
      },
    )
    expect(deepseekAdaptive).toMatchObject({
      thinking: { type: 'enabled' },
      reasoning_effort: 'high',
    })
    expect(deepseekAdaptive.temperature).toBeUndefined()

    const noEffort = await bodyFor(
      {},
      {
        model: 'mimo-v2.6-pro',
        messages: [],
        thinking: {
          mode: 'on',
          effort: 'high',
          budgetTokens: null,
          display: 'summarized',
        },
        includeEffort: false,
      },
    )
    expect(noEffort.reasoning_effort).toBeUndefined()

    const customField = await bodyFor(
      { maxTokensField: 'max_tokens' },
      { model: 'x', messages: [], maxTokens: 8 },
    )
    expect(customField.max_tokens).toBe(8)

    const nonstream = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://x/v1',
      fetchImpl: (async () =>
        json({
          choices: [
            {
              message: { content: '正文', reasoning_content: '思考' },
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: 1,
            completion_tokens: 2,
            prompt_tokens_details: { cached_tokens: 1 },
            completion_tokens_details: { reasoning_tokens: 2 },
          },
        })) as typeof fetch,
    })
    expect(await nonstream.complete({ model: 'x', messages: [] })).toMatchObject({
      text: '正文',
      reasoning: '思考',
      usage: { cachedTokens: 1, reasoningTokens: 2 },
    })

    const stream = (frame: string) =>
      new OpenAICompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        fetchImpl: (async () => sse([frame])) as typeof fetch,
      })
    await expect(
      stream('data: {"error":{"message":"stream bad"}}\n\n').complete({
        model: 'x',
        messages: [],
        stream: true,
      }),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })
    await expect(
      stream('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n').complete({
        model: 'x',
        messages: [],
        stream: true,
      }),
    ).rejects.toMatchObject({ code: 'INK_LLM_OUTPUT_TRUNCATED' })
  })

  it('covers Responses stream errors, sparse deltas and final fallback', async () => {
    const streamProvider = (frames: string[]) =>
      new OpenAICompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        mode: 'responses',
        fetchImpl: (async () => sse(frames)) as typeof fetch,
      })

    await expect(
      streamProvider([
        'event: error\ndata: {"type":"error","error":{"message":"bad"}}\n\n',
      ]).complete({ model: 'x', messages: [], stream: true }),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })

    const fallback = await streamProvider([
      'event: response.reasoning_text.delta\ndata: {"type":"response.reasoning_text.delta","delta":12}\n\n',
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"文本"}\n\n',
      'event: response.completed\ndata: {"type":"response.completed","response":{"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"最终"}]}],"usage":{"input_tokens":1,"output_tokens":1}}}\n\n',
    ]).complete({ model: 'x', messages: [], stream: true })
    expect(fallback.text).toBe('文本')
    expect(fallback.finishReason).toBe('completed')

    const reasoningStream = await streamProvider([
      'event: response.reasoning_summary_text.delta\ndata: {"type":"response.reasoning_summary_text.delta","delta":"摘要"}\n\n',
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"正文"}\n\n',
      'event: response.completed\ndata: {"type":"response.completed","response":{"status":"completed","output":[]}}\n\n',
    ]).complete({ model: 'x', messages: [], stream: true })
    expect(reasoningStream.reasoning).toBe('摘要')

    await expect(
      streamProvider(['event: response.output_text.delta\ndata: not-json\n\n']).complete({
        model: 'x',
        messages: [],
        stream: true,
      }),
    ).rejects.toMatchObject({ code: 'INK_LLM_OUTPUT_TRUNCATED' })
  })

  it('parses Responses reasoning output and usage detail branches', async () => {
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://x/v1',
      mode: 'responses',
      fetchImpl: (async () =>
        json({
          output: [
            { type: 'reasoning', summary: [{ text: '摘要' }], content: [{ text: '思考' }] },
            { type: 'message', content: [{ type: 'output_text', text: '正文' }] },
          ],
          usage: {
            input_tokens: 2,
            output_tokens: 3,
            input_tokens_details: { cached_tokens: 1 },
            output_tokens_details: { reasoning_tokens: 2 },
          },
        })) as typeof fetch,
    })
    expect(await provider.complete({ model: 'x', messages: [] })).toMatchObject({
      text: '正文',
      reasoning: '摘要思考',
      usage: { cachedTokens: 1, reasoningTokens: 2 },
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
          usage: {
            input_tokens: 10,
            output_tokens: 3,
            output_tokens_details: { thinking_tokens: 2 },
          },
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
    expect(result.usage?.reasoningTokens).toBe(2)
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

  it('adaptive thinking / output_config.effort / 流式 thinking_delta', async () => {
    const calls: Call[] = []
    const deltas: string[] = []
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'sk-ant',
      baseUrl: 'https://api.anthropic.com/v1',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return sse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":9,"cache_read_input_tokens":2}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"推理"}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"正文"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":4}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ])
      }) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'claude-opus-5-5',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 2048,
      stream: true,
      thinking: {
        mode: 'adaptive',
        effort: 'high',
        budgetTokens: null,
        display: 'summarized',
      },
      onDelta: (delta) => deltas.push(`${delta.type}:${delta.text}`),
    })
    expect(result).toMatchObject({
      text: '正文',
      reasoning: '推理',
      finishReason: 'end_turn',
      usage: { promptTokens: 11, completionTokens: 4, totalTokens: 15, cachedTokens: 2 },
    })
    expect(deltas).toEqual(['reasoning:推理', 'text:正文'])
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>
    expect(body).toMatchObject({
      stream: true,
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: 'high' },
    })
  })

  it('Anthropic 兼容网关在 message_delta 才给出输入 token 时不能漏计', async () => {
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'sk-ant',
      baseUrl: 'https://opencode.ai/inference/go/anthropic/v1',
      fetchImpl: (async () =>
        sse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":0,"output_tokens":0,"cache_read_input_tokens":0,"cache_creation_input_tokens":0}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"正文"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"input_tokens":36,"output_tokens":2,"cache_read_input_tokens":4}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ])) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'deepseek-v4.1-flash',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
    })
    expect(result.usage).toMatchObject({
      promptTokens: 40,
      completionTokens: 2,
      totalTokens: 42,
      cachedTokens: 4,
    })
  })

  it('缓存读取/创建都并入 prompt token，空正文错误携带 usage', async () => {
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'sk-ant',
      baseUrl: 'https://api.anthropic.com/v1',
      fetchImpl: (async () =>
        json({
          content: [{ type: 'text', text: '缓存' }],
          stop_reason: 'end_turn',
          usage: {
            input_tokens: 100,
            output_tokens: 10,
            cache_read_input_tokens: 900,
            cache_creation_input_tokens: 50,
          },
        })) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'claude-opus-5-5',
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(result.usage).toMatchObject({
      promptTokens: 1050,
      completionTokens: 10,
      totalTokens: 1060,
      cachedTokens: 900,
    })

    const empty = new AnthropicCompatibleProvider({
      apiKey: 'sk-ant',
      baseUrl: 'https://api.anthropic.com/v1',
      fetchImpl: (async () =>
        json({
          content: [{ type: 'text', text: '   ' }],
          usage: { input_tokens: 12, output_tokens: 0, cache_read_input_tokens: 3 },
        })) as typeof fetch,
    })
    await expect(
      empty.complete({
        model: 'claude-opus-5-5',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toMatchObject({
      details: { usage: { promptTokens: 15, completionTokens: 0, cachedTokens: 3 } },
    })
  })

  it('manual thinking budget 保证 max_tokens 大于 budget', async () => {
    const calls: Call[] = []
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://x/v1',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ content: [{ type: 'text', text: 'ok' }] })
      }) as typeof fetch,
    })
    await provider.complete({
      model: 'claude-legacy',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 100,
      thinking: {
        mode: 'on',
        effort: 'default',
        budgetTokens: 2048,
        display: 'summarized',
      },
    })
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>
    expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 2048 })
    expect(Number(body.max_tokens)).toBeGreaterThan(2048)
  })

  it('covers disabled/adaptive thinking, sparse stream events and cache usage', async () => {
    const bodyFor = async (
      request: Parameters<AnthropicCompatibleProvider['complete']>[0],
      options: Partial<ConstructorParameters<typeof AnthropicCompatibleProvider>[0]> = {},
    ): Promise<Record<string, unknown>> => {
      let body: Record<string, unknown> = {}
      const provider = new AnthropicCompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        sendSampling: true,
        fetchImpl: (async (_url: string, init?: RequestInit) => {
          body = JSON.parse(String(init?.body)) as Record<string, unknown>
          return json({ content: [{ type: 'text', text: 'ok' }] })
        }) as typeof fetch,
        ...options,
      })
      await provider.complete(request)
      return body
    }

    const off = await bodyFor({
      model: 'x',
      messages: [],
      maxTokens: 128,
      temperature: 0.4,
      thinking: { mode: 'off', effort: 'default', budgetTokens: null, display: 'summarized' },
    })
    expect(off).toMatchObject({ thinking: { type: 'disabled' }, temperature: 0.4 })
    expect(off.output_config).toBeUndefined()

    const adaptive = await bodyFor({
      model: 'x',
      messages: [],
      thinking: { mode: 'adaptive', effort: 'none', budgetTokens: null, display: 'omitted' },
    })
    expect(adaptive).toMatchObject({
      thinking: { type: 'adaptive', display: 'omitted' },
    })
    expect(adaptive.output_config).toBeUndefined()

    const on = await bodyFor({
      model: 'x',
      messages: [],
      thinking: { mode: 'on', effort: 'minimal', budgetTokens: null, display: 'summarized' },
    })
    expect(on.thinking).toEqual({ type: 'adaptive', display: 'summarized' })

    const noEffort = await bodyFor({
      model: 'x',
      messages: [],
      includeEffort: false,
      thinking: { mode: 'adaptive', effort: 'high', budgetTokens: null, display: 'summarized' },
    })
    expect(noEffort.output_config).toBeUndefined()

    const nonstream = new AnthropicCompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://x/v1',
      fetchImpl: (async () =>
        json({
          content: [
            { type: 'thinking', thinking: '思考' },
            { type: 'text', text: '正文' },
          ],
          stop_reason: 'end_turn',
        })) as typeof fetch,
    })
    expect(await nonstream.complete({ model: 'x', messages: [] })).toMatchObject({
      text: '正文',
      reasoning: '思考',
      finishReason: 'end_turn',
    })

    const streamProvider = (frames: string[]) =>
      new AnthropicCompatibleProvider({
        apiKey: 'x',
        baseUrl: 'https://x/v1',
        fetchImpl: (async () => sse(frames)) as typeof fetch,
      })
    await expect(
      streamProvider([
        'event: error\ndata: {"type":"error","error":{"message":"bad"}}\n\n',
      ]).complete({ model: 'x', messages: [], stream: true }),
    ).rejects.toMatchObject({ code: 'INK_LLM_UNAVAILABLE' })

    const cache = await streamProvider([
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":2}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"x"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1,"cache_read_input_tokens":3,"output_tokens_details":{"thinking_tokens":4}}}\n\n',
    ]).complete({ model: 'x', messages: [], stream: true })
    expect(cache.usage).toEqual({
      // input_tokens=2 是非缓存输入，cache_read_input_tokens=3 必须并回总量。
      promptTokens: 5,
      completionTokens: 1,
      totalTokens: 6,
      cachedTokens: 3,
      reasoningTokens: 4,
    })

    await expect(
      streamProvider(['event: content_block_delta\ndata: not-json\n\n']).complete({
        model: 'x',
        messages: [],
        stream: true,
      }),
    ).rejects.toMatchObject({ code: 'INK_LLM_OUTPUT_TRUNCATED' })
  })

  it('DeepSeek Anthropic base lists models from the root /models', async () => {
    const calls: Call[] = []
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'ds-key',
      baseUrl: 'https://api.deepseek.com/anthropic',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        if (url.endsWith('/anthropic/models')) {
          return json({ error: { message: 'Not Found' } }, 404)
        }
        return json({
          object: 'list',
          data: [
            {
              id: 'deepseek-flash',
              context_window: 1_048_576,
              max_output_tokens: 393_216,
              effort: { supported_levels: ['low', 'high', 'max'] },
            },
          ],
        })
      }) as typeof fetch,
    })
    expect(await provider.listModelCatalog()).toEqual([
      {
        id: 'deepseek-flash',
        context: 1_048_576,
        maxOutput: 393_216,
        supportsThinking: true,
        reasoningEfforts: ['low', 'high', 'max'],
      },
    ])
    expect(calls.map((call) => call.url)).toEqual([
      'https://api.deepseek.com/anthropic/models',
      'https://api.deepseek.com/models',
    ])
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
  it('derives model catalog URLs for built-in and custom endpoints', () => {
    expect(deriveModelsUrl('https://opencode.ai/inference/go/anthropic/v1/')).toBe(
      'https://opencode.ai/inference/go/v1/models',
    )
    expect(deriveModelsUrl('https://opencode.ai/inference/openai/v1')).toBe(
      'https://opencode.ai/inference/v1/models',
    )
    expect(deriveModelsUrl('https://api.example.com/v1')).toBe('https://api.example.com/v1/models')
    expect(deriveModelsUrl('https://api.example.com/v1/models?x=1#y')).toBe(
      'https://api.example.com/v1/models',
    )
    expect(deriveModelsUrl('not a url')).toBe('not a url/models')
  })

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

  it('Go base URL derives the Go model catalog and parses capabilities', async () => {
    const calls: Call[] = []
    const provider = new OpenCodeProvider({
      apiKey: 'oc-key',
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({
          data: [
            {
              id: 'mimo-v2.6-pro',
              type: 'chat',
              capabilities: {
                tools: { supported: true },
                reasoning: { supported: true },
              },
              limit: { context: 1_048_576, output: 131_072 },
            },
          ],
        })
      }) as typeof fetch,
    })
    expect(await provider.listModelCatalog()).toEqual([
      {
        id: 'mimo-v2.6-pro',
        type: 'chat',
        context: 1_048_576,
        maxOutput: 131_072,
        supportsTools: true,
        supportsThinking: true,
      },
    ])
    expect(calls[0]?.url).toBe('https://opencode.ai/inference/go/v1/models')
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

describe('provider response reliability', () => {
  it('流式正文空闲 2 分钟，非流式长推理使用请求总超时', () => {
    expect(responseBodyIdleTimeout('text/event-stream; charset=utf-8', 900_000)).toBe(120_000)
    expect(responseBodyIdleTimeout('application/json', 900_000)).toBe(900_000)
    expect(responseBodyIdleTimeout(null, 900_000)).toBe(900_000)
    expect(responseBodyIdleTimeout('application/json', 0)).toBe(0)
  })

  it('非 2xx 响应带上可行动错误正文，但不回显请求头', async () => {
    const provider = new OpenAICompatibleProvider({
      apiKey: 'sk-secret',
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: { message: 'MissingSessionID', code: '400' } }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        })) as typeof fetch,
    })
    await expect(provider.complete({ model: 'deepseek-v4.1-flash', messages: [] })).rejects.toThrow(
      'MissingSessionID',
    )
  })

  it('responseErrorDetail 优先解析 error.message 并限制长度', async () => {
    const detail = await responseErrorDetail(
      new Response(JSON.stringify({ error: { message: 'rate limited', type: 'rate_limit' } }), {
        status: 429,
      }),
    )
    expect(detail).toBe('rate limited (rate_limit)')
    const plain = await responseErrorDetail(new Response('x'.repeat(1000), { status: 500 }))
    expect(plain.length).toBeLessThanOrEqual(600)
  })

  it('Responses 流只有 output_text.done 时仍能取到正文', async () => {
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      mode: 'responses',
      fetchImpl: (async () =>
        sse([
          `event: response.output_text.done\ndata: ${JSON.stringify({
            type: 'response.output_text.done',
            text: '最终正文',
          })}\n\n`,
          'event: response.completed\ndata: {"type":"response.completed","response":{"status":"completed","output":[]}}\n\n',
        ])) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'gpt',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
    })
    expect(result.text).toBe('最终正文')
  })

  it('Responses 流多个 output/reasoning done 片段会累积而不是丢弃后续内容', async () => {
    const deltas: string[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      mode: 'responses',
      fetchImpl: (async () =>
        sse([
          `event: response.output_text.done\ndata: ${JSON.stringify({
            type: 'response.output_text.done',
            text: '第一段',
          })}\n\n`,
          `event: response.output_text.done\ndata: ${JSON.stringify({
            type: 'response.output_text.done',
            text: '第二段',
          })}\n\n`,
          `event: response.reasoning_text.done\ndata: ${JSON.stringify({
            type: 'response.reasoning_text.done',
            text: '思考一',
          })}\n\n`,
          `event: response.reasoning_text.done\ndata: ${JSON.stringify({
            type: 'response.reasoning_text.done',
            text: '思考二',
          })}\n\n`,
          'event: response.completed\ndata: {"type":"response.completed","response":{"status":"completed","output":[]}}\n\n',
        ])) as typeof fetch,
    })
    const result = await provider.complete({
      model: 'gpt',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      onDelta: (delta) => deltas.push(`${delta.type}:${delta.text}`),
    })
    expect(result.text).toBe('第一段第二段')
    expect(result.reasoning).toBe('思考一思考二')
    expect(deltas).toEqual(['text:第一段', 'text:第二段', 'reasoning:思考一', 'reasoning:思考二'])
  })

  it('OpenAI Chat 发送稳定缓存键与 JSON 输出约束', async () => {
    const calls: Call[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://gateway.example/v1',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] })
      }) as typeof fetch,
    })
    await provider.complete({
      model: 'gpt',
      messages: [{ role: 'system', content: 'stable' }],
      cacheKey: 'inkcube:p1:reviewer',
      jsonMode: true,
    })
    const body = JSON.parse(String(calls[0]?.init?.body))
    expect(body.prompt_cache_key).toBe('inkcube:p1:reviewer')
    expect(body.response_format).toEqual({ type: 'json_object' })
  })

  it('DeepSeek 不发送 OpenAI 缓存键，但仍支持 JSON 输出约束', async () => {
    const calls: Call[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://api.deepseek.com',
      style: 'deepseek',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] })
      }) as typeof fetch,
    })
    await provider.complete({
      model: 'deepseek-v4.1-flash',
      messages: [{ role: 'system', content: 'stable' }],
      cacheKey: 'inkcube:p1:reviewer',
      jsonMode: true,
    })
    const body = JSON.parse(String(calls[0]?.init?.body))
    expect(body.prompt_cache_key).toBeUndefined()
    expect(body.response_format).toEqual({ type: 'json_object' })
  })

  it('Responses 模式发送缓存键与 JSON 输出约束', async () => {
    const calls: Call[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      mode: 'responses',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ output_text: '{}', status: 'completed' })
      }) as typeof fetch,
    })
    await provider.complete({
      model: 'gpt',
      messages: [{ role: 'system', content: 'stable' }],
      cacheKey: 'inkcube:p1:reviewer',
      jsonMode: true,
    })
    const body = JSON.parse(String(calls[0]?.init?.body))
    expect(body.prompt_cache_key).toBe('inkcube:p1:reviewer')
    expect(body.text).toEqual({ format: { type: 'json_object' } })
  })

  it('Anthropic 在提供缓存键时用 ephemeral 标记稳定 system 前缀', async () => {
    const calls: Call[] = []
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://gateway.example/v1',
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({
          content: [{ type: 'text', text: 'ok' }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 10, output_tokens: 1 },
        })
      }) as typeof fetch,
    })
    await provider.complete({
      model: 'claude',
      messages: [
        { role: 'system', content: 'stable' },
        { role: 'user', content: 'hi' },
      ],
      cacheKey: 'inkcube:p1:reviewer',
    })
    const body = JSON.parse(String(calls[0]?.init?.body))
    expect(body.system).toEqual([
      { type: 'text', text: 'stable', cache_control: { type: 'ephemeral' } },
    ])
  })

  it('Responses 流拒绝时返回可行动错误而不是空内容', async () => {
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      mode: 'responses',
      fetchImpl: (async () =>
        sse([
          `event: response.refusal.delta\ndata: ${JSON.stringify({
            type: 'response.refusal.delta',
            delta: '无法协助该请求',
          })}\n\n`,
        ])) as typeof fetch,
    })
    await expect(
      provider.complete({
        model: 'gpt',
        messages: [{ role: 'user', content: 'hi' }],
        stream: true,
      }),
    ).rejects.toThrow('模型拒绝回答')
  })
})
