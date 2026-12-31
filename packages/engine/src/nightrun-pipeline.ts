import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import {
  InkError,
  RULEPACK_VERSION,
  type GateFinding,
  type GateReport,
  type LlmThinkingSettings,
  type PipelineStage,
  type ProjectSummary,
  type StyleReview,
} from '@inkcube/contract'
import type { ChapterPlanInput } from '@inkcube/contract'
import {
  SCORE_DIMENSIONS,
  computeScore,
  countChars,
  countParagraphs,
  inspectWordCount,
  isPassingScore,
  missingForeshadowSummaryCodes,
  resolveWordTarget,
  validWordTarget,
} from '@inkcube/domain'
import type { ContextMetaV2 } from './context.js'
import { evaluateGates, type GateContext } from './gates.js'
import { isSceneSeparator, looksTruncated, normalizeChapterMarkdown } from './markdown.js'
import { normalizeSummaryPayload, parseModelJson, parseSemanticPass } from './model-json.js'
import { parseLedgerDeltaPayload } from './ledger-delta.js'
import { isLengthFinish } from './output-recovery.js'
import { buildJsonRepairPrompt, parseWithRepair } from './structured-output.js'
import { buildRoleRequest, collectNarrativeContext, type RoleContextInput } from './role-context.js'
import { measureStyleMetrics } from '@inkcube/rules'
import { scoreMachine } from './scoring.js'
import type { NightRunChapterResult } from './nightrun.js'
import {
  draftTokensForChars,
  repairThinking,
  rewriteThinking,
  type ModelBudgetHint,
} from './model-budget.js'
import type { ProjectSettings, WorkspaceService } from './workspace.js'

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
  | 'polish'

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
  /** 覆盖本次调用的思考设置；结构化修复使用关闭思考。 */
  thinking?: LlmThinkingSettings
}

export interface NightModelResponse {
  text: string
  costCents: number
  tokensIn?: number
  tokensOut?: number
  /** 提供商 finishReason；length/max_tokens 表示输出被截断。 */
  finishReason?: string | null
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
  /** 用户当前思考设置；修复调用据此决定是否允许临时开启 low。 */
  thinking?: LlmThinkingSettings
}

export interface NightChapterOutcome extends NightRunChapterResult {
  gatePass: boolean
  archived: boolean
  report: GateReport
  title: string
  /** 分数是否达到 minScore；与 gatePass 分开，避免“分数够但流程还在转”。 */
  scorePassed: boolean
  /** false 表示 P3/P5 前置门控阻断，本轮未进入 P4 评分。 */
  scoreAvailable: boolean
  /** 当前轮阻断码；用于自动修订诊断与“同一阻断不再空转”判断。 */
  blockingCodes: string[]
}

interface ChapterPlan {
  title: string
  pov: string
  goal: string
  obstacle: string
  beats: Array<{ goal: string; obstacle: string; turn: string }>
  hook: string
  wordTarget: { min: number; max: number }
  wordTargetSource: 'project' | 'manual'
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
  /** P4 对本章风格是否偏离风格包的明确结论。 */
  styleReview?: StyleReview
  /** 评审官对 R-P/R-L 叙事启发式机检的逐条误报复核；硬规则不可覆盖。 */
  machineOverrides?: Array<{ code: string; reason?: string; quote?: string }>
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

  /** 夜航与人工阶段共用同一套豁免语义。 */
  private gate(root: string, chapterNo: number, context: GateContext): GateReport {
    return this.workspace.applyGateExemptions(root, chapterNo, evaluateGates(context))
  }

  async run(
    root: string,
    input: NightChapterInput,
    settings: ProjectSettings,
  ): Promise<NightChapterOutcome> {
    const { project, chapterNo, model } = input
    // 夜航不能绕过人工闸门：G-C 未确认或 G-B 蓝图未确认时，必须在任何模型调用前停下。
    const checkpoint = this.workspace.checkpointStatus(root)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    const blueprintGate = this.workspace.blueprintGate(root)
    if (blueprintGate.pending) {
      throw new InkError('INK_GATE_BLOCKED', 'G-B 蓝图待确认，请先在指挥台接受蓝图')
    }
    // 已归档章只读：管线开头必须守住，否则 P0/P1 markStage 会把 done 改成
    // P0/P1，随后 saveDraft 的只读检查被绕过并覆盖已归档正文。
    if (this.workspace.readChapter(root, chapterNo).status === 'done') {
      throw new InkError('INK_GATE_BLOCKED', `第 ${chapterNo} 章已归档只读；请先重开（P3）再生成`)
    }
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
      styleStrict: this.workspace.styleStrict(root),
      styleTargets: this.workspace.styleTargets(project.stylePack),
      minScore: settings.minScore,
      rulepackVersion: RULEPACK_VERSION,
      subjectHash: emptyHash,
      externalGates: this.workspace.pluginGateDefinitions(),
    }
    for (const stage of ['P0', 'P1'] as const) {
      mark(stage, 'running', stage === 'P0' ? '立项与项目约束' : '世界观与风格约束')
      const report = this.gate(root, chapterNo, { ...baseGateContext, stage })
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
          scorePassed: false,
          scoreAvailable: false,
          blockingCodes: report.blocking.map((finding) => finding.code),
        }
      }
      this.workspace.markStage(root, chapterNo, stage)
      mark(stage, 'passed')
      stopIfRequested()
    }

    progress(`第 ${chapterNo} 章：生成章卡`)
    mark('P2', 'running', '生成章卡')
    let plan: ChapterPlan
    const existingPlan = input.plan ? null : this.workspace.readChapterPlan(root, chapterNo)
    if (input.plan) {
      plan = normalizePlan(input.plan, settings, 'manual')
      this.workspace.savePlan(root, chapterNo, plan as unknown as Record<string, unknown>)
    } else if (existingPlan) {
      // 自动修订必须沿用首次生成的章卡。否则每轮 P2 重生成会让节拍、
      // 钩子和字数目标持续漂移，P4 评分与 PG-05/PG-08 无法收敛。
      // 旧计划没有 wordTargetSource 时按 project 处理，修复模型缩窄区间
      // 覆盖项目设置的历史数据；只有显式 manual 才作为本章合同。
      plan = normalizePlan(
        existingPlan,
        settings,
        existingPlan.wordTargetSource === 'manual' ? 'manual' : 'project',
      )
    } else {
      const narrative = collectNarrativeContext(this.workspace, root, chapterNo)
      const request = buildRoleRequest(
        'outliner',
        {
          project,
          chapterNo,
          settings,
          blueprint: this.safeBlueprint(root),
          ledger: this.workspace.ledgerSnapshot(root),
          ...narrative,
        },
        { contextTokens: input.contextTokens, reservedOut: 4000 },
      )
      const planCompletion: NightModelRequest = {
        purpose: 'plan',
        chapterNo,
        modelRole: 'drafter',
        temperature: 0.7,
        maxTokens: 4000,
        budget: { wordTargetMax: settings.wordsMax },
        system: request.system,
        prompt: request.prompt,
        contextMeta: request.contextMeta,
      }
      const planResponse = await model.complete(planCompletion)
      const parsedPlan = await parseWithRepair(
        { text: planResponse.text, costCents: planResponse.costCents },
        (text) => parsePlan(text, settings),
        async (error, previous) =>
          model.complete({
            ...planCompletion,
            temperature: 0.1,
            thinking: repairThinking(),
            prompt: buildJsonRepairPrompt(planCompletion.prompt, previous, error, {
              label: 'P2 章卡',
            }),
          }),
        { label: 'P2 章卡' },
      )
      spentCents += parsedPlan.costCents
      plan = parsedPlan.value
      this.workspace.savePlan(root, chapterNo, plan as unknown as Record<string, unknown>)
    }
    const p2Report = this.gate(root, chapterNo, {
      ...baseGateContext,
      stage: 'P2',
      plan,
      artifacts: this.workspace.gateArtifacts(root, chapterNo, emptyHash),
    })
    this.workspace.recordGateReport(root, chapterNo, 'P2', p2Report, {
      pipelineStage: p2Report.pass ? 'P2' : 'P1',
    })
    if (!p2Report.pass) {
      mark('P2', 'failed', `阻断 ${p2Report.blocking.length} 项`)
      this.workspace.markStage(root, chapterNo, 'P2')
      return {
        score: 0,
        words: 0,
        rejected: p2Report.blocking.length,
        costCents: spentCents,
        gatePass: false,
        archived: false,
        report: p2Report,
        title: plan.title,
        scorePassed: false,
        scoreAvailable: false,
        blockingCodes: p2Report.blocking.map((finding) => finding.code),
      }
    }
    this.workspace.markStage(root, chapterNo, 'P2')
    mark('P2', 'passed', plan.title)
    stopIfRequested()

    const wordTarget = resolveWordTarget(plan, settings)
    progress(`第 ${chapterNo} 章：生成初稿`)
    mark(input.attempt > 1 ? 'P5' : 'P3', 'running', input.attempt > 1 ? '定向修订' : '撰写初稿')
    const previousReview = input.attempt > 1 ? this.workspace.readReview(root, chapterNo) : null
    const previousCheck = input.attempt > 1 ? this.workspace.readCheck(root, chapterNo) : null
    const semanticIssues =
      previousCheck && Array.isArray(previousCheck.semantic)
        ? previousCheck.semantic.filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) && typeof item === 'object' && item.pass === false,
          )
        : []
    // 修订必须看到当前章正文；只看评审 issues 会让模型在没有原稿的情况下重写。
    const currentDraftText =
      input.attempt > 1 ? this.workspace.readChapter(root, chapterNo).text : undefined
    // 输出预算按中文 token 折算；固定按 1 字 = 1 token 会把 800 字目标
    // 放大到 1000+ 字，导致 P3 反复压缩。
    const draftMaxTokens = Math.min(
      input.maxOutputTokens ?? 16_000,
      draftTokensForChars(wordTarget.max),
    )
    const narrative = collectNarrativeContext(this.workspace, root, chapterNo)
    const draftRequest = buildRoleRequest(
      'drafter',
      {
        project,
        chapterNo,
        settings,
        plan,
        worldPlan: this.workspace.readWorldPlan(root, chapterNo),
        blueprint: this.safeBlueprint(root),
        ledger: this.workspace.ledgerSnapshot(root),
        ...narrative,
        ...(currentDraftText ? { currentText: currentDraftText } : {}),
        review: previousReview,
        machine:
          previousReview?.machine && typeof previousReview.machine === 'object'
            ? (previousReview.machine as Record<string, unknown>)
            : undefined,
        semanticIssues,
        priorGateIssues,
        styleProfile: this.workspace.styleProfile(project.stylePack),
        styleStrict: this.workspace.styleStrict(root),
        styleTargets: this.workspace.styleTargets(project.stylePack),
        ...(input.attempt > 1 && currentDraftText
          ? {
              // 只把可稳定量化的指标交给修订模型；R-S-03/04 等词表启发式
              // 容易让模型为了“凑数”删改正常四字短语，不进入定向修订提示。
              styleAudit: measureStyleMetrics(
                currentDraftText,
                this.workspace.styleTargets(project.stylePack),
              ).filter((item) => ['R-S-01', 'R-S-02', 'R-S-07', 'R-S-08'].includes(item.code)),
            }
          : {}),
        ...(input.attempt > 1
          ? {
              extraBlocks: [
                {
                  id: 'revision_bounds',
                  kind: 'issues' as const,
                  priority: 0,
                  required: true,
                  content: [
                    `这是第 ${chapterNo} 章的定向修订，不是重写。必须保留原章已发生事实、人物关系、地点、物品归属、时间线与章末钩子。`,
                    '章卡节拍（修订后正文必须仍能逐条对上，不得删改主线结果）：',
                    ...plan.beats.map(
                      (beat, index) =>
                        `- B${index + 1} 目标：${beat.goal}；阻力：${beat.obstacle}；转折：${beat.turn}`,
                    ),
                    `- 章末钩子：${plan.hook || '（章卡未提供，保留原章末钩子）'}`,
                    '只改 blocker 涉及的句子与段落；未涉及的段落尽量逐字保留。严禁新增未发生事件、道具、手续或经历来“修文风”；短句是工具不是默认，不要把整章改成电报体。',
                  ].join('\n'),
                },
              ],
            }
          : {}),
      },
      {
        attempt: input.attempt,
        contextTokens: input.contextTokens,
        reservedOut: draftMaxTokens,
      },
    )
    const draftResponse = await model.complete({
      purpose: input.attempt > 1 ? 'revise' : 'draft',
      chapterNo,
      modelRole: 'drafter',
      temperature: 1.0,
      maxTokens: draftMaxTokens,
      budget: { wordTargetMax: plan.wordTarget.max },
      system: draftRequest.system,
      prompt: draftRequest.prompt,
      contextMeta: draftRequest.contextMeta,
    })
    spentCents += draftResponse.costCents
    let draft = normalizeDraft(draftResponse.text, chapterNo, plan.title)
    let draftWords = inspectWordCount(draft, wordTarget)
    let draftStructure = inspectDraftStructure(draft)
    // 只有“finishReason=length 且结尾是半句”才视为不完整稿，需要先补完整。
    // 完整但刚好顶到上限的稿子交给 P4 门控，不再强行重写。
    let draftIncomplete = isLengthFinish(draftResponse.finishReason) && looksTruncated(draft)
    // 不完整稿先不落盘：修复成功后再保存完整稿，避免错误提示说“未保存半章”，
    // 磁盘上却留下半章。
    let initialSaved = false
    if (!draftIncomplete) {
      this.workspace.saveDraft(
        root,
        chapterNo,
        draft,
        'agent:drafter',
        input.attempt > 1 ? 'revise' : 'draft',
      )
      initialSaved = true
    }
    const originalDraft = draft
    // 真实模型会无视字数提示，也会把 3000 字拆成 100 个短段。P3 同时修复
    // 字数和结构（段落数/长段/转场）；否则 PG-03 会在 P4 前反复挡住同一篇稿子。
    if (draftWords.gateState !== 'ok' || draftStructure.issues.length > 0 || draftIncomplete) {
      const repairNarrative = collectNarrativeContext(this.workspace, root, chapterNo)
      // 8000+ 字长章单次修复通常只能补 1–2k 字，固定 3 轮会在 6–7k 处停住。
      // 给长章更多轮次，仍以“每轮必须更接近门控”为收敛条件。
      // 普通章 4 轮：截断补完整 + 超写压缩经常需要两次不同预算；
      // 长章 5 轮。2000–4999 字章节超写时每轮常只删 100–300 字，
      // 4 轮不够把 5000 字压回 3200，给 6 轮；仅在未达门控时进入，
      // 不会给已合格稿额外调用。
      const repairRounds = repairRoundsForTarget(wordTarget.max)
      let enlargeRepair = draftIncomplete
      for (
        let repairRound = 1;
        repairRound <= repairRounds &&
        (draftWords.gateState !== 'ok' || draftStructure.issues.length > 0 || draftIncomplete);
        repairRound += 1
      ) {
        const currentWords = draftWords
        const currentStructure = draftStructure
        const overTarget = currentWords.chars > wordTarget.max
        // 截断稿的首要任务是补完整，不能用“压缩超写”的小预算，
        // 否则每轮都会再次截断，永远无法收束。
        // 压缩轮按“门控允许上限 ÷ 3.0 字/token”给硬上限；DeepSeek 实测
        // 中文压缩稿可到约 3 字/token，用目标百分比会继续超写。
        // 截断补完整轮允许 1.5 倍预算，先收束钩子，再在下一轮压缩。
        const compressionTokens = Math.max(160, Math.ceil(currentWords.allowedMax / 3))
        const repairBudget = enlargeRepair
          ? draftTokensForChars(wordTarget.max * 1.5)
          : overTarget
            ? compressionTokens
            : draftTokensForChars(wordTarget.max * 1.15)
        const repairMaxTokens = Math.min(input.maxOutputTokens ?? 16_000, repairBudget)
        const hints: string[] = []
        if (enlargeRepair) {
          hints.push(
            '上一次输出被输出上限截断（finishReason=length），必须在本次输出完整收束：补完被截断的句子、章末钩子和最后一段，不得停在半句。',
          )
        }
        if (currentWords.gateState === 'over') {
          hints.push(
            `删除重复解释、无效描写与同义反复，压缩 ${currentWords.chars - wordTarget.max} 字以上。`,
          )
        } else if (currentWords.gateState === 'under') {
          hints.push(
            `补足场景动作、对话、感官细节与因果衔接，至少补 ${wordTarget.min - currentWords.chars} 字。`,
          )
        }
        if (currentStructure.paragraphs > 80) {
          hints.push(`当前 ${currentStructure.paragraphs} 段，超过 80 段；合并相邻碎片段。`)
        } else if (currentStructure.paragraphs < 12) {
          hints.push(`当前 ${currentStructure.paragraphs} 段，少于 12 段；按动作/视线/对话拆分。`)
        }
        if (currentStructure.longParagraph) {
          hints.push('存在超过 260 字的单段；按动作、视线或对话切换拆开。')
        }
        // 场景数量不是必须项：单场景章节不需要为了通过门控硬加转场。
        // 不要让模型贴着字数上限写：模型通常按汉字数估算，而门控按
        // 去空白后的全部字符（含标点）计，贴上限会稳定超 5%–10%。
        // 修复目标先落到区间内侧，留出计数误差缓冲。
        const repairTarget = overTarget
          ? [wordTarget.min, Math.max(wordTarget.min, Math.floor(wordTarget.max * 0.85))]
          : [Math.min(wordTarget.max, Math.ceil(wordTarget.min * 1.1)), wordTarget.max]
        hints.push(
          `本次修复目标先落在 ${repairTarget[0]}–${repairTarget[1]} 字（约 ${Math.round(
            (repairTarget[0]! + repairTarget[1]!) / 2,
          )} 字），不要贴着 ${wordTarget.max} 字上限写；字数按去空白后的全部字符计算，标点也计入。`,
        )
        const repairRequest = buildRoleRequest(
          'drafter',
          {
            project,
            chapterNo,
            settings,
            plan,
            worldPlan: this.workspace.readWorldPlan(root, chapterNo),
            blueprint: this.safeBlueprint(root),
            ledger: this.workspace.ledgerSnapshot(root),
            ...repairNarrative,
            currentText: draft,
            review: previousReview,
            semanticIssues,
            priorGateIssues,
            styleProfile: this.workspace.styleProfile(project.stylePack),
            styleStrict: this.workspace.styleStrict(root),
            styleTargets: this.workspace.styleTargets(project.stylePack),
            extraBlocks: [
              {
                id: 'length_repair',
                kind: 'issues' as const,
                priority: 0,
                required: true,
                content: `只做字数与结构修复，不要重写剧情，不要改变人物、地点、物品与时间线。当前 ${currentWords.chars} 字 / ${currentStructure.paragraphs} 段；必须输出 ${wordTarget.min}–${wordTarget.max} 字（门控允许 ${currentWords.allowedMin}–${currentWords.allowedMax}），段落数必须回到 12–80。硬上限：不得超过 ${currentWords.allowedMax} 字，宁可少 50 字，也不要超 1 字。${hints.join(' ')}保留章卡节拍、关键转折、章末钩子和所有已发生事实；输出完整正文，不要只输出补丁。`,
              },
            ],
          },
          { revise: true, contextTokens: input.contextTokens, reservedOut: repairMaxTokens },
        )
        progress(
          `第 ${chapterNo} 章：字数/结构修复第 ${repairRound}/${repairRounds} 轮（当前 ${currentWords.chars} 字 / ${currentStructure.paragraphs} 段，目标 ${wordTarget.min}–${wordTarget.max}）`,
        )
        try {
          const repairResponse = await model.complete({
            purpose: input.attempt > 1 ? 'revise' : 'draft',
            chapterNo,
            modelRole: 'drafter',
            temperature: 0.3,
            maxTokens: repairMaxTokens,
            budget: {
              wordTargetMax: wordTarget.max,
              ...(enlargeRepair
                ? { allowRequestedOverflow: true }
                : overTarget
                  ? { allowRequestedUnderflow: true }
                  : {}),
            },
            system: repairRequest.system,
            prompt: repairRequest.prompt,
            contextMeta: repairRequest.contextMeta,
            // 字数/结构修复要重写整章并稳定压到目标区间；即使初稿关闭思考，
            // 修复轮也保留 low 做删补规划。否则 thinking off 的小章经常从
            // 1062 字再也压不回 840 以下，修复轮空转。JSON 修复仍用 off。
            thinking: rewriteThinking(),
          })
          spentCents += repairResponse.costCents
          const repaired = normalizeDraft(repairResponse.text, chapterNo, plan.title)
          if (!repaired.trim() || repaired === draft) break
          const repairedWords = inspectWordCount(repaired, wordTarget)
          const repairedStructure = inspectDraftStructure(repaired)
          const repairedIncomplete =
            isLengthFinish(repairResponse.finishReason) && looksTruncated(repaired)
          // 修复稿仍是半句时不能收；当前稿完整时也不能用残稿覆盖，
          // 但应提高预算继续补完整，而不是直接放弃（长章补写常见）。
          if (repairedIncomplete) {
            enlargeRepair = true
            continue
          }
          // 修复稿必须整体更接近可门控状态：先减少结构问题，再看字数距离。
          // 只修字数却把段落数改坏，或只合并段落却严重超写，都不能收。
          // 但“当前稿不完整、修复稿完整”时无条件收完整稿，避免半章进入 P4。
          if (
            draftIncomplete ||
            repairIsBetter(repairedWords, repairedStructure, currentWords, currentStructure)
          ) {
            draft = repaired
            draftWords = repairedWords
            draftStructure = repairedStructure
            draftIncomplete = false
            enlargeRepair = false
          }
        } catch (error) {
          // 预算耗尽、取消/中止属于整轮硬停止条件：修复轮不能吞掉后继续跑门控或后续模型调用。
          if (isFatalPipelineError(error)) throw error
          // 修复调用失败不应丢掉已经落盘的原稿；继续走门控，让用户看到真实原因。
          progress(
            `第 ${chapterNo} 章：字数/结构修复失败，保留当前最佳稿（${
              error instanceof Error ? error.message : String(error)
            }）`,
          )
          break
        }
      }
      if (!draftIncomplete && (draft !== originalDraft || !initialSaved)) {
        this.workspace.saveDraft(root, chapterNo, draft, 'agent:drafter', 'revise')
      }
    }
    if (draftIncomplete) {
      throw new InkError(
        'INK_LLM_OUTPUT_TRUNCATED',
        '模型正文连续被输出上限截断，未保存半章；请提高模型最大输出或降低思考长度后重试',
        {
          finishReason: 'length',
          words: draftWords.chars,
          repairRounds: repairRoundsForTarget(wordTarget.max),
        },
      )
    }
    // 自动修订与人工 P5 分开计数，稿件台才能显示“自动几轮 / 人工几轮”。
    if (input.attempt > 1) this.workspace.incrementAutoRevisionRound(root, chapterNo)
    // 修订前基线必须在最终稿落定后写：保存草稿会先清空旧基线。
    if (input.attempt > 1 && currentDraftText) {
      this.workspace.captureRevisionBaseline(root, chapterNo, currentDraftText, draft)
    }
    const revisionBaseline =
      input.attempt > 1 ? this.workspace.readRevisionBaseline(root, chapterNo) : null
    const subjectHash = createHash('sha256').update(draft).digest('hex')
    // 自动修订产物的阶段必须是 P5；继续写成 P3 会让重载/取消后的状态与事件不一致。
    const draftStage = input.attempt > 1 ? 'P5' : 'P3'
    this.workspace.markStage(root, chapterNo, draftStage)
    mark(
      draftStage,
      draftWords.gateState === 'ok' ? 'passed' : 'failed',
      `${draftWords.chars} 字 / 目标 ${wordTarget.min}–${wordTarget.max}（门控 ${draftWords.allowedMin}–${draftWords.allowedMax}）`,
    )

    // P3/P5 是 P4 的前置内容门控。先在这里拦住字数/排版/结构问题，
    // 不再为一篇必然被拒的稿子支付 P4 评审、P6 语义和 P7 账本调用。
    const draftArtifacts = this.workspace.gateArtifacts(root, chapterNo, subjectHash)
    const draftGateContext: GateContext = {
      ...baseGateContext,
      stage: input.attempt > 1 ? 'P5' : 'P3',
      text: draft,
      plan,
      artifacts: draftArtifacts,
      prevChapterText:
        chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
      ledger: this.workspace.ledgerSnapshot(root),
      subjectHash,
      ...(revisionBaseline
        ? {
            previousScore: revisionBaseline.score ?? undefined,
            previousBlockingCodes: revisionBaseline.blockingCodes,
            revisionTouchedIssueAnchors: revisionBaseline.touchedIssueAnchors,
          }
        : {}),
    }
    const draftStageForGate: PipelineStage = input.attempt > 1 ? 'P5' : 'P3'
    const draftReport = this.gate(root, chapterNo, {
      ...draftGateContext,
      stage: draftStageForGate,
    })
    const draftFindings = dedupeFindings(draftReport.blocking)
    // 风格偏差不抢占 P4：严格模式下 PG-14 仍会在 P4 之后阻断归档，但必须
    // 先让评审官给出分数与 issue，否则用户只看到“P3 失败 → P5 重修”的黑箱。
    const contentFindings = draftFindings.filter((finding) => finding.gate !== 'PG-14')
    if (contentFindings.length > 0) {
      const report: GateReport = {
        pass: false,
        blocking: contentFindings,
        advisory: draftReport.advisory,
        evaluatedAt: new Date().toISOString(),
        rulepackVersion: RULEPACK_VERSION,
      }
      this.workspace.recordGateReport(root, chapterNo, draftStageForGate, report, {
        score: 0,
        pipelineStage: draftStageForGate,
      })
      mark(draftStageForGate, 'failed', `前置阻断 ${contentFindings.length} 项`)
      this.workspace.markStage(root, chapterNo, draftStageForGate)
      return {
        score: 0,
        words: countChars(draft),
        rejected: contentFindings.length,
        costCents: spentCents,
        gatePass: false,
        archived: false,
        report,
        title: plan.title,
        scorePassed: false,
        scoreAvailable: false,
        blockingCodes: contentFindings.map((finding) => finding.code),
      }
    }
    stopIfRequested()

    progress(`第 ${chapterNo} 章：评审与机检`)
    mark('P4', 'running', '评审与机检')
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
      platform: project.platform,
      stylePack: project.stylePack,
      styleTargets: this.workspace.styleTargets(project.stylePack),
      wordsMin: wordTarget.min,
      wordsMax: wordTarget.max,
      entityNames,
    })
    const reviewNarrative = collectNarrativeContext(this.workspace, root, chapterNo)
    const reviewRequest = buildRoleRequest(
      'reviewer',
      {
        project,
        chapterNo,
        settings,
        plan,
        worldPlan: this.workspace.readWorldPlan(root, chapterNo),
        blueprint: this.safeBlueprint(root),
        ledger,
        ...reviewNarrative,
        currentText: draft,
        machine: {
          total: machine.findings.length,
          hits: machine.findings,
          dimensions: machine.dimensions,
        },
        styleProfile: this.workspace.styleProfile(project.stylePack),
        styleStrict: this.workspace.styleStrict(root),
        styleTargets: this.workspace.styleTargets(project.stylePack),
        styleAudit: measureStyleMetrics(draft, this.workspace.styleTargets(project.stylePack)),
      },
      { contextTokens: input.contextTokens, reservedOut: 12_000 },
    )
    const reviewCompletion: NightModelRequest = {
      purpose: 'review',
      chapterNo,
      modelRole: 'reviewer',
      temperature: 0.2,
      // 思考模型可能先消耗数千 reasoning token；16K 在 effort=high 时可能
      // 让 styleReview 被截断，留到 24K 并保留一次结构修复。
      maxTokens: 24_000,
      budget: { textChars: draft.length },
      system: reviewRequest.system,
      prompt: reviewRequest.prompt,
      contextMeta: reviewRequest.contextMeta,
    }
    const reviewResponse = await model.complete(reviewCompletion)
    const parsedReview = await parseWithRepair(
      { text: reviewResponse.text, costCents: reviewResponse.costCents },
      // 风格包项目要求 P4 给出 styleReview；缺失时走一次结构修复，
      // 保证 PG-14 拿到明确 verdict，而不是静默降级为 advisory。
      (text) => parseReview(text, project.stylePack !== 'none'),
      async (error, previous) =>
        model.complete({
          ...reviewCompletion,
          temperature: 0.1,
          thinking: repairThinking(),
          prompt: buildJsonRepairPrompt(reviewCompletion.prompt, previous, error, {
            label: 'P4 评审',
          }),
        }),
      { label: 'P4 评审' },
    )
    spentCents += parsedReview.costCents
    const review = applyStyleSeverity(
      groundReview(parsedReview.value, draft),
      this.workspace.styleStrict(root),
    )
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
      ...(review.styleReview ? { styleReview: review.styleReview } : {}),
      ...(review.machineOverrides?.length ? { machineOverrides: review.machineOverrides } : {}),
      machine: { dimensions: machine.dimensions, hits: machine.hits },
      reviewedAt: new Date().toISOString(),
    })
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
      review: {
        subjectHash,
        scores,
        issues: review.issues,
        proofs: review.proofs,
        ...(review.styleReview ? { styleReview: review.styleReview } : {}),
        ...(review.machineOverrides?.length ? { machineOverrides: review.machineOverrides } : {}),
      },
      artifacts: this.workspace.gateArtifacts(root, chapterNo, subjectHash),
      ledger: this.workspace.ledgerSnapshot(root),
      prevChapterText:
        chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
      stylePack: project.stylePack,
      styleStrict: this.workspace.styleStrict(root),
      styleTargets: this.workspace.styleTargets(project.stylePack),
      minScore: settings.minScore,
      rulepackVersion: RULEPACK_VERSION,
      subjectHash,
      ...(revisionBaseline
        ? {
            previousScore: revisionBaseline.score ?? undefined,
            previousBlockingCodes: revisionBaseline.blockingCodes,
            revisionTouchedIssueAnchors: revisionBaseline.touchedIssueAnchors,
          }
        : {}),
      externalGates: this.workspace.pluginGateDefinitions(),
    }
    const preflightStages: PipelineStage[] = input.attempt > 1 ? ['P5', 'P4'] : ['P3', 'P4']
    const preflightReports = preflightStages.map((stage) => ({
      stage,
      report: this.gate(root, chapterNo, { ...preflightContext, stage }),
    }))
    const failedStage = preflightReports.find((entry) => !entry.report.pass)?.stage ?? 'P4'
    const preflightFindings = dedupeFindings(
      preflightReports.flatMap((entry) => entry.report.blocking),
    )
    const preflightAdvisory = dedupeFindings(
      preflightReports.flatMap((entry) => entry.report.advisory),
    )
    const p4Report = preflightReports.find((entry) => entry.stage === 'P4')?.report
    const scorePassed = isPassingScore(score, settings.minScore)
    // P4 的灯带状态必须同时反映“分数门槛”和“证据/维度门控”，
    // 不能只看模型返回了分就报 passed。
    const p4Passed = Boolean(p4Report?.pass) && scorePassed
    mark(
      'P4',
      p4Passed ? 'passed' : 'failed',
      `${score.total} 分 / 门槛 ${settings.minScore}${scorePassed ? ' · 分数达标' : ' · 分数未达标'}${
        p4Report && !p4Report.pass ? ` · 阻断 ${p4Report.blocking.length} 项` : ''
      }`,
    )
    if (input.attempt === 1 && p4Passed) mark('P5', 'passed', '首稿无需修订')

    // 预检必须把 P3/P5/P4 的阻断合并成一份最新快照。之前逐阶段写入，
    // 最后一条 P4（可能通过）会把前面 P3/P5 的字数/结构阻断挤掉，
    // 导致批注区看不到真实阻断，下一轮修订也拿不到问题。
    const aggregateReport: GateReport = {
      pass: preflightFindings.length === 0,
      blocking: preflightFindings,
      advisory: preflightAdvisory,
      evaluatedAt: new Date().toISOString(),
      rulepackVersion: RULEPACK_VERSION,
    }
    // 每个阶段写自己的 pipelineStage；之前全部写成 failedStage，会让轨迹台
    // 在 P5 修订时把记录显示成 P3，用户无法区分“初稿失败”和“修订失败”。
    for (const entry of preflightReports) {
      this.workspace.recordGateReport(root, chapterNo, entry.stage, entry.report, {
        score: score.total,
        pipelineStage: entry.stage,
      })
    }
    this.workspace.recordGateReport(root, chapterNo, failedStage, aggregateReport, {
      score: score.total,
      pipelineStage: failedStage,
    })
    if (preflightFindings.length > 0) {
      mark(failedStage, 'failed', `预检阻断 ${preflightFindings.length} 项`)
      this.workspace.markStage(root, chapterNo, failedStage)
      return {
        score: score.total,
        words: countChars(draft),
        rejected: preflightFindings.length,
        costCents: spentCents,
        gatePass: false,
        archived: false,
        report: aggregateReport,
        title: plan.title,
        scorePassed,
        scoreAvailable: true,
        blockingCodes: preflightFindings.map((finding) => finding.code),
      }
    }

    let semantic: SemanticPayload[] = []
    mark('P6', 'running', '语义一致性校验')
    if (input.semanticCheck) {
      progress(`第 ${chapterNo} 章：语义一致性校验`)
      const semanticNarrative = collectNarrativeContext(this.workspace, root, chapterNo)
      const semanticRequest = buildRoleRequest(
        'continuity',
        {
          project,
          chapterNo,
          settings,
          plan,
          worldPlan: this.workspace.readWorldPlan(root, chapterNo),
          blueprint: this.safeBlueprint(root),
          ledger,
          ...semanticNarrative,
          currentText: draft,
          machine: {
            total: machine.findings.length,
            hits: machine.findings,
            dimensions: machine.dimensions,
          },
          styleTargets: this.workspace.styleTargets(project.stylePack),
        },
        { contextTokens: input.contextTokens, reservedOut: 8000 },
      )
      const semanticCompletion: NightModelRequest = {
        purpose: 'semantic',
        chapterNo,
        modelRole: 'reviewer',
        temperature: 0.1,
        maxTokens: 8000,
        budget: { textChars: draft.length },
        system: semanticRequest.system,
        prompt: semanticRequest.prompt,
        contextMeta: semanticRequest.contextMeta,
      }
      const semanticResponse = await model.complete(semanticCompletion)
      const parsedSemantic = await parseWithRepair(
        { text: semanticResponse.text, costCents: semanticResponse.costCents },
        parseSemantic,
        async (error, previous) =>
          model.complete({
            ...semanticCompletion,
            thinking: repairThinking(),
            prompt: buildJsonRepairPrompt(semanticCompletion.prompt, previous, error, {
              label: 'P6 语义检查',
            }),
          }),
        { label: 'P6 语义检查' },
      )
      spentCents += parsedSemantic.costCents
      semantic = parsedSemantic.value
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

    const p6Report = this.gate(root, chapterNo, {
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
        scorePassed,
        scoreAvailable: true,
        blockingCodes: p6Report.blocking.map((finding) => finding.code),
      }
    }

    mark('P6', 'passed')
    stopIfRequested()
    mark('P7', 'running', '同步八类账本')
    if (input.syncLedger) {
      progress(`第 ${chapterNo} 章：同步八类账本`)
      const ledgerNarrative = collectNarrativeContext(this.workspace, root, chapterNo)
      const ledgerRequest = buildRoleRequest(
        'archivist',
        {
          project,
          chapterNo,
          settings,
          plan,
          worldPlan: this.workspace.readWorldPlan(root, chapterNo),
          blueprint: this.safeBlueprint(root),
          ledger,
          ...ledgerNarrative,
          currentText: draft,
          styleTargets: this.workspace.styleTargets(project.stylePack),
        },
        {
          archivistMode: 'ledger',
          contextTokens: input.contextTokens,
          reservedOut: 4000,
        },
      )
      const ledgerCompletion: NightModelRequest = {
        purpose: 'ledger',
        chapterNo,
        modelRole: 'drafter',
        temperature: 0.2,
        maxTokens: 10000,
        budget: { textChars: draft.length, entityCount: (ledger.entities ?? []).length },
        system: ledgerRequest.system,
        prompt: ledgerRequest.prompt,
        contextMeta: ledgerRequest.contextMeta,
      }
      const ledgerResponse = await model.complete(ledgerCompletion)
      const parsedLedger = await parseWithRepair(
        { text: ledgerResponse.text, costCents: ledgerResponse.costCents },
        (text: string) =>
          parseLedgerDeltaPayload(text, {
            existingForeshadowCodes: new Set(
              (ledger.foreshadows ?? []).map((item) => item.code.trim().toUpperCase()),
            ),
          }),
        async (error, previous) =>
          model.complete({
            ...ledgerCompletion,
            temperature: 0.1,
            thinking: repairThinking(),
            prompt: buildJsonRepairPrompt(ledgerCompletion.prompt, previous, error, {
              label: 'P7 账本 delta',
            }),
          }),
        { label: 'P7 账本 delta' },
      )
      spentCents += parsedLedger.costCents
      this.workspace.applyLedgerDelta(root, chapterNo, parsedLedger.value, subjectHash)
    }
    // P7 产物必须真实存在，否则 PG-01 会阻断归档。没有新增状态时也写一张空 delta，
    // 让人工阶段板与轨迹能看到“本章已做过账本同步”；已有旧 delta 但 subjectHash
    // 不是当前正文（重开重写 / copy 项目）时必须重新绑定，不能复用陈旧 hash。
    const deltaPath = join(root, 'ledger', `ch${String(chapterNo).padStart(3, '0')}.delta.yaml`)
    let deltaFresh = false
    if (existsSync(deltaPath)) {
      try {
        const raw = parseYaml(readFileSync(deltaPath, 'utf8')) as { subjectHash?: unknown } | null
        deltaFresh = typeof raw?.subjectHash === 'string' && raw.subjectHash === subjectHash
      } catch {
        deltaFresh = false
      }
    }
    if (!deltaFresh) {
      this.workspace.applyLedgerDelta(root, chapterNo, [], subjectHash)
    }
    const p7Report = this.gate(root, chapterNo, {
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
        scorePassed,
        scoreAvailable: true,
        blockingCodes: p7Report.blocking.map((finding) => finding.code),
      }
    }
    this.workspace.markStage(root, chapterNo, 'P7')
    mark('P7', 'passed')
    stopIfRequested()

    progress(`第 ${chapterNo} 章：摘要卡与交接`)
    mark('P8', 'running', '摘要卡与交接')
    const summaryNarrative = collectNarrativeContext(this.workspace, root, chapterNo)
    const summaryLedger = this.workspace.ledgerSnapshot(root)
    const summaryRequest = buildRoleRequest(
      'archivist',
      {
        project,
        chapterNo,
        settings,
        plan,
        worldPlan: this.workspace.readWorldPlan(root, chapterNo),
        blueprint: this.safeBlueprint(root),
        ledger: summaryLedger,
        ...summaryNarrative,
        currentText: draft,
        styleTargets: this.workspace.styleTargets(project.stylePack),
      },
      {
        archivistMode: 'summary',
        contextTokens: input.contextTokens,
        reservedOut: 6000,
      },
    )
    const summaryCompletion: NightModelRequest = {
      purpose: 'summary',
      chapterNo,
      modelRole: 'drafter',
      temperature: 0.4,
      maxTokens: 6000,
      budget: { textChars: draft.length },
      system: summaryRequest.system,
      prompt: summaryRequest.prompt,
      contextMeta: summaryRequest.contextMeta,
    }
    const summaryResponse = await model.complete(summaryCompletion)
    const parseSummaryWithFocus = (text: string): ReturnType<typeof parseSummary> => {
      const parsed = parseSummary(text)
      for (const field of REQUIRED_SUMMARY_FIELDS) {
        const value = parsed.summary[field]
        const present = Array.isArray(value)
          ? value.length > 0
          : typeof value === 'string'
            ? value.trim().length > 0
            : value !== undefined && value !== null
        if (!present) {
          throw new InkError('INK_SCHEMA_FIELD_MISSING', `摘要卡缺字段：${field}`)
        }
      }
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
    const parsedSummary = await parseWithRepair(
      { text: summaryResponse.text, costCents: summaryResponse.costCents },
      parseSummaryWithFocus,
      async (error, previous) =>
        model.complete({
          ...summaryCompletion,
          temperature: 0.1,
          thinking: repairThinking(),
          prompt: buildJsonRepairPrompt(summaryCompletion.prompt, previous, error, {
            label: 'P8 摘要卡',
          }),
        }),
      { label: 'P8 摘要卡' },
    )
    spentCents += parsedSummary.costCents
    const summary = parsedSummary.value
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
      input.attempt > 1
        ? (revisionBaseline?.score ??
          (previousReview && typeof previousReview.total === 'number'
            ? previousReview.total
            : undefined))
        : undefined

    mark('P9', 'running', '终检与归档')
    const artifacts = this.workspace.gateArtifacts(root, chapterNo, subjectHash)
    const gateStages: PipelineStage[] =
      input.attempt > 1
        ? ['P5', 'P4', 'P6', 'P7', 'P8', 'P9']
        : ['P3', 'P4', 'P6', 'P7', 'P8', 'P9']
    const blocking: GateReport['blocking'] = []
    const advisory: GateReport['advisory'] = []
    for (const gateStage of gateStages) {
      const stageReport = this.gate(root, chapterNo, {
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
          ...(review.styleReview ? { styleReview: review.styleReview } : {}),
          ...(review.machineOverrides?.length ? { machineOverrides: review.machineOverrides } : {}),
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
        ...(revisionBaseline
          ? {
              previousBlockingCodes: revisionBaseline.blockingCodes,
              revisionTouchedIssueAnchors: revisionBaseline.touchedIssueAnchors,
            }
          : {}),
        rounds: input.attempt - 1,
        stylePack: project.stylePack,
        styleStrict: this.workspace.styleStrict(root),
        styleTargets: this.workspace.styleTargets(project.stylePack),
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
      scorePassed,
      scoreAvailable: true,
      blockingCodes: report.blocking.map((finding) => finding.code),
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

  /** 只读取可用的蓝图；旧版/损坏蓝图不应阻塞角色上下文。 */
  private safeBlueprint(root: string): RoleContextInput['blueprint'] {
    try {
      return this.workspace.blueprintDetail(root)
    } catch {
      return null
    }
  }
}

function isFatalPipelineError(error: unknown): boolean {
  if (error instanceof InkError) {
    return (
      error.code === 'INK_RUN_CANCELLED' ||
      error.code === 'INK_COST_BUDGET_EXCEEDED' ||
      error.code === 'INK_GATE_BLOCKED'
    )
  }
  if (error instanceof DOMException && error.name === 'AbortError') return true
  if (!(error instanceof Error)) return false
  if (error.name === 'AbortError') return true
  return (error as { code?: unknown }).code === 'ABORT_ERR'
}

function repairRoundsForTarget(max: number): number {
  return max >= 5000 ? 5 : max >= 2000 ? 6 : 4
}

interface DraftStructureInspection {
  paragraphs: number
  longParagraph: boolean
  sceneSeparators: number
  issues: string[]
}

function inspectDraftStructure(text: string): DraftStructureInspection {
  const paragraphs = countParagraphs(text)
  const longParagraph = text.split(/\n\s*\n/u).some((paragraph) => countChars(paragraph) > 260)
  const sceneSeparators = text.split(/\n\s*(?:……|\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)\s*\n/gu).length
  const issues: string[] = []
  if (paragraphs < 12) issues.push(`段落数 ${paragraphs} < 12`)
  if (paragraphs > 80) issues.push(`段落数 ${paragraphs} > 80`)
  if (longParagraph) issues.push('存在超过 260 字的单段')
  // sceneSeparators 仅用于诊断与轨迹，不参与结构修复判定。
  return { paragraphs, longParagraph, sceneSeparators, issues }
}

function repairIsBetter(
  nextWords: ReturnType<typeof inspectWordCount>,
  nextStructure: DraftStructureInspection,
  currentWords: ReturnType<typeof inspectWordCount>,
  currentStructure: DraftStructureInspection,
): boolean {
  if (nextStructure.issues.length !== currentStructure.issues.length) {
    if (nextStructure.issues.length > currentStructure.issues.length) return false
    // 结构改善不能以严重牺牲字数为代价：81 段/3000 字修成 20 段/300 字
    // 虽然段落数达标，但正文已经不可归档，必须保留原稿继续下一轮。
    const allowedRegression = Math.max(100, Math.ceil(currentWords.max * 0.05))
    if (
      nextWords.gateState !== 'ok' &&
      (currentWords.gateState === 'ok' ||
        nextWords.distance > currentWords.distance + allowedRegression)
    ) {
      return false
    }
    return true
  }
  if (nextWords.gateState === 'ok' && currentWords.gateState !== 'ok') return true
  if (currentWords.gateState === 'ok' && nextWords.gateState !== 'ok') return false
  return nextWords.distance < currentWords.distance
}

function dedupeFindings(items: GateFinding[]): GateFinding[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = `${item.gate}:${item.code}:${item.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function normalizePlan(
  input: ChapterPlanInput,
  settings: Pick<ProjectSettings, 'wordsMin' | 'wordsMax'>,
  defaultSource: 'project' | 'manual' = 'manual',
): ChapterPlan {
  if (!input.title.trim()) throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡缺 title')
  if (input.beats.length < 5 || input.beats.length > 8) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 beats 必须 5–8 个')
  }
  const beats = input.beats.map((beat) =>
    beat && typeof beat === 'object'
      ? {
          goal: String(beat.goal ?? '').trim(),
          obstacle: String(beat.obstacle ?? '').trim(),
          turn: String(beat.turn ?? '').trim(),
        }
      : { goal: '', obstacle: '', turn: '' },
  )
  if (beats.some((beat) => !beat.goal || !beat.obstacle || !beat.turn)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 beat 字段缺失')
  }
  const source = input.wordTargetSource ?? defaultSource
  const custom =
    source === 'manual' &&
    validWordTarget(input.wordTarget) !== null &&
    (input.wordTarget?.min ?? 0) >= settings.wordsMin &&
    (input.wordTarget?.max ?? 0) <= settings.wordsMax
      ? (validWordTarget(input.wordTarget) as { min: number; max: number })
      : null
  return {
    title: input.title.trim(),
    pov: input.pov?.trim() ?? '',
    goal: input.goal?.trim() ?? '',
    obstacle: input.obstacle?.trim() ?? '',
    beats,
    hook: input.hook?.trim() ?? '',
    wordTarget: custom ?? { min: settings.wordsMin, max: settings.wordsMax },
    wordTargetSource: source,
  }
}

function parsePlan(
  text: string,
  settings: Pick<ProjectSettings, 'wordsMin' | 'wordsMax'>,
): ChapterPlan {
  const raw = extractJson(text) as Partial<ChapterPlan> | null
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡必须是 JSON 对象')
  }
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡缺 title')
  }
  if (typeof raw.hook !== 'string' || !raw.hook.trim()) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡缺 hook')
  }
  if (!Array.isArray(raw.beats) || raw.beats.length < 5 || raw.beats.length > 8) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 beats 必须 5–8 个')
  }
  const beats = raw.beats.map((beat) =>
    beat && typeof beat === 'object'
      ? {
          goal: String((beat as { goal?: unknown }).goal ?? '').trim(),
          obstacle: String((beat as { obstacle?: unknown }).obstacle ?? '').trim(),
          turn: String((beat as { turn?: unknown }).turn ?? '').trim(),
        }
      : { goal: '', obstacle: '', turn: '' },
  )
  if (beats.some((beat) => !beat.goal || !beat.obstacle || !beat.turn)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 beat 字段缺失')
  }
  return {
    title: raw.title.trim(),
    pov: String(raw.pov ?? '').trim(),
    goal: String(raw.goal ?? '').trim(),
    obstacle: String(raw.obstacle ?? '').trim(),
    beats,
    hook: raw.hook.trim(),
    // 模型生成的章卡不允许缩窄项目字数区间；只有作者在章卡表
    // 显式保存 manual 时，才允许本章使用不同区间。
    wordTarget: { min: settings.wordsMin, max: settings.wordsMax },
    wordTargetSource: 'project',
  }
}

export function parseReview(text: string, requireStyle = false): ReviewPayload {
  const raw = extractJson(text) as {
    scores?: Record<string, unknown> | null
    issues?: Array<Record<string, unknown>>
    proofs?: Array<Record<string, unknown>>
  } | null
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '评审必须是 JSON 对象')
  }
  if (!raw.scores || typeof raw.scores !== 'object' || Array.isArray(raw.scores)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '评审缺 scores')
  }
  const scores: Record<string, number> = {}
  for (const dimension of SCORE_DIMENSIONS) {
    const value = raw.scores[dimension.id]
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      // 机检维度最终会被 scoreMachine 覆盖；模型漏写不应让整章 P4 失败。
      // 模型/混合维度缺失则仍需结构修复，不能静默给 0。
      if (dimension.source === 'machine') {
        scores[dimension.id] = 0
        continue
      }
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `评审缺维度 ${dimension.id}`)
    }
    // 模型偶尔会把 5 分维度写成 7 分。越界分数是模型笔误，不应让整章 P4
    // 直接崩溃；夹取到合法区间，保留其余评分与问题清单，后续门控仍按真实总分判断。
    scores[dimension.id] = Math.max(0, Math.min(dimension.max, value))
  }
  const issues = (Array.isArray(raw.issues) ? raw.issues : [])
    .filter(
      (issue): issue is Record<string, unknown> => Boolean(issue) && typeof issue === 'object',
    )
    .map((issue) => {
      const message = String(issue.message ?? '')
      const rawSeverity = (
        issue.severity === 'blocking' || issue.severity === 'report' ? issue.severity : 'advisory'
      ) as 'blocking' | 'advisory' | 'report'
      // 模型偶尔会写“覆盖率达标 / 不判 blocking / 仅记录核对结论”，
      // 但 severity 仍填 blocking。字段与正文结论冲突时以正文结论为准，
      // 否则一条“我判通过”的说明会反过来阻断整章。
      const contradiction =
        rawSeverity === 'blocking' &&
        /不判\s*blocking|不构成\s*blocking|仅记录核对结论|覆盖率达标/iu.test(message)
      return {
        code: String(issue.code ?? 'R-X-00'),
        severity: contradiction ? ('advisory' as const) : rawSeverity,
        message,
        anchor:
          issue.anchor && typeof issue.anchor === 'object'
            ? { quote: String((issue.anchor as { quote?: unknown }).quote ?? '') }
            : undefined,
      }
    })
  const proofs = (Array.isArray(raw.proofs) ? raw.proofs : [])
    .filter(
      (proof): proof is Record<string, unknown> => Boolean(proof) && typeof proof === 'object',
    )
    .map((proof) => ({
      kind: String(proof.kind ?? 'quote'),
      quote: String(proof.quote ?? ''),
    }))
  const machineOverrides = Array.isArray((raw as { machineOverrides?: unknown }).machineOverrides)
    ? ((raw as { machineOverrides: Array<Record<string, unknown>> }).machineOverrides ?? [])
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          code: String(item.code ?? '').trim(),
          reason: String(item.reason ?? '').trim(),
          quote: String(item.quote ?? '').trim(),
        }))
        .filter((item) => {
          // 空对象/非 R-P/R-L 码直接忽略；但声明要覆盖启发式 blocker 时，
          // 必须同时给原因和正文引文，否则 gate 无法核验，应触发结构修复。
          if (!/^R-(?:P|L)-\d{2}$/u.test(item.code)) return false
          if (item.reason.length < 2) {
            throw new InkError(
              'INK_SCHEMA_FIELD_MISSING',
              `machineOverrides ${item.code} 缺复核原因`,
            )
          }
          if (item.quote.length < 2) {
            throw new InkError(
              'INK_SCHEMA_FIELD_MISSING',
              `machineOverrides ${item.code} 缺正文引文`,
            )
          }
          return true
        })
        .map((item) => ({ ...item, quote: item.quote as string }))
    : []
  const styleReview = parseStyleReview((raw as { styleReview?: unknown }).styleReview)
  if (requireStyle && !styleReview) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '评审缺 styleReview（verdict 或 summary）')
  }
  return {
    scores,
    issues,
    proofs,
    ...(machineOverrides.length ? { machineOverrides } : {}),
    ...(styleReview ? { styleReview } : {}),
  }
}

function parseStyleReview(value: unknown): StyleReview | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const verdict =
    raw.verdict === 'aligned' || raw.verdict === 'deviates' || raw.verdict === 'unknown'
      ? raw.verdict
      : 'unknown'
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : ''
  if (!summary) return undefined
  return { verdict, summary: summary.slice(0, 1200) }
}

/**
 * P4 风格 issue 的严重度由项目严格模式统一决定，避免模型在普通模式误标 blocking，
 * 也避免严格模式下 reviewDetail 显示“通过”但 PG-14 实际阻断。
 */
export function applyStyleSeverity(review: ReviewPayload, strict: boolean): ReviewPayload {
  // verdict=aligned 表示 P4 已确认整体贴合；此时个别 R-S 建议不能因为
  // 严格模式就变成 blocking，否则 reviewDetail 与 PG-14 会再次互相矛盾。
  const alignmentConfirmed = review.styleReview?.verdict === 'aligned'
  return {
    ...review,
    issues: review.issues.map((issue) =>
      /^R-S-\d{2}$/u.test(issue.code)
        ? {
            ...issue,
            severity: strict && !alignmentConfirmed ? ('blocking' as const) : ('advisory' as const),
          }
        : issue,
    ),
  }
}

export function groundReview(review: ReviewPayload, text: string): ReviewPayload {
  const paragraphs = text
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter(
      (paragraph) =>
        paragraph &&
        !isSceneSeparator(paragraph) &&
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
    const quote = issue.anchor?.quote?.trim() ?? ''
    if (!quote) return { ...issue, anchor: undefined }
    return text.includes(quote)
      ? { ...issue, anchor: { ...issue.anchor, quote } }
      : { ...issue, anchor: undefined }
  })
  const machineOverrides = review.machineOverrides?.map((item) =>
    item.quote && !text.includes(item.quote) ? { ...item, quote: undefined } : item,
  )
  return {
    ...review,
    proofs,
    issues,
    ...(machineOverrides?.length ? { machineOverrides } : {}),
  }
}

export function parseSemantic(text: string): SemanticPayload[] {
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

function parseSummary(text: string): SummaryPayload {
  return normalizeSummaryPayload(extractJson(text))
}

function extractJson(text: string): unknown {
  return parseModelJson(text)
}

function normalizeDraft(text: string, chapterNo: number, title: string): string {
  return normalizeChapterMarkdown(text, chapterNo, title)
}
