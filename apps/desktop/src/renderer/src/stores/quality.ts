import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { QualityRow } from '@inkcube/contract'

export const useQualityStore = defineStore('quality', () => {
  const rows = ref<QualityRow[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function load(projectId: string): Promise<void> {
    loading.value = true
    error.value = null
    try {
      if (window.ink) rows.value = await window.ink.quality.list(projectId)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      loading.value = false
    }
  }

  return { rows, loading, error, load }
})
