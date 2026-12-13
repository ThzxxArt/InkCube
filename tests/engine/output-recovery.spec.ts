import { describe, expect, it } from 'vitest'
import { InkError, type LlmThinkingSettings } from '@inkcube/contract'
import { isLengthFinish, isRetryableEmptyOutput, planEmptyOutputRetry } from '@inkcube/engine'

const thinking: LlmThinkingSettings = {
  mode: 'auto',
  effort: 'default',
  budgetTokens: null,
  display: 'summarized',
}

const empty = (details?: unknown): InkError =>
  new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型返回空内容', details)

describe('空输出恢复策略', () => {
  it('只把空内容视为可恢复错误', () => {
    expect(isRetryableEmptyOutput(empty())).toBe(true)
    expect(isRetryableEmptyOutput(new InkError('INK_LLM_AUTH_FAILED'))).toBe(false)
    expect(isRetryableEmptyOutput(new Error('boom'))).toBe(false)
  })

  it('思考吃满预算时大幅提高 max_tokens，但绝不改用户思考设置', () => {
    const plan = planEmptyOutputRetry({
      error: empty({ finishReason: 'length', reasoningChars: 100_000 }),
      attempt: 1,
      maxTokens: 17_000,
      maxOutputTokens: 384_000,
      thinking,
    })
    expect(plan).toMatchObject({
      attempt: 2,
      maxTokens: 64_000,
      stream: false,
      reason: 'reasoning_only',
    })
    expect(plan?.thinking).toEqual(thinking)
  })

  it('第二次重试继续翻倍输出预算，思考设置保持不变', () => {
    const first = planEmptyOutputRetry({
      error: empty({ finishReason: 'length', reasoningChars: 100_000 }),
      attempt: 1,
      maxTokens: 17_000,
      maxOutputTokens: 384_000,
      thinking,
    })
    expect(first).toMatchObject({ attempt: 2, maxTokens: 64_000, reason: 'reasoning_only' })

    const second = planEmptyOutputRetry({
      error: empty({ finishReason: 'length', reasoningChars: 100_000 }),
      attempt: 2,
      maxTokens: first!.maxTokens,
      maxOutputTokens: 384_000,
      thinking,
    })
    expect(second?.attempt).toBe(3)
    expect(second?.maxTokens).toBe(128_000)
    expect(second?.thinking).toEqual(thinking)
  })

  it('取消、达到上限或非空内容错误不重试', () => {
    const base = {
      error: empty(),
      attempt: 1,
      maxTokens: 5000,
      maxOutputTokens: 128_000,
      thinking,
    }
    expect(planEmptyOutputRetry({ ...base, aborted: true })).toBeNull()
    expect(planEmptyOutputRetry({ ...base, attempt: 3 })).toBeNull()
    expect(planEmptyOutputRetry({ ...base, error: new InkError('INK_LLM_AUTH_FAILED') })).toBeNull()
  })

  it('识别各接口族的截断 finishReason', () => {
    for (const reason of ['length', 'max_tokens', 'max_output_tokens']) {
      expect(isLengthFinish(reason), reason).toBe(true)
    }
    for (const reason of ['stop', 'end_turn', 'completed', null, undefined]) {
      expect(isLengthFinish(reason), String(reason)).toBe(false)
    }
  })

  it('输出预算不会超过模型上限', () => {
    const plan = planEmptyOutputRetry({
      error: empty({ finishReason: 'length' }),
      attempt: 1,
      maxTokens: 20_000,
      maxOutputTokens: 30_000,
      thinking,
    })
    expect(plan?.maxTokens).toBe(30_000)
    expect(plan?.thinking).toEqual(thinking)
  })
})
