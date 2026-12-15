import { describe, expect, it, vi } from 'vitest'
import { InkError } from '@inkcube/contract'
import { buildJsonRepairPrompt, isRepairableSchemaError, parseWithRepair } from '@inkcube/engine'

describe('structured output repair', () => {
  it('首次解析成功时不触发修复', async () => {
    const repair = vi.fn()
    const result = await parseWithRepair(
      { text: '{"ok":true}', costCents: 3 },
      (text) => JSON.parse(text) as { ok: boolean },
      repair,
    )
    expect(result).toMatchObject({
      value: { ok: true },
      costCents: 3,
      repaired: false,
      attempts: 1,
    })
    expect(repair).not.toHaveBeenCalled()
  })

  it('schema 失败时携带错误与上一次输出修复一次，并累计成本', async () => {
    const repair = vi.fn(async () => ({ text: '{"ok":true}', costCents: 5 }))
    const result = await parseWithRepair(
      { text: '{"bad":1}', costCents: 3 },
      (text) => {
        const value = JSON.parse(text) as { ok?: boolean }
        if (value.ok !== true) throw new InkError('INK_SCHEMA_FIELD_MISSING', '缺 ok')
        return value
      },
      repair,
    )
    expect(result).toMatchObject({
      value: { ok: true },
      costCents: 8,
      repaired: true,
      attempts: 2,
    })
    expect(repair).toHaveBeenCalledTimes(1)
    const [error, previous] = repair.mock.calls[0] as unknown as [InkError, string]
    expect(error.message).toContain('缺 ok')
    expect(previous).toContain('"bad"')
  })

  it('修复后仍失败时立即抛错，不进入无限重试', async () => {
    const repair = vi.fn(async () => ({ text: '{"still":"bad"}', costCents: 5 }))
    await expect(
      parseWithRepair(
        { text: '{"bad":1}', costCents: 3 },
        () => {
          throw new InkError('INK_SCHEMA_FIELD_MISSING', '仍然缺 ok')
        },
        repair,
      ),
    ).rejects.toMatchObject({
      code: 'INK_SCHEMA_PARSE_FAILED',
      details: { attempts: 2, costCents: 8 },
    })
    expect(repair).toHaveBeenCalledTimes(1)
  })

  it('非 schema 错误不触发修复', async () => {
    const repair = vi.fn()
    await expect(
      parseWithRepair(
        { text: 'x', costCents: 1 },
        () => {
          throw new InkError('INK_LLM_UNAVAILABLE', '网络错误')
        },
        repair,
      ),
    ).rejects.toThrow('网络错误')
    expect(repair).not.toHaveBeenCalled()
  })

  it('修复提示保留原任务、错误与上一次输出，并限制超长输出', () => {
    const prompt = buildJsonRepairPrompt('原始任务', 'x'.repeat(3000), new Error('缺字段'), {
      maxPreviousChars: 1000,
      label: '测试',
    })
    expect(prompt).toContain('原始任务')
    expect(prompt).toContain('缺字段')
    expect(prompt).toContain('已截断')
    expect(prompt.length).toBeLessThan(4000)
    const short = buildJsonRepairPrompt('原始任务', '短输出', '纯文本错误')
    expect(short).toContain('纯文本错误')
    expect(short).toContain('短输出')
    expect(short).not.toContain('已截断')
  })

  it('修复后抛非 Error 时仍生成可读的二次失败信息', async () => {
    let parses = 0
    await expect(
      parseWithRepair(
        { text: '{"bad":1}', costCents: 3 },
        () => {
          parses += 1
          if (parses === 1) throw new InkError('INK_SCHEMA_FIELD_MISSING', '首次缺字段')
          throw '第二次仍不是 JSON'
        },
        async () => ({ text: '{"still":"bad"}', costCents: 5 }),
      ),
    ).rejects.toMatchObject({
      message: expect.stringContaining('结构化输出修复后仍未通过校验：第二次仍不是 JSON'),
      details: {
        firstError: '首次缺字段',
        repairError: '第二次仍不是 JSON',
        attempts: 2,
      },
    })
  })

  it('只把 schema 相关错误视为可修复', () => {
    expect(isRepairableSchemaError(new InkError('INK_SCHEMA_PARSE_FAILED', 'x'))).toBe(true)
    expect(isRepairableSchemaError(new InkError('INK_SCHEMA_FIELD_MISSING', 'x'))).toBe(true)
    expect(isRepairableSchemaError(new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'x'))).toBe(true)
    expect(isRepairableSchemaError(new InkError('INK_LLM_UNAVAILABLE', 'x'))).toBe(false)
    expect(isRepairableSchemaError(new Error('x'))).toBe(false)
  })
})
