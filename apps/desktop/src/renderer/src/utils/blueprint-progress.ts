import type { BlueprintProgressEvent } from '@inkcube/contract'

/** 蓝图进度只属于发起它的项目；跨项目事件必须丢弃。 */
export function isBlueprintProgressFor(
  event: BlueprintProgressEvent | null | undefined,
  projectId: string,
): boolean {
  if (!event || !projectId) return false
  return event.projectId === projectId
}
