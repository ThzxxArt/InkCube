import { onBeforeUnmount, watch } from 'vue'
import type { DataScope } from '@inkcube/contract'
import { useSyncStore } from '@/stores/sync'

/**
 * 订阅主进程的数据变更广播，按 scope 做防抖刷新。
 *
 * 传入 projectId 后只跟踪该项目的版本号；A 项目在后台夜航时，B 项目页面
 * 不会因为 A 的 chapter/quality 事件反复重取快照。
 */
export function useDataRefresh(
  scopes: DataScope[],
  refresh: () => void | Promise<void>,
  delay = 180,
  projectId?: string | (() => string),
): void {
  const sync = useSyncStore()
  let timer: ReturnType<typeof setTimeout> | undefined
  const resolveProjectId = (): string | undefined =>
    typeof projectId === 'function' ? projectId() : projectId
  watch(
    () => {
      const active = resolveProjectId()
      const versions = active ? sync.versionsByProject[active] : sync.versions
      return `${active ?? 'global'}:${scopes.map((scope) => versions?.[scope] ?? 0).join(':')}`
    },
    () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        void refresh()
      }, delay)
    },
  )
  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer)
  })
}
