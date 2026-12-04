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

  async function load(projectId: string): Promise<void> {
    loading.value = true
    error.value = null
    try {
      if (window.ink) {
        rows.value = await window.ink.quality.list(projectId)
        const first =
          rows.value.find((row) => row.chapterNo === selectedChapter.value) ??
          rows.value.find((row) => row.score !== null) ??
          rows.value[0]
        if (first) {
          await select(projectId, first.chapterNo)
        } else {
          detail.value = null
          issues.value = []
        }
      }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      loading.value = false
    }
  }

  async function select(projectId: string, chapterNo: number): Promise<void> {
    selectedChapter.value = chapterNo
    if (!window.ink) return
    const [nextDetail, nextIssues] = await Promise.all([
      window.ink.quality.detail(projectId, chapterNo),
      window.ink.chapter.issues(projectId, chapterNo),
    ])
    detail.value = nextDetail
    issues.value = nextIssues
  }

  return { rows, detail, issues, selectedChapter, loading, error, load, select }
})
