import type { PipelineProgressEvent } from '@inkcube/contract'

const STAGES = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'] as const

export type StageStatus = 'running' | 'passed' | 'failed' | 'cancelled'

/** 把“当前阶段事件”展开成 P0–P9 每个节点的状态，供灯带与活动面板共用。 */
export function expandStageStatuses(
  progress: PipelineProgressEvent | null,
): Record<string, StageStatus> {
  if (!progress) return {}
  const statuses: Record<string, StageStatus> = {}
  if (progress.stage === 'done') {
    for (const stage of STAGES) statuses[stage] = 'passed'
    return statuses
  }
  const index = STAGES.indexOf(progress.stage as (typeof STAGES)[number])
  for (let cursor = 0; cursor < index; cursor += 1) statuses[STAGES[cursor]!] = 'passed'
  statuses[progress.stage] = progress.status
  return statuses
}
