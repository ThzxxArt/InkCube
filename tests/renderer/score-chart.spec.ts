import { describe, expect, it } from 'vitest'
import {
  scoreChartDomain,
  scoreChartPercent,
} from '../../apps/desktop/src/renderer/src/utils/score-chart.js'

describe('指挥台评分图纵轴', () => {
  it('章节高于门槛时，门槛线落在柱子下方而不是顶部', () => {
    const domain = scoreChartDomain([128, 131, 126, 129], 120)
    expect(domain).toEqual({ min: 110, max: 140 })
    expect(scoreChartPercent(131, domain)).toBeGreaterThan(scoreChartPercent(120, domain))
    expect(scoreChartPercent(120, domain)).toBeLessThan(50)
  })

  it('空数据保持 0–150，避免图表塌陷', () => {
    expect(scoreChartDomain([], 120)).toEqual({ min: 0, max: 150 })
  })

  it('低分章节仍包含门槛线，并被限制在 0–150', () => {
    const domain = scoreChartDomain([96, 102], 120)
    expect(domain.min).toBe(80)
    expect(domain.max).toBe(130)
    expect(scoreChartPercent(150, domain)).toBe(100)
    expect(scoreChartPercent(0, domain)).toBe(0)
  })
})
