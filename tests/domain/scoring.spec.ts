import { describe, expect, it } from 'vitest'
import {
  MACHINE_DIMENSION_IDS,
  MACHINE_MAX,
  SCORE_DIMENSIONS,
  SCORE_TOTAL_MAX,
  assertScoreRange,
  computeScore,
  isPassingScore,
} from '@inkcube/domain'

describe('15 维 / 150 分（规则书 §5）', () => {
  it('维度数与总分闭合', () => {
    expect(SCORE_DIMENSIONS).toHaveLength(15)
    expect(SCORE_DIMENSIONS.reduce((sum, dimension) => sum + dimension.max, 0)).toBe(150)
    expect(SCORE_TOTAL_MAX).toBe(150)
    expect(MACHINE_DIMENSION_IDS).toHaveLength(5)
    expect(MACHINE_MAX).toBe(29)
  })

  it('满分与分组', () => {
    const values = Object.fromEntries(
      SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
    )
    const score = computeScore(1, values)
    expect(score.total).toBe(150)
    expect(score.groupA).toBe(90)
    expect(score.groupB).toBe(45)
    expect(score.groupC).toBe(15)
    expect(score.machineTotal).toBe(29)
  })

  it('门槛同时检查总分与 A 组', () => {
    const values = Object.fromEntries(
      SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
    )
    const full = computeScore(1, values)
    expect(isPassingScore(full)).toBe(true)

    const lowA = { ...full, groupA: 59 }
    expect(isPassingScore(lowA)).toBe(false)

    const lowTotal = { ...full, total: 119 }
    expect(isPassingScore(lowTotal)).toBe(false)
  })

  it('越界分数被拒绝', () => {
    expect(() => assertScoreRange({ 'R-W-01': 16 })).toThrow()
  })

  it('缺失维度按 0 计，低分与缺维度都不过门槛', () => {
    const partial = computeScore(2, { 'R-W-01': 10 })
    expect(partial.dimensions['R-W-02']).toBe(0)
    expect(isPassingScore(partial)).toBe(false)
    expect(() => assertScoreRange({ 'R-W-01': 10 })).not.toThrow()
    expect(() => assertScoreRange({ 'R-W-01': -1 })).toThrow()
  })
})
