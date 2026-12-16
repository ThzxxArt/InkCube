import { describe, expect, it } from 'vitest'
import { computeModelBudget, reasoningOutputBudget, visibleOutputBudget } from '@inkcube/engine'

const MODEL_MAX = 393_216

describe('动态模型输出预算', () => {
  it('正文预算跟随目标字数，推理按 max 强度给足地板', () => {
    const budget = computeModelBudget({
      purpose: 'draft',
      wordTargetMax: 2800,
      requestedTokens: 2660,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'on',
      reasoningEffort: 'max',
      supportsThinking: true,
    })
    expect(budget.visibleTokens).toBe(2100)
    expect(budget.reasoningTokens).toBe(192_000)
    expect(budget.totalTokens).toBe(194_100)
  })

  it('蓝图与 50 章章卡按规模放大，不再被固定 4000/16000 卡死', () => {
    const blueprint = computeModelBudget({
      purpose: 'blueprint',
      chapterCount: 6,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'on',
      reasoningEffort: 'max',
      supportsThinking: true,
    })
    expect(blueprint.visibleTokens).toBe(4300)
    expect(blueprint.totalTokens).toBe(196_300)

    const plans = computeModelBudget({
      purpose: 'plans',
      chapterCount: 50,
      modelMaxOutput: MODEL_MAX,
      agentMaxOutput: 96_000,
      thinkingMode: 'on',
      reasoningEffort: 'max',
      supportsThinking: true,
    })
    expect(plans.visibleTokens).toBe(47_000)
    expect(plans.reasoningTokens).toBe(49_000)
    expect(plans.totalTokens).toBe(96_000)
  })

  it('推理强度决定推理地板，关闭思考时为零', () => {
    const base = {
      purpose: 'semantic' as const,
      textChars: 2400,
      modelMaxOutput: MODEL_MAX,
      supportsThinking: true,
    }
    expect(reasoningOutputBudget({ ...base, thinkingMode: 'off', reasoningEffort: 'max' })).toBe(0)
    expect(reasoningOutputBudget({ ...base, thinkingMode: 'on', reasoningEffort: 'low' })).toBe(
      32_000,
    )
    expect(reasoningOutputBudget({ ...base, thinkingMode: 'on', reasoningEffort: 'xhigh' })).toBe(
      128_000,
    )
    expect(reasoningOutputBudget({ ...base, thinkingMode: 'on', reasoningEffort: 'max' })).toBe(
      192_000,
    )
    expect(
      reasoningOutputBudget({
        ...base,
        thinkingMode: 'on',
        reasoningEffort: 'max',
        supportsThinking: false,
      }),
    ).toBe(0)
  })

  it('评审/语义/摘要按正文长度计算可见预算', () => {
    const review = visibleOutputBudget({
      purpose: 'review',
      textChars: 3000,
      modelMaxOutput: MODEL_MAX,
    })
    expect(review).toBe(2200)
    const semantic = visibleOutputBudget({
      purpose: 'semantic',
      textChars: 3000,
      modelMaxOutput: MODEL_MAX,
    })
    expect(semantic).toBe(1200)
    const summary = visibleOutputBudget({
      purpose: 'summary',
      textChars: 3000,
      modelMaxOutput: MODEL_MAX,
    })
    expect(summary).toBe(1200)
  })

  it('定点精修按正文长度计算可见预算并保留 requestedTokens 下限', () => {
    const visible = visibleOutputBudget({
      purpose: 'polish',
      textChars: 3000,
      modelMaxOutput: MODEL_MAX,
    })
    expect(visible).toBe(1700)
    const budget = computeModelBudget({
      purpose: 'polish',
      textChars: 3000,
      requestedTokens: 12000,
      modelMaxOutput: 128000,
    })
    expect(budget.visibleTokens).toBe(12000)
    expect(budget.totalTokens).toBeGreaterThanOrEqual(12000)
  })

  it('账本/世界观/兜底预算按实体规模计算', () => {
    expect(
      visibleOutputBudget({
        purpose: 'ledger',
        entityCount: 10,
        textChars: 3000,
        modelMaxOutput: MODEL_MAX,
      }),
    ).toBe(2100)
    expect(
      visibleOutputBudget({
        purpose: 'world',
        entityCount: 10,
        modelMaxOutput: MODEL_MAX,
      }),
    ).toBe(1800)
    expect(
      visibleOutputBudget({
        purpose: 'unknown' as never,
        textChars: 3000,
        modelMaxOutput: MODEL_MAX,
      }),
    ).toBe(1800)
  })

  it('推理强度覆盖 minimal/none/default，非法上限安全回退', () => {
    const base = {
      purpose: 'ledger' as const,
      textChars: 3000,
      entityCount: 10,
      modelMaxOutput: MODEL_MAX,
      supportsThinking: true,
    }
    expect(reasoningOutputBudget({ ...base, thinkingMode: 'on', reasoningEffort: 'minimal' })).toBe(
      16_000,
    )
    expect(reasoningOutputBudget({ ...base, thinkingMode: 'on', reasoningEffort: 'none' })).toBe(0)
    expect(
      reasoningOutputBudget({ ...base, thinkingMode: 'auto', reasoningEffort: 'default' }),
    ).toBe(128_000)
    const noAgentCap = computeModelBudget({
      purpose: 'draft',
      wordTargetMax: 2800,
      modelMaxOutput: MODEL_MAX,
      agentMaxOutput: 0,
      thinkingMode: 'on',
      reasoningEffort: 'max',
      supportsThinking: true,
    })
    expect(noAgentCap.totalTokens).toBe(194_100)
    const cappedByOne = computeModelBudget({
      purpose: 'draft',
      wordTargetMax: 2800,
      modelMaxOutput: 0,
      thinkingMode: 'on',
      reasoningEffort: 'max',
      supportsThinking: true,
    })
    expect(cappedByOne.totalTokens).toBe(1)
    expect(cappedByOne.visibleTokens).toBe(1)
    expect(cappedByOne.reasoningTokens).toBe(0)
  })

  it('短章正文预算可低于 1200，不再诱导模型超写', () => {
    const shortDraft = computeModelBudget({
      purpose: 'draft',
      wordTargetMax: 1000,
      requestedTokens: 900,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'off',
    })
    expect(shortDraft.visibleTokens).toBe(750)
    expect(shortDraft.totalTokens).toBe(750)
    const shortPlan = computeModelBudget({
      purpose: 'plan',
      wordTargetMax: 1000,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'off',
    })
    expect(shortPlan.totalTokens).toBe(1200)
  })

  it('300–500 字微章不再被 600 token 地板顶到超写', () => {
    const micro = computeModelBudget({
      purpose: 'draft',
      wordTargetMax: 500,
      requestedTokens: 450,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'off',
    })
    expect(micro.visibleTokens).toBe(375)
    expect(micro.totalTokens).toBe(375)
    const minMicro = visibleOutputBudget({
      purpose: 'revise',
      wordTargetMax: 300,
      modelMaxOutput: MODEL_MAX,
    })
    expect(minMicro).toBe(225)
    const normal = computeModelBudget({
      purpose: 'draft',
      wordTargetMax: 1000,
      requestedTokens: 900,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'off',
    })
    expect(normal.visibleTokens).toBe(750)
  })

  it('截断稿修复可临时超过目标预算，补完整后再压缩', () => {
    const repair = computeModelBudget({
      purpose: 'revise',
      wordTargetMax: 800,
      requestedTokens: 690,
      allowRequestedOverflow: true,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'off',
    })
    expect(repair.visibleTokens).toBe(690)
    const normal = computeModelBudget({
      purpose: 'revise',
      wordTargetMax: 800,
      requestedTokens: 690,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'off',
    })
    expect(normal.visibleTokens).toBe(600)
  })

  it('超写压缩可低于目标预算，否则模型永远按目标上限写', () => {
    const compressed = computeModelBudget({
      purpose: 'revise',
      wordTargetMax: 800,
      requestedTokens: 510,
      allowRequestedUnderflow: true,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'off',
    })
    expect(compressed.visibleTokens).toBe(510)
  })

  it('调用方预算作为下限，Agent/模型上限只做天花板', () => {
    const requested = computeModelBudget({
      purpose: 'plan',
      wordTargetMax: 1000,
      requestedTokens: 1800,
      modelMaxOutput: MODEL_MAX,
      thinkingMode: 'off',
    })
    expect(requested.visibleTokens).toBe(1800)
    expect(requested.reasoningTokens).toBe(0)
    expect(requested.totalTokens).toBe(1800)

    const capped = computeModelBudget({
      purpose: 'draft',
      wordTargetMax: 2800,
      modelMaxOutput: MODEL_MAX,
      agentMaxOutput: 5000,
      thinkingMode: 'on',
      reasoningEffort: 'max',
      supportsThinking: true,
    })
    expect(capped.totalTokens).toBe(5000)
    expect(capped.visibleTokens).toBe(2100)
    expect(capped.reasoningTokens).toBe(2900)

    const modelCapped = computeModelBudget({
      purpose: 'draft',
      wordTargetMax: 2800,
      modelMaxOutput: 4000,
      thinkingMode: 'on',
      reasoningEffort: 'max',
      supportsThinking: true,
    })
    expect(modelCapped.totalTokens).toBe(4000)
  })
})
