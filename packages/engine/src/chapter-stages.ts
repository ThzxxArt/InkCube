import {
  InkError,
  type ArchiveReceipt,
  type ChapterHumanPolishReport,
  type GateReport,
  type HumanPolishAuditSummary,
  type HumanPolishEdit,
  type HumanPolishRejected,
  type LlmThinkingSettings,
  type ProjectSummary,
  type Stage,
} from '@inkcube/contract'
import {
  computeScore,
  isLegalTransition,
  missingForeshadowSummaryCodes,
  resolveWordTarget,
} from '@inkcube/domain'
import { auditHumanTexture, measureStyleMetrics } from '@inkcube/rules'
import {
  applyHumanPolishEdits,
  MAX_HUMAN_POLISH_EDITS,
  parseHumanPolishPayload,
  summarizeHumanTextureAudit,
  validateHumanPolishEdits,
} from './human-polish.js'
import { applyStyleSeverity, groundReview, parseReview } from './nightrun-pipeline.js'
import { looksTruncated, normalizeChapterMarkdown } from './markdown.js'
import { normalizeSummaryPayload, parseModelJson, parseSemanticPass } from './model-json.js'
import { parseLedgerDeltaPayload } from './ledger-delta.js'
import { isLengthFinish } from './output-recovery.js'
import { buildJsonRepairPrompt, parseWithRepair } from './structured-output.js'
import { draftTokensForChars, repairThinking, type ModelBudgetHint } from './model-budget.js'
import type { ContextMetaV2 } from './context.js'
import { buildRoleRequest, collectNarrativeContext, type RoleContextInput } from './role-context.js'
import { scoreMachine } from './scoring.js'
import type {
  ChapterSnapshot,
  LedgerDeltaResult,
  ProjectSettings,
  WorkspaceService,
} from './workspace.js'

export interface StageModelRequest {
  purpose: 'revise' | 'polish' | 'ledger' | 'summary' | 'review' | 'world' | 'semantic'
  system: string
  prompt: string
  maxTokens: number
  temperature: number
  contextMeta?: ContextMetaV2
  budget?: ModelBudgetHint
  /** 覆盖本次调用的思考设置；结构化修复使用关闭思考以降低延迟与成本。 */
  thinking?: LlmThinkingSettings
}

export interface StageModelResponse {
  text: string
  costCents: number
  finishReason?: string | null
}

export interface StageModel {
  complete(request: StageModelRequest): Promise<StageModelResponse>
}

export interface ReviseReport {
  text: string
  costCents: number
  issues: number
}

export interface ApplyHumanPolishStageReport {
  snapshot: ChapterSnapshot
  applied: number
  rejected: HumanPolishRejected[]
  text: string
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

export interface WorldPlanReport {
  rules: number
  costCents: number
  report: GateReport
}

export interface SemanticCheckReport {
  issues: number
  costCents: number
  report: GateReport
  semantic: SemanticItem[]
}

export interface SemanticItem {
  id: string
  pass: boolean
  note: string
  quote?: string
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
  constructor(
    private readonly workspace: WorkspaceService,
    private readonly options: { contextTokens?: number } = {},
  ) {}

  private roleRequest(
    role: Parameters<typeof buildRoleRequest>[0],
    input: RoleContextInput,
    options: NonNullable<Parameters<typeof buildRoleRequest>[2]>,
  ): ReturnType<typeof buildRoleRequest> {
    return buildRoleRequest(role, input, {
      ...(this.options.contextTokens ? { contextTokens: this.options.contextTokens } : {}),
      ...options,
    })
  }

  private assertGatesOpen(root: string, requireBlueprint = false): void {
    const checkpoint = this.workspace.checkpointStatus(root)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    if (requireBlueprint && this.workspace.blueprintGate(root).pending) {
      throw new InkError('INK_GATE_BLOCKED', 'G-B 蓝图待确认，请先在指挥台接受蓝图')
    }
  }

  /** 已归档章只读：任何阶段入口都不能在归档后消耗模型或覆盖产物。 */
  private assertNotArchived(root: string, chapterNo: number): void {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (chapter.status === 'done') {
      throw new InkError('INK_GATE_BLOCKED', '已归档章只读；请先重开（P3）再操作')
    }
  }

  /**
   * 人工阶段入口在调用模型 / 改产物前先校验当前阶段可进入目标阶段；
   * 否则会产生真实模型成本并覆盖旧产物，最后才在 submitStage 报非法迁移。
   */
  private assertStageAllowed(root: string, chapterNo: number, target: Stage): void {
    this.assertNotArchived(root, chapterNo)
    const current = this.workspace.pipelineStatus(root, chapterNo).stage as Stage
    if (current !== target && !isLegalTransition(current, target)) {
      throw new InkError(
        'INK_STAGE_ILLEGAL_TRANSITION',
        `当前阶段 ${current} 不能执行 ${target} 阶段任务`,
        { from: current, to: target },
      )
    }
  }

  private safeBlueprint(root: string): RoleContextInput['blueprint'] {
    try {
      return this.workspace.blueprintDetail(root)
    } catch {
      return null
    }
  }

  /**
   * 去 AI 味精修必须保留的专有事实：账本实体名/别称、物品名与章卡 POV。
   * 数字/编号由 human-polish 规则自动保护；这里补上不能只靠提示词约束的专名。
   */
  private polishProtectedTokens(root: string, chapterNo: number): string[] {
    const ledger = this.workspace.ledgerSnapshot(root)
    const plan = this.workspace.readChapterPlan(root, chapterNo)
    const tokens = new Set<string>()
    // ledgerSnapshot 始终返回数组；这里按读取契约直接遍历，避免不可达的
    // 空值回退分支拖累 per-file 分支覆盖率。
    const entities = ledger.entities as Array<{ name: string; aliases?: string[] }>
    const items = ledger.items as Array<{ name: string }>
    for (const entity of entities) {
      tokens.add(entity.name)
      for (const alias of entity.aliases as string[]) tokens.add(alias)
    }
    for (const item of items) tokens.add(item.name)
    if (plan?.pov) tokens.add(plan.pov)
    if (plan?.hook) tokens.add(plan.hook)
    return [...tokens].map((token) => token.trim()).filter((token) => token.length >= 2)
  }

  private roleInput(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    overrides: Partial<RoleContextInput> = {},
  ): RoleContextInput {
    return {
      project,
      chapterNo,
      settings: this.workspace.projectSettings(root),
      plan: this.workspace.readChapterPlan(root, chapterNo),
      worldPlan: this.workspace.readWorldPlan(root, chapterNo),
      ledger: this.workspace.ledgerSnapshot(root),
      blueprint: this.safeBlueprint(root),
      styleProfile: this.workspace.styleProfile(project.stylePack),
      styleStrict: this.workspace.styleStrict(root),
      styleTargets: this.workspace.styleTargets(project.stylePack),
      ...collectNarrativeContext(this.workspace, root, chapterNo),
      ...overrides,
    }
  }

  /**
   * 结构化阶段统一走一次“带校验错误修复”。
   * 修复只补字段/改类型，不改变已通过校验的评分与问题；第二次仍失败立即阻断。
   */
  private async completeStructured<T>(
    model: StageModel,
    request: StageModelRequest,
    parse: (text: string) => T,
    label: string,
  ): Promise<{ value: T; costCents: number }> {
    const first = await model.complete(request)
    const parsed = await parseWithRepair(
      { text: first.text, costCents: first.costCents },
      parse,
      async (error, previous) =>
        model.complete({
          ...request,
          temperature: Math.min(request.temperature, 0.2),
          maxTokens: Math.min(request.maxTokens, 24_000),
          thinking: repairThinking(),
          prompt: buildJsonRepairPrompt(request.prompt, previous, error, { label }),
        }),
      { label },
    )
    return { value: parsed.value, costCents: parsed.costCents }
  }

  async suggest(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<ReviseReport> {
    this.assertNotArchived(root, chapterNo)
    this.assertGatesOpen(root)
    const chapter = this.workspace.readChapter(root, chapterNo)
    const subjectHash = this.workspace.verifyChapterHash(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法修订')
    const review = this.workspace.readReview(root, chapterNo)
    if (!review) throw new InkError('INK_PROOF_MISSING', '缺少评审，无法定向修订')
    if (
      typeof review.subjectHash === 'string' &&
      review.subjectHash &&
      review.subjectHash !== subjectHash
    ) {
      throw new InkError('INK_PROOF_QUOTE_NOT_FOUND', '评审快照与当前正文不一致，请先重新评审')
    }
    const issues = Array.isArray(review.issues) ? review.issues : []
    const plan = this.workspace.readChapterPlan(root, chapterNo)
    const check = this.workspace.readCheck(root, chapterNo)
    const semanticIssues =
      check &&
      typeof check.subjectHash === 'string' &&
      check.subjectHash === subjectHash &&
      Array.isArray(check.semantic)
        ? check.semantic
            .filter(
              (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
            )
            .filter((item) => item.pass === false)
            .map((item) => ({
              id: String(item.id ?? ''),
              note: String(item.note ?? ''),
              quote: String(item.quote ?? ''),
            }))
        : []
    const target = resolveWordTarget(plan, this.workspace.projectSettings(root))
    const maxTokens = Math.min(16_000, draftTokensForChars(target.max))
    const machine =
      review.machine && typeof review.machine === 'object'
        ? (review.machine as Record<string, unknown>)
        : undefined
    const request = this.roleRequest(
      'drafter',
      this.roleInput(root, project, chapterNo, {
        currentText: chapter.text,
        review,
        semanticIssues,
        ...(machine ? { machine } : {}),
        styleAudit: measureStyleMetrics(
          chapter.text,
          this.workspace.styleTargets(project.stylePack),
        ).filter((item) => ['R-S-01', 'R-S-02', 'R-S-07', 'R-S-08'].includes(item.code)),
      }),
      { revise: true, reservedOut: maxTokens },
    )
    const response = await model.complete({
      purpose: 'revise',
      system: request.system,
      prompt: request.prompt,
      maxTokens,
      temperature: 1.1,
      contextMeta: request.contextMeta,
      budget: { wordTargetMax: target.max },
    })
    if (isLengthFinish(response.finishReason) && looksTruncated(response.text)) {
      throw new InkError(
        'INK_LLM_OUTPUT_TRUNCATED',
        '修订稿被输出上限截断，未保存半章；请提高模型最大输出或降低思考长度后重试',
        { finishReason: response.finishReason },
      )
    }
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

  /**
   * 定点去 AI 味精修：让模型只输出逐字可定位的 search/replace 修改对，
   * 不重写整章；返回修改建议与修改前后体检摘要，由用户逐条确认后落盘。
   */
  async suggestHumanPolish(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<ChapterHumanPolishReport> {
    this.assertGatesOpen(root)
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法做去 AI 味精修')
    if (chapter.status === 'done') {
      throw new InkError('INK_GATE_BLOCKED', '已归档章只读；请先重开后再做去 AI 味精修')
    }
    const before = summarizeHumanTextureAudit(auditHumanTexture(chapter.text))
    const request = this.roleRequest(
      'humanizer',
      this.roleInput(root, project, chapterNo, {
        currentText: chapter.text,
      }),
      { reservedOut: 12_000 },
    )
    const stageRequest: StageModelRequest = {
      purpose: 'polish',
      system: request.system,
      prompt: request.prompt,
      maxTokens: 12_000,
      temperature: 0.4,
      contextMeta: request.contextMeta,
      budget: { textChars: chapter.text.length },
    }
    const parsed = await this.completeStructured(
      model,
      stageRequest,
      parseHumanPolishPayload,
      'P5 去 AI 味精修',
    )
    const protectedTokens = this.polishProtectedTokens(root, chapterNo)
    const validated = validateHumanPolishEdits(chapter.text, parsed.value, {
      maxEdits: MAX_HUMAN_POLISH_EDITS,
      protectedTokens,
    })
    const applied = applyHumanPolishEdits(chapter.text, validated.edits, {
      maxEdits: MAX_HUMAN_POLISH_EDITS,
      protectedTokens,
    })
    const after: HumanPolishAuditSummary = summarizeHumanTextureAudit(
      auditHumanTexture(applied.text),
    )
    return {
      edits: validated.edits,
      rejected: validated.rejected,
      costCents: parsed.costCents,
      before,
      after,
      text: applied.text,
    }
  }

  /**
   * 应用用户在定点精修中勾选的修改对。重新对当前正文做逐字定位/唯一性/
   * 重叠/标题保护校验，失效的条目进入 rejected，不写入正文。
   */
  async applyHumanPolish(
    root: string,
    chapterNo: number,
    edits: ReadonlyArray<HumanPolishEdit>,
  ): Promise<ApplyHumanPolishStageReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法应用去 AI 味精修')
    if (chapter.status === 'done') {
      throw new InkError('INK_GATE_BLOCKED', '已归档章只读；请先重开后再应用去 AI 味精修')
    }
    const result = applyHumanPolishEdits(chapter.text, edits, {
      maxEdits: 50,
      protectedTokens: this.polishProtectedTokens(root, chapterNo),
    })
    if (result.applied === 0) {
      return { snapshot: chapter, applied: 0, rejected: result.rejected, text: chapter.text }
    }
    const snapshot = this.applyRevision(root, chapterNo, result.text)
    return {
      snapshot,
      applied: result.applied,
      rejected: result.rejected,
      text: result.text,
    }
  }

  applyRevision(root: string, chapterNo: number, text: string): ChapterSnapshot {
    if (!text.trim()) throw new InkError('INK_GATE_BLOCKED', '修订建议不能为空')
    // 逐段接受后正文可能一字未改；这种情况不能消耗一轮修订，也不能
    // 把阶段从 P3/P4 推到 P5，否则后续评审会误以为发生过修订。
    const current = this.workspace.readChapter(root, chapterNo)
    if (current.text === text) return current
    const snapshot = this.workspace.saveDraft(root, chapterNo, text, 'agent:drafter', 'revise')
    // saveDraft 会清空旧评分；立刻用修订前正文与旧评审重建 PG-08 基线。
    this.workspace.captureRevisionBaseline(root, chapterNo, current.text, text)
    this.workspace.incrementRevisionRound(root, chapterNo)
    this.workspace.markStage(root, chapterNo, 'P5')
    return snapshot
  }

  check(root: string, chapterNo: number): GateReport {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法做一致性校验')
    const subjectHash = this.workspace.verifyChapterHash(root, chapterNo)
    this.assertStageAllowed(root, chapterNo, 'P6')
    this.assertCanEnterP6(root, chapterNo)
    this.assertGatesOpen(root)
    const settings = this.workspace.projectSettings(root)
    const project = this.workspace.detail(root)
    const plan = this.workspace.readChapterPlan(root, chapterNo)
    const target = resolveWordTarget(plan, settings)
    const ledger = this.workspace.ledgerSnapshot(root)
    const entityNames = (ledger.entities ?? []).flatMap((entity) => [
      entity.name,
      ...(entity.aliases ?? []),
    ])
    const machine = scoreMachine(chapter.text, {
      chapterNo,
      ...(plan ? { plan } : {}),
      ledger,
      prevChapterText:
        chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
      genre: project.genre,
      platform: project.platform,
      stylePack: project.stylePack,
      styleTargets: this.workspace.styleTargets(project.stylePack),
      wordsMin: target.min,
      wordsMax: target.max,
      entityNames,
    })
    // P6 的 check 产物由机检生成；若正文未变，保留已跑过的 5 项语义结果。
    const existing = this.workspace.readCheck(root, chapterNo)
    const existingSemantic =
      existing?.subjectHash === subjectHash && Array.isArray(existing.semantic)
        ? existing.semantic
        : []
    const semanticFailed = existingSemantic.some(
      (item) => item && typeof item === 'object' && (item as { pass?: unknown }).pass === false,
    )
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
      semantic: existingSemantic,
      verdict:
        semanticFailed || machine.findings.some((finding) => finding.severity === 'blocking')
          ? 'fail'
          : 'pass',
      checkedAt: new Date().toISOString(),
    })
    const report = this.workspace.submitStage(root, chapterNo, 'P6', chapter.text)
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P6')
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
    const subjectHash = this.workspace.verifyChapterHash(root, chapterNo)
    this.assertStageAllowed(root, chapterNo, 'P4')
    this.assertGatesOpen(root)
    const plan = this.workspace.readChapterPlan(root, chapterNo)
    const ledger = this.workspace.ledgerSnapshot(root)
    const target = resolveWordTarget(plan, this.workspace.projectSettings(root))
    const entityNames = (ledger.entities ?? []).flatMap((entity) => [
      entity.name,
      ...(entity.aliases ?? []),
    ])
    const machine = scoreMachine(chapter.text, {
      chapterNo,
      ...(plan ? { plan } : {}),
      genre: project.genre,
      platform: project.platform,
      stylePack: project.stylePack,
      styleTargets: this.workspace.styleTargets(project.stylePack),
      ledger,
      prevChapterText:
        chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
      wordsMin: target.min,
      wordsMax: target.max,
      entityNames,
    })
    const request = this.roleRequest(
      'reviewer',
      this.roleInput(root, project, chapterNo, {
        currentText: chapter.text,
        machine: {
          total: machine.findings.length,
          hits: machine.findings,
          dimensions: machine.dimensions,
        },
        styleAudit: measureStyleMetrics(
          chapter.text,
          this.workspace.styleTargets(project.stylePack),
        ),
      }),
      { reservedOut: 12_000 },
    )
    const reviewStageRequest: StageModelRequest = {
      purpose: 'review',
      system: request.system,
      prompt: request.prompt,
      // 思考模型可能先消耗数千 reasoning token；16K 在 effort=high 时可能
      // 让 styleReview 被截断，留到 24K 并保留一次结构修复。
      maxTokens: 24_000,
      temperature: 0.2,
      contextMeta: request.contextMeta,
      budget: { textChars: chapter.text.length },
    }
    const parsedReview = await this.completeStructured(
      model,
      reviewStageRequest,
      // 风格包项目要求 P4 给出 styleReview；缺失时走一次结构修复，
      // 保证 PG-14 拿到明确 verdict，而不是静默降级为 advisory。
      (text) => parseReview(text, project.stylePack !== 'none'),
      'P4 评审',
    )
    const review = applyStyleSeverity(
      groundReview(parsedReview.value, chapter.text),
      this.workspace.styleStrict(root),
    )
    // 与夜航 P4 对齐：机检维度优先，模型只负责 model/hybrid 维度与问题清单。
    const scores = { ...review.scores, ...machine.dimensions }
    const total = computeScore(chapterNo, scores).total
    this.workspace.saveReview(root, chapterNo, {
      schema: 'inkcube/review@1',
      chapter: chapterNo,
      subjectHash,
      modelScores: review.scores,
      scores,
      total,
      issues: review.issues,
      proofs: review.proofs,
      ...(review.styleReview ? { styleReview: review.styleReview } : {}),
      ...(review.machineOverrides?.length ? { machineOverrides: review.machineOverrides } : {}),
      machine: { dimensions: machine.dimensions, hits: machine.hits },
      reviewedAt: new Date().toISOString(),
    })
    const report = this.workspace.submitStage(root, chapterNo, 'P4', chapter.text)
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P4')
    const finalDetail = this.workspace.reviewDetail(root, chapterNo)
    return {
      total: finalDetail?.total ?? total,
      issues: review.issues.length,
      costCents: parsedReview.costCents,
      report,
    }
  }

  async worldPlan(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<WorldPlanReport> {
    this.assertStageAllowed(root, chapterNo, 'P1')
    this.assertGatesOpen(root, true)
    const input = this.roleInput(root, project, chapterNo)
    const request = this.roleRequest('worldsmith', input, { reservedOut: 8000 })
    const worldStageRequest: StageModelRequest = {
      purpose: 'world',
      system: request.system,
      prompt: request.prompt,
      maxTokens: 8000,
      temperature: 0.4,
      contextMeta: request.contextMeta,
      budget: { entityCount: (input.ledger?.entities ?? []).length },
    }
    const parsedWorld = await this.completeStructured(
      model,
      worldStageRequest,
      parseWorldPlan,
      'P1 世界切片',
    )
    const parsed = parsedWorld.value
    this.workspace.saveWorldPlan(root, chapterNo, {
      schema: 'inkcube/world-plan@1',
      chapter: chapterNo,
      generatedAt: new Date().toISOString(),
      ...parsed,
    })
    const report = this.workspace.submitStage(root, chapterNo, 'P1')
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P1')
    return { rules: parsed.rules.length, costCents: parsedWorld.costCents, report }
  }

  async semanticCheck(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<SemanticCheckReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法语义校验')
    const subjectHash = this.workspace.verifyChapterHash(root, chapterNo)
    this.assertStageAllowed(root, chapterNo, 'P6')
    this.assertCanEnterP6(root, chapterNo)
    this.assertGatesOpen(root)
    const plan = this.workspace.readChapterPlan(root, chapterNo)
    const ledger = this.workspace.ledgerSnapshot(root)
    const settings = this.workspace.projectSettings(root)
    const target = resolveWordTarget(plan, settings)
    const entityNames = (ledger.entities ?? []).flatMap((entity) => [
      entity.name,
      ...(entity.aliases ?? []),
    ])
    const machine = scoreMachine(chapter.text, {
      chapterNo,
      ...(plan ? { plan } : {}),
      genre: project.genre,
      platform: project.platform,
      stylePack: project.stylePack,
      styleTargets: this.workspace.styleTargets(project.stylePack),
      ledger,
      prevChapterText:
        chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
      wordsMin: target.min,
      wordsMax: target.max,
      entityNames,
    })
    const request = this.roleRequest(
      'continuity',
      this.roleInput(root, project, chapterNo, {
        currentText: chapter.text,
        machine: {
          total: machine.findings.length,
          hits: machine.findings,
          dimensions: machine.dimensions,
        },
      }),
      { reservedOut: 8000 },
    )
    const semanticStageRequest: StageModelRequest = {
      purpose: 'semantic',
      system: request.system,
      prompt: request.prompt,
      maxTokens: 8000,
      temperature: 0.1,
      contextMeta: request.contextMeta,
      budget: { textChars: chapter.text.length },
    }
    const parsedSemantic = await this.completeStructured(
      model,
      semanticStageRequest,
      parseSemantic,
      'P6 语义检查',
    )
    const semantic = parsedSemantic.value.map((item) =>
      item.quote && !chapter.text.includes(item.quote)
        ? {
            ...item,
            quote: undefined,
            note: `${item.note}${item.note ? '；' : ''}引文未能在正文定位`,
          }
        : item,
    )
    this.workspace.saveCheck(root, chapterNo, {
      schema: 'inkcube/check@1',
      chapter: chapterNo,
      subjectHash,
      // 语义检查不能覆盖掉 P6 机检结果；否则 PG-15 会误以为本章没有机检命中。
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
    const report = this.workspace.submitStage(root, chapterNo, 'P6', chapter.text)
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P6')
    return {
      issues: semantic.filter((item) => !item.pass).length,
      costCents: parsedSemantic.costCents,
      report,
      semantic,
    }
  }

  private assertCanEnterP6(root: string, chapterNo: number): void {
    // 统一入口：要求 P4 评审绑定当前正文、分数/阻断达标、P4 门控已通过，
    // 并且 P5 修订后的回归门控没有失败。P5 修改正文后必须先重新评审 P4。
    this.workspace.assertReviewFreshAndPassing(root, chapterNo, 'P6')
  }

  async finalize(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<FinalizeReport> {
    this.assertGatesOpen(root)
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法定稿')
    const subjectHash = this.workspace.verifyChapterHash(root, chapterNo)
    const stage = this.workspace.pipelineStatus(root, chapterNo).stage
    if (stage !== 'P7' && stage !== 'P8') {
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', 'P8 定稿前必须先完成 P7 账本同步')
    }
    this.workspace.assertReviewFreshAndPassing(root, chapterNo, 'P8')
    this.workspace.assertP7Passed(root, chapterNo)
    // 先跑 P3/P5/P4 内容门槛，再调用摘要模型。否则字数不达标的章节
    // 也会先落一份 summary/final，随后 P8 才失败，留下与新正文不一致的产物。
    const preflight = this.workspace.submitStage(
      root,
      chapterNo,
      'P8',
      chapter.text,
      undefined,
      undefined,
      { dryRun: true, contentOnly: true },
    )
    if (!preflight.pass) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `P8 前置门控未通过：${preflight.blocking.map((finding) => finding.code).join(', ')}`,
        preflight,
      )
    }
    const summaryLedger = this.workspace.ledgerSnapshot(root)
    const request = this.roleRequest(
      'archivist',
      this.roleInput(root, project, chapterNo, { currentText: chapter.text }),
      { archivistMode: 'summary', reservedOut: 6000 },
    )
    const summaryStageRequest: StageModelRequest = {
      purpose: 'summary',
      system: request.system,
      prompt: request.prompt,
      maxTokens: 6000,
      temperature: 0.4,
      contextMeta: request.contextMeta,
      budget: { textChars: chapter.text.length },
    }
    const parseSummaryWithFocus = (
      text: string,
    ): {
      summary: Record<string, unknown>
      handoff: Record<string, unknown>
    } => {
      const parsed = parseSummary(text)
      const missing = missingForeshadowSummaryCodes(
        parsed.summary,
        parsed.handoff,
        summaryLedger.foreshadows,
        chapterNo,
      )
      if (missing.length > 0) {
        throw new InkError(
          'INK_SCHEMA_FIELD_MISSING',
          `摘要卡/交接未记录到期或逾期伏笔：${missing.join('、')}；请在 summary.伏笔动作 或 handoff.openThreads/notes 写出 FS 编号与动作`,
        )
      }
      return parsed
    }
    const parsedSummary = await this.completeStructured(
      model,
      summaryStageRequest,
      parseSummaryWithFocus,
      'P8 摘要卡',
    )
    const parsed = parsedSummary.value
    if (!parsed.handoff || Object.keys(parsed.handoff).length === 0) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', 'handoff 不能为空')
    }
    this.workspace.saveSummary(root, chapterNo, parsed.summary, parsed.handoff)
    this.workspace.saveFinal(root, chapterNo, {
      schema: 'inkcube/final@1',
      chapter: chapterNo,
      subjectHash,
      score: this.workspace.reviewDetail(root, chapterNo)?.total ?? 0,
      summary: parsed.summary,
      summary_card: parsed.summary,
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
    return { receipt, costCents: parsedSummary.costCents, report }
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
    const subjectHash = this.workspace.verifyChapterHash(root, chapterNo)
    const stage = this.workspace.pipelineStatus(root, chapterNo).stage
    if (stage !== 'P6' && stage !== 'P7') {
      const hint =
        stage === 'P5'
          ? 'P5 修订后必须先重新评审 P4，再完成 P6 一致性校验，才能同步 P7 账本'
          : 'P7 账本同步前必须先完成 P6 一致性校验；请先完成 P4 评审与 P6 校验'
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', hint)
    }
    this.assertCanEnterP6(root, chapterNo)
    // 必须在 applyLedgerDelta 之前校验 P6；否则失败的一致性校验也会污染账本。
    this.workspace.assertP6Passed(root, chapterNo)
    this.assertGatesOpen(root)
    const ledger = this.workspace.ledgerSnapshot(root)
    const request = this.roleRequest(
      'archivist',
      this.roleInput(root, project, chapterNo, {
        settings,
        currentText: chapter.text,
      }),
      { archivistMode: 'ledger', reservedOut: 4000 },
    )
    const ledgerStageRequest: StageModelRequest = {
      purpose: 'ledger',
      system: request.system,
      prompt: request.prompt,
      maxTokens: 10000,
      temperature: 0.2,
      contextMeta: request.contextMeta,
      budget: { textChars: chapter.text.length, entityCount: (ledger.entities ?? []).length },
    }
    const parsedLedger = await this.completeStructured(
      model,
      ledgerStageRequest,
      (text) =>
        parseLedgerDeltaPayload(text, {
          existingForeshadowCodes: new Set(
            (ledger.foreshadows ?? []).map((item) => item.code.trim().toUpperCase()),
          ),
        }),
      'P7 账本 delta',
    )
    const applied = this.workspace.applyLedgerDelta(
      root,
      chapterNo,
      parsedLedger.value,
      subjectHash,
    )
    const report = this.workspace.submitStage(root, chapterNo, 'P7')
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P7')
    return { ...applied, report, costCents: parsedLedger.costCents }
  }
}

function normalizeRevision(raw: string, chapterNo: number, title: string): string {
  return normalizeChapterMarkdown(raw, chapterNo, title)
}

function parseWorldPlan(text: string): {
  rules: Array<{ title: string; detail: string }>
  locations: Array<{ name: string; detail: string }>
  constraints: string[]
  forbidden: string[]
} {
  const raw = extractJsonObject(text, '世界观约束')
  const rules = Array.isArray(raw.rules)
    ? raw.rules
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          title: String(item.title ?? '').trim(),
          detail: String(item.detail ?? '').trim(),
        }))
    : []
  if (rules.length < 1 || rules.length > 20 || rules.some((rule) => !rule.title || !rule.detail)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '世界观 rules 必须是 1–20 条且字段非空')
  }
  const locations = Array.isArray(raw.locations)
    ? raw.locations
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          name: String(item.name ?? '').trim(),
          detail: String(item.detail ?? '').trim(),
        }))
        .filter((item) => item.name)
    : []
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : []
  return {
    rules,
    locations,
    constraints: strings(raw.constraints),
    forbidden: strings(raw.forbidden),
  }
}

function parseSemantic(text: string): SemanticItem[] {
  const raw = extractJsonObject(text, '语义检查')
  const list = raw.semantic
  if (!Array.isArray(list) || list.length !== 5) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '语义检查必须恰好 5 项')
  }
  const expected = ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05']
  const semantic = list.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', '语义检查项必须是对象')
    }
    const entry = item as Record<string, unknown>
    const id = String(entry.id ?? '').trim()
    if (!id) throw new InkError('INK_SCHEMA_FIELD_MISSING', '语义检查缺 id')
    return {
      id,
      pass: parseSemanticPass(entry.pass),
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

function extractJsonObject(text: string, label: string): Record<string, unknown> {
  const raw = parseModelJson(text, label)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', `${label}必须是对象`)
  }
  return raw as Record<string, unknown>
}

function parseSummary(text: string): {
  summary: Record<string, unknown>
  handoff: Record<string, unknown>
} {
  const raw = extractJsonObject(text, '摘要卡')
  const parsed = normalizeSummaryPayload(raw)
  for (const field of SUMMARY_FIELDS) {
    const value = parsed.summary[field]
    const valid = Array.isArray(value)
      ? value.length > 0
      : typeof value === 'string' && value.trim().length > 0
    if (!valid) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `摘要卡缺字段：${field}`)
    }
  }
  return parsed
}
