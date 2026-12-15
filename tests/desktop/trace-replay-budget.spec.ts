import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { assertReplayBudget } from '../../apps/desktop/src/main/trace-replay-budget.js'

function snapshot(overrides: Partial<Parameters<typeof assertReplayBudget>[0]> = {}) {
  return {
    projectCents: 100,
    projectLimitCents: 3000,
    globalTodayCents: 200,
    reservedCents: 100,
    dayBudgetCents: 8000,
    chapterBudgetCents: 1500,
    budgetAction: 'pause' as const,
    ...overrides,
  }
}

describe('轨迹回放预算硬闸', () => {
  it('取项目余额、日余额与单章预算的最小值', () => {
    expect(assertReplayBudget(snapshot())).toEqual({
      projectRemainingCents: 2900,
      dayRemainingCents: 7700,
      limitCents: 1500,
    })
    expect(
      assertReplayBudget(
        snapshot({ projectCents: 2700, dayBudgetCents: 800, chapterBudgetCents: 5000 }),
      ),
    ).toMatchObject({ projectRemainingCents: 300, dayRemainingCents: 500, limitCents: 300 })
    expect(
      assertReplayBudget(snapshot({ budgetAction: 'warn', chapterBudgetCents: 1000 })),
    ).toMatchObject({ limitCents: 1100 })
  })

  it('项目预算耗尽拒绝', () => {
    expect(() => assertReplayBudget(snapshot({ projectCents: 3000 }))).toThrow(InkError)
    try {
      assertReplayBudget(snapshot({ projectCents: 3100 }))
    } catch (error) {
      expect(error).toBeInstanceOf(InkError)
      expect((error as InkError).code).toBe('INK_COST_BUDGET_EXCEEDED')
      expect((error as InkError).message).toContain('项目预算已耗尽')
    }
  })

  it('全局日预算包含 in-flight 预占', () => {
    const input = snapshot({ globalTodayCents: 7900, reservedCents: 100 })
    expect(() => assertReplayBudget(input)).toThrow(InkError)
    try {
      assertReplayBudget(input)
    } catch (error) {
      expect((error as InkError).code).toBe('INK_COST_BUDGET_EXCEEDED')
      expect((error as InkError).message).toContain('今日预算已被全部项目用尽')
      expect((error as InkError).details).toMatchObject({
        globalTodayCents: 7900,
        reservedCents: 100,
        dayBudgetCents: 8000,
      })
    }
  })

  it('单章预算为 0 时拒绝且附带三项余额', () => {
    const input = snapshot({ chapterBudgetCents: 0 })
    expect(() => assertReplayBudget(input)).toThrow(InkError)
    try {
      assertReplayBudget(input)
    } catch (error) {
      expect((error as InkError).message).toContain('单章预算已耗尽')
      expect((error as InkError).details).toMatchObject({
        projectRemainingCents: 2900,
        dayRemainingCents: 7700,
        chapterBudgetCents: 0,
      })
    }
  })
})
