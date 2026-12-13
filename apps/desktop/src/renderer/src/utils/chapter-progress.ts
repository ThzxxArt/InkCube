import type { ChapterGenerateProgressEvent } from '@inkcube/contract'

/** 生成进度事件只属于发起它的项目与章节；跨项目/跨章事件必须丢弃。 */
export function isChapterProgressFor(
  event: ChapterGenerateProgressEvent | null | undefined,
  projectId: string,
  chapterNo: number,
): boolean {
  if (!event || !projectId) return false
  return event.projectId === projectId && event.chapterNo === chapterNo
}
