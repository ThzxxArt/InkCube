import { InkError } from '@inkcube/contract'
import type { GateReport, PipelineStage, PipelineStatus, Stage } from '@inkcube/contract'
import { assertLegalTransition, isLegalTransition, nextStages } from '@inkcube/domain'
import { evaluateTextGates } from '@inkcube/rules'
import type { LintOptions } from '@inkcube/rules'

export interface PipelineEngineOptions {
  now?: () => string
}

export class PipelineEngine {
  private readonly statuses = new Map<string, PipelineStatus>()
  private readonly now: () => string

  constructor(initial: PipelineStatus[] = [], options: PipelineEngineOptions = {}) {
    this.now = options.now ?? (() => new Date().toISOString())
    for (const status of initial) {
      this.statuses.set(this.key(status.projectId, status.chapterNo), status)
    }
  }

  private key(projectId: string, chapterNo: number): string {
    return `${projectId}:${chapterNo}`
  }

  status(projectId: string, chapterNo: number): PipelineStatus {
    const existing = this.statuses.get(this.key(projectId, chapterNo))
    if (existing) return existing
    return {
      projectId,
      chapterNo,
      stage: 'idle',
      blockingCount: 0,
      updatedAt: this.now(),
    }
  }

  transition(projectId: string, chapterNo: number, to: Stage, reason?: string): PipelineStatus {
    const current = this.status(projectId, chapterNo)
    assertLegalTransition(current.stage, to)

    const needsReason =
      to === 'idle' ||
      (current.stage === 'done' && to === 'P3') ||
      (current.stage === 'P6' && to === 'P3') ||
      isRollback(current.stage, to)
    if (needsReason && !reason?.trim()) {
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', '该迁移必须填写 reason', {
        from: current.stage,
        to,
      })
    }

    const next: PipelineStatus = {
      ...current,
      stage: to,
      updatedAt: this.now(),
    }
    this.statuses.set(this.key(projectId, chapterNo), next)
    return next
  }

  canGo(projectId: string, chapterNo: number): Stage[] {
    return nextStages(this.status(projectId, chapterNo).stage)
  }

  evaluate(
    projectId: string,
    chapterNo: number,
    text: string,
    options: LintOptions = {},
  ): GateReport {
    const report = evaluateTextGates(text, options)
    const current = this.status(projectId, chapterNo)
    this.statuses.set(this.key(projectId, chapterNo), {
      ...current,
      blockingCount: report.blocking.length,
      updatedAt: this.now(),
    })
    return report
  }

  submit(
    projectId: string,
    chapterNo: number,
    stage: PipelineStage,
    text: string,
    options: LintOptions = {},
  ): GateReport {
    const current = this.status(projectId, chapterNo)
    if (current.stage !== stage) {
      throw new InkError(
        'INK_STAGE_ILLEGAL_TRANSITION',
        `当前阶段 ${current.stage} 不能提交 ${stage}`,
      )
    }
    return this.evaluate(projectId, chapterNo, text, options)
  }

  archive(): never {
    throw new InkError('INK_GATE_BLOCKED', '七步归档事务尚未在骨架中实现；M1 将按架构书 §8.3 接入')
  }
}

function isRollback(from: Stage, to: Stage): boolean {
  const order = ['idle', 'P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'done']
  const fromIndex = order.indexOf(from)
  const toIndex = order.indexOf(to)
  return fromIndex >= 0 && toIndex >= 0 && toIndex < fromIndex - 1 && to !== 'P3'
}

export function createPipelineEngine(
  initial: PipelineStatus[] = [],
  options: PipelineEngineOptions = {},
): PipelineEngine {
  return new PipelineEngine(initial, options)
}

export { isLegalTransition }
export * from './project.js'
