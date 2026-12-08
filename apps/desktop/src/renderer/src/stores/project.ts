import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { CreateProjectInput, ProjectDetail, ProjectSummary } from '@inkcube/contract'

const fallbackProjects: ProjectSummary[] = []

const ACTIVE_KEY = 'inkcube.active-project'
const RECENT_KEY = 'inkcube.recent-projects'
const PINNED_KEY = 'inkcube.pinned-projects'
const MAX_RECENT = 12

function readIds(key: string): string[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(value)
      ? [...new Set(value.filter((item): item is string => typeof item === 'string'))]
      : []
  } catch {
    return []
  }
}

function writeIds(key: string, values: string[]): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(key, JSON.stringify([...new Set(values)]))
}

function readActive(): string | null {
  if (typeof localStorage === 'undefined') return null
  return localStorage.getItem(ACTIVE_KEY)
}

function writeActive(id: string | null): void {
  if (typeof localStorage === 'undefined') return
  if (id) localStorage.setItem(ACTIVE_KEY, id)
  else localStorage.removeItem(ACTIVE_KEY)
}

/**
 * 多项目状态。
 *
 * activeProject 必须严格跟随 activeId，不能再回退到 projects[0]：路由里是 A、
 * 侧边栏却显示 B 会让所有页面在对不上的项目上读写。列表加载只负责决定
 * activeId，由 select() 统一持久化并刷新详情。
 */
export const useProjectStore = defineStore('project', () => {
  const projects = ref<ProjectSummary[]>([])
  const activeId = ref<string | null>(null)
  const detail = ref<ProjectDetail | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const recentIds = ref<string[]>(readIds(RECENT_KEY))
  const pinnedIds = ref<string[]>(readIds(PINNED_KEY))

  const activeProject = computed<ProjectSummary | null>(
    () => projects.value.find((item) => item.id === activeId.value) ?? null,
  )
  const recentProjects = computed<ProjectSummary[]>(() =>
    recentIds.value
      .map((id) => projects.value.find((item) => item.id === id))
      .filter((item): item is ProjectSummary => Boolean(item)),
  )
  const pinnedProjects = computed<ProjectSummary[]>(() =>
    pinnedIds.value
      .map((id) => projects.value.find((item) => item.id === id))
      .filter((item): item is ProjectSummary => Boolean(item)),
  )
  const lastOpenedProject = computed<ProjectSummary | null>(() => recentProjects.value[0] ?? null)

  let inflightLoad: Promise<void> | null = null
  let detailToken = 0

  function sanitizePrefs(): void {
    const known = new Set(projects.value.map((item) => item.id))
    const recent = recentIds.value.filter((id) => known.has(id)).slice(0, MAX_RECENT)
    const pinned = pinnedIds.value.filter((id) => known.has(id))
    if (recent.length !== recentIds.value.length) {
      recentIds.value = recent
      writeIds(RECENT_KEY, recent)
    }
    if (pinned.length !== pinnedIds.value.length) {
      pinnedIds.value = pinned
      writeIds(PINNED_KEY, pinned)
    }
  }

  function rememberRecent(id: string): void {
    const next = [id, ...recentIds.value.filter((item) => item !== id)].slice(0, MAX_RECENT)
    recentIds.value = next
    writeIds(RECENT_KEY, next)
  }

  function isPinned(id: string): boolean {
    return pinnedIds.value.includes(id)
  }

  function togglePin(id: string): boolean {
    const next = isPinned(id)
      ? pinnedIds.value.filter((item) => item !== id)
      : [id, ...pinnedIds.value]
    pinnedIds.value = next
    writeIds(PINNED_KEY, next)
    return next.includes(id)
  }

  function applyActive(id: string | null): void {
    activeId.value = id
    writeActive(id)
    if (id) rememberRecent(id)
  }

  function pickActive(): string | null {
    const remembered = readActive()
    const candidates = [
      activeId.value,
      remembered,
      recentIds.value[0],
      pinnedIds.value[0],
      projects.value[0]?.id,
    ]
    return (
      candidates.find(
        (id): id is string =>
          typeof id === 'string' && projects.value.some((item) => item.id === id),
      ) ?? null
    )
  }

  async function loadDetail(expectedId = activeId.value): Promise<void> {
    const token = ++detailToken
    if (!expectedId || !window.ink) {
      detail.value = null
      return
    }
    try {
      const next = await window.ink.project.detail(expectedId)
      if (token === detailToken && activeId.value === expectedId) detail.value = next
    } catch {
      if (token === detailToken && activeId.value === expectedId) detail.value = null
    }
  }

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
        sanitizePrefs()
        applyActive(pickActive())
        await loadDetail()
      } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        projects.value = fallbackProjects
        applyActive(null)
        detail.value = null
      } finally {
        loading.value = false
        inflightLoad = null
      }
    })()
    return inflightLoad
  }

  /** 失效刷新：保留当前项目；只有它真的被删除时才切换到最近/第一个项目。 */
  async function refresh(): Promise<void> {
    if (!window.ink) return
    try {
      projects.value = await window.ink.project.list()
      sanitizePrefs()
      if (!projects.value.some((item) => item.id === activeId.value)) {
        applyActive(pickActive())
      } else if (activeId.value) {
        rememberRecent(activeId.value)
      }
      await loadDetail()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }

  async function create(input: CreateProjectInput): Promise<string | null> {
    if (typeof window === 'undefined' || !window.ink) return null
    const result = await window.ink.project.create(input)
    await refresh()
    select(result.id)
    await loadDetail(result.id)
    return result.id
  }

  async function createSample(): Promise<string | null> {
    if (typeof window === 'undefined' || !window.ink) return null
    const project = await window.ink.project.createSample()
    await refresh()
    select(project.id)
    await loadDetail(project.id)
    return project.id
  }

  function select(id: string): boolean {
    if (!projects.value.some((item) => item.id === id)) return false
    if (activeId.value === id) {
      rememberRecent(id)
      if (detail.value?.id !== id) void loadDetail(id)
      return true
    }
    applyActive(id)
    detail.value = null
    void loadDetail(id)
    return true
  }

  return {
    projects,
    activeId,
    activeProject,
    detail,
    loading,
    error,
    recentIds,
    pinnedIds,
    recentProjects,
    pinnedProjects,
    lastOpenedProject,
    load,
    refresh,
    loadDetail,
    create,
    createSample,
    select,
    isPinned,
    togglePin,
  }
})
