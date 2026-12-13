import type { OutlineRow } from '@inkcube/contract'

/**
 * 插件视图打开时默认选哪一章。
 *
 * 优先下一待写章（archived + 1）；如果章卡表里还没有这一行，再看第一个
 * 未完成章；两者都没有时才停在下一待写章。不能回退到第 1 章，否则已归档
 * 项目会一打开就显示最早的一章。
 */
export function pickInitialChapter(
  rows: Array<Pick<OutlineRow, 'chapterNo' | 'status'>>,
  archivedChapters: number,
): number {
  const preferred = Math.max(1, Math.round(archivedChapters || 0) + 1)
  const nextRow = rows.find((row) => row.chapterNo === preferred)
  if (nextRow) return nextRow.chapterNo
  const firstWriting = rows.find((row) => row.status !== 'done' && row.status !== 'archived')
  return firstWriting?.chapterNo ?? preferred
}
