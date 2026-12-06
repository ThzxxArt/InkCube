import { onBeforeUnmount, watch } from 'vue'
import type { DataScope } from '@inkcube/contract'
import { useSyncStore } from '@/stores/sync'

/**
 * 订阅主进程的数据变更广播，按 scope 做防抖刷新。
 *
 * 页面不再依赖“离开再回来”或 20 秒轮询；任何写操作完成后主进程都会广播，
 * 同一本书的所有页面共享同一份最新快照。
 */
export function useDataRefresh(
  scopes: DataScope[],
  refresh: () => void | Promise<void>,
  delay = 180,
): void {
  const sync = useSyncStore()
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(
    () => scopes.map((scope) => sync.versions[scope]).join(':'),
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
