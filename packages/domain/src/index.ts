import { InkError } from '@inkcube/contract'
import type { ChapterScore, ScoreDimension, Stage } from '@inkcube/contract'

/* ------------------------------------------------------------------ */
/* 字数口径（规则书 §11.1，唯一实现）                                  */
/* ------------------------------------------------------------------ */

const graphemeSegmenter = new Intl.Segmenter('zh-Hans', { granularity: 'grapheme' })

/**
 * 去掉 Markdown 标记符，但保留正文内容与全部标点。
 * 注意：这里不做 HTML 清洗；HTML 由 R-F-02 lint 判定。
 */
export function stripMarkdown(text: string): string {
  return text
    .replace(/```/g, '')
    .replace(/`/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-+*]\s+/gm, '$1')
    .replace(/^(\s*)>\s?/gm, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(?<!\*)\*(?!\*)/g, '')
    .replace(/(?<!_)_(?!_)/g, '')
}

/**
 * 引擎、UI、门控、导出共用的字数口径。
 * - 排除空白与 Markdown 标记符
 * - 保留汉字、字母、数字、全部标点（省略号 …… 按 2 个码点计）
 * - emoji 按 grapheme 计 1
 */
export function countChars(text: string): number {
  const normalized = stripMarkdown(text).replace(/\s/gu, '')
  return [...graphemeSegmenter.segment(normalized)].length
}

export function countParagraphs(text: string): number {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean).length
}

/* ------------------------------------------------------------------ */
/* 状态机（架构书 §8.2 / 规则书 §2.1）                                 */
/* ------------------------------------------------------------------ */

export const STAGE_ORDER = [
  'idle',
  'P0',
  'P1',
  'P2',
  'P3',
  'P4',
  'P5',
  'P6',
  'P7',
  'P8',
  'P9',
  'done',
] as const satisfies readonly Stage[]

export const STAGE_INDEX: Record<Stage, number> = Object.fromEntries(
  STAGE_ORDER.map((stage, index) => [stage, index]),
) as Record<Stage, number>

const EXPLICIT_TRANSITIONS = new Set<string>([
  'P0->P1',
  'P1->P2',
  'P2->P3',
  'P3->P4',
  'P4->P5',
  'P4->P6',
  'P5->P4',
  'P6->P5',
  'P6->P7',
  'P6->P3',
  'P7->P8',
  'P8->P9',
  'P9->done',
])

export function isLegalTransition(from: Stage, to: Stage): boolean {
  if (from === to) return false

  // 任意 → idle：abort，丢弃未提交产物；不得删除已归档章
  if (to === 'idle') return from !== 'idle'

  // 已归档章重开：done → P3，走 G-D，后续章需提示摘要/账本可能失效
  if (from === 'done') return to === 'P3'

  if (from === 'idle') return to === 'P0'

  // 任意 → 前一阶段：rollback(to)，必填 reason
  if (STAGE_INDEX[to] === STAGE_INDEX[from] - 1) return true

  return EXPLICIT_TRANSITIONS.has(`${from}->${to}`)
}

export function assertLegalTransition(from: Stage, to: Stage): void {
  if (!isLegalTransition(from, to)) {
    throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', `非法阶段迁移：${from} → ${to}`, {
      from,
      to,
    })
  }
}

export function nextStages(from: Stage): Stage[] {
  return STAGE_ORDER.filter((to) => isLegalTransition(from, to))
}

/* ------------------------------------------------------------------ */
/* 评分（规则书 §5）                                                   */
/* ------------------------------------------------------------------ */

export const SCORE_DIMENSIONS: readonly ScoreDimension[] = [
  { id: 'R-W-01', name: '开篇钩子', max: 15, group: 'A', source: 'model' },
  { id: 'R-W-02', name: '冲突与张力', max: 15, group: 'A', source: 'model' },
  { id: 'R-W-03', name: '情节推进', max: 15, group: 'A', source: 'model' },
  { id: 'R-W-04', name: '人物塑造', max: 15, group: 'A', source: 'model' },
  { id: 'R-W-05', name: '对话与场景', max: 15, group: 'A', source: 'model' },
  { id: 'R-W-06', name: '情绪与节奏', max: 15, group: 'A', source: 'hybrid' },
  { id: 'R-W-07', name: '爽感与代入', max: 10, group: 'B', source: 'model' },
  { id: 'R-W-08', name: '信息密度', max: 8, group: 'B', source: 'machine' },
  { id: 'R-W-09', name: '章末钩子', max: 10, group: 'B', source: 'hybrid' },
  { id: 'R-W-10', name: '语言流畅度', max: 6, group: 'B', source: 'machine' },
  { id: 'R-W-11', name: '留存预测', max: 6, group: 'B', source: 'model' },
  { id: 'R-W-12', name: '差异化卖点', max: 5, group: 'B', source: 'model' },
  { id: 'R-W-13', name: '格式合规', max: 6, group: 'C', source: 'machine' },
  { id: 'R-W-14', name: '字数与结构', max: 5, group: 'C', source: 'machine' },
  { id: 'R-W-15', name: '设定连续性', max: 4, group: 'C', source: 'machine' },
] as const

export const SCORE_TOTAL_MAX = 150
export const GROUP_MAX = { A: 90, B: 45, C: 15 } as const

export const MACHINE_DIMENSION_IDS = SCORE_DIMENSIONS.filter(
  (dimension) => dimension.source === 'machine',
).map((dimension) => dimension.id)

export const MACHINE_MAX = SCORE_DIMENSIONS.filter(
  (dimension) => dimension.source === 'machine',
).reduce((sum, dimension) => sum + dimension.max, 0)

export function computeScore(
  chapterNo: number,
  values: Readonly<Record<string, number | undefined>>,
): ChapterScore {
  const dimensions: Record<string, number> = {}
  let total = 0
  let groupA = 0
  let groupB = 0
  let groupC = 0
  let machineTotal = 0

  for (const dimension of SCORE_DIMENSIONS) {
    const raw = values[dimension.id] ?? 0
    const value = Math.max(0, Math.min(dimension.max, raw))
    dimensions[dimension.id] = value
    total += value
    if (dimension.group === 'A') groupA += value
    if (dimension.group === 'B') groupB += value
    if (dimension.group === 'C') groupC += value
    if (dimension.source === 'machine') machineTotal += value
  }

  return { chapterNo, total, groupA, groupB, groupC, machineTotal, dimensions }
}

export function isPassingScore(
  score: Pick<ChapterScore, 'total' | 'groupA' | 'dimensions'>,
  minScore = 120,
): boolean {
  const allPositive = SCORE_DIMENSIONS.every(
    (dimension) => (score.dimensions[dimension.id] ?? 0) > 0,
  )
  return score.total >= minScore && score.groupA >= 60 && allPositive
}

export function assertScoreRange(values: Readonly<Record<string, number>>): void {
  for (const dimension of SCORE_DIMENSIONS) {
    const value = values[dimension.id]
    if (value === undefined) continue
    if (value < 0 || value > dimension.max) {
      throw new RangeError(`${dimension.id} 得分 ${value} 超出 [0, ${dimension.max}]`)
    }
  }
}
