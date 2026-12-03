import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { ChapterSnapshot } from '@inkcube/contract'

export const useChapterStore = defineStore('chapter', () => {
  const current = ref<ChapterSnapshot | null>(null)
  const loading = ref(false)
  const saving = ref(false)
  const error = ref<string | null>(null)

  async function load(projectId: string, chapterNo: number): Promise<void> {
    loading.value = true
    error.value = null
    try {
      if (window.ink) {
        current.value = await window.ink.chapter.read(projectId, chapterNo)
      }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      loading.value = false
    }
  }

  async function save(
    projectId: string,
    chapterNo: number,
    text: string,
  ): Promise<ChapterSnapshot | null> {
    saving.value = true
    error.value = null
    try {
      if (!window.ink) return null
      const saved = await window.ink.chapter.saveDraft(projectId, chapterNo, text)
      current.value = saved
      return saved
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return null
    } finally {
      saving.value = false
    }
  }

  return { current, loading, saving, error, load, save }
})
