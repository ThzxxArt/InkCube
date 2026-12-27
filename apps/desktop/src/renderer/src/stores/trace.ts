import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { RunEvent, TraceRunDetail, TraceRunSummary } from '@inkcube/contract'

export const useTraceStore = defineStore('trace', () => {
  const runs = ref<TraceRunSummary[]>([])
  const events = ref<RunEvent[]>([])
  const detail = ref<TraceRunDetail | null>(null)
  const selectedRun = ref<string | null>(null)
  const loading = ref(false)
  const detailLoading = ref(false)
  const error = ref<string | null>(null)
  const loadedProjectId = ref<string | null>(null)

  let loadToken = 0
  let selectToken = 0

  function isModelRun(run: TraceRunSummary): boolean {
    return run.model !== 'machine' && run.model !== 'transaction'
  }

  async function load(projectId: string): Promise<void> {
    const token = ++loadToken
    loading.value = true
    error.value = null
    if (loadedProjectId.value !== projectId) {
      loadedProjectId.value = projectId
      runs.value = []
      events.value = []
      detail.value = null
      selectedRun.value = null
    }
    try {
      if (!window.ink) return
      const nextRuns = await window.ink.trace.runs(projectId)
      if (token !== loadToken || loadedProjectId.value !== projectId) return
      runs.value = nextRuns
      const preferred =
        nextRuns.find((run) => run.id === selectedRun.value) ??
        nextRuns.find(isModelRun) ??
        nextRuns[0]
      selectedRun.value = preferred?.id ?? null
      if (selectedRun.value) {
        await select(projectId, selectedRun.value)
      } else {
        events.value = []
        detail.value = null
      }
    } catch (cause) {
      if (token === loadToken) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      if (token === loadToken) loading.value = false
    }
  }

  async function select(projectId: string, runId: string): Promise<void> {
    const token = ++selectToken
    selectedRun.value = runId
    detailLoading.value = true
    try {
      if (!window.ink) return
      const next = await window.ink.trace.detail(projectId, runId)
      if (token !== selectToken || loadedProjectId.value !== projectId) return
      detail.value = next
      events.value = next.events
    } catch (cause) {
      if (token === selectToken) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        detail.value = null
        events.value = []
      }
    } finally {
      if (token === selectToken) detailLoading.value = false
    }
  }

  async function replay(projectId: string, runId: string, model?: string): Promise<string | null> {
    if (!window.ink) return null
    const next = await window.ink.trace.replay(projectId, runId, model)
    // 等待期间可能已切到别的项目；旧项目的结果不能把新项目的轨迹列表覆盖回去。
    if (loadedProjectId.value === null || loadedProjectId.value === projectId) {
      await load(projectId)
    }
    return next
  }

  async function fork(
    projectId: string,
    runId: string,
    atSeq: number,
    model?: string,
  ): Promise<string | null> {
    if (!window.ink) return null
    const next = await window.ink.trace.fork(projectId, runId, atSeq, model)
    if (loadedProjectId.value === null || loadedProjectId.value === projectId) {
      await load(projectId)
    }
    return next
  }

  function reset(): void {
    loadToken += 1
    selectToken += 1
    runs.value = []
    events.value = []
    detail.value = null
    selectedRun.value = null
    loading.value = false
    detailLoading.value = false
    error.value = null
    loadedProjectId.value = null
  }

  return {
    runs,
    events,
    detail,
    selectedRun,
    loading,
    detailLoading,
    error,
    loadedProjectId,
    load,
    select,
    replay,
    fork,
    reset,
  }
})
