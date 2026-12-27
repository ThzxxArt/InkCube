import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { ChapterIssue, QualityRow, ReviewDetail } from '@inkcube/contract'

export const useQualityStore = defineStore('quality', () => {
  const rows = ref<QualityRow[]>([])
  const detail = ref<ReviewDetail | null>(null)
  const issues = ref<ChapterIssue[]>([])
  const selectedChapter = ref<number | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const loadedProjectId = ref<string | null>(null)

  let loadToken = 0
  let selectToken = 0

  async function load(projectId: string): Promise<void> {
    const token = ++loadToken
    loading.value = true
    error.value = null
    const switchedProject = loadedProjectId.value !== projectId
    if (switchedProject) {
      loadedProjectId.value = projectId
      rows.value = []
      selectedChapter.value = null
      detail.value = null
      issues.value = []
    }
    try {
      if (!window.ink) return
      const nextRows = await window.ink.quality.list(projectId)
      if (token !== loadToken || loadedProjectId.value !== projectId) return
      rows.value = nextRows
      const first =
        nextRows.find((row) => row.chapterNo === selectedChapter.value) ??
        nextRows.find((row) => row.score !== null) ??
        nextRows[0]
      if (first) {
        await select(projectId, first.chapterNo)
      } else {
        selectedChapter.value = null
        detail.value = null
        issues.value = []
      }
    } catch (cause) {
      if (token === loadToken && loadedProjectId.value === projectId) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        if (switchedProject) {
          rows.value = []
          selectedChapter.value = null
          detail.value = null
          issues.value = []
        }
      }
    } finally {
      if (token === loadToken) loading.value = false
    }
  }

  async function select(projectId: string, chapterNo: number): Promise<void> {
    const token = ++selectToken
    selectedChapter.value = chapterNo
    detail.value = null
    issues.value = []
    if (!window.ink) return
    try {
      const [nextDetail, nextIssues] = await Promise.all([
        window.ink.quality.detail(projectId, chapterNo),
        window.ink.chapter.issues(projectId, chapterNo),
      ])
      if (
        token !== selectToken ||
        loadedProjectId.value !== projectId ||
        selectedChapter.value !== chapterNo
      ) {
        return
      }
      detail.value = nextDetail
      issues.value = nextIssues
    } catch (cause) {
      if (
        token === selectToken &&
        loadedProjectId.value === projectId &&
        selectedChapter.value === chapterNo
      ) {
        detail.value = null
        issues.value = []
        error.value = cause instanceof Error ? cause.message : String(cause)
      }
    }
  }

  function reset(): void {
    loadToken += 1
    selectToken += 1
    rows.value = []
    detail.value = null
    issues.value = []
    selectedChapter.value = null
    loading.value = false
    error.value = null
    loadedProjectId.value = null
  }

  return {
    rows,
    detail,
    issues,
    selectedChapter,
    loading,
    error,
    loadedProjectId,
    load,
    select,
    reset,
  }
})
