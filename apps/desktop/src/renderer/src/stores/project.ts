import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { CreateProjectInput, ProjectDetail, ProjectSummary } from '@inkcube/contract'

const fallbackProjects: ProjectSummary[] = []

const ACTIVE_KEY = 'inkcube.active-project'

export const useProjectStore = defineStore('project', () => {
  const projects = ref<ProjectSummary[]>([])
  const activeId = ref<string | null>(null)
  const detail = ref<ProjectDetail | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const activeProject = computed<ProjectSummary | null>(
    () => projects.value.find((item) => item.id === activeId.value) ?? projects.value[0] ?? null,
  )

  let inflightLoad: Promise<void> | null = null

  async function load(): Promise<void> {
    if (inflightLoad) return inflightLoad
    inflightLoad = (async () => {
      loading.value = true
      error.value = null
      try {
        if (typeof window !== 'undefined' && window.ink) {
          projects.value = await window.ink.project.list()
        } else {
          projects.value = fallbackProjects
        }
        const remembered =
          typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_KEY) : null
        activeId.value =
          projects.value.find((item) => item.id === remembered)?.id ?? projects.value[0]?.id ?? null
        await loadDetail()
      } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        projects.value = fallbackProjects
        activeId.value = fallbackProjects[0]?.id ?? null
      } finally {
        loading.value = false
        inflightLoad = null
      }
    })()
    return inflightLoad
  }

  /** 失效刷新：不改变当前项目，只更新书架列表与当前项目详情。 */
  async function refresh(): Promise<void> {
    if (!window.ink) return
    try {
      projects.value = await window.ink.project.list()
      if (!projects.value.some((item) => item.id === activeId.value)) {
        activeId.value = projects.value[0]?.id ?? null
      }
      await loadDetail()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }

  async function loadDetail(): Promise<void> {
    if (!activeId.value || !window.ink) {
      detail.value = null
      return
    }
    try {
      detail.value = await window.ink.project.detail(activeId.value)
    } catch {
      detail.value = null
    }
  }

  async function create(input: CreateProjectInput): Promise<string | null> {
    if (typeof window === 'undefined' || !window.ink) return null
    const result = await window.ink.project.create(input)
    await load()
    activeId.value = result.id
    select(result.id)
    await loadDetail()
    return result.id
  }

  async function createSample(): Promise<string | null> {
    if (typeof window === 'undefined' || !window.ink) return null
    const project = await window.ink.project.createSample()
    await load()
    select(project.id)
    await loadDetail()
    return project.id
  }

  function select(id: string): void {
    activeId.value = id
    if (typeof localStorage !== 'undefined') localStorage.setItem(ACTIVE_KEY, id)
    void loadDetail()
  }

  return {
    projects,
    activeId,
    activeProject,
    detail,
    loading,
    error,
    load,
    refresh,
    loadDetail,
    create,
    createSample,
    select,
  }
})
