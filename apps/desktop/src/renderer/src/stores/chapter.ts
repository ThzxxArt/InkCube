import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { ChapterSnapshot } from '@inkcube/contract'

export const useChapterStore = defineStore('chapter', () => {
  const current = ref<ChapterSnapshot | null>(null)
  const loading = ref(false)
  const saving = ref(false)
  const error = ref<string | null>(null)
  const currentKey = ref<string | null>(null)

  let loadToken = 0

  function keyOf(projectId: string, chapterNo: number): string {
    return `${projectId}:${chapterNo}`
  }

  async function load(projectId: string, chapterNo: number): Promise<void> {
    const token = ++loadToken
    const key = keyOf(projectId, chapterNo)
    currentKey.value = key
    loading.value = true
    error.value = null
    try {
      if (window.ink) {
        const next = await window.ink.chapter.read(projectId, chapterNo)
        if (token === loadToken && currentKey.value === key) current.value = next
      }
    } catch (cause) {
      if (token === loadToken) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      if (token === loadToken) loading.value = false
    }
  }

  async function save(
    projectId: string,
    chapterNo: number,
    text: string,
  ): Promise<ChapterSnapshot | null> {
    const key = keyOf(projectId, chapterNo)
    saving.value = true
    error.value = null
    try {
      if (!window.ink) return null
      const saved = await window.ink.chapter.saveDraft(projectId, chapterNo, text)
      // 保存期间已经切到另一本书/另一章时，不要用旧快照覆盖新页面。
      if (currentKey.value === key) current.value = saved
      return saved
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return null
    } finally {
      saving.value = false
    }
  }

  function reset(): void {
    loadToken += 1
    current.value = null
    loading.value = false
    saving.value = false
    error.value = null
    currentKey.value = null
  }

  return { current, loading, saving, error, currentKey, load, save, reset }
})
