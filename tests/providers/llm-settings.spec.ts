import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  LLM_DEFAULTS,
  applyLlmLimits,
  loadLlmSettings,
  saveLlmSettings,
} from '../../apps/desktop/src/main/llm-config.js'
import type { ModelCapabilitySnapshot } from '@inkcube/contract'
import { tempProject } from '../kernel/helpers.js'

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
})
