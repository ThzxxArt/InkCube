import { reactive, ref } from 'vue'
import { defineStore } from 'pinia'
import type { DataChangedEvent, DataScope, PipelineProgressEvent } from '@inkcube/contract'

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
]

function initialVersions(): Record<DataScope, number> {
  return Object.fromEntries(SCOPES.map((scope) => [scope, 0])) as Record<DataScope, number>
}

export const useSyncStore = defineStore('sync', () => {
  const versions = reactive<Record<DataScope, number>>(initialVersions())
  const pipelineByChapter = reactive<Record<string, PipelineProgressEvent>>({})
  const last = ref<DataChangedEvent | null>(null)
  let bound = false

  function bind(): void {
    if (bound || typeof window === 'undefined' || !window.ink) return
    bound = true
    window.ink.sync?.onChanged((event) => {
      if (!event?.scopes) return
      last.value = event
      for (const scope of event.scopes) {
        if (scope in versions) versions[scope] += 1
      }
    })
    window.ink.pipeline?.onProgress((event) => {
      if (!event) return
      pipelineByChapter[`${event.projectId}:${event.chapterNo}`] = event
      // 开始阶段只驱动灯带；完成/失败才触发页面失效刷新。
      if (event.status !== 'running') {
        versions.pipeline += 1
        versions.chapter += 1
      }
    })
  }

  function progressFor(projectId: string, chapterNo: number): PipelineProgressEvent | null {
    return pipelineByChapter[`${projectId}:${chapterNo}`] ?? null
  }

  function isBusy(projectId?: string): boolean {
    return Object.values(pipelineByChapter).some(
      (event) =>
        event.status === 'running' && (projectId === undefined || event.projectId === projectId),
    )
  }

  return { versions, pipelineByChapter, last, bind, progressFor, isBusy }
})
