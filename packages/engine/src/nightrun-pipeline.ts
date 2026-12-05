import { createHash } from 'node:crypto'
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
import { evaluateGates } from './gates.js'
import { scoreMachine } from './scoring.js'
import type { NightRunChapterResult } from './nightrun.js'
import type { ProjectSettings, WorkspaceService } from './workspace.js'

export type NightModelPurpose = 'plan' | 'draft' | 'review' | 'summary'

export interface NightModelRequest {
  purpose: NightModelPurpose
  chapterNo: number
  system: string
  prompt: string
  maxTokens: number
  temperature: number
  modelRole: 'drafter' | 'reviewer'
  contextMeta?: ContextMetaV2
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
  onProgress?: (message: string) => void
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
    const progress = input.onProgress ?? (() => undefined)

    progress(`第 ${chapterNo} 章：生成章卡`)
    let plan: ChapterPlan
    if (input.plan) {
      plan = normalizePlan(input.plan)
      this.workspace.savePlan(root, chapterNo, plan as unknown as Record<string, unknown>)
    } else {
      const planResponse = await model.complete({
        purpose: 'plan',
        chapterNo,
        modelRole: 'drafter',
        temperature: 0.7,
        maxTokens: 1800,
        system: '你是 InkCube 的章卡策划。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
        prompt: planPrompt(project, chapterNo, settings),
      })
      spentCents += planResponse.costCents
      plan = parsePlan(planResponse.text)
      this.workspace.savePlan(root, chapterNo, plan as unknown as Record<string, unknown>)
    }

    progress(`第 ${chapterNo} 章：生成初稿`)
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
    )
    const draftResponse = await model.complete({
      purpose: 'draft',
      chapterNo,
      modelRole: 'drafter',
      temperature: 1.4,
      maxTokens: Math.max(8000, plan.wordTarget.max * 2),
      system:
        '你是 InkCube 的执笔。只输出章节 Markdown 正文；不要解释过程；不要输出 YAML 或 JSON。',
      prompt: assembled.prompt,
      contextMeta: assembled.meta,
    })
    spentCents += draftResponse.costCents
    const draft = normalizeDraft(draftResponse.text, chapterNo, plan.title)
    this.workspace.saveDraft(root, chapterNo, draft)
    const subjectHash = createHash('sha256').update(draft).digest('hex')

    progress(`第 ${chapterNo} 章：评审与机检`)
    const reviewResponse = await model.complete({
      purpose: 'review',
      chapterNo,
      modelRole: 'reviewer',
      temperature: 0.2,
      maxTokens: 5000,
      system: '你是 InkCube 的评审官。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: reviewPrompt(project, chapterNo, draft),
    })
    spentCents += reviewResponse.costCents
    const review = parseReview(reviewResponse.text)
    const machine = scoreMachine(draft, {
      genre: project.genre,
      wordsMin: settings.wordsMin,
      wordsMax: settings.wordsMax,
    })
    const scores = { ...review.scores, ...machine.dimensions }
    const score = computeScore(chapterNo, scores)
    this.workspace.saveReview(root, chapterNo, {
      schema: 'inkcube/review@1',
      chapter: chapterNo,
      subjectHash,
      scores,
      total: score.total,
      issues: review.issues,
      proofs: review.proofs,
      machine: { dimensions: machine.dimensions, hits: machine.hits },
    })

    progress(`第 ${chapterNo} 章：摘要卡与交接`)
    const summaryResponse = await model.complete({
      purpose: 'summary',
      chapterNo,
      modelRole: 'drafter',
      temperature: 0.4,
      maxTokens: 2600,
      system: '你是 InkCube 的归档整理员。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: summaryPrompt(project, chapterNo, draft),
    })
    spentCents += summaryResponse.costCents
    const summary = parseSummary(summaryResponse.text)
    for (const field of REQUIRED_SUMMARY_FIELDS) {
      if (!summary.summary[field]) {
        throw new InkError('INK_SCHEMA_FIELD_MISSING', `摘要卡缺字段：${field}`)
      }
    }
    this.workspace.saveSummary(root, chapterNo, summary.summary, summary.handoff)

    const previousScore =
      input.attempt > 1 && previousReview && typeof previousReview.total === 'number'
        ? previousReview.total
        : undefined

    const artifact = (schema: string): { schema: string; hash: string } => ({
      schema,
      hash: subjectHash,
    })
    const artifacts = {
      project: artifact('inkcube/project@1'),
      world_plan: artifact('inkcube/world-plan@1'),
      chapter_plan: artifact('inkcube/chapter-plan@1'),
      draft: artifact('inkcube/draft@1'),
      review: artifact('inkcube/review@1'),
      check: artifact('inkcube/check@1'),
      ledger: artifact('inkcube/ledger@1'),
      final: artifact('inkcube/final@1'),
      summary: artifact('inkcube/summary@1'),
      handoff: artifact('inkcube/handoff@1'),
    }
    const gateStages: PipelineStage[] =
      input.attempt > 1 ? ['P3', 'P4', 'P5', 'P6', 'P8', 'P9'] : ['P3', 'P4', 'P6', 'P8', 'P9']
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
      })
      blocking.push(...stageReport.blocking)
      advisory.push(...stageReport.advisory)
    }
    const report: GateReport = {
      pass: blocking.length === 0,
      blocking,
      advisory,
      evaluatedAt: new Date().toISOString(),
      rulepackVersion: RULEPACK_VERSION,
    }
    const passed = report.pass && score.total >= settings.minScore
    if (passed) {
      progress(`第 ${chapterNo} 章：门控通过，归档`)
      await this.workspace.archive(root, chapterNo, plan.title, draft, score.total)
      this.workspace.markStage(root, chapterNo, 'done')
    } else {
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
    blocks.push({
      id: 'writing_constraints',
      kind: 'extra',
      priority: 3,
      required: true,
      content: [
        `- 字数 ${settings.wordsMin}–${settings.wordsMax} 字（按去空白字符计）`,
        '- 12–80 个自然段；单段不超过 260 字',
        '- 至少 2 个场景，用单独一行 *** 分隔',
        '- 开头直接入戏；章末落实 hook',
        '- 每个 beat.goal 必须逐字出现在正文里',
        `- 标题行格式：# 第${chapterNo}章 ${plan.title}`,
        '- 只输出正文 Markdown，不要解释过程',
      ].join('\n'),
    })
    blocks.push({
      id: 'style_pack',
      kind: 'style_pack',
      priority: 4,
      content: `风格包：${project.stylePack}。保持既有叙事视角与语言质感，不要解释设定。`,
    })
    if (summary) {
      blocks.push({
        id: 'prev_summary',
        kind: 'prev_summary',
        priority: 5,
        source: `summary/ch${String(chapterNo - 1).padStart(3, '0')}.card.yaml`,
        content: jsonBlock('prev_summary', 'prev_summary', summary.summary),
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
        priority: 7,
        source: `plans/ch${String(chapterNo).padStart(3, '0')}.world.yaml`,
        content: jsonBlock('world_plan', 'world_plan', worldPlan),
      })
    }
    blocks.push({
      id: 'ledger_slice',
      kind: 'ledger',
      priority: 8,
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
      blocks.push({
        id: 'prev_text_tail',
        kind: 'prev_text',
        priority: 9,
        source: `chapters/chapter-${String(chapterNo - 1).padStart(3, '0')}.md`,
        content: previousText.slice(-800),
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
beats 恰好 6 个；每个 goal 是 4–8 字、可在正文中逐字出现的短语。`
}

function reviewPrompt(project: ProjectSummary, chapterNo: number, draft: string): string {
  const dimensions = SCORE_DIMENSIONS.map(
    (dimension) => `${dimension.id}(${dimension.name}) 0–${dimension.max}`,
  ).join('；')
  return `评审《${project.title}》第 ${chapterNo} 章。
维度与上限：${dimensions}
输出 JSON：
{"scores":{"R-W-01":0,...全部 15 个维度...},"issues":[{"code":"R-P-01","severity":"blocking|advisory","message":"问题","anchor":{"quote":"正文原句"}}],"proofs":[{"kind":"opening","quote":"至少12字原文"},{"kind":"turn","quote":"至少12字原文"},{"kind":"ending","quote":"至少12字原文"}]}
proofs 必须恰好 3 条，quote 必须逐字出现在正文中。scores 必须是数字。
正文：
${draft}`
}

function summaryPrompt(project: ProjectSummary, chapterNo: number, draft: string): string {
  return `为《${project.title}》第 ${chapterNo} 章生成归档摘要卡与交接。
输出 JSON：
{"summary":{"主线推进":"","场景":"","cast":["人物"],"道具变动":"","时间跨度":"","伏笔动作":"","情绪曲线":"","钩子":"","风险":"","下章接口":""},"handoff":{"nextChapter":${chapterNo + 1},"openThreads":[],"notes":""}}
十个字段都必须非空。正文：
${draft}`
}

function normalizePlan(input: ChapterPlanInput): ChapterPlan {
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
  return {
    title: input.title.trim(),
    pov: input.pov?.trim() ?? '',
    goal: input.goal?.trim() ?? '',
    obstacle: input.obstacle?.trim() ?? '',
    beats,
    hook: input.hook?.trim() ?? '',
    wordTarget: input.wordTarget ?? { min: 2600, max: 3400 },
  }
}

function parsePlan(text: string): ChapterPlan {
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
    wordTarget: {
      min: Number(raw.wordTarget?.min ?? 2600),
      max: Number(raw.wordTarget?.max ?? 3400),
    },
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

function parseSummary(text: string): SummaryPayload {
  const raw = extractJson(text) as { summary?: unknown; handoff?: unknown }
  if (
    !raw.summary ||
    typeof raw.summary !== 'object' ||
    !raw.handoff ||
    typeof raw.handoff !== 'object'
  ) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '摘要卡缺 summary/handoff')
  }
  return {
    summary: raw.summary as Record<string, unknown>,
    handoff: raw.handoff as Record<string, unknown>,
  }
}

function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '模型输出缺少 JSON 对象')
  }
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '模型输出 JSON 解析失败', error)
  }
}

function normalizeDraft(text: string, chapterNo: number, title: string): string {
  let value = text.trim()
  if (value.startsWith('```')) {
    value = value
      .replace(/^```[a-zA-Z]*\s*/u, '')
      .replace(/```$/u, '')
      .trim()
  }
  const heading = `# 第${chapterNo}章 ${title}`
  if (!value.startsWith('# ')) return `${heading}\n\n${value}\n`
  return `${value}\n`
}
