import {
  InkError,
  type ArchiveReceipt,
  type GateReport,
  type ProjectSummary,
} from '@inkcube/contract'
import {
  computeScore,
  formatChapterHeading,
  isPassingScore,
  SCORE_DIMENSIONS,
} from '@inkcube/domain'
import { groundReview, parseReview } from './nightrun-pipeline.js'
import { sanitizeGeneratedMarkdown } from './markdown.js'
import { normalizeSummaryPayload, parseModelJson } from './model-json.js'
import type { ModelBudgetHint } from './model-budget.js'
import { scoreMachine } from './scoring.js'
import type {
  ChapterSnapshot,
  LedgerDeltaOperation,
  LedgerDeltaResult,
  ProjectSettings,
  WorkspaceService,
} from './workspace.js'

export interface StageModelRequest {
  purpose: 'revise' | 'ledger' | 'summary' | 'review' | 'world' | 'semantic'
  system: string
  prompt: string
  maxTokens: number
  temperature: number
  budget?: ModelBudgetHint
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
  constructor(private readonly workspace: WorkspaceService) {}

  async suggest(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<ReviseReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法修订')
    if (this.workspace.revisionRounds(root, chapterNo) >= 3) {
      throw new InkError('INK_STAGE_REVISE_LIMIT', '本章修订已满 3 轮，请人工接管或回滚')
    }
    const review = this.workspace.readReview(root, chapterNo)
    if (!review) throw new InkError('INK_PROOF_MISSING', '缺少评审，无法定向修订')
    if (
      typeof review.subjectHash === 'string' &&
      review.subjectHash &&
      chapter.contentHash &&
      review.subjectHash !== chapter.contentHash
    ) {
      throw new InkError('INK_PROOF_QUOTE_NOT_FOUND', '评审快照与当前正文不一致，请先重新评审')
    }
    const issues = Array.isArray(review.issues) ? review.issues : []
    const plan = this.workspace.readChapterPlan(root, chapterNo)
    const settings = this.workspace.projectSettings(root)
    const ledger = this.workspace.ledgerSnapshot(root)
    const check = this.workspace.readCheck(root, chapterNo)
    const semanticIssues =
      check &&
      typeof check.subjectHash === 'string' &&
      check.subjectHash === chapter.contentHash &&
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
    const locked = (ledger.entities ?? [])
      .filter((entity) => entity.locked && Object.keys(entity.locked).length > 0)
      .slice(0, 12)
      .map((entity) => ({ name: entity.name, locked: entity.locked }))
    const hardRules = [
      `- 章标题保持：# 第${chapterNo}章 ${chapter.title}`,
      `- 总字数保持 ${settings.wordsMin}–${settings.wordsMax} 字（按去空白字符计）`,
      '- 保留至少 2 个场景，场景之间只用单独一行 ……（两个省略号字符）；不得使用 ***、---、___ 等 Markdown 分割线',
      '- 正文不得出现任何 Markdown 标签/标记：不得使用 # 标题（系统标题行除外）、**/__/* 强调、列表符号、引用 >、代码围栏/反引号、链接/图片、表格、HTML',
      '- 12–40 个自然段，单段不超过 220 字',
      plan?.goal ? `- 正文必须出现本章目标：${plan.goal}` : '',
      plan?.hook ? `- 章末最后一段必须原样包含章卡钩子：${plan.hook}` : '',
      plan?.beats?.length
        ? `- 保留章卡节拍的目标短语：${plan.beats.map((beat) => beat.goal).join('、')}`
        : '',
      locked.length ? `- 以下锁定事实不得改动：${JSON.stringify(locked)}` : '',
    ]
      .filter(Boolean)
      .join('\n')
    const response = await model.complete({
      purpose: 'revise',
      system: '你是 InkCube 的修订执笔。只输出修订后的 Markdown 正文，不要解释。',
      prompt: `修订《${project.title}》第 ${chapterNo} 章。只做必要的定向修改，保留已达标段落与结构。
${hardRules}
必须逐条修复以下评审问题：
${JSON.stringify(issues)}
${
  semanticIssues.length
    ? `必须修复以下 P6 语义连续性问题（这些是阻断项，不得忽略）：\n${JSON.stringify(semanticIssues)}`
    : ''
}
当前正文：
${chapter.text}`,
      maxTokens: Math.min(16_000, Math.max(1200, plan?.wordTarget?.max ?? 3400)),
      temperature: 1.1,
      budget: { wordTargetMax: plan?.wordTarget?.max },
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
    if (this.workspace.revisionRounds(root, chapterNo) >= 3) {
      throw new InkError('INK_STAGE_REVISE_LIMIT', '本章修订已满 3 轮，请人工接管或回滚')
    }
    // 逐段接受后正文可能一字未改；这种情况不能消耗一轮修订，也不能
    // 把阶段从 P3/P4 推到 P5，否则后续评审会误以为发生过修订。
    const current = this.workspace.readChapter(root, chapterNo)
    if (current.text === text) return current
    const snapshot = this.workspace.saveDraft(root, chapterNo, text, 'agent:drafter', 'revise')
    this.workspace.incrementRevisionRound(root, chapterNo)
    this.workspace.markStage(root, chapterNo, 'P5')
    return snapshot
  }

  check(root: string, chapterNo: number): GateReport {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法做一致性校验')
    this.assertCanEnterP6(root, chapterNo)
    const settings = this.workspace.projectSettings(root)
    const ledger = this.workspace.ledgerSnapshot(root)
    const entityNames = (ledger.entities ?? []).flatMap((entity) => [
      entity.name,
      ...(entity.aliases ?? []),
    ])
    const machine = scoreMachine(chapter.text, {
      chapterNo,
      plan: this.workspace.readChapterPlan(root, chapterNo) ?? undefined,
      ledger,
      prevChapterText:
        chapterNo > 1 ? this.workspace.readChapter(root, chapterNo - 1).text : undefined,
      wordsMin: settings.wordsMin,
      wordsMax: settings.wordsMax,
      entityNames,
    })
    // P6 的 check 产物由机检生成；若正文未变，保留已跑过的 5 项语义结果。
    const existing = this.workspace.readCheck(root, chapterNo)
    const existingSemantic =
      existing?.subjectHash === chapter.contentHash && Array.isArray(existing.semantic)
        ? existing.semantic
        : []
    const semanticFailed = existingSemantic.some(
      (item) => item && typeof item === 'object' && (item as { pass?: unknown }).pass === false,
    )
    this.workspace.saveCheck(root, chapterNo, {
      schema: 'inkcube/check@1',
      chapter: chapterNo,
      subjectHash: chapter.contentHash ?? '',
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
    const plan = this.workspace.readChapterPlan(root, chapterNo)
    const dimensions = SCORE_DIMENSIONS.map(
      (dimension) => `${dimension.id}(${dimension.name}) 0–${dimension.max}`,
    ).join('；')
    const response = await model.complete({
      purpose: 'review',
      system: '你是 InkCube 的评审官。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: `评审《${project.title}》第 ${chapterNo} 章。
维度与上限：${dimensions}
评分锚点：达到可发布网文水平的完整章节，A 组六维通常应在 10–13 分，A 组合计应 ≥60；
不要把所有维度都压在 5–8 分。只在有明确证据时扣到 5 分以下。
severity 规则：只有事实矛盾、规则违背、读者无法理解或无法定位的硬伤才用 blocking；
文风、节奏、人物厚度、信息密度等改进建议一律 advisory。
章卡：${JSON.stringify(plan ?? {})}
输出 JSON：
{"scores":{"R-W-01":0,"R-W-02":0,"R-W-03":0,"R-W-04":0,"R-W-05":0,"R-W-06":0,"R-W-07":0,"R-W-08":0,"R-W-09":0,"R-W-10":0,"R-W-11":0,"R-W-12":0,"R-W-13":0,"R-W-14":0,"R-W-15":0},"issues":[{"code":"R-P-01","severity":"blocking|advisory","message":"问题","anchor":{"quote":"正文原句"}}],"proofs":[{"kind":"opening","quote":"至少12字原文"},{"kind":"turn","quote":"至少12字原文"},{"kind":"ending","quote":"至少12字原文"}]}
scores 必须覆盖全部 15 维；proofs 必须逐字引用正文，建议直接复制完整句子（≥12 字），不得改写或编造。
正文：
${chapter.text}`,
      maxTokens: 5000,
      temperature: 0.2,
      budget: { textChars: chapter.text.length },
    })
    const review = groundReview(parseReview(response.text), chapter.text)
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
    const finalDetail = this.workspace.reviewDetail(root, chapterNo)
    return {
      total: finalDetail?.total ?? total,
      issues: review.issues.length,
      costCents: response.costCents,
      report,
    }
  }

  async worldPlan(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<WorldPlanReport> {
    const entities = this.workspace.entities(root)
    const response = await model.complete({
      purpose: 'world',
      system: '你是 InkCube 的世界观约束整理员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: `为《${project.title}》（${project.genre} / ${project.stylePack}）第 ${chapterNo} 章生成可直接用于写作的世界观约束。
已有实体：${JSON.stringify(
        entities.map((entity) => ({
          name: entity.name,
          kind: entity.kind,
          locked: entity.locked,
          summary: entity.summary,
        })),
      )}
只输出 JSON：
{"rules":[{"title":"硬规则","detail":"不可违背的细节"}],"locations":[{"name":"地点","detail":"空间/氛围约束"}],"constraints":["本章必须遵守的限制"],"forbidden":["本章禁止出现的设定"]}
rules 1–20 条，title/detail 非空；constraints/forbidden 各 0–10 条。`,
      maxTokens: 3200,
      temperature: 0.4,
      budget: { entityCount: entities.length },
    })
    const parsed = parseWorldPlan(response.text)
    this.workspace.saveWorldPlan(root, chapterNo, {
      schema: 'inkcube/world-plan@1',
      chapter: chapterNo,
      generatedAt: new Date().toISOString(),
      ...parsed,
    })
    const report = this.workspace.submitStage(root, chapterNo, 'P1')
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P1')
    return { rules: parsed.rules.length, costCents: response.costCents, report }
  }

  async semanticCheck(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<SemanticCheckReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法语义校验')
    this.assertCanEnterP6(root, chapterNo)
    const ledger = this.workspace.ledgerSnapshot(root)
    const response = await model.complete({
      purpose: 'semantic',
      system: '你是 InkCube 的连续性审稿员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: `对《${project.title}》第 ${chapterNo} 章做 5 项语义连续性检查：
SEM-01 人物状态（死亡/重伤/失能是否仍常态行动）
SEM-02 地点（同一时刻是否出现在两处）
SEM-03 时间线（顺序、时长、昼夜是否矛盾）
SEM-04 势力关系（敌对/盟友是否无过渡翻转）
SEM-05 物品状态（损毁/交出后是否再次可用）
当前账本快照：${JSON.stringify(ledger)}
只输出 JSON：
{"semantic":[{"id":"SEM-01","pass":true,"note":"","quote":"正文原句"},{"id":"SEM-02","pass":true,"note":"","quote":""},{"id":"SEM-03","pass":true,"note":"","quote":""},{"id":"SEM-04","pass":true,"note":"","quote":""},{"id":"SEM-05","pass":true,"note":"","quote":""}]}
必须恰好 5 项且 id 唯一；失败项 note 写清冲突，quote 必须逐字引用正文。
只有能在正文中找到逐字原句时才允许判 pass=false；找不到可逐字复制的句子时必须判 pass=true，不要凭推测判失败。
只报告明确、无法用合理动作衔接解释的矛盾；同一章内先后到达不同地点不算地点冲突。
正文：
${chapter.text}`,
      maxTokens: 3200,
      temperature: 0.1,
      budget: { textChars: chapter.text.length },
    })
    const semantic = parseSemantic(response.text).map((item) =>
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
      subjectHash: chapter.contentHash ?? '',
      semantic,
      verdict: semantic.every((item) => item.pass) ? 'pass' : 'fail',
      checkedAt: new Date().toISOString(),
    })
    const report = this.workspace.submitStage(root, chapterNo, 'P6', chapter.text)
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P6')
    return {
      issues: semantic.filter((item) => !item.pass).length,
      costCents: response.costCents,
      report,
      semantic,
    }
  }

  private assertCanEnterP6(root: string, chapterNo: number): void {
    const chapter = this.workspace.readChapter(root, chapterNo)
    const review = this.workspace.reviewDetail(root, chapterNo)
    const settings = this.workspace.projectSettings(root)
    if (
      !review ||
      !isPassingScore(
        { total: review.total, groupA: review.groupA, dimensions: review.dimensions },
        settings.minScore,
      )
    ) {
      throw new InkError(
        'INK_SCORE_BELOW_THRESHOLD',
        '进入 P6 前必须先通过 P4 评审门槛；请先运行 P4 评审或定向修订',
      )
    }
    // P5 修订只推进阶段，不会自动重写 review。没有这层校验时，
    // check/semanticCheck 会拿旧评审结论给新正文放行，直到 P7 才失败。
    const reviewRaw = this.workspace.readReview(root, chapterNo)
    const reviewHash = typeof reviewRaw?.subjectHash === 'string' ? reviewRaw.subjectHash : ''
    if (reviewHash && chapter.contentHash && reviewHash !== chapter.contentHash) {
      throw new InkError(
        'INK_SCHEMA_DIGEST_MISMATCH',
        '正文在 P4 评审后已变化；请先重新评审 P4，再进入 P6',
        { reviewHash, subjectHash: chapter.contentHash },
      )
    }
  }

  async finalize(
    root: string,
    project: ProjectSummary,
    chapterNo: number,
    model: StageModel,
  ): Promise<FinalizeReport> {
    const chapter = this.workspace.readChapter(root, chapterNo)
    if (!chapter.text.trim()) throw new InkError('INK_GATE_BLOCKED', '空章节无法定稿')
    const stage = this.workspace.pipelineStatus(root, chapterNo).stage
    if (stage !== 'P7' && stage !== 'P8') {
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', 'P8 定稿前必须先完成 P7 账本同步')
    }
    const rawReview = this.workspace.readReview(root, chapterNo)
    if (
      rawReview &&
      typeof rawReview.subjectHash === 'string' &&
      rawReview.subjectHash &&
      chapter.contentHash &&
      rawReview.subjectHash !== chapter.contentHash
    ) {
      throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', '评审对象与当前正文不一致，请重新评审')
    }
    const review = this.workspace.reviewDetail(root, chapterNo)
    const settings = this.workspace.projectSettings(root)
    if (
      !review ||
      !isPassingScore(
        {
          total: review.total,
          groupA: review.groupA,
          dimensions: review.dimensions,
        },
        settings.minScore,
      )
    ) {
      throw new InkError(
        'INK_SCORE_BELOW_THRESHOLD',
        'P8 定稿前必须存在通过质量门槛的 P4 评审；请先完成 P4 评审并达到门槛',
      )
    }
    const response = await model.complete({
      purpose: 'summary',
      system: '你是 InkCube 的归档整理员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: `为《${project.title}》第 ${chapterNo} 章生成 P8 摘要卡与交接。
只输出 JSON：
{"summary":{"主线推进":"","场景":"","cast":["人物"],"道具变动":"","时间跨度":"","伏笔动作":"","情绪曲线":"","钩子":"","风险":"","下章接口":""},"handoff":{"nextChapter":${chapterNo + 1},"openThreads":[],"notes":""}}
十个字段都必须非空。handoff 必须与 summary 同级，不能放进 summary 内部。正文：
${chapter.text}`,
      maxTokens: 2600,
      temperature: 0.4,
      budget: { textChars: chapter.text.length },
    })
    const parsed = parseSummary(response.text)
    this.workspace.saveSummary(root, chapterNo, parsed.summary, parsed.handoff)
    this.workspace.saveFinal(root, chapterNo, {
      schema: 'inkcube/final@1',
      chapter: chapterNo,
      subjectHash: chapter.contentHash ?? '',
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
    const stage = this.workspace.pipelineStatus(root, chapterNo).stage
    if (stage !== 'P6' && stage !== 'P7') {
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', 'P7 账本同步前必须先完成 P6 一致性校验')
    }
    this.assertCanEnterP6(root, chapterNo)
    const ledger = this.workspace.ledgerSnapshot(root)
    const response = await model.complete({
      purpose: 'ledger',
      system: '你是 InkCube 的账本整理员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: `从《${project.title}》第 ${chapterNo} 章抽取状态变化。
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
${chapter.text}`,
      maxTokens: 4000,
      temperature: 0.2,
      budget: { textChars: chapter.text.length, entityCount: (ledger.entities ?? []).length },
    })
    const delta = parseDelta(response.text)
    const applied = this.workspace.applyLedgerDelta(
      root,
      chapterNo,
      delta,
      chapter.contentHash ?? undefined,
    )
    const report = this.workspace.submitStage(root, chapterNo, 'P7')
    if (report.pass) this.workspace.markStage(root, chapterNo, 'P7')
    return { ...applied, report, costCents: response.costCents }
  }
}

function normalizeRevision(raw: string, chapterNo: number, title: string): string {
  let value = sanitizeGeneratedMarkdown(raw)
  if (!value.startsWith('# ')) {
    value = `# ${formatChapterHeading(chapterNo, title)}\n\n${value}`
  }
  return `${value}\n`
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

function parseDelta(text: string): LedgerDeltaOperation[] {
  const raw = extractJsonObject(text, '账本 delta')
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
