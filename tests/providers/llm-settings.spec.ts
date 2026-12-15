import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  LLM_DEFAULTS,
  applyLlmLimits,
  applyModelOverrides,
  createLlmProvider,
  llmConfigured,
  llmCredentialIdentity,
  envApiKey,
  loadLlmSettings,
  openCodeBaseUrl,
  openCodeBaseUrlForFamily,
  providerAuth,
  resolveLlmCredentialValue,
  saveLlmSettings,
} from '../../apps/desktop/src/main/llm-config.js'
import { InkError, type ModelCapabilitySnapshot } from '@inkcube/contract'
import { tempProject } from '../kernel/helpers.js'

describe('LLM credential binding', () => {
  const saved = { ...LLM_DEFAULTS.deepseek }

  it('默认请求策略使用 45 分钟长推理窗口', () => {
    expect(LLM_DEFAULTS.deepseek.request).toMatchObject({
      timeoutMs: 2_700_000,
      catalogTimeoutMs: 30_000,
      maxRetries: 2,
      retryDelayMs: 800,
    })
  })

  it('同一端点/目录/认证方式才复用已存密钥', () => {
    expect(resolveLlmCredentialValue(saved, undefined, saved, 'sk-stored')).toBe('sk-stored')
    expect(() =>
      resolveLlmCredentialValue(
        { ...saved, baseUrl: 'https://attacker.example/v1' },
        undefined,
        saved,
        'sk-stored',
      ),
    ).toThrow(InkError)
    expect(() =>
      resolveLlmCredentialValue(
        { ...saved, modelsUrl: 'https://attacker.example/models' },
        undefined,
        saved,
        'sk-stored',
      ),
    ).toThrow(InkError)
    expect(() =>
      resolveLlmCredentialValue(
        { ...saved, auth: { scheme: 'bearer', header: 'x-other', prefix: 'Bearer ' } },
        undefined,
        saved,
        'sk-stored',
      ),
    ).toThrow(InkError)
  })

  it('显式密钥可发往新端点；auth none 不需要密钥', () => {
    expect(
      resolveLlmCredentialValue(
        { ...saved, baseUrl: 'https://other.example/v1' },
        'sk-explicit',
        saved,
        'sk-stored',
      ),
    ).toBe('sk-explicit')
    expect(
      resolveLlmCredentialValue(
        { ...saved, auth: { scheme: 'none' } },
        undefined,
        saved,
        'sk-stored',
      ),
    ).toBe('')
  })

  it('身份指纹覆盖端点、模型目录与认证头', () => {
    const base = llmCredentialIdentity(saved)
    expect(llmCredentialIdentity({ ...saved, baseUrl: 'https://other.example' })).not.toBe(base)
    expect(llmCredentialIdentity({ ...saved, modelsUrl: 'https://other.example/models' })).not.toBe(
      base,
    )
    expect(
      llmCredentialIdentity({
        ...saved,
        auth: { scheme: 'bearer', header: 'x-other', prefix: 'Bearer ' },
      }),
    ).not.toBe(base)
  })
})

describe('LLM settings migration', () => {
  it('upgrades legacy llm.json with provider-default thinking fields', () => {
    const path = join(tempProject(), 'llm.json')
    writeFileSync(
      path,
      JSON.stringify({
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com',
        apiVersion: '2026-10-21',
        openaiMode: 'chat',
        opencodeFamily: 'openai',
        models: { drafter: 'deepseek-flash', reviewer: 'deepseek-v4-pro' },
      }),
      'utf8',
    )
    const settings = loadLlmSettings(path)
    expect(settings.stream).toBe(false)
    expect(settings.modelsUrl).toBe('')
    expect(settings.maxTokensField).toBe('auto')
    expect(settings.limits).toEqual(LLM_DEFAULTS.deepseek.limits)
    expect(settings.thinking).toEqual({
      mode: 'auto',
      effort: 'default',
      budgetTokens: null,
      display: 'summarized',
    })
  })

  it('round-trips stream / thinking / effort / budget', () => {
    const path = join(tempProject(), 'llm.json')
    saveLlmSettings(path, {
      ...LLM_DEFAULTS.anthropic,
      modelsUrl: 'https://gateway.example/catalog',
      maxTokensField: 'max_tokens',
      limits: {
        drafter: { context: 2_000_000, maxOutput: 64_000 },
        reviewer: null,
      },
      stream: true,
      thinking: {
        mode: 'on',
        effort: 'high',
        budgetTokens: 4096,
        display: 'omitted',
      },
    })
    expect(loadLlmSettings(path)).toMatchObject({
      modelsUrl: 'https://gateway.example/catalog',
      maxTokensField: 'max_tokens',
      limits: {
        drafter: { context: 2_000_000, maxOutput: 64_000 },
        reviewer: null,
      },
      stream: true,
      thinking: {
        mode: 'on',
        effort: 'high',
        budgetTokens: 4096,
        display: 'omitted',
      },
    })
  })

  it('validates custom context / output limits', () => {
    const path = join(tempProject(), 'llm.json')
    expect(() =>
      saveLlmSettings(path, {
        ...LLM_DEFAULTS.deepseek,
        limits: {
          drafter: { context: 1000, maxOutput: 2000 },
          reviewer: null,
        },
      }),
    ).toThrow(/最大输出/u)
    expect(() =>
      saveLlmSettings(path, {
        ...LLM_DEFAULTS.deepseek,
        modelsUrl: 'not-a-url',
      }),
    ).toThrow(/模型目录 URL/u)
  })

  it('drops invalid thinking values back to provider defaults', () => {
    const path = join(tempProject(), 'llm.json')
    writeFileSync(
      path,
      JSON.stringify({
        ...LLM_DEFAULTS.openai,
        thinking: { mode: 'bad', effort: 'bad', budgetTokens: -1, display: 'bad' },
      }),
      'utf8',
    )
    expect(loadLlmSettings(path).thinking).toEqual(LLM_DEFAULTS.openai.thinking)
  })

  it('round-trips auth / headers / request policy / model overrides', () => {
    const path = join(tempProject(), 'llm.json')
    saveLlmSettings(path, {
      ...LLM_DEFAULTS.openai,
      auth: { scheme: 'api-key', header: 'api-key', prefix: '' },
      headers: { 'x-tenant': 'ink', 'x-region': 'cn' },
      request: {
        timeoutMs: 120_000,
        catalogTimeoutMs: 10_000,
        maxRetries: 3,
        retryDelayMs: 250,
      },
      modelOverrides: [
        {
          id: 'local-model',
          context: 32_000,
          maxOutput: 4096,
          supportsTools: false,
          supportsJson: true,
          supportsThinking: true,
          reasoningEfforts: ['low', 'high'],
          price: { inputPerMTok: 0, outputPerMTok: 0, cacheHitPerMTok: 0 },
        },
      ],
    })
    expect(loadLlmSettings(path)).toMatchObject({
      auth: { scheme: 'api-key', header: 'api-key', prefix: '' },
      headers: { 'x-tenant': 'ink', 'x-region': 'cn' },
      request: {
        timeoutMs: 120_000,
        catalogTimeoutMs: 10_000,
        maxRetries: 3,
        retryDelayMs: 250,
      },
      modelOverrides: [
        {
          id: 'local-model',
          context: 32_000,
          maxOutput: 4096,
          reasoningEfforts: ['low', 'high'],
        },
      ],
    })
  })

  it('rejects unsafe headers, invalid retry policy and duplicate overrides', () => {
    const path = join(tempProject(), 'llm.json')
    expect(() =>
      saveLlmSettings(path, {
        ...LLM_DEFAULTS.deepseek,
        headers: { authorization: 'Bearer nope' },
      }),
    ).toThrow(/认证\/传输层/u)
    expect(() =>
      saveLlmSettings(path, {
        ...LLM_DEFAULTS.deepseek,
        request: {
          timeoutMs: 1_000,
          catalogTimeoutMs: 30_000,
          maxRetries: 2,
          retryDelayMs: 800,
        },
      }),
    ).toThrow(/请求超时/u)
    expect(() =>
      saveLlmSettings(path, {
        ...LLM_DEFAULTS.deepseek,
        modelOverrides: [
          { id: 'same', context: 1000 },
          { id: 'same', context: 2000 },
        ],
      }),
    ).toThrow(/重复/u)
    expect(() =>
      saveLlmSettings(path, {
        ...LLM_DEFAULTS.deepseek,
        modelOverrides: [{ id: 'bad', context: 1000, maxOutput: 2000 }],
      }),
    ).toThrow(/最大输出/u)
  })

  it('applies model overrides before per-role limits and supports no-auth endpoints', () => {
    const snapshot: ModelCapabilitySnapshot = {
      defaults: {},
      source: 'config',
      models: [
        {
          id: 'deepseek-flash',
          context: 1_000_000,
          maxOutput: 393_216,
          supportsTools: true,
          supportsJson: true,
          supportsThinking: true,
          reasoningEfforts: ['low', 'high'],
          price: { inputPerMTok: 1, outputPerMTok: 2, cacheHitPerMTok: 0 },
        },
      ],
    }
    const applied = applyModelOverrides(snapshot, [
      {
        id: 'deepseek-flash',
        context: 200_000,
        reasoningEfforts: ['high'],
        price: { inputPerMTok: 1, outputPerMTok: 2, cacheHitPerMTok: 0.1 },
      },
      { id: 'local-model', context: 16_000, supportsThinking: false },
    ])
    expect(applied.models.find((model) => model.id === 'deepseek-flash')).toMatchObject({
      context: 200_000,
      maxOutput: 200_000,
      reasoningEfforts: ['high'],
      price: { inputPerMTok: 1, outputPerMTok: 2, cacheHitPerMTok: 0.1 },
    })
    expect(applied.models.find((model) => model.id === 'local-model')).toMatchObject({
      context: 16_000,
      maxOutput: 8000,
      supportsThinking: false,
    })
    const largeDefault = applyModelOverrides(snapshot, [{ id: 'custom-large' }])
    expect(largeDefault.models.find((model) => model.id === 'custom-large')).toMatchObject({
      context: 1_000_000,
      maxOutput: 384_000,
    })
    expect(
      llmConfigured(
        {
          ...LLM_DEFAULTS.openai,
          auth: { scheme: 'none', header: '', prefix: '' },
        },
        undefined,
      ),
    ).toBe(true)
    expect(llmConfigured(LLM_DEFAULTS.openai, undefined)).toBe(false)
    expect(
      providerAuth({
        ...LLM_DEFAULTS.anthropic,
        auth: { scheme: 'x-api-key', header: 'x-api-key', prefix: '' },
      }),
    ).toEqual({ scheme: 'api-key', header: 'x-api-key', prefix: '' })
    expect(
      providerAuth({
        ...LLM_DEFAULTS.openai,
        auth: { scheme: 'custom', header: 'x-gateway-key', prefix: 'Key ' },
      }),
    ).toEqual({ scheme: 'api-key', header: 'x-gateway-key', prefix: 'Key ' })
  })

  it('applies per-role context / output overrides to the capability snapshot', () => {
    const snapshot: ModelCapabilitySnapshot = {
      defaults: {},
      source: 'config',
      models: [
        {
          id: 'deepseek-flash',
          context: 1_000_000,
          maxOutput: 393_216,
          supportsTools: true,
          supportsJson: true,
          supportsThinking: true,
          reasoningEfforts: ['low', 'high', 'max'],
          price: { inputPerMTok: 1, outputPerMTok: 2, cacheHitPerMTok: 0 },
        },
        {
          id: 'deepseek-v4-pro',
          context: 1_000_000,
          maxOutput: 393_216,
          supportsTools: true,
          supportsJson: true,
          supportsThinking: true,
          reasoningEfforts: ['low', 'high', 'max'],
          price: { inputPerMTok: 1, outputPerMTok: 2, cacheHitPerMTok: 0 },
        },
      ],
    }
    const applied = applyLlmLimits(snapshot, {
      ...LLM_DEFAULTS.deepseek,
      limits: {
        drafter: { context: 500_000, maxOutput: 64_000 },
        reviewer: null,
      },
    })
    expect(applied.models.find((model) => model.id === 'deepseek-flash')).toMatchObject({
      context: 500_000,
      maxOutput: 64_000,
    })
    expect(applied.models.find((model) => model.id === 'deepseek-v4-pro')).toMatchObject({
      context: 1_000_000,
      maxOutput: 393_216,
    })
  })

  it('DEEPSEEK/OPENCODE 密钥只对各自 provider 生效，通用覆盖变量可跨 provider', () => {
    const env = {
      DEEPSEEK_API_KEY: 'sk-deepseek-only',
      OPENCODE_API_KEY: 'oc-opencode-only',
      INKCUBE_LLM_API_KEY: '',
    } as NodeJS.ProcessEnv
    expect(envApiKey('deepseek', env)).toBe('sk-deepseek-only')
    expect(envApiKey('openai', env)).toBeUndefined()
    expect(envApiKey('anthropic', env)).toBeUndefined()
    expect(envApiKey('opencode', env)).toBe('oc-opencode-only')
    expect(envApiKey('opencode', { ...env, OPENCODE_API_KEY: '' })).toBeUndefined()
    expect(envApiKey('openai', { ...env, INKCUBE_LLM_API_KEY: 'sk-explicit-generic' })).toBe(
      'sk-explicit-generic',
    )
  })

  it('OpenCode 按接口族推导官方 Base URL，并透传 Chat 输出上限字段', async () => {
    expect(openCodeBaseUrl('openai')).toBe('https://opencode.ai/inference/go/openai/v1')
    expect(openCodeBaseUrl('openai-responses')).toBe('https://opencode.ai/inference/go/openai/v1')
    expect(openCodeBaseUrl('anthropic')).toBe('https://opencode.ai/inference/go/anthropic/v1')
    expect(openCodeBaseUrlForFamily('anthropic', false)).toBe(
      'https://opencode.ai/inference/anthropic/v1',
    )
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      })
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '可用' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })
    try {
      const provider = createLlmProvider(
        {
          ...LLM_DEFAULTS.opencode,
          baseUrl: 'https://opencode.ai/inference/go/openai/v1',
          models: { drafter: 'deepseek-v4.1-flash', reviewer: 'deepseek-v4.1-flash' },
          maxTokensField: 'max_completion_tokens',
        },
        'oc_sk_test_key',
      )
      const response = await provider.complete({
        model: 'deepseek-v4.1-flash',
        messages: [{ role: 'user', content: '你好' }],
        maxTokens: 16,
        stream: false,
      })
      expect(response.text).toBe('可用')
      expect(calls[0]?.url).toBe('https://opencode.ai/inference/go/openai/v1/chat/completions')
      expect(calls[0]?.body.max_completion_tokens).toBe(16)
      expect(calls[0]?.body.max_tokens).toBeUndefined()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('LLM 设置原子保存并在主文件损坏时回退 .bak', () => {
    const path = join(tempProject(), 'llm.json')
    const first = {
      ...LLM_DEFAULTS.deepseek,
      baseUrl: 'https://first.example/v1',
      stream: true,
    }
    const second = {
      ...LLM_DEFAULTS.anthropic,
      baseUrl: 'https://second.example/v1',
      stream: false,
    }
    saveLlmSettings(path, first)
    saveLlmSettings(path, second)
    expect(existsSync(`${path}.bak`)).toBe(true)
    expect(loadLlmSettings(path).baseUrl).toBe(second.baseUrl)
    writeFileSync(path, '{broken', 'utf8')
    const recovered = loadLlmSettings(path)
    expect(recovered.baseUrl).toBe(first.baseUrl)
    expect(recovered.provider).toBe('deepseek')
    expect(recovered.stream).toBe(true)
  })
})
