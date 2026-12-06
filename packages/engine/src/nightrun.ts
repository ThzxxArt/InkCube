import { InkError } from '@inkcube/contract'
import type { CostService } from './cost.js'

export interface NightRunOptions {
  chapters: number
  /** 夜航从哪一章开始；缺省为 1 */
  startChapter?: number
  budgetCents: number
  minScore: number
  autoRevise: boolean
  /** 自动修订轮数；总尝试次数 = 轮数 + 1。 */
  maxReviseRounds?: number
  onError: 'pause' | 'skip'
  shouldPause?: () => boolean
}

export interface NightRunChapterResult {
  score: number
  words: number
  rejected: number
  costCents: number
  gatePass?: boolean
}

export interface NightRunChapterRecord {
  chapterNo: number
  score: number
  words: number
  rejected: number
  costCents: number
  status: 'done' | 'skipped' | 'paused'
}

export interface NightRunReport {
  chapters: number
  completed: number
  skipped: number
  paused: boolean
  costCents: number
  records: NightRunChapterRecord[]
  /** 最近一次异常（网络、鉴权、预算等），用于日报与 UI 可行动提示。 */
  error?: string
}

export type NightRunChapterRunner = (
  chapterNo: number,
  attempt: number,
) => Promise<NightRunChapterResult>

/**
 * 夜航调度：章数上限 + 预算上限 + 质量下限 + 自动修订 + 异常策略。
 * 任何预算越界立即挂起，不降级质量继续跑。
 */
export class NightRunService {
  constructor(private readonly cost: CostService) {}

  async run(options: NightRunOptions, runChapter: NightRunChapterRunner): Promise<NightRunReport> {
    if (options.chapters < 1) throw new InkError('INK_PROJECT_INVALID_FIELD', '夜航章数必须 ≥ 1')
    if (options.budgetCents <= 0) throw new InkError('INK_COST_BUDGET_EXCEEDED', '夜航预算必须 > 0')
    const estimate = Math.ceil(options.budgetCents / options.chapters)
    const report: NightRunReport = {
      chapters: options.chapters,
      completed: 0,
      skipped: 0,
      paused: false,
      costCents: 0,
      records: [],
    }

    for (let offset = 0; offset < options.chapters; offset += 1) {
      const chapterNo = (options.startChapter ?? 1) + offset
      let reservation: string
      try {
        reservation = this.cost.reserve(estimate, { agentId: 'nightrun' })
      } catch (error) {
        if (error instanceof InkError) {
          report.paused = true
          report.error = error.message
          break
        }
        throw error
      }

      try {
        let result = await runChapter(chapterNo, 1)
        let attempts = 1
        if (options.autoRevise) {
          const maxAttempts = 1 + Math.max(0, options.maxReviseRounds ?? 2)
          while (
            attempts < maxAttempts &&
            (result.score < options.minScore || result.gatePass === false)
          ) {
            attempts += 1
            result = await runChapter(chapterNo, attempts)
          }
        }
        this.cost.settle(reservation, result.costCents, { agentId: 'nightrun' })
        report.costCents += result.costCents
        const passed = result.gatePass !== false && result.score >= options.minScore
        if (!passed) {
          if (options.onError === 'pause') {
            report.error = `第 ${chapterNo} 章未通过质量/门控：${result.score} 分，阻断 ${result.rejected} 项`
            report.records.push({
              chapterNo,
              score: result.score,
              words: result.words,
              rejected: result.rejected,
              costCents: result.costCents,
              status: 'paused',
            })
            report.paused = true
            break
          }
          report.skipped += 1
          report.records.push({
            chapterNo,
            score: result.score,
            words: result.words,
            rejected: result.rejected,
            costCents: result.costCents,
            status: 'skipped',
          })
          continue
        }
        report.completed += 1
        report.records.push({
          chapterNo,
          score: result.score,
          words: result.words,
          rejected: result.rejected,
          costCents: result.costCents,
          status: 'done',
        })
        if (options.shouldPause?.()) {
          report.paused = true
          break
        }
      } catch (error) {
        this.cost.settle(reservation, 0, { agentId: 'nightrun' })
        report.error = error instanceof Error ? error.message : String(error)
        if (options.onError === 'pause') {
          report.paused = true
          report.records.push({
            chapterNo,
            score: 0,
            words: 0,
            rejected: 0,
            costCents: 0,
            status: 'paused',
          })
          break
        }
        report.skipped += 1
        report.records.push({
          chapterNo,
          score: 0,
          words: 0,
          rejected: 0,
          costCents: 0,
          status: 'skipped',
        })
      }
    }
    return report
  }
}
