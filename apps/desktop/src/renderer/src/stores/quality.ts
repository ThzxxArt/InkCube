import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { QualityRow, ReviewDetail } from '@inkcube/contract'

export const useQualityStore = defineStore('quality', () => {
  const rows = ref<QualityRow[]>([])
  const detail = ref<ReviewDetail | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function load(projectId: string): Promise<void> {
    loading.value = true
    error.value = null
    try {
      if (window.ink) {
        rows.value = await window.ink.quality.list(projectId)
        const first = rows.value.find((row) => row.score !== null) ?? rows.value[0]
        detail.value = first ? await window.ink.quality.detail(projectId, first.chapterNo) : null
      }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      loading.value = false
    }
  }

  return { rows, detail, loading, error, load }
})
