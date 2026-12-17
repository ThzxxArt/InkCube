import { InkError } from '@inkcube/contract'
import type {
  ArchiveReceipt,
  GateReport,
  PipelineStage,
  PipelineStatus,
  Stage,
} from '@inkcube/contract'
import { assertLegalTransition, isLegalTransition, nextStages } from '@inkcube/domain'
import { evaluateTextGates } from '@inkcube/rules'
import type { LintOptions } from '@inkcube/rules'
import { evaluateGates, type GateContext } from './gates.js'
import type { ArchiveInput, ArchiveService } from './archive.js'

export interface PipelineEngineOptions {
  now?: () => string
  archive?: ArchiveService
}

export class PipelineEngine {
  private readonly statuses = new Map<string, PipelineStatus>()
  private readonly now: () => string
  private readonly archiveService?: ArchiveService

  constructor(initial: PipelineStatus[] = [], options: PipelineEngineOptions = {}) {
    this.now = options.now ?? (() => new Date().toISOString())
    this.archiveService = options.archive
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
    if (to === 'done') {
      throw new InkError(
        'INK_STAGE_ILLEGAL_TRANSITION',
        '归档必须通过归档事务完成，不能直接迁移到 done',
        { from: current.stage, to },
      )
    }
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

  evaluateChapter(context: GateContext): GateReport {
    const report = evaluateGates(context)
    const current = this.status(context.projectId ?? 'unknown', context.chapterNo)
    this.statuses.set(this.key(current.projectId, context.chapterNo), {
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

  async archive(input: ArchiveInput): Promise<ArchiveReceipt> {
    if (!this.archiveService) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', '未配置归档服务')
    }
    const receipt = await this.archiveService.archive(input)
    const current = this.status(input.projectId, input.chapterNo)
    this.statuses.set(this.key(input.projectId, input.chapterNo), {
      ...current,
      stage: 'done',
      updatedAt: this.now(),
    })
    return receipt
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
export * from './gates.js'
export * from './scoring.js'
export * from './archive.js'
export * from './trace.js'
export * from './workspace.js'
export * from './project-export.js'
export * from './cost.js'
export * from './nightrun.js'
export * from './nightrun-pipeline.js'
export * from './context.js'
export * from './role-context.js'
export * from './prompt-cache.js'
export * from './output-recovery.js'
export * from './model-activity.js'
export * from './model-budget.js'
export * from './model-json.js'
export * from './structured-output.js'
export * from './markdown.js'
export * from './diagnostic.js'
export * from './bundle.js'
export * from './submission.js'
export * from './import.js'
export * from './materials.js'
export * from './search.js'
export * from './quality-report.js'
export * from './market.js'
export * from './github-market.js'
export * from './blueprint.js'
export * from './chapter-stages.js'
export * from './human-polish.js'
export * from './ledger-delta.js'
