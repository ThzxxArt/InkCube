import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  LLM_DEFAULTS,
  loadLlmSettings,
  saveLlmSettings,
} from '../../apps/desktop/src/main/llm-config.js'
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
      stream: true,
      thinking: {
        mode: 'on',
        effort: 'high',
        budgetTokens: 4096,
        display: 'omitted',
      },
    })
    expect(loadLlmSettings(path)).toMatchObject({
      stream: true,
      thinking: {
        mode: 'on',
        effort: 'high',
        budgetTokens: 4096,
        display: 'omitted',
      },
    })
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
})
