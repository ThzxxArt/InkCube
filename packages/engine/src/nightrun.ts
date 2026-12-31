import { InkError, type NightRunPauseReason } from '@inkcube/contract'
import type { CostService } from './cost.js'

export interface NightRunOptions {
  chapters: number
  /** 夜航从哪一章开始；缺省为 1 */
  startChapter?: number
  /** 项目章节上限；跳过中间已归档章时也不能越过它继续生成后续章。 */
  maxChapter?: number
  budgetCents: number
  minScore: number
  autoRevise: boolean
  /** 自动修订轮数；总尝试次数 = 轮数 + 1。 */
  maxReviseRounds?: number
  onError: 'pause' | 'skip'
  shouldPause?: () => boolean
  /** 外部暂停触发时报告的原因（例如 checkpoint）。 */
  externalPauseReason?: () => NightRunPauseReason | undefined
  /** 判断章节是否已归档；续跑遇到夹在中间的已归档章时跳过，不重复调用模型。 */
  isChapterDone?: (chapterNo: number) => boolean
  /** 返回该章当前累计实际成本（分）；异常章用它结算已花掉的真金白银。 */
  costForChapter?: (chapterNo: number) => number
}

export interface NightRunChapterResult {
  score: number
  words: number
  rejected: number
  costCents: number
  gatePass?: boolean
  /** 分数是否达到门槛；用于区分“分数不够”与“分数够但门控阻断”。 */
  scorePassed?: boolean
  /** false 表示 P3/P5 前置门控阻断，本轮没有 P4 评分。 */
  scoreAvailable?: boolean
  /** 当前轮阻断码；同一组连续出现时停止空转。 */
  blockingCodes?: string[]
}

export interface NightRunChapterRecord {
  chapterNo: number
  score: number
  words: number
  rejected: number
  costCents: number
  /** 分数是否达到门槛；false 时即使 gatePass 也可能被暂停。 */
  scorePassed?: boolean
  /** false 表示 P3/P5 前置门控阻断，本轮没有 P4 评分。 */
  scoreAvailable?: boolean
  /** 当前轮阻断码，用于日报与 QA 定位。 */
  blockingCodes?: string[]
  /** 本章实际尝试次数（含首次生成与自动修订）。 */
  attempts?: number
  status: 'done' | 'skipped' | 'paused'
}

export interface NightRunReport {
  chapters: number
  completed: number
  skipped: number
  paused: boolean
  costCents: number
  records: NightRunChapterRecord[]
  /** 挂起原因；区分 G-C/G-B 人工闸门、质量、预算、中止与外部暂停。 */
  pauseReason?: NightRunPauseReason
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
function sameBlocking(left?: string[], right?: string[]): boolean {
  const a = [...(left ?? [])].sort()
  const b = [...(right ?? [])].sort()
  return a.length > 0 && a.length === b.length && a.every((code, index) => code === b[index])
}

function safeChapterCost(
  costForChapter: ((chapterNo: number) => number) | undefined,
  chapterNo: number,
): number | undefined {
  if (!costForChapter) return undefined
  try {
    const value = costForChapter(chapterNo)
    return Number.isFinite(value) && value >= 0 ? value : 0
  } catch {
    return 0
  }
}

function isCancellationError(error: unknown): boolean {
  if (error instanceof InkError && error.code === 'INK_RUN_CANCELLED') return true
  if (error instanceof DOMException && error.name === 'AbortError') return true
  if (!(error instanceof Error)) return false
  if (error.name === 'AbortError') return true
  return (error as { code?: unknown }).code === 'ABORT_ERR'
}

/**
 * 人工闸门 / 预算耗尽 / 用户中止属于整轮硬停止条件：
 * 即使异常策略是 skip，也不能把它们当普通章节异常继续空转下一章。
 */
function globalPauseReason(error: unknown): NightRunPauseReason | null {
  if (isCancellationError(error)) return 'cancelled'
  if (!(error instanceof InkError)) return null
  if (error.code === 'INK_COST_BUDGET_EXCEEDED') return 'budget'
  if (error.code === 'INK_GATE_BLOCKED') {
    if (/G-C/u.test(error.message)) return 'checkpoint'
    if (/G-B/u.test(error.message)) return 'blueprint'
    return 'error'
  }
  return null
}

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

    let nextChapterNo = options.startChapter ?? 1
    const maxChapter = options.maxChapter ?? Number.POSITIVE_INFINITY
    let processed = 0
    let scanned = 0
    const pauseForExternal = (): boolean => {
      if (!options.shouldPause?.()) return false
      report.paused = true
      report.pauseReason = options.externalPauseReason?.() ?? 'external'
      return true
    }
    const pauseForBudget = (): boolean => {
      if (
        report.costCents > options.budgetCents ||
        (report.costCents >= options.budgetCents && processed < options.chapters)
      ) {
        report.paused = true
        report.pauseReason = 'budget'
        report.error = `预算不足：本轮已用 ${report.costCents} 分 / 上限 ${options.budgetCents} 分`
        return true
      }
      return false
    }
    while (processed < options.chapters) {
      if (nextChapterNo > maxChapter) break
      if (pauseForExternal() || pauseForBudget()) break
      scanned += 1
      if (scanned > 10_000) break
      const chapterNo = nextChapterNo
      nextChapterNo += 1
      if (options.isChapterDone?.(chapterNo)) {
        if (pauseForExternal() || pauseForBudget()) break
        continue
      }
      processed += 1
      const baselineCost = safeChapterCost(options.costForChapter, chapterNo) ?? 0
      let reservation: string
      try {
        reservation = this.cost.reserve(estimate, { agentId: 'nightrun' })
      } catch (error) {
        if (error instanceof InkError) {
          report.paused = true
          report.pauseReason = 'budget'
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
            const previous = result
            attempts += 1
            result = await runChapter(chapterNo, attempts)
            // 分数已达标但阻断码连续两轮完全一致：继续修订只是在烧钱，
            // 明确停下并保留可读原因，让人工处理字数/结构等硬约束。
            // 前置门控直接失败（scoreAvailable=false）或分数没有提升时同理。
            if (
              sameBlocking(previous.blockingCodes, result.blockingCodes) &&
              (result.scoreAvailable === false ||
                result.score >= options.minScore ||
                result.score <= previous.score)
            ) {
              break
            }
          }
        }
        const measured = safeChapterCost(options.costForChapter, chapterNo)
        const actualCost =
          measured === undefined
            ? result.costCents
            : Math.max(result.costCents, measured - baselineCost)
        this.cost.settle(reservation, actualCost, { agentId: 'nightrun' })
        report.costCents += actualCost
        const scorePassed = result.scorePassed ?? result.score >= options.minScore
        const passed = result.gatePass !== false && result.score >= options.minScore
        const record = {
          chapterNo,
          score: result.score,
          words: result.words,
          rejected: result.rejected,
          costCents: actualCost,
          scorePassed,
          scoreAvailable: result.scoreAvailable ?? true,
          blockingCodes: result.blockingCodes ?? [],
          attempts,
        }
        if (!passed) {
          if (options.onError === 'pause') {
            const scoreLabel =
              result.scoreAvailable === false
                ? '未进入 P4 评分'
                : scorePassed
                  ? '分数已达标'
                  : '分数未达标'
            report.error = `第 ${chapterNo} 章未通过质量/门控：${result.score} 分（${scoreLabel}），阻断 ${result.rejected} 项${result.blockingCodes?.length ? `：${result.blockingCodes.join('、')}` : ''}`
            report.records.push({ ...record, status: 'paused' })
            report.paused = true
            report.pauseReason = 'quality'
            break
          }
          report.skipped += 1
          report.records.push({ ...record, status: 'skipped' })
          if (pauseForExternal() || pauseForBudget()) break
          continue
        }
        report.completed += 1
        report.records.push({ ...record, status: 'done' })
        if (pauseForExternal()) break
        if (pauseForBudget()) break
      } catch (error) {
        // 异常章的模型调用已经真实发生；用整章累计成本差值结算，不能固定记 0。
        const measured = safeChapterCost(options.costForChapter, chapterNo)
        const actualCost = measured === undefined ? 0 : Math.max(0, measured - baselineCost)
        this.cost.settle(reservation, actualCost, { agentId: 'nightrun' })
        report.costCents += actualCost
        const forcedPause = globalPauseReason(error)
        const cancelled = forcedPause === 'cancelled'
        report.error = cancelled
          ? '夜航已中止；当前章未完成，断点已保留'
          : error instanceof Error
            ? error.message
            : String(error)
        if (forcedPause || options.onError === 'pause') {
          report.paused = true
          report.pauseReason = forcedPause ?? 'error'
          report.records.push({
            chapterNo,
            score: 0,
            words: 0,
            rejected: 0,
            costCents: actualCost,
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
          costCents: actualCost,
          status: 'skipped',
        })
        if (pauseForExternal() || pauseForBudget()) break
      }
    }
    return report
  }
}
