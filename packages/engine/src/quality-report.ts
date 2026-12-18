import type { ReviewDetail } from '@inkcube/contract'

export interface QualityReportRow {
  chapterNo: number
  title: string
  status: string
  wordCount: number
  score: number | null
  blockingCount: number
  manualRounds?: number
  autoRounds?: number
  costCents?: number
}

export interface QualityReportIssue {
  chapterNo: number
  code: string
  severity: string
  message: string
}

export interface OverdueForeshadow {
  id: string
  title: string
  dueChapter: number
  currentChapter?: number
}

export interface QualityReportInput {
  project: { title: string; genre: string; platform: string }
  rows: QualityReportRow[]
  details: Record<number, ReviewDetail | null>
  issues?: QualityReportIssue[]
  overdue?: OverdueForeshadow[]
  minScore?: number
  generatedAt?: string
}

/**
 * 审稿报告：逐章得分、未解决 issue、伏笔逾期。
 * 只汇总已有数据，不补写或美化分数。
 */
export function buildQualityReport(input: QualityReportInput): string {
  const minScore = input.minScore ?? 120
  const archived = input.rows.filter((row) => row.status === 'done')
  const scored = input.rows.filter((row) => row.score !== null)
  const average =
    scored.length === 0
      ? null
      : Math.round(scored.reduce((sum, row) => sum + (row.score ?? 0), 0) / scored.length)
  const totalCostCents = input.rows.reduce((sum, row) => sum + (row.costCents ?? 0), 0)
  const manualRounds = input.rows.reduce((sum, row) => sum + (row.manualRounds ?? 0), 0)
  const autoRounds = input.rows.reduce((sum, row) => sum + (row.autoRounds ?? 0), 0)
  const lines = [
    `# 《${input.project.title}》审稿报告`,
    '',
    `- 题材 / 平台：${input.project.genre} / ${input.project.platform}`,
    `- 生成时间：${input.generatedAt ?? new Date().toISOString()}`,
    `- 已归档：${archived.length} / ${input.rows.length} 章`,
    `- 平均分：${average ?? '—'}（门槛 ${minScore}）`,
    `- 阻断项：${input.rows.reduce((sum, row) => sum + row.blockingCount, 0)}`,
    `- 修订轮次：人工 ${manualRounds} / 自动 ${autoRounds}`,
    `- 累计成本：${totalCostCents} 分（约 ¥${(totalCostCents / 100).toFixed(2)}）`,
    '',
    '## 逐章得分',
    '',
    '| 章 | 标题 | 状态 | 字数 | 总分 | A | B | C | 阻断 | 修订(人/自) | 成本(分) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const row of input.rows) {
    const detail = input.details[row.chapterNo]
    lines.push(
      `| ${row.chapterNo} | ${row.title} | ${row.status} | ${row.wordCount} | ${row.score ?? '—'} | ${detail?.groupA ?? '—'} | ${detail?.groupB ?? '—'} | ${detail?.groupC ?? '—'} | ${row.blockingCount} | ${row.manualRounds ?? 0}/${row.autoRounds ?? 0} | ${row.costCents ?? 0} |`,
    )
  }
  lines.push('', '## 未解决 issue', '')
  const issues = input.issues ?? []
  if (issues.length === 0) {
    lines.push('无。')
  } else {
    lines.push('| 章 | 代码 | 级别 | 说明 |', '| --- | --- | --- | --- |')
    for (const issue of issues) {
      lines.push(`| ${issue.chapterNo} | ${issue.code} | ${issue.severity} | ${issue.message} |`)
    }
  }
  lines.push('', '## 伏笔逾期', '')
  const overdue = input.overdue ?? []
  if (overdue.length === 0) {
    lines.push('无。')
  } else {
    lines.push('| ID | 伏笔 | 应回收章 | 当前章 |', '| --- | --- | --- | --- |')
    for (const item of overdue) {
      lines.push(
        `| ${item.id} | ${item.title} | ${item.dueChapter} | ${item.currentChapter ?? '—'} |`,
      )
    }
  }
  const below = scored.filter((row) => (row.score ?? 0) < minScore)
  lines.push('', '## 结论', '')
  if (below.length === 0 && issues.length === 0 && overdue.length === 0) {
    lines.push(`全部已评分章节达到 ${minScore} 分，且无未解决 issue。`)
  } else {
    if (below.length > 0) {
      lines.push(
        `低于 ${minScore} 分的章节：${below.map((row) => `第 ${row.chapterNo} 章`).join('、')}。`,
      )
    }
    if (issues.length > 0) {
      lines.push(`仍有 ${issues.length} 条 issue 待处理，建议按阻断级别优先修复。`)
    }
    if (overdue.length > 0) {
      lines.push(`仍有 ${overdue.length} 条逾期伏笔待回收、推进或明确放弃。`)
    }
  }
  lines.push('')
  return lines.join('\n')
}
