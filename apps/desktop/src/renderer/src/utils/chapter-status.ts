import type { QualityRow } from '@inkcube/contract'

export type ChapterActionKind = 'open' | 'generate' | 'wait'

export interface ChapterAction {
  kind: ChapterActionKind
  label: string
  disabled: boolean
}

/** 章节状态对作者的可读名称；P0–P9 统一显示为阶段。 */
export function chapterStatusLabel(status: string | undefined | null): string {
  if (!status) return '未开始'
  if (status === 'done' || status === 'archived') return '已归档'
  if (status === 'idle') return '未开始'
  if (/^P\d$/u.test(status)) return `阶段 ${status}`
  return status
}

export function chapterStatusType(
  status: string | undefined | null,
): 'success' | 'warning' | 'info' | 'default' {
  if (status === 'done' || status === 'archived') return 'success'
  if (status?.startsWith('P')) return 'warning'
  if (status === 'idle' || !status) return 'default'
  return 'info'
}

export function nextChapterNo(archivedChapters: number, totalChapters: number): number {
  const total = Math.max(1, Math.round(totalChapters || 1))
  return Math.max(1, Math.min(total, Math.round(archivedChapters || 0) + 1))
}

/**
 * 章节表行的主操作。
 *
 * 只有“下一章且还没有正文”才直接给生成入口；已有草稿或评分时优先回稿件台，
 * 避免在指挥台误覆盖作者正在改的内容。
 */
export function chapterRowAction(
  row: Pick<QualityRow, 'chapterNo' | 'status' | 'wordCount' | 'score'>,
  targetChapter: number,
): ChapterAction {
  if (row.status === 'done' || row.status === 'archived') {
    return { kind: 'open', label: '查看', disabled: false }
  }
  const hasDraft = (row.wordCount ?? 0) > 0 || row.score !== null
  if (row.chapterNo === targetChapter && !hasDraft) {
    return { kind: 'generate', label: '生成', disabled: false }
  }
  if (row.chapterNo <= targetChapter || hasDraft) {
    return { kind: 'open', label: hasDraft ? '继续写' : '查看', disabled: false }
  }
  return { kind: 'wait', label: '等待', disabled: true }
}
