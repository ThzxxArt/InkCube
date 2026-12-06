import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  InkError,
  RULEPACK_VERSION,
  type GateReport,
  type PipelineStage,
  type ProjectSummary,
} from '@inkcube/contract'
import type { ChapterPlanInput } from '@inkcube/contract'
import { SCORE_DIMENSIONS, computeScore, countChars } from '@inkcube/domain'
import { assembleContext, jsonBlock, type ContextBlock, type ContextMetaV2 } from './context.js'
import { evaluateGates, type GateContext } from './gates.js'
import { normalizeSummaryPayload, parseModelJson } from './model-json.js'
import { scoreMachine } from './scoring.js'
import type { NightRunChapterResult } from './nightrun.js'
import type { ModelBudgetHint } from './model-budget.js'
import type { LedgerDeltaOperation, ProjectSettings, WorkspaceService } from './workspace.js'

export type NightModelPurpose =
  | 'plan'
  | 'draft'
  | 'review'
  | 'summary'
  | 'semantic'
  | 'ledger'
  | 'blueprint'
  | 'plans'
  | 'world'
  | 'revise'

export interface NightModelRequest {
  purpose: NightModelPurpose
  chapterNo: number
  system: string
  prompt: string
  maxTokens: number
  temperature: number
  modelRole: 'drafter' | 'reviewer'
  contextMeta?: ContextMetaV2
  /** 动态输出预算提示；主进程据此按产物规模计算 max_tokens。 */
  budget?: ModelBudgetHint
}

export interface NightModelResponse {
  text: string
  costCents: number
  tokensIn?: number
  tokensOut?: number
}

export interface NightModel {
  complete(request: NightModelRequest): Promise<NightModelResponse>
}

export interface NightChapterInput {
  project: ProjectSummary
  chapterNo: number
  attempt: number
  model: NightModel
  plan?: ChapterPlanInput
  /** 上下文预算；缺省 64K */
  contextTokens?: number
  /** 最大输出预算；缺省按目标字数推算 */
  maxOutputTokens?: number
  /** 额外调用模型完成 P6 的 5 项语义检查；默认关闭以保持轻量单测 */
  semanticCheck?: boolean
  /** 额外调用模型抽取 P7 账本 delta；默认关闭；桌面端生成时开启 */
  syncLedger?: boolean
  onProgress?: (message: string) => void
  /** P0–P9 结构化阶段事件；用于界面实时灯带，不替代 onProgress 文本。 */
  onStage?: (event: {
    stage: PipelineStage
    status: 'running' | 'passed' | 'failed'
    message?: string
  }) => void
  /** 协作式中止：当前阶段完成后在安全边界停下，避免截断产物。 */
  shouldStop?: () => boolean
}

export interface NightChapterOutcome extends NightRunChapterResult {
  gatePass: boolean
  archived: boolean
  report: GateReport
  title: string
}

interface ChapterPlan {
  title: string
  pov: string
  goal: string
  obstacle: string
  beats: Array<{ goal: string; obstacle: string; turn: string }>
  hook: string
  wordTarget: { min: number; max: number }
}

export interface ReviewPayload {
  scores: Record<string, number>
  issues: Array<{
    code: string
    severity: 'blocking' | 'advisory' | 'report'
    message?: string
    anchor?: { quote: string }
  }>
  proofs: Array<{ kind: string; quote: string }>
}

interface SummaryPayload {
  summary: Record<string, unknown>
  handoff: Record<string, unknown>
}

interface SemanticPayload {
  id: string
  pass: boolean
  note: string
  quote?: string
}

const REQUIRED_SUMMARY_FIELDS = [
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
 * 夜航单章流水线：章卡 → 初稿 → 评审 → 摘要/交接 → P9 门控 → 归档。
 * 任何一步失败都保留产物供人工接管；门控不通过绝不归档。
 */
export class NightChapterPipeline {
  constructor(private readonly workspace: WorkspaceService) {}

  async run(
    root: string,
    input: NightChapterInput,
    settings: ProjectSettings,
  ): Promise<NightChapterOutcome> {
    const { project, chapterNo, model } = input
    let spentCents = 0
    // 修订前先抓取上一轮门控阻断；P0/P1/P2 会写新的 gate_result，
    // 如果等到 draftContext 再读，最新记录已被这些通过阶段覆盖。
    const priorGateIssues =
      input.attempt > 1
        ? this.workspace.issues(root, chapterNo).filter((issue) => issue.severity === 'blocking')
        : []
    const progress = input.onProgress ?? (() => undefined)
    const stageEvent = input.onStage ?? (() => undefined)
    const mark = (
      stage: PipelineStage,
      status: 'running' | 'passed' | 'failed',
      message?: string,
    ): void => stageEvent({ stage, status, ...(message ? { message } : {}) })
    const stopIfRequested = (): void => {
      if (input.shouldStop?.()) {
        throw new InkError('INK_RUN_CANCELLED', '已请求中止；当前阶段已完成并落盘')
      }
    }

    progress(`第 ${chapterNo} 章：P0 立项与 P1 世界观约束`)
    const emptyHash = createHash('sha256').update('').digest('hex')
    const worldPlan = this.ensureWorldPlan(root, project, chapterNo)
    const baseProject = {
      genre: project.genre,
      platform: project.platform,
      stylePack: project.stylePack,
      wordsMin: settings.wordsMin,
      wordsMax: settings.wordsMax,
      totalChapters: project.totalChapters,
      minScore: settings.minScore,
      budgetCents: settings.budgetCents,
      rootPath: project.rootPath,
      schemaVersion: 1,
    }
    const baseGateContext = {
      chapterNo,
      projectId: project.id,
      text: '',
      project: baseProject,
      worldPlan: (worldPlan ?? undefined) as GateContext['worldPlan'],
      ledger: this.workspace.ledgerSnapshot(root),
      artifacts: this.workspace.gateArtifacts(root, chapterNo, emptyHash),
      stylePack: project.stylePack,
      minScore: settings.minScore,
      rulepackVersion: RULEPACK_VERSION,
      subjectHash: emptyHash,
      externalGates: this.workspace.pluginGateDefinitions(),
    }
    for (const stage of ['P0', 'P1'] as const) {
      mark(stage, 'running', stage === 'P0' ? '立项与项目约束' : '世界观与风格约束')
      const report = evaluateGates({ ...baseGateContext, stage })
      this.workspace.recordGateReport(root, chapterNo, stage, report, { pipelineStage: stage })
      if (!report.pass) {
        mark(stage, 'failed', `阻断 ${report.blocking.length} 项`)
        this.workspace.markStage(root, chapterNo, stage)
        return {
          score: 0,
          words: 0,
          rejected: report.blocking.length,
          costCents: 0,
          gatePass: false,
          archived: false,
          report,
          title: this.workspace.readChapter(root, chapterNo).title,
        }
      }
      this.workspace.markStage(root, chapterNo, stage)
      mark(stage, 'passed')
      stopIfRequested()
    }

    progress(`第 ${chapterNo} 章：生成章卡`)
    mark('P2', 'running', '生成章卡')
    let plan: ChapterPlan
    if (input.plan) {
      plan = normalizePlan(input.plan, settings)
      this.workspace.savePlan(root, chapterNo, plan as unknown as Record<string, unknown>)
    } else {
      const planResponse = await model.complete({
        purpose: 'plan',
        chapterNo,
        modelRole: 'drafter',
        temperature: 0.7,
        maxTokens: 1800,
        budget: { wordTargetMax: settings.wordsMax },
        system: '你是 InkCube 的章卡策划。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
        prompt: planPrompt(project, chapterNo, settings),
      })
      spentCents += planResponse.costCents
      plan = parsePlan(planResponse.text, settings)
      this.workspace.savePlan(root, chapterNo, plan as unknown as Record<string, unknown>)
    }
    this.workspace.markStage(root, chapterNo, 'P2')
    mark('P2', 'passed', plan.title)
    stopIfRequested()

    progress(`第 ${chapterNo} 章：生成初稿`)
    mark(input.attempt > 1 ? 'P5' : 'P3', 'running', input.attempt > 1 ? '定向修订' : '撰写初稿')
    const previousReview = input.attempt > 1 ? this.workspace.readReview(root, chapterNo) : null
    const assembled = this.draftContext(
      root,
      project,
      chapterNo,
      plan,
      settings,
      input.attempt,
      previousReview,
      input.contextTokens,
      input.maxOutputTokens,
      priorGateIssues,
    )
    const draftResponse = await model.complete({
      purpose: 'draft',
      chapterNo,
      modelRole: 'drafter',
      temperature: 1.4,
      // 输出预算必须跟目标字数走；给短章 8K token 会诱导模型超写甚至退化。
      maxTokens: Math.min(
        input.maxOutputTokens ?? 16_000,
        Math.max(1000, Math.ceil(plan.wordTarget.max * 0.95)),
      ),
      budget: { wordTargetMax: plan.wordTarget.max },
      system:
        '你是 InkCube 的执笔。只输出章节 Markdown 正文；不要解释过程；不要输出 YAML 或 JSON。',
      prompt: assembled.prompt,
      contextMeta: assembled.meta,
    })
    spentCents += draftResponse.costCents
    const draft = normalizeDraft(draftResponse.text, chapterNo, plan.title)
    this.workspace.saveDraft(
      root,
      chapterNo,
      draft,
      'agent:drafter',
      input.attempt > 1 ? 'revise' : 'draft',
    )
    const subjectHash = createHash('sha256').update(draft).digest('hex')
    this.workspace.markStage(root, chapterNo, 'P3')
    mark(input.attempt > 1 ? 'P5' : 'P3', 'passed', `${countChars(draft)} 字`)
    stopIfRequested()

    progress(`第 ${chapterNo} 章：评审与机检`)
    mark('P4', 'running', '评审与机检')
    const reviewResponse = await model.complete({
      purpose: 'review',
      chapterNo,
      modelRole: 'reviewer',
      temperature: 0.2,
      maxTokens: 5000,
      budget: { textChars: draft.length },
      system: '你是 InkCube 的评审官。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: reviewPrompt(project, chapterNo, draft),
    })
    spentCents += reviewResponse.costCents
    const review = groundReview(parseReview(reviewResponse.text), draft)
    const ledger = this.workspace.ledgerSnapshot(root)
    const entityNames = (ledger.entities ?? []).flatMap((entity) => [
      entity.name,
      ...(entity.aliases ?? []),
    ])
    const machine = scoreMachine(draft, {
      chapterNo,
      plan,
      ledger,
      prevChapterText:
        chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
      genre: project.genre,
      wordsMin: settings.wordsMin,
      wordsMax: settings.wordsMax,
      entityNames,
    })
    const scores = { ...review.scores, ...machine.dimensions }
    const score = computeScore(chapterNo, scores)
    this.workspace.saveReview(root, chapterNo, {
      schema: 'inkcube/review@1',
      chapter: chapterNo,
      subjectHash,
      modelScores: review.scores,
      scores,
      total: score.total,
      issues: review.issues,
      proofs: review.proofs,
      machine: { dimensions: machine.dimensions, hits: machine.hits },
    })
    this.workspace.markStage(root, chapterNo, 'P4')
    mark('P4', 'passed', `${score.total} 分`)
    if (input.attempt === 1) mark('P5', 'passed', '首稿无需修订')
    stopIfRequested()

    // P3/P4 未通过时不得继续 P6/P7，否则会把失败草稿写进账本。
    const preflightContext = {
      chapterNo,
      projectId: project.id,
      text: draft,
      project: {
        genre: project.genre,
        platform: project.platform,
        stylePack: project.stylePack,
        wordsMin: settings.wordsMin,
        wordsMax: settings.wordsMax,
        totalChapters: project.totalChapters,
        minScore: settings.minScore,
        budgetCents: settings.budgetCents,
        rootPath: project.rootPath,
        schemaVersion: 1,
      },
      plan,
      review: { subjectHash, scores, issues: review.issues, proofs: review.proofs },
      artifacts: this.workspace.gateArtifacts(root, chapterNo, subjectHash),
      ledger: this.workspace.ledgerSnapshot(root),
      prevChapterText:
        chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
      stylePack: project.stylePack,
      minScore: settings.minScore,
      rulepackVersion: RULEPACK_VERSION,
      subjectHash,
      externalGates: this.workspace.pluginGateDefinitions(),
    }
    const preflightStages: PipelineStage[] = input.attempt > 1 ? ['P3', 'P5', 'P4'] : ['P3', 'P4']
    const preflightReports = preflightStages.map((stage) => ({
      stage,
      report: evaluateGates({ ...preflightContext, stage }),
    }))
    const preflightFindings = preflightReports.flatMap((entry) => entry.report.blocking)
    const failedStage = preflightReports.find((entry) => !entry.report.pass)?.stage ?? 'P4'
    for (const entry of preflightReports) {
      this.workspace.recordGateReport(root, chapterNo, entry.stage, entry.report, {
        score: score.total,
        pipelineStage: failedStage,
      })
    }
    if (preflightFindings.length > 0) {
      const report: GateReport = {
        pass: false,
        blocking: preflightFindings,
        advisory: preflightReports.flatMap((entry) => entry.report.advisory),
        evaluatedAt: new Date().toISOString(),
        rulepackVersion: RULEPACK_VERSION,
      }
      mark(failedStage, 'failed', `预检阻断 ${preflightFindings.length} 项`)
      this.workspace.markStage(root, chapterNo, failedStage)
      return {
        score: score.total,
        words: countChars(draft),
        rejected: preflightFindings.length,
        costCents: spentCents,
        gatePass: false,
        archived: false,
        report,
        title: plan.title,
      }
    }

    let semantic: SemanticPayload[] = []
    mark('P6', 'running', '语义一致性校验')
    if (input.semanticCheck) {
      progress(`第 ${chapterNo} 章：语义一致性校验`)
      const semanticResponse = await model.complete({
        purpose: 'semantic',
        chapterNo,
        modelRole: 'reviewer',
        temperature: 0.1,
        maxTokens: 3200,
        budget: { textChars: draft.length },
        system: '你是 InkCube 的连续性审稿员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
        prompt: semanticPrompt(project, chapterNo, draft),
      })
      spentCents += semanticResponse.costCents
      semantic = parseSemantic(semanticResponse.text)
      // 引文是语义结论的证据。模型偶尔会改写引文；无法定位时只丢弃该条证据，
      // 不能让整章生成因为一条不可核验的引文直接崩溃。
      semantic = semantic.map((item) =>
        item.quote && !draft.includes(item.quote)
          ? {
              ...item,
              quote: undefined,
              note: `${item.note}${item.note ? '；' : ''}引文未能在正文定位`,
            }
          : item,
      )
    }
    this.workspace.saveCheck(root, chapterNo, {
      schema: 'inkcube/check@1',
      chapter: chapterNo,
      subjectHash,
      machine: {
        total: machine.findings.length,
        hits: machine.findings.map((finding) => ({
          code: finding.code,
          severity: finding.severity,
          count: 1,
        })),
      },
      semantic,
      verdict:
        semantic.some((item) => !item.pass) ||
        machine.findings.some((finding) => finding.severity === 'blocking')
          ? 'fail'
          : 'pass',
      checkedAt: new Date().toISOString(),
    })

    const p6Report = evaluateGates({
      ...preflightContext,
      stage: 'P6',
      check: {
        subjectHash,
        machine: {
          hits: machine.findings.map((finding) => ({
            code: finding.code,
            severity: finding.severity,
            count: 1,
          })),
        },
        semantic,
      },
      artifacts: this.workspace.gateArtifacts(root, chapterNo, subjectHash),
    })
    this.workspace.recordGateReport(root, chapterNo, 'P6', p6Report, {
      score: score.total,
      pipelineStage: 'P6',
    })
    this.workspace.markStage(root, chapterNo, 'P6')
    if (!p6Report.pass) {
      mark('P6', 'failed', `阻断 ${p6Report.blocking.length} 项`)
      return {
        score: score.total,
        words: countChars(draft),
        rejected: p6Report.blocking.length,
        costCents: spentCents,
        gatePass: false,
        archived: false,
        report: p6Report,
        title: plan.title,
      }
    }

    mark('P6', 'passed')
    stopIfRequested()
    mark('P7', 'running', '同步八类账本')
    if (input.syncLedger) {
      progress(`第 ${chapterNo} 章：同步八类账本`)
      const ledgerResponse = await model.complete({
        purpose: 'ledger',
        chapterNo,
        modelRole: 'drafter',
        temperature: 0.2,
        maxTokens: 4000,
        budget: { textChars: draft.length, entityCount: (ledger.entities ?? []).length },
        system: '你是 InkCube 的账本整理员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
        prompt: ledgerPrompt(project, chapterNo, draft, ledger),
      })
      spentCents += ledgerResponse.costCents
      this.workspace.applyLedgerDelta(root, chapterNo, parseLedgerDelta(ledgerResponse.text))
    }
    // P7 产物必须真实存在，否则 PG-01 会阻断归档。没有新增状态时也写一张空 delta，
    // 让人工阶段板与轨迹能看到“本章已做过账本同步”。
    if (!existsSync(join(root, 'ledger', `ch${String(chapterNo).padStart(3, '0')}.delta.yaml`))) {
      this.workspace.applyLedgerDelta(root, chapterNo, [])
    }
    const p7Report = evaluateGates({
      ...preflightContext,
      stage: 'P7',
      artifacts: this.workspace.gateArtifacts(root, chapterNo, subjectHash),
      ledger: this.workspace.ledgerSnapshot(root),
    })
    this.workspace.recordGateReport(root, chapterNo, 'P7', p7Report, {
      score: score.total,
      pipelineStage: p7Report.pass ? 'P7' : 'P6',
    })
    if (!p7Report.pass) {
      mark('P7', 'failed', `阻断 ${p7Report.blocking.length} 项`)
      return {
        score: score.total,
        words: countChars(draft),
        rejected: p7Report.blocking.length,
        costCents: spentCents,
        gatePass: false,
        archived: false,
        report: p7Report,
        title: plan.title,
      }
    }
    this.workspace.markStage(root, chapterNo, 'P7')
    mark('P7', 'passed')
    stopIfRequested()

    progress(`第 ${chapterNo} 章：摘要卡与交接`)
    mark('P8', 'running', '摘要卡与交接')
    const summaryResponse = await model.complete({
      purpose: 'summary',
      chapterNo,
      modelRole: 'drafter',
      temperature: 0.4,
      maxTokens: 2600,
      budget: { textChars: draft.length },
      system: '你是 InkCube 的归档整理员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: summaryPrompt(project, chapterNo, draft),
    })
    spentCents += summaryResponse.costCents
    const summary = parseSummary(summaryResponse.text)
    for (const field of REQUIRED_SUMMARY_FIELDS) {
      const value = summary.summary[field]
      const present = Array.isArray(value)
        ? value.length > 0
        : typeof value === 'string'
          ? value.trim().length > 0
          : value !== undefined && value !== null
      if (!present) {
        throw new InkError('INK_SCHEMA_FIELD_MISSING', `摘要卡缺字段：${field}`)
      }
    }
    this.workspace.saveSummary(root, chapterNo, summary.summary, summary.handoff)
    this.workspace.saveFinal(root, chapterNo, {
      schema: 'inkcube/final@1',
      chapter: chapterNo,
      subjectHash,
      scores,
      total: score.total,
      score: score.total,
      summary: summary.summary,
      summary_card: summary.summary,
      handoff: summary.handoff,
      finalizedAt: new Date().toISOString(),
    })
    this.workspace.markStage(root, chapterNo, 'P8')
    mark('P8', 'passed')
    stopIfRequested()

    const previousScore =
      input.attempt > 1 && previousReview && typeof previousReview.total === 'number'
        ? previousReview.total
        : undefined

    mark('P9', 'running', '终检与归档')
    const artifacts = this.workspace.gateArtifacts(root, chapterNo, subjectHash)
    const gateStages: PipelineStage[] =
      input.attempt > 1
        ? ['P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']
        : ['P3', 'P4', 'P6', 'P7', 'P8', 'P9']
    const blocking: GateReport['blocking'] = []
    const advisory: GateReport['advisory'] = []
    for (const gateStage of gateStages) {
      const stageReport = evaluateGates({
        stage: gateStage,
        chapterNo,
        projectId: project.id,
        text: draft,
        project: {
          genre: project.genre,
          platform: project.platform,
          stylePack: project.stylePack,
          wordsMin: settings.wordsMin,
          wordsMax: settings.wordsMax,
          totalChapters: project.totalChapters,
          minScore: settings.minScore,
          budgetCents: settings.budgetCents,
          rootPath: project.rootPath,
          schemaVersion: 1,
        },
        plan,
        review: {
          subjectHash,
          scores,
          issues: review.issues,
          proofs: review.proofs,
        },
        check: {
          subjectHash,
          machine: {
            hits: machine.findings.map((finding) => ({
              code: finding.code,
              severity: finding.severity,
              count: 1,
            })),
          },
          semantic: [],
        },
        artifacts,
        summaryCard: summary.summary,
        handoff: summary.handoff,
        ledger: this.workspace.ledgerSnapshot(root),
        prevChapterText:
          chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
        previousScore,
        rounds: input.attempt - 1,
        maxReviseRounds: 3,
        stylePack: project.stylePack,
        minScore: settings.minScore,
        rulepackVersion: RULEPACK_VERSION,
        subjectHash,
        externalGates: this.workspace.pluginGateDefinitions(),
      })
      blocking.push(...stageReport.blocking)
      advisory.push(...stageReport.advisory)
      if (gateStage === 'P8' || gateStage === 'P9') {
        this.workspace.recordGateReport(root, chapterNo, gateStage, stageReport, {
          score: score.total,
          pipelineStage: 'P8',
        })
      }
    }
    const dedupe = (items: GateReport['blocking']): GateReport['blocking'] => {
      const seen = new Set<string>()
      return items.filter((item) => {
        const key = `${item.gate}:${item.code}:${item.message}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    }
    const report: GateReport = {
      pass: blocking.length === 0,
      blocking: dedupe(blocking),
      advisory: dedupe(advisory),
      evaluatedAt: new Date().toISOString(),
      rulepackVersion: RULEPACK_VERSION,
    }
    const passed = report.pass && score.total >= settings.minScore
    this.workspace.recordGateReport(root, chapterNo, 'P9', report, {
      score: score.total,
      pipelineStage: 'P8',
    })
    if (passed) {
      progress(`第 ${chapterNo} 章：门控通过，归档`)
      this.workspace.markStage(root, chapterNo, 'P9')
      await this.workspace.archive(root, chapterNo, plan.title, draft, score.total)
      this.workspace.markStage(root, chapterNo, 'done')
      mark('P9', 'passed', `归档 · ${score.total} 分`)
    } else {
      mark('P9', 'failed', `阻断 ${report.blocking.length} 项`)
      progress(`第 ${chapterNo} 章：门控未通过，保留草稿待人工`)
    }

    return {
      score: score.total,
      words: countChars(draft),
      rejected: report.blocking.length,
      costCents: spentCents,
      gatePass: report.pass,
      archived: passed,
      report,
      title: plan.title,
    }
  }

  /**
   * P1 产物是 P2/P3 的硬前提。整章生成若只从 P2 开始，P0/P1 会永远缺产物，
   * 真实链路也就无法声称覆盖 P0–P9。这里优先复用已有 world plan；没有时从
   * 蓝图的主题/世界规则和账本实体组装一份确定性的本章世界切片（不再额外计费），
   * 让 P0/P1 门控真实执行、产物真实落盘。
   */
  private ensureWorldPlan(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
  ): Record<string, unknown> | null {
    const existing = this.workspace.readWorldPlan(root, chapterNo)
    if (existing) return existing
    let blueprint: ReturnType<WorkspaceService['blueprintDetail']> = null
    try {
      blueprint = this.workspace.blueprintDetail(root)
    } catch {
      // 损坏的蓝图不阻塞生成；下方回退到项目级世界基线。
    }
    const entities = this.workspace.entities(root)
    const rules = entities
      .filter((entity) => entity.kind === '设定规则' && entity.summary.trim())
      .map((entity) => ({ title: entity.name, detail: entity.summary }))
    for (const rule of blueprint?.worldRules ?? []) {
      if (
        rule.title.trim() &&
        rule.detail.trim() &&
        !rules.some((item) => item.title === rule.title)
      ) {
        rules.push({ title: rule.title, detail: rule.detail })
      }
    }
    rules.splice(20)
    if (rules.length === 0) {
      rules.push({
        title: '世界观基线',
        detail: blueprint?.logline?.trim() || `${project.title} 的世界硬规则`,
      })
    }
    const locations = entities
      .filter((entity) => entity.kind === '地点')
      .map((entity) => ({ name: entity.name, detail: entity.summary }))
      .slice(0, 20)
    const plan = {
      schema: 'inkcube/world-plan@1',
      chapter: chapterNo,
      generatedAt: new Date().toISOString(),
      rules,
      locations,
      constraints: blueprint?.themes ?? [],
      forbidden: [],
    }
    this.workspace.saveWorldPlan(root, chapterNo, plan)
    return this.workspace.readWorldPlan(root, chapterNo)
  }

  /**
   * 任务书按 brief → 章卡 → 摘要 → 账本 → 设定 → 原文引用装配。
   * 所有块整块进出预算，并把 context_meta.v2 写进轨迹。
   */
  private draftContext(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    plan: ChapterPlan,
    settings: ProjectSettings,
    attempt: number,
    previousReview: Record<string, unknown> | null,
    contextTokens?: number,
    maxOutputTokens?: number,
    priorGateIssues: Array<{ code: string; message: string; gate?: string }> = [],
  ): ReturnType<typeof assembleContext> {
    const blocks: ContextBlock[] = []
    const summary = chapterNo > 1 ? this.workspace.readSummary(root, chapterNo - 1) : null
    const worldPlan = this.workspace.readWorldPlan(root, chapterNo)
    const ledger = this.workspace.ledgerSnapshot(root)
    const previousText = chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : ''

    blocks.push({
      id: 'brief',
      kind: 'brief',
      priority: 1,
      required: true,
      content: `为《${project.title}》（${project.genre} / ${project.platform} / ${project.stylePack}）写第 ${chapterNo} 章。`,
    })
    blocks.push({
      id: 'chapter_plan',
      kind: 'chapter_plan',
      priority: 2,
      required: true,
      source: `plans/ch${String(chapterNo).padStart(3, '0')}.chapter.yaml`,
      content: jsonBlock('chapter_plan', 'chapter_plan', plan),
    })
    const suggestedMin = Math.round(
      settings.wordsMin + (settings.wordsMax - settings.wordsMin) * 0.25,
    )
    const suggestedMax = Math.round(
      settings.wordsMin + (settings.wordsMax - settings.wordsMin) * 0.75,
    )
    blocks.push({
      id: 'writing_constraints',
      kind: 'extra',
      priority: 4,
      required: true,
      content: [
        `- 硬性字数区间：${settings.wordsMin}–${settings.wordsMax} 字（按去空白字符计）；建议写到 ${suggestedMin}–${suggestedMax} 字；不足 ${settings.wordsMin} 字必须补写场景，不得提前收束；达到 ${settings.wordsMax} 字必须立即收束到 hook，不得继续扩写`,
        '- 12–40 个自然段；单段 60–220 字；段间只空一行',
        '- 至少 2 个场景，用单独一行 *** 分隔',
        '- 场景分隔符必须单独成行（*** / --- / ___ 均可），前后各空一行；修订时不得删除已有分隔符',
        '- 开头直接入戏；章末落实 hook',
        `- 章末最后一段必须原样包含章卡钩子：${plan.hook}`,
        `- 正文必须出现本章目标的前 6 个字：${plan.goal.slice(0, 6)}`,
        '- 每个 beat.goal 的前 4 个字必须出现在正文对应场景里；不要为了逐字复述长句而牺牲可读性',
        `- 标题行格式：# 第${chapterNo}章 ${plan.title}；正文中不得再出现其它 # 标题`,
        '- 正文不得使用 **、__、*、列表符号、代码围栏、HTML、链接',
        '- 省略号只能用……，破折号只能用——；不得出现 ... 或 --',
        '- 对话使用中文弯引号“”；正文必须连贯可读，禁止重复、乱码与无意义字符',
        '- 只输出正文 Markdown，不要解释过程',
      ].join('\n'),
    })
    blocks.push({
      id: 'style_pack',
      kind: 'style_pack',
      priority: 8,
      content: `风格包：${project.stylePack}。保持既有叙事视角与语言质感，不要解释设定。`,
    })
    if (summary) {
      blocks.push({
        id: 'prev_summary',
        kind: 'prev_summary',
        priority: 5,
        source: `summary/ch${String(chapterNo - 1).padStart(3, '0')}.card.yaml`,
        // 摘要卡必须以裸 JSON 交给装配器：超预算时要按字段裁剪，
        // 包在 ```json 代码围栏里会让 JSON.parse 失败，裁剪永远不生效。
        content: JSON.stringify(summary.summary, null, 2),
      })
      blocks.push({
        id: 'prev_handoff',
        kind: 'handoff',
        priority: 6,
        source: `handoff/ch${String(chapterNo - 1).padStart(3, '0')}.yaml`,
        content: jsonBlock('prev_handoff', 'handoff', summary.handoff),
      })
    }
    if (worldPlan) {
      blocks.push({
        id: 'world_plan',
        kind: 'world_plan',
        priority: 3,
        source: `plans/ch${String(chapterNo).padStart(3, '0')}.world.yaml`,
        content: jsonBlock('world_plan', 'world_plan', worldPlan),
      })
    }
    blocks.push({
      id: 'ledger_slice',
      kind: 'ledger',
      priority: 7,
      source: 'inkcube.db#ledger_*',
      content: jsonBlock('ledger_slice', 'ledger', {
        entities: ledger.entities ?? [],
        foreshadows: (ledger.foreshadows ?? []).filter(
          (item) => item.state === 'planted' || item.state === 'advanced',
        ),
        timeline: (ledger.timeline ?? []).slice(-3),
        items: ledger.items ?? [],
        powers: ledger.powers ?? [],
        factions: ledger.factions ?? [],
        addresses: ledger.addresses ?? [],
        taboos: ledger.taboos ?? [],
      }),
    })
    if (previousText.trim()) {
      const paragraphs = previousText
        .split(/\n\s*\n/u)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean)
      const tail: string[] = []
      let tailChars = 0
      for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
        const paragraph = paragraphs[index]!
        if (tail.length > 0 && tailChars + paragraph.length > 800) break
        tail.unshift(paragraph)
        tailChars += paragraph.length
      }
      blocks.push({
        id: 'prev_text_tail',
        kind: 'prev_text',
        priority: 9,
        source: `chapters/chapter-${String(chapterNo - 1).padStart(3, '0')}.md`,
        content: tail.join('\n\n').slice(-800),
      })
    }
    if (attempt > 1 && previousReview) {
      blocks.push({
        id: 'review_issues',
        kind: 'issues',
        priority: 10,
        required: true,
        content: `这是第 ${attempt} 次修订。上次评审问题（必须逐条修复，并保持已达标部分）：\n${JSON.stringify(
          previousReview.issues ?? [],
          null,
          2,
        )}`,
      })
    }
    if (attempt > 1) {
      if (priorGateIssues.length > 0) {
        blocks.push({
          id: 'gate_issues',
          kind: 'issues',
          priority: 12,
          required: true,
          content: `上一轮确定性门控阻断（必须逐条修复，不能只改文风）：\n${priorGateIssues
            .map(
              (issue) => `- ${issue.code}${issue.gate ? ` / ${issue.gate}` : ''}: ${issue.message}`,
            )
            .join('\n')}`,
        })
      }
    }
    if (attempt > 1) {
      const previousCheck = this.workspace.readCheck(root, chapterNo)
      const semanticFailures = Array.isArray(previousCheck?.semantic)
        ? previousCheck.semantic.filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) && typeof item === 'object' && item.pass === false,
          )
        : []
      if (semanticFailures.length > 0) {
        blocks.push({
          id: 'semantic_issues',
          kind: 'issues',
          priority: 11,
          required: true,
          content: `上次 P6 语义检查失败项（必须逐条修复，并保持已达标部分）：\n${JSON.stringify(
            semanticFailures,
            null,
            2,
          )}`,
        })
      }
    }

    return assembleContext(blocks, {
      totalTokens: contextTokens ?? 64_000,
      reservedOut: maxOutputTokens
        ? Math.min(maxOutputTokens, Math.max(8000, plan.wordTarget.max * 2))
        : Math.max(8000, plan.wordTarget.max * 2),
    })
  }
}

function planPrompt(project: ProjectSummary, chapterNo: number, settings: ProjectSettings): string {
  return `为《${project.title}》（${project.genre}，风格包 ${project.stylePack}）设计第 ${chapterNo} 章章卡。
目标字数 ${settings.wordsMin}–${settings.wordsMax}。
必须输出 JSON：
{"title":"章节名（不含“第N章”）","pov":"视角人物","goal":"主角本章目标","obstacle":"核心阻力","beats":[{"goal":"目标短语","obstacle":"阻力","turn":"转折"}],"hook":"章末钩子","wordTarget":{"min":${settings.wordsMin},"max":${settings.wordsMax}}}
beats 恰好 5 个；每个 goal 是 4–8 字、可在正文中逐字出现的短语；hook 是 8–24 字短句。`
}

function reviewPrompt(project: ProjectSummary, chapterNo: number, draft: string): string {
  const dimensions = SCORE_DIMENSIONS.map(
    (dimension) => `${dimension.id}(${dimension.name}) 0–${dimension.max}`,
  ).join('；')
  return `评审《${project.title}》第 ${chapterNo} 章。
维度与上限：${dimensions}
评分锚点：达到可发布网文水平的完整章节，A 组六维通常应在 10–13 分，A 组合计应 ≥60；
不要把所有维度都压在 5–8 分。只在有明确证据时扣到 5 分以下。
severity 规则：只有事实矛盾、规则违背、读者无法理解或无法定位的硬伤才用 blocking；
文风、节奏、人物厚度、信息密度等改进建议一律 advisory。
输出 JSON：
{"scores":{"R-W-01":0,...全部 15 个维度...},"issues":[{"code":"R-P-01","severity":"blocking|advisory","message":"问题","anchor":{"quote":"正文原句"}}],"proofs":[{"kind":"opening","quote":"至少12字原文"},{"kind":"turn","quote":"至少12字原文"},{"kind":"ending","quote":"至少12字原文"}]}
proofs 必须恰好 3 条，quote 必须逐字出现在正文中，建议直接复制完整句子（≥12 字），不要改写、不要加省略号。
如果找不到可引用句子，必须从正文原样复制较长片段，不得编造。
scores 必须是数字，15 个维度都要给出；只有正文确实不可读时才给 0。
正文：
${draft}`
}

function semanticPrompt(project: ProjectSummary, chapterNo: number, draft: string): string {
  return `对《${project.title}》第 ${chapterNo} 章做 5 项语义连续性检查：
SEM-01 人物状态（死亡/重伤/失能是否仍常态行动）
SEM-02 地点（同一时刻是否出现在两处）
SEM-03 时间线（顺序、时长、昼夜是否矛盾）
SEM-04 势力关系（敌对/盟友是否无过渡翻转）
SEM-05 物品状态（损毁/交出后是否再次可用）
只输出 JSON：
{"semantic":[{"id":"SEM-01","pass":true,"note":"","quote":"正文原句"},{"id":"SEM-02","pass":true,"note":"","quote":""},{"id":"SEM-03","pass":true,"note":"","quote":""},{"id":"SEM-04","pass":true,"note":"","quote":""},{"id":"SEM-05","pass":true,"note":"","quote":""}]}
必须恰好 5 项且 id 唯一；失败项 note 写清冲突，quote 必须逐字引用正文。
只有能在正文中找到逐字原句时才允许判 pass=false；找不到可逐字复制的句子时必须判 pass=true，不要凭推测判失败。
只报告明确、无法用合理动作衔接解释的矛盾；同一章内先后到达不同地点不算地点冲突。
正文：
${draft}`
}

function ledgerPrompt(
  project: ProjectSummary,
  chapterNo: number,
  draft: string,
  ledger: unknown,
): string {
  return `从《${project.title}》第 ${chapterNo} 章抽取状态变化。
当前账本快照：${JSON.stringify(ledger)}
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
已有伏笔状态只能保持或前进，不得回退；正文未明确推进的伏笔不要输出。
正文：
${draft}`
}

function summaryPrompt(project: ProjectSummary, chapterNo: number, draft: string): string {
  return `为《${project.title}》第 ${chapterNo} 章生成归档摘要卡与交接。
输出 JSON：
{"summary":{"主线推进":"","场景":"","cast":["人物"],"道具变动":"","时间跨度":"","伏笔动作":"","情绪曲线":"","钩子":"","风险":"","下章接口":""},"handoff":{"nextChapter":${chapterNo + 1},"openThreads":[],"notes":""}}
十个字段都必须非空。handoff 必须与 summary 同级，不能放进 summary 内部。
正文：
${draft}`
}

function normalizePlan(
  input: ChapterPlanInput,
  settings: Pick<ProjectSettings, 'wordsMin' | 'wordsMax'>,
): ChapterPlan {
  if (!input.title.trim()) throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡缺 title')
  if (input.beats.length < 5 || input.beats.length > 8) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 beats 必须 5–8 个')
  }
  const beats = input.beats.map((beat) => ({
    goal: String(beat.goal ?? '').trim(),
    obstacle: String(beat.obstacle ?? '').trim(),
    turn: String(beat.turn ?? '').trim(),
  }))
  if (beats.some((beat) => !beat.goal || !beat.obstacle || !beat.turn)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 beat 字段缺失')
  }
  const target =
    input.wordTarget &&
    Number.isInteger(input.wordTarget.min) &&
    Number.isInteger(input.wordTarget.max) &&
    input.wordTarget.min >= settings.wordsMin &&
    input.wordTarget.max <= settings.wordsMax &&
    input.wordTarget.min < input.wordTarget.max
      ? input.wordTarget
      : { min: settings.wordsMin, max: settings.wordsMax }
  return {
    title: input.title.trim(),
    pov: input.pov?.trim() ?? '',
    goal: input.goal?.trim() ?? '',
    obstacle: input.obstacle?.trim() ?? '',
    beats,
    hook: input.hook?.trim() ?? '',
    wordTarget: target,
  }
}

function parsePlan(
  text: string,
  settings: Pick<ProjectSettings, 'wordsMin' | 'wordsMax'>,
): ChapterPlan {
  const raw = extractJson(text) as Partial<ChapterPlan>
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡缺 title')
  }
  if (!Array.isArray(raw.beats) || raw.beats.length < 5 || raw.beats.length > 8) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 beats 必须 5–8 个')
  }
  const beats = raw.beats.map((beat) => ({
    goal: String(beat.goal ?? ''),
    obstacle: String(beat.obstacle ?? ''),
    turn: String(beat.turn ?? ''),
  }))
  if (beats.some((beat) => !beat.goal || !beat.obstacle || !beat.turn)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 beat 字段缺失')
  }
  return {
    title: raw.title.trim(),
    pov: String(raw.pov ?? ''),
    goal: String(raw.goal ?? ''),
    obstacle: String(raw.obstacle ?? ''),
    beats,
    hook: String(raw.hook ?? ''),
    wordTarget: (() => {
      const min = Number(raw.wordTarget?.min)
      const max = Number(raw.wordTarget?.max)
      return Number.isInteger(min) &&
        Number.isInteger(max) &&
        min >= settings.wordsMin &&
        max <= settings.wordsMax &&
        min < max
        ? { min, max }
        : { min: settings.wordsMin, max: settings.wordsMax }
    })(),
  }
}

export function parseReview(text: string): ReviewPayload {
  const raw = extractJson(text) as {
    scores?: Record<string, unknown>
    issues?: Array<Record<string, unknown>>
    proofs?: Array<Record<string, unknown>>
  }
  if (!raw.scores || typeof raw.scores !== 'object') {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '评审缺 scores')
  }
  const scores: Record<string, number> = {}
  for (const dimension of SCORE_DIMENSIONS) {
    const value = raw.scores[dimension.id]
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `评审缺维度 ${dimension.id}`)
    }
    scores[dimension.id] = value
  }
  const issues = (raw.issues ?? []).map((issue) => ({
    code: String(issue.code ?? 'R-X-00'),
    severity: (issue.severity === 'blocking' || issue.severity === 'report'
      ? issue.severity
      : 'advisory') as 'blocking' | 'advisory' | 'report',
    message: String(issue.message ?? ''),
    anchor:
      issue.anchor && typeof issue.anchor === 'object'
        ? { quote: String((issue.anchor as { quote?: unknown }).quote ?? '') }
        : undefined,
  }))
  const proofs = (raw.proofs ?? []).map((proof) => ({
    kind: String(proof.kind ?? 'quote'),
    quote: String(proof.quote ?? ''),
  }))
  return { scores, issues, proofs }
}

export function groundReview(review: ReviewPayload, text: string): ReviewPayload {
  const paragraphs = text
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter(
      (paragraph) =>
        paragraph &&
        paragraph !== '***' &&
        !paragraph.startsWith('#') &&
        countChars(paragraph) >= 12,
    )
  const fallback = (kind: string): string => {
    if (paragraphs.length === 0) return ''
    if (kind === 'opening') return paragraphs[0]!
    if (kind === 'ending') return paragraphs[paragraphs.length - 1]!
    return paragraphs[Math.floor(paragraphs.length / 2)]!
  }
  const proofs =
    review.proofs.length === 3
      ? review.proofs.map((proof) => {
          const quote = proof.quote.trim()
          if (countChars(quote) >= 12 && text.includes(quote)) return { ...proof, quote }
          return { ...proof, quote: fallback(proof.kind) }
        })
      : review.proofs
  const issues = review.issues.map((issue) => {
    if (!issue.anchor?.quote) return issue
    return text.includes(issue.anchor.quote.trim()) ? issue : { ...issue, anchor: undefined }
  })
  return { ...review, proofs, issues }
}

function parseSemantic(text: string): SemanticPayload[] {
  const raw = extractJson(text) as { semantic?: unknown }
  if (!Array.isArray(raw.semantic) || raw.semantic.length !== 5) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '语义检查必须恰好 5 项')
  }
  const expected = ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05']
  const semantic = raw.semantic.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', '语义检查项必须是对象')
    }
    const entry = item as Record<string, unknown>
    const id = String(entry.id ?? '').trim()
    if (!id) throw new InkError('INK_SCHEMA_FIELD_MISSING', '语义检查缺 id')
    return {
      id,
      pass: Boolean(entry.pass),
      note: String(entry.note ?? '').trim(),
      quote: String(entry.quote ?? '').trim() || undefined,
    }
  })
  const ids = new Set(semantic.map((item) => item.id))
  if (ids.size !== 5 || expected.some((id) => !ids.has(id))) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '语义检查 id 必须是 SEM-01..05 且唯一')
  }
  return semantic
}

function parseLedgerDelta(text: string): LedgerDeltaOperation[] {
  const raw = extractJson(text) as { delta?: unknown }
  if (!Array.isArray(raw.delta) || raw.delta.length > 100) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '账本 delta 必须是 ≤100 的数组')
  }
  return raw.delta.map((item) => {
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

function parseSummary(text: string): SummaryPayload {
  return normalizeSummaryPayload(extractJson(text))
}

function extractJson(text: string): unknown {
  return parseModelJson(text)
}

/**
 * 清理模型正文的 Markdown/排版残留。
 *
 * 只做“保留语义”的规范化：去强调符、去二级标题/列表、统一省略号与破折号、
 * 合并多余空行、去行首缩进。不删改正文句子，避免把模型内容静默改写。
 */
export function sanitizeGeneratedMarkdown(text: string): string {
  return (
    text
      .replaceAll('\r\n', '\n')
      .replaceAll('\r', '\n')
      .replace(/[\u200B-\u200F\uFEFF]/gu, '')
      .replace(/^\s*```[a-zA-Z0-9_-]*\s*$/gmu, '')
      .replace(/\*\*([^*\n]+)\*\*/gu, '$1')
      .replace(/__([^_\n]+)__/gu, '$1')
      .replace(/^#{2,6}\s+/gmu, '')
      .replace(/^[ \t]*[-+*]\s+/gmu, '')
      // 模型常用“行尾两个空格 + 换行”表示分段；统一成真正的自然段。
      .replace(/[ \t]{2,}\n/gu, '\n\n')
      .replace(/([^\n])\n(?!\n)/gu, '$1\n\n')
      .replace(/^[ \t]+/gmu, '')
      .replace(/\.{3,}/gu, '……')
      .replace(/(?<!—)—(?!—)/gu, '——')
      .replace(/(?<!-)--(?!-)/gu, '——')
      .replace(/\n{3,}/gu, '\n\n')
      .trim()
  )
}

function normalizeDraft(text: string, chapterNo: number, title: string): string {
  const value = sanitizeGeneratedMarkdown(text)
  const heading = `# 第${chapterNo}章 ${title}`
  const withSingleHeading = (content: string): string => {
    let seen = false
    return content
      .split('\n')
      .map((line) => {
        if (!/^#\s+/u.test(line)) return line
        if (!seen) {
          seen = true
          return line
        }
        return line.replace(/^#\s+/u, '')
      })
      .join('\n')
  }
  if (!value.startsWith('# ')) return `${heading}\n\n${withSingleHeading(value)}\n`
  return `${withSingleHeading(value)}\n`
}
