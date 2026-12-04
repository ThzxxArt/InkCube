import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { RunEvent, TraceRunSummary } from '@inkcube/contract'

export const useTraceStore = defineStore('trace', () => {
  const runs = ref<TraceRunSummary[]>([])
  const events = ref<RunEvent[]>([])
  const selectedRun = ref<string | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function load(projectId: string): Promise<void> {
    loading.value = true
    error.value = null
    try {
      if (window.ink) {
        runs.value = await window.ink.trace.runs(projectId)
        selectedRun.value = runs.value[0]?.id ?? null
        if (selectedRun.value)
          events.value = await window.ink.trace.events(projectId, selectedRun.value)
      }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      loading.value = false
    }
  }

  async function select(projectId: string, runId: string): Promise<void> {
    selectedRun.value = runId
    if (window.ink) events.value = await window.ink.trace.events(projectId, runId)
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

  return { runs, events, selectedRun, loading, error, load, select, replay, fork }
})
