import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { CreateProjectInput, ProjectSummary } from '@inkcube/contract'

const fallbackProjects: ProjectSummary[] = [
  {
    id: 'demo-wugang',
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    archivedChapters: 3,
    totalChapters: 120,
    averageScore: 128,
    updatedAt: '2026-12-03T09:00:00+08:00',
    rootPath: '/tmp/inkcube-demo',
  },
]

export const useProjectStore = defineStore('project', () => {
  const projects = ref<ProjectSummary[]>([])
  const activeId = ref<string | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const activeProject = computed<ProjectSummary | null>(
    () => projects.value.find((item) => item.id === activeId.value) ?? projects.value[0] ?? null,
  )

  async function load(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      if (typeof window !== 'undefined' && window.ink) {
        projects.value = await window.ink.project.list()
      } else {
        projects.value = fallbackProjects
      }
      activeId.value = projects.value[0]?.id ?? null
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      projects.value = fallbackProjects
      activeId.value = fallbackProjects[0]?.id ?? null
    } finally {
      loading.value = false
    }
  }

  async function create(input: CreateProjectInput): Promise<string | null> {
    if (typeof window === 'undefined' || !window.ink) return null
    const result = await window.ink.project.create(input)
    await load()
    activeId.value = result.id
    return result.id
  }

  function select(id: string): void {
    activeId.value = id
  }

  return { projects, activeId, activeProject, loading, error, load, create, select }
})
