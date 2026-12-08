import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { RunEvent, TraceRunSummary } from '@inkcube/contract'

export const useTraceStore = defineStore('trace', () => {
  const runs = ref<TraceRunSummary[]>([])
  const events = ref<RunEvent[]>([])
  const selectedRun = ref<string | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const loadedProjectId = ref<string | null>(null)

  let loadToken = 0
  let selectToken = 0

  async function load(projectId: string): Promise<void> {
    const token = ++loadToken
    loading.value = true
    error.value = null
    if (loadedProjectId.value !== projectId) {
      loadedProjectId.value = projectId
      runs.value = []
      events.value = []
      selectedRun.value = null
    }
    try {
      if (!window.ink) return
      const nextRuns = await window.ink.trace.runs(projectId)
      if (token !== loadToken || loadedProjectId.value !== projectId) return
      runs.value = nextRuns
      selectedRun.value = nextRuns[0]?.id ?? null
      if (selectedRun.value) {
        const nextEvents = await window.ink.trace.events(projectId, selectedRun.value)
        if (token !== loadToken || loadedProjectId.value !== projectId) return
        events.value = nextEvents
      } else {
        events.value = []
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
    if (!window.ink) return
    try {
      const nextEvents = await window.ink.trace.events(projectId, runId)
      if (token !== selectToken || loadedProjectId.value !== projectId) return
      events.value = nextEvents
    } catch (cause) {
      if (token === selectToken)
        error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }

  async function replay(projectId: string, runId: string, model?: string): Promise<string | null> {
    if (!window.ink) return null
    const next = await window.ink.trace.replay(projectId, runId, model)
    await load(projectId)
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
    await load(projectId)
    return next
  }

  function reset(): void {
    loadToken += 1
    selectToken += 1
    runs.value = []
    events.value = []
    selectedRun.value = null
    loading.value = false
    error.value = null
    loadedProjectId.value = null
  }

  return {
    runs,
    events,
    selectedRun,
    loading,
    error,
    loadedProjectId,
    load,
    select,
    replay,
    fork,
    reset,
  }
})
