import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { RuntimeOperation, RuntimeSnapshot } from '@inkcube/contract'

/**
 * 主进程真实持有的后台任务。
 *
 * 渲染层只靠 pipeline 事件判断“是否在跑”会在窗口重载、长时间静默或
 * 切换项目后丢状态；这里以主进程快照为准，pipeline 事件只负责触发刷新。
 */
export const useRuntimeStore = defineStore('runtime', () => {
  const operations = ref<RuntimeOperation[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const loadedAt = ref<string | null>(null)
  let inflight: Promise<void> | null = null
  let token = 0

  const count = computed(() => operations.value.length)

  async function refresh(force = false): Promise<void> {
    if (typeof window === 'undefined' || !window.ink?.runtime) {
      operations.value = []
      return
    }
    if (inflight && !force) return inflight
    const current = ++token
    const run = (async () => {
      loading.value = true
      error.value = null
      try {
        const snapshot: RuntimeSnapshot = await window.ink.runtime.snapshot()
        if (current !== token) return
        operations.value = snapshot.operations
        loadedAt.value = snapshot.at
      } catch (cause) {
        if (current !== token) return
        error.value = cause instanceof Error ? cause.message : String(cause)
        operations.value = []
      } finally {
        if (current === token) loading.value = false
      }
    })()
    inflight = run
    try {
      await run
    } finally {
      if (inflight === run) inflight = null
    }
  }

  function forProject(projectId?: string): RuntimeOperation[] {
    if (!projectId) return []
    return operations.value.filter((operation) => operation.projectId === projectId)
  }

  function operationForProject(projectId?: string): RuntimeOperation | null {
    return forProject(projectId)[0] ?? null
  }

  function isRunning(projectId?: string): boolean {
    if (!projectId) return operations.value.length > 0
    return operations.value.some((operation) => operation.projectId === projectId)
  }

  async function cancel(key: string): Promise<void> {
    if (!window.ink) return
    await window.ink.run.cancel(key)
  }

  return {
    operations,
    loading,
    error,
    loadedAt,
    count,
    refresh,
    forProject,
    operationForProject,
    isRunning,
    cancel,
  }
})
