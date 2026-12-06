import { describe, expect, it } from 'vitest'
import type { ModelCapability } from '@inkcube/contract'
import {
  AnthropicCompatibleProvider,
  OpenAICompatibleProvider,
  mergeModelCatalog,
  modelCatalogUrls,
  parseModelCatalogPayload,
  supportsReasoningEffort,
} from '@inkcube/providers'

const fallback = (id: string): ModelCapability => ({
  id,
  context: 64_000,
  maxOutput: 8000,
  supportsTools: false,
  supportsJson: false,
  supportsThinking: false,
  price: { inputPerMTok: 1, outputPerMTok: 3, cacheHitPerMTok: 0 },
})

const deepseek: ModelCapability = {
  id: 'deepseek-v4.1-flash',
  context: 1_000_000,
  maxOutput: 128_000,
  supportsTools: true,
  supportsJson: true,
  supportsThinking: true,
  reasoningEfforts: ['low', 'high', 'max'],
  price: { inputPerMTok: 0.15, outputPerMTok: 0.6, cacheHitPerMTok: 0.003 },
}

const mimo: ModelCapability = {
  id: 'mimo-v2.6-pro',
  context: 1_000_000,
  maxOutput: 128_000,
  supportsTools: true,
  supportsJson: true,
  supportsThinking: true,
  reasoningEfforts: [],
  price: { inputPerMTok: 0.435, outputPerMTok: 0.87, cacheHitPerMTok: 0.003625 },
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('provider model catalog', () => {
  it('生成模型目录候选地址并支持显式覆盖', () => {
    expect(modelCatalogUrls('https://api.deepseek.com/anthropic')).toEqual([
      'https://api.deepseek.com/anthropic/models',
      'https://api.deepseek.com/models',
    ])
    expect(modelCatalogUrls('https://gateway.example/api/anthropic/v1')).toEqual([
      'https://gateway.example/api/anthropic/v1/models',
      'https://gateway.example/api/models',
      'https://gateway.example/models',
    ])
    expect(modelCatalogUrls('https://gateway.example/v1')).toEqual([
      'https://gateway.example/v1/models',
      'https://gateway.example/models',
    ])
    expect(
      modelCatalogUrls('https://gateway.example/anthropic', 'https://gateway.example/catalog'),
    ).toEqual(['https://gateway.example/catalog'])
  })

  it('OpenAI 兼容目录 404 时回退到根 /models，并支持显式覆盖', async () => {
    const calls: string[] = []
    const provider = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://gateway.example/v1',
      fetchImpl: (async (url: string) => {
        calls.push(url)
        if (url.endsWith('/v1/models')) return json({}, 404)
        return json({ data: [{ id: 'gateway-model' }] })
      }) as typeof fetch,
    })
    expect(await provider.listModels()).toEqual(['gateway-model'])
    expect(calls).toEqual(['https://gateway.example/v1/models', 'https://gateway.example/models'])

    const explicitCalls: string[] = []
    const explicit = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://gateway.example/v1',
      modelsUrl: 'https://gateway.example/catalog/models',
      fetchImpl: (async (url: string) => {
        explicitCalls.push(url)
        return json({ data: [{ id: 'explicit-model' }] })
      }) as typeof fetch,
    })
    expect(await explicit.listModels()).toEqual(['explicit-model'])
    expect(explicitCalls).toEqual(['https://gateway.example/catalog/models'])
  })

  it('解析 OpenCode Go 的上下文、输出、价格与推理强度', () => {
    const models = parseModelCatalogPayload({
      data: [
        {
          id: 'deepseek-v4.1-flash',
          type: 'chat',
          capabilities: {
            tools: { supported: true },
            reasoning: { supported: true, effort: ['low', 'high', 'max'] },
            structured_output: true,
          },
          limit: { context: 1_000_000, output: 384_000 },
          cost: {
            text: {
              input: { price: 0.15, cache: { read: 0.003 } },
              output: { price: 0.6 },
            },
          },
        },
        {
          id: 'mimo-v2.6-pro',
          type: 'chat',
          capabilities: { tools: { supported: true }, reasoning: { supported: true } },
          limit: { context: 1_048_576, output: 131_072 },
        },
      ],
    })
    expect(models[0]).toMatchObject({
      id: 'deepseek-v4.1-flash',
      type: 'chat',
      context: 1_000_000,
      maxOutput: 384_000,
      supportsTools: true,
      supportsJson: true,
      supportsThinking: true,
      reasoningEfforts: ['low', 'high', 'max'],
      price: { inputPerMTok: 1.08, outputPerMTok: 4.32, cacheHitPerMTok: 0.0216 },
    })
    expect(models[1]).toMatchObject({
      id: 'mimo-v2.6-pro',
      supportsThinking: true,
    })
    expect(models[1]?.reasoningEfforts).toBeUndefined()
  })

  it('解析 DeepSeek 与 Anthropic 的 2026 模型元数据', () => {
    const [deepseek] = parseModelCatalogPayload({
      object: 'list',
      data: [
        {
          id: 'deepseek-v4-pro',
          object: 'model',
          owned_by: 'deepseek',
          context_window: 1_000_000,
          max_output_tokens: 384_000,
          effort: { supported_levels: ['low', 'high', 'max'], default_level: 'high' },
        },
      ],
    })
    expect(deepseek).toMatchObject({
      id: 'deepseek-v4-pro',
      context: 1_000_000,
      maxOutput: 384_000,
      supportsThinking: true,
      reasoningEfforts: ['low', 'high', 'max'],
    })

    const [claude] = parseModelCatalogPayload({
      data: [
        {
          id: 'claude-opus-5-5',
          type: 'model',
          max_input_tokens: 1_000_000,
          max_tokens: 128_000,
          capabilities: {
            effort: {
              supported: true,
              low: { supported: true },
              medium: { supported: true },
              high: { supported: true },
              xhigh: { supported: true },
              max: { supported: true },
            },
            thinking: { supported: true },
            structured_outputs: { supported: true },
          },
        },
      ],
    })
    expect(claude).toMatchObject({
      id: 'claude-opus-5-5',
      type: 'model',
      context: 1_000_000,
      maxOutput: 128_000,
      supportsThinking: true,
      supportsJson: true,
      reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    })
  })

  it('Anthropic 模型目录会翻页', async () => {
    const calls: string[] = []
    const provider = new AnthropicCompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://api.anthropic.com/v1',
      fetchImpl: (async (url: string) => {
        calls.push(url)
        if (url.includes('after_id=page-1')) {
          return json({
            data: [{ id: 'claude-sonnet-5-5', type: 'model' }],
            has_more: false,
            last_id: 'page-1',
          })
        }
        return json({
          data: [{ id: 'claude-opus-5-5', type: 'model' }],
          has_more: true,
          last_id: 'page-1',
        })
      }) as typeof fetch,
    })
    expect((await provider.listModelCatalog()).map((model) => model.id)).toEqual([
      'claude-opus-5-5',
      'claude-sonnet-5-5',
    ])
    expect(calls).toEqual([
      'https://api.anthropic.com/v1/models',
      'https://api.anthropic.com/v1/models?after_id=page-1',
    ])
  })

  it('兼容只返回模型 ID 的 OpenAI / Anthropic 目录', async () => {
    const openai = new OpenAICompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://api.openai.com/v1',
      fetchImpl: (async () =>
        json({
          object: 'list',
          data: [{ id: 'gpt-6.1-sol', object: 'model', owned_by: 'openai' }],
        })) as typeof fetch,
    })
    expect(await openai.listModelCatalog()).toEqual([{ id: 'gpt-6.1-sol' }])

    const anthropic = new AnthropicCompatibleProvider({
      apiKey: 'x',
      baseUrl: 'https://api.anthropic.com/v1',
      fetchImpl: (async () =>
        json({
          data: [{ id: 'claude-sonnet-5-5', type: 'model', display_name: 'Claude Sonnet 5.5' }],
          has_more: false,
        })) as typeof fetch,
    })
    expect(await anthropic.listModelCatalog()).toEqual([{ id: 'claude-sonnet-5-5', type: 'model' }])
  })

  it('读取通用能力字段并忽略非法价格', () => {
    const models = parseModelCatalogPayload({
      models: [
        {
          id: 'custom',
          context_window: 200_000,
          max_output_tokens: 16_000,
          supports_tools: true,
          structured_outputs: true,
          supports_thinking: true,
          reasoning_efforts: ['low', 'high', 'bogus'],
          cost: { text: { input: { price: 1 }, output: {} } },
        },
      ],
    })
    expect(models[0]).toMatchObject({
      id: 'custom',
      context: 200_000,
      maxOutput: 16_000,
      supportsTools: true,
      supportsJson: true,
      supportsThinking: true,
      reasoningEfforts: ['low', 'high', 'bogus'],
    })
    expect(models[0]?.price).toBeUndefined()
  })

  it('实时目录优先，并把本地模型表当作上限', () => {
    const models = mergeModelCatalog(
      [
        {
          id: 'deepseek-v4.1-flash',
          context: 1_000_000,
          maxOutput: 384_000,
          supportsTools: true,
          supportsJson: true,
          supportsThinking: true,
          reasoningEfforts: ['low', 'high', 'max'],
          price: { inputPerMTok: 0.2, outputPerMTok: 0.8, cacheHitPerMTok: 0.01 },
        },
        {
          id: 'mimo-v2.6-pro',
          context: 1_048_576,
          maxOutput: 131_072,
          supportsThinking: true,
        },
      ],
      [deepseek, mimo],
      fallback,
    )
    expect(models[0]).toMatchObject({
      context: 1_000_000,
      maxOutput: 128_000,
      reasoningEfforts: ['low', 'high', 'max'],
      price: { inputPerMTok: 0.2, outputPerMTok: 0.8, cacheHitPerMTok: 0.01 },
    })
    expect(models[1]).toMatchObject({
      context: 1_000_000,
      maxOutput: 128_000,
      supportsThinking: true,
      reasoningEfforts: [],
    })
  })

  it('目录缺字段时回退本地配置，未知模型使用保守默认', () => {
    const models = mergeModelCatalog(
      [{ id: 'deepseek-v4.1-flash' }, { id: 'unknown-chat' }],
      [deepseek],
      fallback,
    )
    expect(models[0]).toMatchObject({
      context: 1_000_000,
      maxOutput: 128_000,
      supportsThinking: true,
      reasoningEfforts: ['low', 'high', 'max'],
    })
    expect(models[1]).toEqual({ ...fallback('unknown-chat'), reasoningEfforts: [] })
  })

  it('按模型能力决定是否发送 effort', () => {
    expect(supportsReasoningEffort([deepseek, mimo], 'deepseek-v4.1-flash')).toBe(true)
    expect(supportsReasoningEffort([deepseek, mimo], 'mimo-v2.6-pro')).toBe(false)
    expect(
      supportsReasoningEffort(
        [{ ...deepseek, supportsThinking: false, reasoningEfforts: undefined }],
        'deepseek-v4.1-flash',
      ),
    ).toBe(false)
    expect(supportsReasoningEffort([deepseek], 'unknown')).toBe(true)
    expect(
      supportsReasoningEffort([{ ...deepseek, reasoningEfforts: undefined }], deepseek.id),
    ).toBe(true)
  })
})
