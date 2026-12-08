import { reactive, ref } from 'vue'
import { defineStore } from 'pinia'
import type { DataChangedEvent, DataScope, PipelineProgressEvent } from '@inkcube/contract'
import { useRuntimeStore } from './runtime'

const SCOPES: DataScope[] = [
  'project',
  'chapter',
  'quality',
  'outline',
  'worldbook',
  'cost',
  'trace',
  'pipeline',
  'checkpoint',
  'plugins',
  'settings',
  'runtime',
]

function initialVersions(): Record<DataScope, number> {
  return Object.fromEntries(SCOPES.map((scope) => [scope, 0])) as Record<DataScope, number>
}

/** 运行事件超过这个时间仍未收到终态，视为上次会话残留，避免永久只读。 */
const RUNNING_EVENT_TTL_MS = 30 * 60 * 1000

function isFreshRunning(event: PipelineProgressEvent): boolean {
  if (event.status !== 'running') return false
  const at = Date.parse(event.at)
  return Number.isFinite(at) && Date.now() - at < RUNNING_EVENT_TTL_MS
}

export const useSyncStore = defineStore('sync', () => {
  const runtime = useRuntimeStore()
  const versions = reactive<Record<DataScope, number>>(initialVersions())
  const versionsByProject = reactive<Record<string, Record<DataScope, number>>>({})
  const pipelineByChapter = reactive<Record<string, PipelineProgressEvent>>({})
  const last = ref<DataChangedEvent | null>(null)
  const lastByProject = reactive<Record<string, DataChangedEvent>>({})
  let bound = false

  function projectVersions(projectId: string): Record<DataScope, number> {
    if (!versionsByProject[projectId]) versionsByProject[projectId] = initialVersions()
    return versionsByProject[projectId]
  }

  function bind(): void {
    if (bound || typeof window === 'undefined' || !window.ink) return
    bound = true
    window.ink.sync?.onChanged((event) => {
      if (!event?.scopes) return
      last.value = event
      if (event.projectId) lastByProject[event.projectId] = event
      for (const scope of event.scopes) {
        if (scope in versions) versions[scope] += 1
        if (event.projectId) {
          const scoped = projectVersions(event.projectId)
          if (scope in scoped) scoped[scope] += 1
        }
      }
    })
    window.ink.pipeline?.onProgress((event) => {
      if (!event) return
      pipelineByChapter[`${event.projectId}:${event.chapterNo}`] = event
      // 开始阶段只驱动灯带；完成/失败才触发页面失效刷新。
      if (event.status !== 'running') {
        versions.pipeline += 1
        versions.chapter += 1
        const scoped = projectVersions(event.projectId)
        scoped.pipeline += 1
        scoped.chapter += 1
      }
    })
  }

  function progressFor(projectId: string, chapterNo: number): PipelineProgressEvent | null {
    const event = pipelineByChapter[`${projectId}:${chapterNo}`]
    if (!event) return null
    // 跨窗口重载/异常退出可能留下一条 running 事件；超过 TTL 后不再当作进行中。
    return event.status === 'running' && !isFreshRunning(event) ? null : event
  }

  function isBusy(projectId?: string): boolean {
    if (runtime.isRunning(projectId)) return true
    return Object.values(pipelineByChapter).some(
      (event) =>
        isFreshRunning(event) && (projectId === undefined || event.projectId === projectId),
    )
  }

  return {
    versions,
    versionsByProject,
    projectVersions,
    pipelineByChapter,
    last,
    lastByProject,
    bind,
    progressFor,
    isBusy,
  }
})
