import {
  InkError,
  type ArchiveReceipt,
  type GateReport,
  type ProjectSummary,
} from '@inkcube/contract'
import { computeScore, formatChapterHeading, SCORE_DIMENSIONS } from '@inkcube/domain'
import { parseReview } from './nightrun-pipeline.js'
import type {
  ChapterSnapshot,
  LedgerDeltaOperation,
  LedgerDeltaResult,
  ProjectSettings,
  WorkspaceService,
} from './workspace.js'

export interface StageModelRequest {
  purpose: 'revise' | 'ledger' | 'summary' | 'review'
  system: string
  prompt: string
  maxTokens: number
  temperature: number
}

export interface StageModelResponse {
  text: string
  costCents: number
}

export interface StageModel {
  complete(request: StageModelRequest): Promise<StageModelResponse>
}

export interface ReviseReport {
  text: string
  costCents: number
  issues: number
}

export interface LedgerSyncReport extends LedgerDeltaResult {
  report: GateReport
  costCents: number
}

export interface FinalizeReport {
  receipt: ArchiveReceipt
  costCents: number
  report: GateReport
}

export interface ReviewStageReport {
  total: number
  issues: number
  costCents: number
  report: GateReport
}

const SUMMARY_FIELDS = [
  '主线推进',
  '场景',
  'cast',
  '道具变动',
  '时间跨度',
  '伏笔动作',
  '情绪曲线',
  '钩子',
  '风险',
  '下章接口',
] as const

/**
 * P5/P6/P7/P8 人工阶段能力：
 * - revise：按最新 review issues 修订正文；
 * - check：跑 P6 门控并写 pipeline_state；
 * - syncLedger：模型抽取账本 delta，事务写入七类账本（禁忌账本由人工/P1 维护）并跑 P7 门控；
 * - finalize：模型生成摘要卡与交接，写 P8 产物并跑 P9 门控归档。
 */
export class ChapterStageService {
  constructor(private readonly workspace: WorkspaceService) {}

  async suggest(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<ReviseReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法修订')
    const review = this.workspace.readReview(root, chapterNo)
    if (!review) throw new InkError('INK_PROOF_MISSING', '缺少评审，无法定向修订')
    const issues = Array.isArray(review.issues) ? review.issues : []
    const response = await model.complete({
      purpose: 'revise',
      system: '你是 InkCube 的修订执笔。只输出修订后的 Markdown 正文，不要解释。',
      prompt: `修订《${project.title}》第 ${chapterNo} 章，保持标题与字数区间。
必须逐条修复以下评审问题：
${JSON.stringify(issues)}
保留已达标段落，不要新增解释性文字。
当前正文：
${chapter.text}`,
      maxTokens: 12000,
      temperature: 1.1,
    })
    const text = normalizeRevision(response.text, chapterNo, chapter.title)
    return { text, costCents: response.costCents, issues: issues.length }
  }

  async revise(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<ReviseReport> {
    const report = await this.suggest(root, project, chapterNo, model)
    this.applyRevision(root, chapterNo, report.text)
    return report
  }

  applyRevision(root: string, chapterNo: number, text: string): ChapterSnapshot {
    if (!text.trim()) throw new InkError('INK_GATE_BLOCKED', '修订建议不能为空')
    const snapshot = this.workspace.saveDraft(root, chapterNo, text)
    this.workspace.markStage(root, chapterNo, 'P5')
    return snapshot
  }

  check(root: string, chapterNo: number): GateReport {
    const report = this.workspace.submitStage(root, chapterNo, 'P6')
    this.workspace.markStage(root, chapterNo, 'P6')
    return report
  }

  async review(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<ReviewStageReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法评审')
    const plan = this.workspace.readChapterPlan(root, chapterNo)
    const dimensions = SCORE_DIMENSIONS.map(
      (dimension) => `${dimension.id}(${dimension.name}) 0–${dimension.max}`,
    ).join('；')
    const response = await model.complete({
      purpose: 'review',
      system: '你是 InkCube 的评审官。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: `评审《${project.title}》第 ${chapterNo} 章。
维度与上限：${dimensions}
章卡：${JSON.stringify(plan ?? {})}
输出 JSON：
{"scores":{"R-W-01":0,"R-W-02":0,"R-W-03":0,"R-W-04":0,"R-W-05":0,"R-W-06":0,"R-W-07":0,"R-W-08":0,"R-W-09":0,"R-W-10":0,"R-W-11":0,"R-W-12":0,"R-W-13":0,"R-W-14":0,"R-W-15":0},"issues":[{"code":"R-P-01","severity":"blocking|advisory","message":"问题","anchor":{"quote":"正文原句"}}],"proofs":[{"kind":"opening","quote":"至少12字原文"},{"kind":"turn","quote":"至少12字原文"},{"kind":"ending","quote":"至少12字原文"}]}
scores 必须覆盖全部 15 维；proofs 必须逐字引用正文。
正文：
${chapter.text}`,
      maxTokens: 5000,
      temperature: 0.2,
    })
    const review = parseReview(response.text)
    const total = computeScore(chapterNo, review.scores).total
    this.workspace.saveReview(root, chapterNo, {
      schema: 'inkcube/review@1',
      chapter: chapterNo,
      subjectHash: chapter.contentHash ?? '',
      scores: review.scores,
      total,
      issues: review.issues,
      proofs: review.proofs,
    })
    const report = this.workspace.submitStage(root, chapterNo, 'P4', chapter.text)
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P4')
    return { total, issues: review.issues.length, costCents: response.costCents, report }
  }

  async finalize(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<FinalizeReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法定稿')
    const response = await model.complete({
      purpose: 'summary',
      system: '你是 InkCube 的归档整理员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: `为《${project.title}》第 ${chapterNo} 章生成 P8 摘要卡与交接。
只输出 JSON：
{"summary":{"主线推进":"","场景":"","cast":["人物"],"道具变动":"","时间跨度":"","伏笔动作":"","情绪曲线":"","钩子":"","风险":"","下章接口":""},"handoff":{"nextChapter":${chapterNo + 1},"openThreads":[],"notes":""}}
十个字段都必须非空。正文：
${chapter.text}`,
      maxTokens: 2600,
      temperature: 0.4,
    })
    const parsed = parseSummary(response.text)
    this.workspace.saveSummary(root, chapterNo, parsed.summary, parsed.handoff)
    this.workspace.saveFinal(root, chapterNo, {
      schema: 'inkcube/final@1',
      chapter: chapterNo,
      subjectHash: chapter.contentHash ?? '',
      summary: parsed.summary,
      handoff: parsed.handoff,
      finalizedAt: new Date().toISOString(),
    })
    const report = this.workspace.submitStage(root, chapterNo, 'P8')
    if (!report.pass) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `P8 门控未通过：${report.blocking.map((finding) => finding.code).join(', ')}`,
        report,
      )
    }
    this.workspace.markStage(root, chapterNo, 'P8')
    const receipt = await this.workspace.archiveChapter(root, chapterNo)
    return { receipt, costCents: response.costCents, report }
  }

  async syncLedger(
    root: string,
    project: ProjectSummary,
    settings: ProjectSettings,
    chapterNo: number,
    model: StageModel,
  ): Promise<LedgerSyncReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法同步账本')
    const response = await model.complete({
      purpose: 'ledger',
      system: '你是 InkCube 的账本整理员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: `从《${project.title}》第 ${chapterNo} 章抽取状态变化。
只输出 JSON：
{"delta":[
{"op":"entity.upsert","kind":"人物|地点|势力|设定规则","name":"","aliases":[],"summary":"","locked":"","status":"active"},
{"op":"item.upsert","name":"","owner":"","state":"holding|destroyed|transferred","evidence":""},
{"op":"foreshadow.upsert","code":"FS-001","title":"","state":"planted|advanced|paid|abandoned","plannedPayoff":10},
{"op":"timeline.add","storyTime":"","summary":"","location":"","cast":[]},
{"op":"faction.upsert","a":"","b":"","relation":"","since":1,"evidence":""},
{"op":"power.upsert","owner":"","name":"","level":"","cost":"","limits":"","evidence":""},
{"op":"address.upsert","from":"","to":"","term":"","context":"","evidence":""}
]}
没有变化时输出 {"delta":[]}。不要编造正文未出现的实体。
正文：
${chapter.text}`,
      maxTokens: 4000,
      temperature: 0.2,
    })
    const delta = parseDelta(response.text)
    const applied = this.workspace.applyLedgerDelta(root, chapterNo, delta)
    const report = this.workspace.submitStage(root, chapterNo, 'P7')
    this.workspace.markStage(root, chapterNo, 'P7')
    return { ...applied, report, costCents: response.costCents }
  }
}

function normalizeRevision(raw: string, chapterNo: number, title: string): string {
  let value = raw.trim()
  if (value.startsWith('```')) {
    value = value
      .replace(/^```[a-zA-Z]*\s*/u, '')
      .replace(/```$/u, '')
      .trim()
  }
  if (!value.startsWith('# ')) {
    value = `# ${formatChapterHeading(chapterNo, title)}\n\n${value}`
  }
  return `${value}\n`
}

function parseSummary(text: string): {
  summary: Record<string, unknown>
  handoff: Record<string, unknown>
} {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '摘要卡缺少 JSON 对象')
  }
  let raw: unknown
  try {
    raw = JSON.parse(text.slice(start, end + 1)) as unknown
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '摘要卡 JSON 解析失败', error)
  }
  const summary = (raw as { summary?: unknown }).summary
  const handoff = (raw as { handoff?: unknown }).handoff
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '摘要卡缺 summary')
  }
  if (!handoff || typeof handoff !== 'object' || Array.isArray(handoff)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '摘要卡缺 handoff')
  }
  const card = summary as Record<string, unknown>
  for (const field of SUMMARY_FIELDS) {
    const value = card[field]
    const valid = Array.isArray(value)
      ? value.length > 0
      : typeof value === 'string' && value.trim().length > 0
    if (!valid) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `摘要卡缺字段：${field}`)
    }
  }
  return { summary: card, handoff: handoff as Record<string, unknown> }
}

function parseDelta(text: string): LedgerDeltaOperation[] {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '账本 delta 缺少 JSON 对象')
  }
  let raw: unknown
  try {
    raw = JSON.parse(text.slice(start, end + 1)) as unknown
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '账本 delta JSON 解析失败', error)
  }
  const delta = (raw as { delta?: unknown }).delta
  if (!Array.isArray(delta) || delta.length > 100) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '账本 delta 必须是 ≤100 的数组')
  }
  return delta.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', '账本 delta 项必须是对象')
    }
    const operation = item as Record<string, unknown>
    if (typeof operation.op !== 'string') {
      throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', '账本 delta 缺 op')
    }
    return operation as LedgerDeltaOperation
  })
}
