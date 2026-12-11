import { describe, expect, it } from 'vitest'
import {
  inspectWordCount,
  resolveWordTarget,
  validWordTarget,
  wordCountPasses,
  wordCountTolerance,
} from '@inkcube/domain'

describe('word target', () => {
  it('只有作者显式设置的章卡 wordTarget 才优先于项目区间', () => {
    expect(
      resolveWordTarget(
        {
          wordTarget: { min: 2600, max: 3000 },
          wordTargetSource: 'manual',
        },
        { wordsMin: 2600, wordsMax: 3400 },
      ),
    ).toEqual({ min: 2600, max: 3000 })
    // 模型/蓝图生成或旧计划没有 manual 标记：项目设置始终是合同。
    expect(
      resolveWordTarget(
        { wordTarget: { min: 2600, max: 3000 } },
        { wordsMin: 2200, wordsMax: 3200 },
      ),
    ).toEqual({ min: 2200, max: 3200 })
    expect(
      resolveWordTarget(
        { wordTarget: { min: 2600, max: 3000 }, wordTargetSource: 'project' },
        { wordsMin: 2200, wordsMax: 3200 },
      ),
    ).toEqual({ min: 2200, max: 3200 })
    expect(resolveWordTarget(null, { wordsMin: 2600, wordsMax: 3400 })).toEqual({
      min: 2600,
      max: 3400,
    })
  })

  it('非法章卡区间回退项目区间', () => {
    expect(validWordTarget({ min: 0, max: 3000 })).toBeNull()
    expect(validWordTarget({ min: 3000, max: 3000 })).toBeNull()
    expect(validWordTarget({ min: '2600', max: 3400 })).toBeNull()
    expect(
      resolveWordTarget({ wordTarget: { min: 4000, max: 3000 } }, { wordsMin: 10, wordsMax: 2000 }),
    ).toEqual({ min: 10, max: 2000 })
  })

  it('±5% 容差只影响门控，不改变目标区间', () => {
    const target = { min: 2600, max: 3400 }
    expect(wordCountTolerance(3400)).toBe(170)
    const under = inspectWordCount(2500, target)
    expect(under.state).toBe('under')
    expect(under.gateState).toBe('ok')
    expect(under.allowedMin).toBe(2430)
    expect(under.allowedMax).toBe(3570)
    expect(wordCountPasses(2500, target)).toBe(true)
    expect(wordCountPasses(2400, target)).toBe(false)
    expect(wordCountPasses(3600, target)).toBe(false)
  })

  it('目标区间内与超出容差的状态清晰', () => {
    const target = { min: 2600, max: 3400 }
    const ok = inspectWordCount('字'.repeat(3000), target)
    expect(ok).toMatchObject({ chars: 3000, state: 'ok', gateState: 'ok', distance: 0 })
    const over = inspectWordCount(4000, target)
    expect(over).toMatchObject({ state: 'over', gateState: 'over', distance: 600 })
  })
})
