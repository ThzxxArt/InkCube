export interface ScoreChartDomain {
  min: number
  max: number
}

/**
 * 最近章节评分图的纵轴。
 *
 * 固定 0–150 会让 120 门槛永远贴在图表顶部；这里按本章分数与门槛
 * 动态留 8 分余量，并限制在 0–150。章节高于门槛时，门槛线会落在
 * 柱子下方，而不是永远在最上面。
 */
export function scoreChartDomain(scores: readonly number[], minScore: number): ScoreChartDomain {
  if (scores.length === 0) return { min: 0, max: 150 }
  const lowest = Math.min(...scores, minScore)
  const highest = Math.max(...scores, minScore)
  return {
    min: Math.max(0, Math.floor((lowest - 8) / 10) * 10),
    max: Math.min(150, Math.ceil((highest + 8) / 10) * 10),
  }
}

export function scoreChartPercent(value: number, domain: ScoreChartDomain): number {
  const span = Math.max(10, domain.max - domain.min)
  return Math.max(0, Math.min(100, ((value - domain.min) / span) * 100))
}
