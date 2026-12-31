import { createHash, randomUUID } from 'node:crypto'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { InkError, RULEPACK_VERSION } from '@inkcube/contract'
import { sanitizeGeneratedMarkdown } from './markdown.js'
import type {
  BriefInfo,
  BlueprintDocument,
  BlueprintGateStatus,
  ChapterArchiveComparison,
  ChapterIssue,
  ChapterPlanInput,
  ChapterRevisionDetail,
  ChapterRevisionSummary,
  ChapterSnapshotFile,
  CheckpointSettings,
  CheckpointStatus,
  CheckpointSample,
  CostSummary,
  CreateProjectInput,
  ForeshadowLedgerRow,
  ForeshadowUpdateInput,
  GateExemption,
  GateExemptionInput,
  GateReport,
  LedgerConflict,
  LedgerEntryInput,
  LedgerTable,
  OutlineRow,
  PipelineStage,
  ProjectCopyInput,
  ProjectDeleteInput,
  ProjectDetail,
  ProjectMaterial,
  ProjectMaterialImportResult,
  ProjectSettingsInput,
  ProjectSummary,
  RecoveryStatus,
  ReviewDetail,
  RunEvent,
  TraceRunDetail,
  Stage,
  StyleGuidance,
  StylePackId,
  StyleProfile,
  StyleReview,
  WorldEntity,
  WorldEntityInput,
  WorldLedgerOverview,
} from '@inkcube/contract'
import {
  assertLegalTransition,
  collectForeshadowFocus,
  countChars,
  computeScore,
  createAnchor,
  diffParagraphs,
  diffText,
  extractChapterTitle,
  foreshadowDueChapter,
  isLegalTransition,
  resolveWordTarget,
  SCORE_DIMENSIONS,
  STAGE_INDEX,
} from '@inkcube/domain'
import {
  activeRulepack,
  configureRulepackRoot,
  detectAll,
  RULE_CODE_MAP,
  type LedgerSnapshot,
  type RulepackRuntime,
} from '@inkcube/rules'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { ArchiveService } from './archive.js'
import { CostService, type CostBudgets } from './cost.js'
import {
  evaluateGates,
  type GateContext,
  type GateReview,
  type PluginGateDefinition,
} from './gates.js'
import type { RawChapter } from './import.js'
import {
  listProjectMaterials,
  loadProjectMaterials,
  saveMaterialDrafts,
  type MaterialDraft,
  type MaterialSnapshot,
} from './materials.js'
import type { NightRunReport } from './nightrun.js'
import { normalizeLedgerItemState } from './ledger-delta.js'
import { parseSemanticPass } from './model-json.js'
import { buildQualityReport, type QualityReportIssue } from './quality-report.js'
import { scoreMachine } from './scoring.js'
import { searchProject, type SearchHit } from './search.js'
import { ProjectService, parseProjectMeta, type ProjectHandle } from './project.js'
import { TraceService, type TraceEvent, type TraceRun } from './trace.js'

export interface ChapterSnapshot {
  projectId: string
  chapterNo: number
  title: string
  text: string
  status: string
  wordCount: number
  score: number | null
  contentHash: string | null
}

export interface QualityRow {
  chapterNo: number
  title: string
  status: string
  wordCount: number
  score: number | null
  blockingCount: number
  modelScore?: number | null
  machineTotal?: number | null
  manualRounds: number
  autoRounds: number
  costCents: number
  styleVerdict?: StyleReview['verdict']
  styleSummary?: string
}

export interface ProjectSettings {
  wordsMin: number
  wordsMax: number
  minScore: number
  budgetCents: number
}

export interface RevisionRoundStats {
  manual: number
  auto: number
  total: number
}

/**
 * 修订前基线：正文变更会清空 pipeline_state.score，必须单独保存旧评分与
 * 旧 blocker，才能让 PG-08 在人工/自动修订后继续做回归判定。
 */
export interface RevisionBaseline {
  schema: 'inkcube/revision-baseline@1'
  chapter: number
  /** 修订后正文 hash；正文再次变化时该基线失效。 */
  subjectHash: string
  /** 修订前评分；没有旧评审时为空。 */
  score: number | null
  /** 修订前已经存在的 blocker 码。 */
  blockingCodes: string[]
  /** 修订是否触及旧 blocker 的正文锚点；无带锚点的旧 blocker 时为 null。 */
  touchedIssueAnchors: boolean | null
  capturedAt: string
}

export interface AgentProfile {
  id: string
  title: string
  modelRole: string
  allowedTools: string[]
  temperature: number
  maxOutputTokens: number
  budget: { maxCallsPerChapter: number; maxTokensPerChapter: number }
  outputSchema?: string
  onFailure?: string
}

export interface LedgerDeltaOperation {
  op:
    | 'entity.upsert'
    | 'item.upsert'
    | 'foreshadow.upsert'
    | 'timeline.add'
    | 'faction.upsert'
    | 'power.upsert'
    | 'address.upsert'
  [key: string]: unknown
}

export interface LedgerDeltaResult {
  entities: number
  items: number
  foreshadows: number
  timeline: number
  factions: number
  powers: number
  addresses: number
  deltaPath: string
}

export interface GateArtifactSnapshot {
  schema: string
  hash: string
  path?: string
}

export type GateArtifacts = Partial<
  Record<
    | 'project'
    | 'world_plan'
    | 'chapter_plan'
    | 'draft'
    | 'review'
    | 'check'
    | 'ledger'
    | 'final'
    | 'summary'
    | 'handoff',
    GateArtifactSnapshot
  >
>

export class WorkspaceService {
  private readonly handles = new Map<string, ProjectHandle>()
  private readonly projectRoots = new Map<string, string>()
  private readonly projects = new ProjectService()
  private readonly resourcesDir: string
  private readonly agentProfiles = new Map<string, AgentProfile | null>()
  private readonly styleProfiles = new Map<StylePackId, StyleProfile>()

  private readonly pluginGates?: () => PluginGateDefinition[]

  constructor(
    private readonly shelfPath: string,
    options: { resourcesDir?: string; pluginGates?: () => PluginGateDefinition[] } = {},
  ) {
    this.resourcesDir = options.resourcesDir ?? resolve('resources')
    this.pluginGates = options.pluginGates
    configureRulepackRoot(join(this.resourcesDir, 'rulepacks'))
    mkdirSync(dirname(shelfPath), { recursive: true })
  }

  list(): ProjectSummary[] {
    const seenRoots = new Set<string>()
    const seenIds = new Set<string>()
    const items: ProjectSummary[] = []
    for (const root of this.shelfRoots()) {
      const resolved = resolve(root)
      if (seenRoots.has(resolved)) continue
      seenRoots.add(resolved)
      try {
        const summary = this.projects.summary(resolved)
        if (seenIds.has(summary.id)) continue
        seenIds.add(summary.id)
        items.push(summary)
      } catch (error) {
        console.error('[inkcube] project list skipped:', root, error)
      }
    }
    return items
  }

  create(input: CreateProjectInput): ProjectSummary {
    const handle = this.projects.create(input)
    this.bindProject(handle.id, handle.rootPath)
    this.handles.set(handle.rootPath, handle)
    this.register(handle.rootPath)
    return this.projects.summary(handle.rootPath)
  }

  open(rootPathInput: string): ProjectSummary {
    const { root } = this.handleFor(rootPathInput)
    return this.projects.summary(root)
  }
  close(rootPathInput: string): void {
    const root = this.resolveRoot(rootPathInput)
    const handle = this.handles.get(root)
    if (handle) {
      handle.close()
      this.handles.delete(root)
    }
  }

  closeAll(): void {
    for (const root of [...this.handles.keys()]) this.close(root)
  }

  pluginGateDefinitions(): PluginGateDefinition[] {
    return this.pluginGates?.() ?? []
  }

  rootFor(projectId: string): string | undefined {
    const cached = this.projectRoots.get(projectId)
    if (cached && existsSync(join(cached, 'inkcube.db'))) return cached
    const root = this.shelfRoots().find((item) => {
      try {
        return this.projects.summary(item).id === projectId
      } catch {
        return false
      }
    })
    if (root) this.projectRoots.set(projectId, root)
    return root
  }

  openByProjectId(projectId: string): string {
    const root = this.rootFor(projectId)
    if (!root) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${projectId}`)
    this.handleFor(root)
    return root
  }

  detail(rootPathInput: string): ProjectDetail {
    const { root, handle } = this.handleFor(rootPathInput)
    const summary = this.projects.summary(root)
    const settings = this.projectSettings(root)
    const totals = handle.database.db
      .prepare(
        `SELECT COALESCE(SUM(word_count), 0) AS words,
                COALESCE(SUM(CASE WHEN score IS NOT NULL THEN 1 ELSE 0 END), 0) AS scored
         FROM chapter WHERE project_id = ?`,
      )
      .get(handle.id) as { words: number; scored: number }
    const health =
      summary.averageScore === null
        ? 'green'
        : summary.averageScore >= settings.minScore
          ? 'green'
          : summary.averageScore >= settings.minScore - 15
            ? 'yellow'
            : 'red'
    const metaRow = handle.database.db
      .prepare('SELECT meta_json FROM project WHERE id = ?')
      .get(handle.id) as { meta_json: string | null } | undefined
    return {
      ...summary,
      ...settings,
      totalWords: totals.words,
      scoredChapters: totals.scored,
      health,
      recovery: this.recoveryStatus(root),
      meta: parseProjectMeta(metaRow?.meta_json),
    }
  }

  updateProject(rootPathInput: string, input: ProjectSettingsInput): ProjectDetail {
    const { root, handle } = this.handleFor(rootPathInput)
    const current = this.projectSettings(root)
    const next = {
      wordsMin: input.wordsMin ?? current.wordsMin,
      wordsMax: input.wordsMax ?? current.wordsMax,
      minScore: input.minScore ?? current.minScore,
      budgetCents: input.budgetCents ?? current.budgetCents,
      totalChapters:
        input.totalChapters ??
        (
          handle.database.db
            .prepare('SELECT total_chapters FROM project WHERE id = ?')
            .get(handle.id) as { total_chapters: number }
        ).total_chapters,
    }
    if (!Number.isInteger(next.wordsMin) || next.wordsMin <= 0 || next.wordsMin > 60_000) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '单章最少字数必须在 [1,60000]')
    }
    if (
      !Number.isInteger(next.wordsMax) ||
      next.wordsMax <= next.wordsMin ||
      next.wordsMax > 60_000
    ) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '单章最多字数必须大于最少字数且 ≤60000')
    }
    if (!Number.isInteger(next.minScore) || next.minScore < 90 || next.minScore > 140) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '评分门槛必须在 [90,140]')
    }
    if (
      !Number.isInteger(next.budgetCents) ||
      next.budgetCents <= 0 ||
      next.budgetCents > 100_000_000
    ) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '项目预算必须在 [1,100000000]')
    }
    if (
      !Number.isInteger(next.totalChapters) ||
      next.totalChapters < 1 ||
      next.totalChapters > 2000
    ) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '目标章数必须在 [1,2000]')
    }
    const maxChapter = handle.database.db
      .prepare('SELECT COALESCE(MAX(no), 0) AS max_no FROM chapter WHERE project_id = ?')
      .get(handle.id) as { max_no: number }
    if (next.totalChapters < maxChapter.max_no) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        `目标章数不能低于已有最大章号 ${maxChapter.max_no}`,
      )
    }
    handle.database.db
      .prepare(
        `UPDATE project SET words_min = ?, words_max = ?, min_score = ?,
         budget_cents = ?, total_chapters = ? WHERE id = ?`,
      )
      .run(
        next.wordsMin,
        next.wordsMax,
        next.minScore,
        next.budgetCents,
        next.totalChapters,
        handle.id,
      )
    return this.detail(root)
  }

  deleteProject(input: ProjectDeleteInput): { movedTo: string } {
    const root = this.rootFor(input.projectId)
    if (!root) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${input.projectId}`)
    const summary = this.projects.summary(root)
    if (input.confirmTitle.trim() !== summary.title) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '删除确认书名不一致')
    }
    this.close(root)
    const backupRoot = join(dirname(this.shelfPath), 'backups')
    mkdirSync(backupRoot, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const target = join(backupRoot, `deleted-${stamp}-${summary.id.slice(0, 8)}`)
    try {
      renameSync(root, target)
    } catch {
      cpSync(root, target, { recursive: true })
      rmSync(root, { recursive: true, force: true })
    }
    this.removeFromShelf(root)
    this.projectRoots.delete(input.projectId)
    return { movedTo: target }
  }

  copyProject(input: ProjectCopyInput): ProjectSummary {
    const sourceRoot = this.rootFor(input.projectId)
    if (!sourceRoot) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${input.projectId}`)
    const source = this.projects.summary(sourceRoot)
    const settings = this.projectSettings(sourceRoot)
    if (!input.title.trim()) throw new InkError('INK_PROJECT_INVALID_FIELD', '书名不能为空')
    if (!input.rootPath.trim()) throw new InkError('INK_PROJECT_INVALID_FIELD', '目标目录不能为空')
    const destination = resolve(input.rootPath)
    if (
      destination === resolve(sourceRoot) ||
      destination.startsWith(`${resolve(sourceRoot)}${sep}`)
    ) {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', '复制目标不能位于源项目目录内')
    }
    const handle = this.projects.create({
      title: input.title.trim(),
      genre: source.genre,
      platform: source.platform,
      stylePack: source.stylePack,
      totalChapters: source.totalChapters,
      wordsMin: settings.wordsMin,
      wordsMax: settings.wordsMax,
      minScore: settings.minScore,
      budgetCents: settings.budgetCents,
      rootPath: input.rootPath,
      meta: this.detail(sourceRoot).meta,
    })
    this.handles.set(handle.rootPath, handle)
    this.bindProject(handle.id, handle.rootPath)
    this.register(handle.rootPath)
    this.confirmStyle(handle.rootPath, this.styleStrict(sourceRoot))
    for (const directory of ['outline', 'plans', 'ledger', 'materials']) {
      const from = join(sourceRoot, directory)
      if (existsSync(from)) cpSync(from, join(handle.rootPath, directory), { recursive: true })
    }
    this.copyLedgerTables(handle, sourceRoot, source.id)
    // 复制项目不复制正文，但章卡属于“新书起点”的一部分。
    // plans/ 文件复制后必须重建 chapter 索引行，否则章卡表会是空的。
    const copiedPlans = join(handle.rootPath, 'plans')
    if (existsSync(copiedPlans)) {
      for (const file of readdirSync(copiedPlans)) {
        const match = /^ch(\d+)\.chapter\.yaml$/u.exec(file)
        if (!match) continue
        const chapterNo = Number(match[1])
        const plan = readYamlObject(join(copiedPlans, file))
        const title =
          typeof plan?.title === 'string' && plan.title.trim()
            ? plan.title.trim()
            : `第${chapterNo}章`
        this.savePlannedChapter(handle.rootPath, chapterNo, title)
      }
    }
    return this.projects.summary(handle.rootPath)
  }

  /**
   * 内置示例项目：3 章已归档 + 完整设定集 + 第 4 章章卡。
   * 全部由真实 ArchiveService 写盘，而不是静态夹具阅读器。
   */
  async createSampleProject(rootPathInput?: string): Promise<ProjectSummary> {
    const root = resolve(
      rootPathInput?.trim() || join(dirname(this.shelfPath), 'samples', 'wugang-archive'),
    )
    if (existsSync(join(root, 'inkcube.db'))) {
      const summary = this.open(root)
      return summary
    }
    const handle = this.projects.create({
      title: '雾港档案',
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'cold-suspense',
      totalChapters: 12,
      wordsMin: 120,
      wordsMax: 3000,
      budgetCents: 3000,
      rootPath: root,
      meta: {
        author: 'ThzxxArt',
        tags: ['雾港', '账本', '双时间线'],
        premise: '一个替人跑码头的巡夜人，在账本最后一页看见自己的名字。',
        sellingPoint: '港口悬疑 + 账本规则 + 连续反转。',
        targetAudience: '男频悬疑读者',
        pov: '第三人称限制视角',
        mainline: '沈砚追查妹妹失踪，逐步发现账本与整座港口的交易。',
        rhythm: '稳健推进，每章至少一次状态变化',
        referenceWorks: ['雾中列车', '长夜难明'],
        forbidden: ['不写系统流', '不使用超自然万能解'],
        updateCadence: '日更 4000 字',
        notes: '所有反转必须有前文可回收的物证。',
      },
    })
    this.handles.set(handle.rootPath, handle)
    this.bindProject(handle.id, handle.rootPath)
    this.register(handle.rootPath)
    const project = this.projects.summary(root)
    this.confirmStyle(root)
    const blueprint = {
      schema: 'inkcube/blueprint@1',
      generatedAt: new Date().toISOString(),
      projectId: project.id,
      logline: '一个替人跑码头的巡夜人，在账本最后一页看见自己的名字。',
      themes: ['身份', '债务', '雾港'],
      worldRules: [
        { title: '雾中视觉半径', detail: '浓雾里视觉半径不足五米，听觉比视觉可靠。' },
        { title: '东区断电', detail: '第七码头东区入夜后固定断电，只能靠煤油灯。' },
      ],
      factions: [{ name: '码头公会', goal: '垄断雾港夜间货运' }],
      characters: [
        { name: '沈砚', role: '主角', motivation: '查清妹妹失踪', locked: '左眼有疤' },
        { name: '阿棠', role: '引路人', motivation: '赎回旧船', locked: '旧船票编号 0713' },
      ],
      volumes: [{ title: '第一卷 雾港夜航', chapters: 6, arc: '从替人跑腿到发现账本秘密' }],
      foreshadows: [{ code: 'FS-001', title: '账本最后一页的名字', payoffChapter: 9 }],
    }
    this.writeYaml(root, 'outline', 'blueprint.yaml', blueprint)
    const digest = `sha256:${sha256(readFileSync(join(root, 'outline', 'blueprint.yaml'), 'utf8'))}`
    this.writeYaml(root, 'state', 'blueprint-gate.yaml', {
      schema: 'inkcube/g-b@1',
      digest,
      acceptedAt: new Date().toISOString(),
    })
    for (let chapterNo = 1; chapterNo <= 4; chapterNo += 1) {
      const plan = samplePlan(chapterNo)
      this.saveChapterPlan(root, chapterNo, plan)
      this.savePlannedChapter(root, chapterNo, plan.title)
    }
    const scores = Object.fromEntries(
      Object.entries(sampleScores()).map(([id, score]) => [id, score]),
    )
    for (let chapterNo = 1; chapterNo <= 3; chapterNo += 1) {
      const text = sampleChapterText(chapterNo)
      this.saveDraft(root, chapterNo, text, 'human:sample')
      this.saveReview(root, chapterNo, {
        schema: 'inkcube/review@1',
        chapter: chapterNo,
        subjectHash: sha256(text),
        scores,
        total: 128,
        issues: [],
        proofs: sampleProofs(),
      })
      this.saveSummary(root, chapterNo, sampleSummary(chapterNo), {
        nextChapter: chapterNo + 1,
        openThreads: ['账本最后一页的名字'],
        notes: '继续沿账本追查',
      })
      await new ArchiveService(root, handle.database).archive({
        projectId: project.id,
        chapterNo,
        title: samplePlan(chapterNo).title,
        content: text,
        score: 128,
      })
      this.markStage(root, chapterNo, 'done')
    }
    this.applyLedgerDelta(root, 3, sampleLedger())
    handle.database.db
      .prepare(
        `INSERT INTO ledger_taboo (id, project_id, scope, rule, penalty)
         VALUES (?, ?, 'world', '雾中不得点燃明火', '触发巡夜人追捕')`,
      )
      .run(randomUUID(), project.id)
    this.syncLedgerMirrors(root)
    const trace = new TraceService(handle.database)
    const run = trace.startRun({
      projectId: project.id,
      chapterNo: 4,
      agentId: 'outliner',
      stage: 'P2',
      model: 'deepseek-flash',
    })
    trace.appendRequest(run.id, {
      messages: [
        { role: 'system', content: '你是 InkCube 的章卡策划。' },
        { role: 'user', content: '为《雾港档案》设计第 4 章章卡。' },
      ],
      model: 'deepseek-flash',
      temperature: 0.9,
      maxOutputTokens: 1800,
      purpose: 'plan',
      context_meta: {
        version: 2,
        budget: { total: 64_000, used: 860, reservedOut: 1800 },
        included: [
          { block: 'brief', kind: 'brief', tokens: 42 },
          { block: 'prev_summary', kind: 'prev_summary', tokens: 118 },
        ],
        dropped: [],
        truncated: [],
      },
    })
    trace.append(run.id, 'assistant', {
      content: JSON.stringify(samplePlan(4)),
      finishReason: 'stop',
      usage: { promptTokens: 420, completionTokens: 260, totalTokens: 680 },
    })
    trace.finishRun(run.id, 'ok', { tokensIn: 420, tokensOut: 260, costCents: 1 })
    this.markStage(root, 4, 'P2')
    return this.projects.summary(root)
  }

  confirmStyle(
    rootPathInput: string,
    strict = false,
  ): {
    stylePack: ProjectSummary['stylePack']
    strict: boolean
    confirmedAt: string
  } {
    const { root } = this.handleFor(rootPathInput)
    const project = this.projects.summary(root)
    const confirmedAt = new Date().toISOString()
    this.writeYaml(root, 'state', 'style-gate.yaml', {
      schema: 'inkcube/g-a@1',
      stylePack: project.stylePack,
      strict,
      confirmedAt,
    })
    return { stylePack: project.stylePack, strict, confirmedAt }
  }

  /**
   * 风格包画像唯一运行时来源：resources/styles/<id>.yaml。
   * 插件只负责声明自己对应的 stylePack 与主题/UI，不再复制指标目标值。
   */
  styleProfile(stylePack: StylePackId): StyleProfile {
    const cached = this.styleProfiles.get(stylePack)
    if (cached) return cached
    if (stylePack === 'none') {
      const profile: StyleProfile = {
        id: 'none',
        name: '不指定',
        metrics: {},
        tolerance: 0,
      }
      this.styleProfiles.set(stylePack, profile)
      return profile
    }
    const path = join(this.resourcesDir, 'styles', `${stylePack}.yaml`)
    if (!existsSync(path)) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', `风格包资源缺失：${stylePack}`)
    }
    let raw: unknown
    try {
      raw = parseYaml(readFileSync(path, 'utf8'))
    } catch (error) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `风格包 YAML 解析失败：${stylePack}`, error)
    }
    const data = (raw && typeof raw === 'object' ? raw : {}) as {
      name?: unknown
      guidance?: unknown
      metrics?: unknown
      tolerance?: unknown
    }
    const guidance = parseStyleGuidance(data.guidance)
    const metrics: StyleProfile['metrics'] = {}
    if (data.metrics && typeof data.metrics === 'object') {
      for (const [key, value] of Object.entries(data.metrics)) {
        if (!value || typeof value !== 'object') continue
        const min = Number((value as { min?: unknown }).min)
        const max = Number((value as { max?: unknown }).max)
        if (Number.isFinite(min) && Number.isFinite(max) && min <= max) {
          metrics[key] = { min, max }
        }
      }
    }
    if (Object.keys(metrics).length === 0) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `风格包缺少指标目标：${stylePack}`)
    }
    const tolerance =
      typeof data.tolerance === 'number' && Number.isFinite(data.tolerance) && data.tolerance > 0
        ? data.tolerance
        : 2.0
    const profile: StyleProfile = {
      id: stylePack,
      name: typeof data.name === 'string' && data.name ? data.name : stylePack,
      ...(guidance ? { guidance } : {}),
      metrics,
      tolerance,
    }
    this.styleProfiles.set(stylePack, profile)
    return profile
  }

  /** 把风格包画像映射为 R-S-01..08 的运行时目标区间。 */
  styleTargets(stylePack: StylePackId): Record<string, [number, number]> {
    const mapping: Record<string, string> = {
      avgSentenceLen: 'R-S-01',
      dialogueRatio: 'R-S-02',
      idiomPerK: 'R-S-03',
      rhetoricPerK: 'R-S-04',
      shortSentenceRun: 'R-S-07',
      paragraphMedian: 'R-S-08',
    }
    const profile = this.styleProfile(stylePack)
    const targets: Record<string, [number, number]> = {}
    for (const [metric, code] of Object.entries(mapping)) {
      const range = profile.metrics[metric]
      if (range) targets[code] = [range.min, range.max]
    }
    return targets
  }

  /** G-A 风格包是否以严格模式确认；自动生成链必须与人工提交使用同一口径。 */
  styleStrict(rootPathInput: string): boolean {
    const { root } = this.handleFor(rootPathInput)
    return readYamlObject(join(root, 'state', 'style-gate.yaml'))?.strict === true
  }

  nextChapterNo(rootPathInput: string): number {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare('SELECT no, status FROM chapter WHERE project_id = ? ORDER BY no')
      .all(handle.id) as Array<{ no: number; status: string }>
    const unfinished = rows.find((row) => row.status !== 'done')
    if (unfinished) return unfinished.no
    const max = rows.reduce((value, row) => Math.max(value, row.no), 0)
    return max + 1
  }

  recoveryStatus(rootPathInput: string): RecoveryStatus {
    const { root } = this.handleFor(rootPathInput)
    const raw = readYamlObject(join(root, 'state', 'recovery.json'))
    if (!raw || raw.acknowledgedAt) {
      return {
        needsHumanReview: false,
        partial: Array.isArray(raw?.partial) ? raw.partial.map(String) : [],
      }
    }
    const partial = Array.isArray(raw.partial) ? raw.partial.map(String) : []
    return {
      needsHumanReview: partial.length > 0,
      partial,
      at: typeof raw.at === 'string' ? raw.at : undefined,
      note: typeof raw.note === 'string' ? raw.note : undefined,
    }
  }

  acknowledgeRecovery(rootPathInput: string): RecoveryStatus {
    const { root } = this.handleFor(rootPathInput)
    const current = this.recoveryStatus(root)
    if (current.partial.length === 0) return current
    this.writeYaml(root, 'state', 'recovery.json', {
      schema: 'inkcube/recovery@1',
      partial: current.partial,
      at: current.at ?? new Date().toISOString(),
      acknowledgedAt: new Date().toISOString(),
      note: current.note ?? '',
    })
    return this.recoveryStatus(root)
  }

  recoverProject(rootPathInput: string): RecoveryStatus {
    const { root, handle } = this.handleFor(rootPathInput)
    const report = new ArchiveService(root, handle.database).recover()
    if (report.partial.length > 0) {
      this.writeYaml(root, 'state', 'recovery.json', {
        schema: 'inkcube/recovery@1',
        partial: report.partial,
        at: new Date().toISOString(),
        note: '崩溃恢复检测到半归档，已用备份回滚；请人工复核章节。',
      })
    }
    return this.recoveryStatus(root)
  }

  /**
   * 启动恢复：扫描所有书架项目的 journal.jsonl，补写 complete 或回滚 partial。
   * partial 项目写 state/recovery.json，供 UI 显示人工复核横幅。
   */
  recoverAll(): RecoveryStatus[] {
    const results: RecoveryStatus[] = []
    for (const root of this.shelfRoots()) {
      const wasOpen = this.handles.has(resolve(root))
      try {
        const { handle } = this.handleFor(root)
        const report = new ArchiveService(root, handle.database).recover()
        if (report.partial.length > 0) {
          this.writeYaml(root, 'state', 'recovery.json', {
            schema: 'inkcube/recovery@1',
            partial: report.partial,
            at: new Date().toISOString(),
            note: '崩溃恢复检测到半归档，已用备份回滚；请人工复核章节。',
          })
        }
        results.push(this.recoveryStatus(root))
      } catch (error) {
        const note = error instanceof Error ? error.message : String(error)
        // 恢复失败必须落盘，否则 UI 只能看到启动日志，无法在书架/指挥台提示人工复核。
        if (existsSync(root)) {
          try {
            this.writeYaml(root, 'state', 'recovery.json', {
              schema: 'inkcube/recovery@1',
              partial: [root],
              at: new Date().toISOString(),
              note: `恢复失败，请人工复核：${note}`,
            })
          } catch {
            // 项目目录不可写时保留内存结果；启动日志仍会记录原始错误。
          }
        }
        results.push({
          needsHumanReview: true,
          partial: [root],
          note,
        })
      } finally {
        if (!wasOpen) this.close(root)
      }
    }
    return results
  }

  readChapter(rootPathInput: string, chapterNo: number): ChapterSnapshot {
    const no = assertChapterNo(chapterNo)
    const { root, handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare(
        'SELECT title, status, word_count, score, content_hash FROM chapter WHERE project_id = ? AND no = ?',
      )
      .get(handle.id, no) as
      | {
          title: string
          status: string
          word_count: number
          score: number | null
          content_hash: string | null
        }
      | undefined
    const path = join(root, 'chapters', `chapter-${String(no).padStart(3, '0')}.md`)
    return {
      projectId: handle.id,
      chapterNo: no,
      title: row?.title ?? `第${no}章`,
      text: existsSync(path) ? readFileSync(path, 'utf8') : '',
      status: row?.status ?? 'idle',
      wordCount: row?.word_count ?? 0,
      score: row?.score ?? null,
      contentHash: row?.content_hash ?? null,
    }
  }

  /**
   * 校验磁盘正文与 DB 索引 hash 一致，并返回磁盘正文的真实 hash。
   *
   * `readChapter()` 的 `contentHash` 来自 DB；如果用户在外部编辑器直接改了
   * `chapters/*.md`，DB 仍是旧 hash。后续 P5/P6/P7 若只比较 DB hash，会把
   * “旧评审/旧检查”误判为仍然匹配。所有会读取正文并写派生产物的阶段都先
   * 调用这里，尽早失败，避免把 stale 结论写进账本或 final。
   */
  verifyChapterHash(rootPathInput: string, chapterNo: number): string {
    const chapter = this.readChapter(rootPathInput, chapterNo)
    const actual = sha256(chapter.text)
    if (chapter.contentHash && chapter.contentHash !== actual) {
      throw new InkError(
        'INK_SCHEMA_DIGEST_MISMATCH',
        '正文文件与索引 hash 不一致；请先在稿件台保存正文并重新评审',
        { indexed: chapter.contentHash, actual },
      )
    }
    return actual
  }

  saveDraft(
    rootPathInput: string,
    chapterNo: number,
    text: string,
    actor = 'human:editor',
    kind: 'draft' | 'revise' | 'patch' | 'reopen' | 'rollback' = 'draft',
  ): ChapterSnapshot {
    const { root, handle } = this.handleFor(rootPathInput)
    const existing = handle.database.db
      .prepare('SELECT status, content_hash FROM chapter WHERE project_id = ? AND no = ?')
      .get(handle.id, chapterNo) as { status: string; content_hash: string | null } | undefined
    if (existing?.status === 'done') {
      throw new InkError('INK_GATE_BLOCKED', '已归档章只读；请先重开（P3）再保存')
    }
    const path = join(root, 'chapters', `chapter-${String(chapterNo).padStart(3, '0')}.md`)
    const hash = sha256(text)
    // 自动保存可能带着未变化的正文反复触发；内容相同就不要重复写文件、
    // 追加 revision 或把已进入 P4+ 的章节退回 P3。
    if (
      existing?.content_hash === hash &&
      existsSync(path) &&
      readFileSync(path, 'utf8') === text
    ) {
      return this.readChapter(root, chapterNo)
    }
    const title = extractChapterTitle(text, `第${chapterNo}章`)
    this.writeChapterText(root, chapterNo, text, () => {
      handle.database.transaction(() => {
        handle.database.db
          .prepare(
            `INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at)
             VALUES (?, ?, ?, 'P3', ?, NULL, ?, NULL)
             ON CONFLICT(project_id, no) DO UPDATE SET
               title = excluded.title, status = 'P3', word_count = excluded.word_count,
               score = NULL, content_hash = excluded.content_hash, archived_at = NULL`,
          )
          .run(handle.id, chapterNo, title, countChars(text), hash)
        // 正文一旦变化，旧的 P4/P6/P7/P8 结论全部失效。必须同步把进度投影
        // 退回 P3，否则 UI 会显示 P8，而评审/检查的 subjectHash 已经对不上。
        handle.database.db
          .prepare(
            `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
             VALUES (?, ?, 'P3', NULL, 0, ?)
             ON CONFLICT(project_id, chapter_no) DO UPDATE SET
               stage = 'P3', score = NULL, blocking_count = 0, updated_at = excluded.updated_at`,
          )
          .run(handle.id, chapterNo, Date.now())
        // 正文变了，上一版正文的门控结论就必须失效；否则批注区会继续显示
        // 旧阻断，质量台也会把已修复的问题算在头上。审计仍保留在 trace。
        handle.database.db
          .prepare('DELETE FROM gate_result WHERE project_id = ? AND chapter_no = ?')
          .run(handle.id, chapterNo)
        // machine_score 是当前正文的机检证据；正文变化后旧证据必须一起失效。
        handle.database.db
          .prepare('DELETE FROM machine_score WHERE project_id = ? AND chapter_no = ?')
          .run(handle.id, chapterNo)
        handle.database.db
          .prepare(
            `INSERT INTO revision (id, project_id, chapter_no, kind, content, content_hash, parent_hash, created_at, actor)
             VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          )
          .run(
            randomUUID(),
            handle.id,
            chapterNo,
            kind,
            text,
            hash,
            new Date().toISOString(),
            actor,
          )
      })
    })
    this.invalidateDerivedArtifacts(root, chapterNo)
    // 正文一旦变化，上一轮修订基线就不再对应当前稿；applyRevision 会在
    // 保存成功后重新写入基线。手工改稿/回滚清空修订轮次统计，自动/人工
    // P5 修订（kind=revise）保留累计轮次。
    this.clearRevisionBaseline(root, chapterNo)
    if (kind !== 'revise') this.clearRevisionRounds(root, chapterNo)
    return this.readChapter(root, chapterNo)
  }

  private clearRevisionRounds(root: string, chapterNo: number): void {
    const base = join(root, 'state', `revise-${padded(chapterNo)}.json`)
    for (const target of [base, `${base}.bak`]) {
      try {
        rmSync(target, { force: true })
      } catch {
        // 清理失败不阻塞主流程；下次写轮次会覆盖。
      }
    }
  }

  /** 正文变更后，摘要/交接/final 没有 subjectHash 可校验，必须直接失效。 */
  private invalidateDerivedArtifacts(root: string, chapterNo: number): void {
    for (const [directory, filename] of [
      ['summary', `ch${padded(chapterNo)}.card.yaml`],
      ['handoff', `ch${padded(chapterNo)}.yaml`],
      ['reviews', `ch${padded(chapterNo)}.final.yaml`],
    ] as const) {
      for (const target of [
        join(root, directory, filename),
        join(root, directory, `${filename}.bak`),
      ]) {
        try {
          rmSync(target, { force: true })
        } catch {
          // 文件已被清理/Windows 占用时保留；后续 PG-01 仍会按 subjectHash 拦截。
        }
      }
    }
  }

  /**
   * 先落正文，再提交 DB 投影；DB 失败时把旧正文写回去。
   * 进程级崩溃仍由 archive/recover 兜底，但 SQLITE_BUSY/磁盘满不会留下半套状态。
   */
  private writeChapterText(
    root: string,
    chapterNo: number,
    text: string,
    commit: () => void,
  ): void {
    const path = join(root, 'chapters', `chapter-${padded(chapterNo)}.md`)
    const previous = existsSync(path) ? readFileSync(path, 'utf8') : null
    const temporary = `${path}.${randomUUID()}.tmp`
    mkdirSync(dirname(path), { recursive: true })
    try {
      writeFileSync(temporary, text, 'utf8')
      try {
        renameSync(temporary, path)
      } catch {
        // Windows 上 rename 覆盖可能失败；退化为复制后清理。
        cpSync(temporary, path)
        rmSync(temporary, { force: true })
      }
      commit()
    } catch (error) {
      const restore = `${path}.${randomUUID()}.tmp`
      try {
        if (previous !== null) {
          writeFileSync(restore, previous, 'utf8')
          try {
            renameSync(restore, path)
          } catch {
            cpSync(restore, path)
            rmSync(restore, { force: true })
          }
        } else {
          rmSync(path, { force: true })
        }
      } finally {
        if (existsSync(restore)) rmSync(restore, { force: true })
      }
      throw error
    } finally {
      if (existsSync(temporary)) rmSync(temporary, { force: true })
    }
  }

  status(rootPathInput: string, chapterNo: number): ChapterSnapshot {
    return this.readChapter(rootPathInput, chapterNo)
  }

  revisions(rootPathInput: string, chapterNo: number): ChapterRevisionSummary[] {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT id, kind, actor, created_at, content_hash, substr(content, 1, 160) AS preview
         FROM revision WHERE project_id = ? AND chapter_no = ?
           AND actor NOT LIKE 'human:ledger%'
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(handle.id, chapterNo) as Array<{
      id: string
      kind: string
      actor: string
      created_at: string
      content_hash: string
      preview: string
    }>
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      actor: row.actor,
      createdAt: row.created_at,
      contentHash: row.content_hash,
      preview: row.preview.replace(/\s+/gu, ' ').trim(),
    }))
  }

  revisionContent(
    rootPathInput: string,
    chapterNo: number,
    revisionId: string,
  ): ChapterRevisionDetail {
    const { handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare(
        `SELECT id, kind, actor, created_at, content_hash, content
         FROM revision WHERE id = ? AND project_id = ? AND chapter_no = ?`,
      )
      .get(revisionId, handle.id, chapterNo) as
      | {
          id: string
          kind: string
          actor: string
          created_at: string
          content_hash: string
          content: string
        }
      | undefined
    if (!row) throw new InkError('INK_PROJECT_NOT_FOUND', '修订版本不存在')
    return {
      id: row.id,
      kind: row.kind,
      actor: row.actor,
      createdAt: row.created_at,
      contentHash: row.content_hash,
      preview: row.content.replace(/\s+/gu, ' ').trim().slice(0, 160),
      content: row.content,
    }
  }

  restoreRevision(
    rootPathInput: string,
    chapterNo: number,
    revisionId: string,
    reason = '',
  ): ChapterSnapshot {
    const { root, handle } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    if (chapter.status === 'done') {
      throw new InkError('INK_GATE_BLOCKED', '已归档章需先重开（P3）才能恢复历史版本')
    }
    const detail = this.revisionContent(root, chapterNo, revisionId)
    const hash = sha256(detail.content)
    const title = extractChapterTitle(detail.content, chapter.title)
    this.writeChapterText(root, chapterNo, detail.content, () => {
      handle.database.transaction(() => {
        handle.database.db
          .prepare(
            `INSERT INTO revision (id, project_id, chapter_no, kind, content, content_hash, parent_hash, created_at, actor)
             VALUES (?, ?, ?, 'rollback', ?, ?, ?, ?, 'human:restore')`,
          )
          .run(
            randomUUID(),
            handle.id,
            chapterNo,
            detail.content,
            hash,
            chapter.contentHash,
            new Date().toISOString(),
          )
        handle.database.db
          .prepare(
            `INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at)
             VALUES (?, ?, ?, 'P3', ?, NULL, ?, NULL)
             ON CONFLICT(project_id, no) DO UPDATE SET
               title = excluded.title, status = 'P3', word_count = excluded.word_count,
               score = NULL, content_hash = excluded.content_hash, archived_at = NULL`,
          )
          .run(handle.id, chapterNo, title, countChars(detail.content), hash)
        handle.database.db
          .prepare(
            `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
             VALUES (?, ?, 'P3', NULL, 0, ?)
             ON CONFLICT(project_id, chapter_no) DO UPDATE SET
               stage = 'P3', score = NULL, blocking_count = 0, updated_at = excluded.updated_at`,
          )
          .run(handle.id, chapterNo, Date.now())
        // 与 saveDraft 保持一致：旧正文的 gate_result 不能继续出现在批注区。
        handle.database.db
          .prepare('DELETE FROM gate_result WHERE project_id = ? AND chapter_no = ?')
          .run(handle.id, chapterNo)
        handle.database.db
          .prepare('DELETE FROM machine_score WHERE project_id = ? AND chapter_no = ?')
          .run(handle.id, chapterNo)
        this.writeRevisionNote(root, chapterNo, reason || '恢复历史版本', handle.id)
      })
    })
    this.invalidateDerivedArtifacts(root, chapterNo)
    // 恢复历史版本与 saveDraft/transition 回退一致：旧修订基线与修订轮次统计失效。
    this.clearRevisionBaseline(root, chapterNo)
    this.clearRevisionRounds(root, chapterNo)
    this.appendJournalNote(root, handle.id, 'revision.restore', reason || '恢复历史版本', {
      chapterNo,
      revisionId,
    })
    return this.readChapter(root, chapterNo)
  }

  compareWithArchive(rootPathInput: string, chapterNo: number): ChapterArchiveComparison {
    const { root, handle } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    const archived = handle.database.db
      .prepare(
        `SELECT id, content, created_at FROM revision
         WHERE project_id = ? AND chapter_no = ? AND actor = 'engine'
         ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(handle.id, chapterNo) as { id: string; content: string; created_at: string } | undefined
    if (!archived) {
      return {
        chapterNo,
        archivedAt: null,
        archivedRevisionId: null,
        changedCharacters: 0,
        insertedCharacters: 0,
        deletedCharacters: 0,
        changedParagraphs: 0,
        hasArchivedVersion: false,
      }
    }
    const hunks = diffParagraphs(archived.content, chapter.text).filter((hunk) => hunk.changed)
    let inserted: number
    let deleted: number
    if (archived.content.length * chapter.text.length <= 1_000_000) {
      const operations = diffText(archived.content, chapter.text)
      inserted = operations
        .filter((item) => item.type === 'insert')
        .reduce((sum, item) => sum + [...item.value].length, 0)
      deleted = operations
        .filter((item) => item.type === 'delete')
        .reduce((sum, item) => sum + [...item.value].length, 0)
    } else {
      inserted = hunks.reduce(
        (sum, hunk) =>
          sum + hunk.after.reduce((value, paragraph) => value + [...paragraph].length, 0),
        0,
      )
      deleted = hunks.reduce(
        (sum, hunk) =>
          sum + hunk.before.reduce((value, paragraph) => value + [...paragraph].length, 0),
        0,
      )
    }
    return {
      chapterNo,
      archivedAt: archived.created_at,
      archivedRevisionId: archived.id,
      changedCharacters: inserted + deleted,
      insertedCharacters: inserted,
      deletedCharacters: deleted,
      changedParagraphs: hunks.length,
      hasArchivedVersion: true,
    }
  }

  issues(rootPathInput: string, chapterNo: number): ChapterIssue[] {
    const { root, handle } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    const text = chapter.text
    const runtime = this.rulepackForRoot(root)
    const exemptions = new Map(
      this.exemptions(root, chapterNo).map((item) => [item.code, item.reason]),
    )
    // 一个章节可能在同一轮里依次记录 P3/P5/P4/P6/P9。只取“最后一条”
    // 会让后写入的 P4 通过报告盖掉 P3/P5 的字数阻断；这里按阶段取最新，
    // 再合并成当前仍未解决的完整问题清单。
    const rows = this.latestGateRows(handle, chapterNo)
    const issues: ChapterIssue[] = []
    const add = (value: unknown, severity: 'blocking' | 'advisory' | 'report'): void => {
      if (!value || typeof value !== 'object') return
      const item = value as Record<string, unknown>
      const rawAnchor =
        item.anchor && typeof item.anchor === 'object'
          ? (item.anchor as Record<string, unknown>)
          : undefined
      const quote =
        typeof rawAnchor?.quote === 'string'
          ? rawAnchor.quote
          : typeof item.quote === 'string'
            ? item.quote
            : ''
      const located = quote ? createAnchor(text, quote) : null
      const anchor = quote
        ? rawAnchor && typeof rawAnchor.paragraph === 'number'
          ? {
              paragraph: rawAnchor.paragraph,
              offsetFrom: typeof rawAnchor.offsetFrom === 'number' ? rawAnchor.offsetFrom : 0,
              offsetTo: typeof rawAnchor.offsetTo === 'number' ? rawAnchor.offsetTo : quote.length,
              quote,
            }
          : (located ?? {
              paragraph: 0,
              offsetFrom: 0,
              offsetTo: quote.length,
              quote,
            })
        : null
      const code = String(item.code ?? 'R-X-00')
      const message = String(item.message ?? '')
      if (issues.some((entry) => entry.code === code && entry.message === message)) return
      const reason = exemptions.get(code)
      issues.push({
        code,
        severity: item.severity === 'blocking' ? 'blocking' : severity,
        message,
        gate:
          typeof item.gate === 'string' && /^(PG|XG)-/u.test(item.gate)
            ? (item.gate as ChapterIssue['gate'])
            : undefined,
        anchor: anchor ?? undefined,
        fixHint: typeof item.fixHint === 'string' ? item.fixHint : undefined,
        exempted: reason !== undefined,
        exempt: this.canExempt(code, root, runtime),
        exemptionReason: reason,
      })
    }
    for (const row of rows) {
      for (const item of parseJsonArray(row.blocking_json)) add(item, 'blocking')
      for (const item of parseJsonArray(row.advisory_json)) add(item, 'advisory')
    }
    const review = this.readReview(root, chapterNo)
    const reviewHash = typeof review?.subjectHash === 'string' ? review.subjectHash : ''
    const reviewFresh = !reviewHash || !chapter.contentHash || reviewHash === chapter.contentHash
    if (reviewFresh) {
      const overrides = reviewOverrideCodes(review, chapter.text)
      const reviewIssues = Array.isArray(review?.issues) ? review.issues : []
      for (const item of reviewIssues) {
        if (
          item &&
          typeof item === 'object' &&
          overrides.has(String((item as { code?: unknown }).code ?? ''))
        ) {
          continue
        }
        add(item, 'advisory')
      }
    }
    return issues
  }

  /** 每个阶段只取最新一条门控快照，避免旧阶段阻断被后写入的阶段覆盖。 */
  private latestGateRows(
    handle: ProjectHandle,
    chapterNo: number,
  ): Array<{ stage: string; blocking_json: string; advisory_json: string }> {
    const rows = handle.database.db
      .prepare(
        `SELECT stage, blocking_json, advisory_json FROM gate_result
         WHERE project_id = ? AND chapter_no = ?
         ORDER BY evaluated_at DESC, rowid DESC`,
      )
      .all(handle.id, chapterNo) as Array<{
      stage: string
      blocking_json: string
      advisory_json: string
    }>
    const seen = new Set<string>()
    return rows.filter((row) => {
      if (seen.has(row.stage)) return false
      seen.add(row.stage)
      return true
    })
  }

  exemptions(rootPathInput: string, chapterNo?: number): GateExemption[] {
    const { root } = this.handleFor(rootPathInput)
    const raw = readYamlObject(join(root, 'state', 'exemptions.yaml'))
    const list = Array.isArray(raw?.items) ? raw.items : []
    const now = Date.now()
    return list
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        id: String(item.id ?? ''),
        projectId: String(item.projectId ?? ''),
        chapterNo: Number(item.chapterNo ?? 0),
        code: String(item.code ?? ''),
        reason: String(item.reason ?? ''),
        actor: String(item.actor ?? 'human:author'),
        createdAt: String(item.createdAt ?? ''),
        expiresAt: typeof item.expiresAt === 'string' ? item.expiresAt : undefined,
      }))
      .filter(
        (item) =>
          (chapterNo === undefined || item.chapterNo === chapterNo) &&
          (!item.expiresAt || Date.parse(item.expiresAt) > now),
      )
  }

  private rulepackForRoot(root: string): RulepackRuntime | null {
    try {
      return activeRulepack(this.projects.summary(root).platform)
    } catch {
      return null
    }
  }

  private canExempt(code: string, root: string, runtime = this.rulepackForRoot(root)): boolean {
    const definition = RULE_CODE_MAP.get(code)
    if (!definition) return false
    if (!runtime) return definition.exempt
    const allowed = runtime.codes[code]?.exempt ?? definition.exempt
    if (!allowed) return false
    return runtime.exemptions.length === 0 || runtime.exemptions.includes(code)
  }

  saveExemption(rootPathInput: string, input: GateExemptionInput): GateExemption {
    const { root, handle } = this.handleFor(rootPathInput)
    if (!this.canExempt(input.code, root)) {
      throw new InkError(
        'INK_GATE_EXEMPTION_DENIED',
        `${input.code} 不允许豁免；只能修改正文或先解锁设定`,
      )
    }
    if (input.reason.trim().length < 10) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '豁免理由至少 10 个字')
    }
    const items = this.exemptions(root)
    const exemption: GateExemption = {
      id: randomUUID(),
      projectId: handle.id,
      chapterNo: input.chapterNo,
      code: input.code,
      reason: input.reason.trim(),
      actor: 'human:author',
      createdAt: new Date().toISOString(),
    }
    const next = [
      ...items.filter((item) => !(item.chapterNo === input.chapterNo && item.code === input.code)),
      exemption,
    ]
    this.writeYaml(root, 'state', 'exemptions.yaml', {
      schema: 'inkcube/exemptions@1',
      items: next,
    })
    this.appendJournalNote(root, handle.id, 'gate.exemption', exemption.reason, {
      exemptionId: exemption.id,
      chapterNo: exemption.chapterNo,
      code: exemption.code,
    })
    return exemption
  }

  recordSuggestionRejection(rootPathInput: string, chapterNo: number, reason: string): void {
    if (reason.trim().length < 5) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '拒绝理由至少 5 个字')
    }
    const { root, handle } = this.handleFor(rootPathInput)
    this.writeRevisionNote(root, chapterNo, `拒绝 P5 建议：${reason.trim()}`, handle.id)
  }

  revisionRoundStats(rootPathInput: string, chapterNo: number): RevisionRoundStats {
    const { root } = this.handleFor(rootPathInput)
    const raw = readYamlObject(join(root, 'state', `revise-${padded(chapterNo)}.json`))
    const numberValue = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
    // 旧文件只有 rounds，按人工修订读取；新文件显式区分 manualRounds / autoRounds。
    const manual = numberValue(raw?.manualRounds ?? raw?.rounds)
    const auto = numberValue(raw?.autoRounds)
    return { manual, auto, total: manual + auto }
  }

  /** 人工 P5 修订轮数；保留旧方法名给既有调用点，不做硬上限。 */
  revisionRounds(rootPathInput: string, chapterNo: number): number {
    return this.revisionRoundStats(rootPathInput, chapterNo).manual
  }

  incrementRevisionRound(rootPathInput: string, chapterNo: number): number {
    return this.incrementManualRevisionRound(rootPathInput, chapterNo)
  }

  incrementManualRevisionRound(rootPathInput: string, chapterNo: number): number {
    const stats = this.revisionRoundStats(rootPathInput, chapterNo)
    const manual = stats.manual + 1
    this.writeRevisionRoundStats(rootPathInput, chapterNo, manual, stats.auto)
    return manual
  }

  /** 自动修订尝试计数；与人工 P5 轮数分开，供稿件台区分显示。 */
  incrementAutoRevisionRound(rootPathInput: string, chapterNo: number): number {
    const stats = this.revisionRoundStats(rootPathInput, chapterNo)
    const auto = stats.auto + 1
    this.writeRevisionRoundStats(rootPathInput, chapterNo, stats.manual, auto)
    return auto
  }

  /**
   * 在修订真正落盘后记录修订前基线。调用方必须传入修订前正文，
   * 因为 saveDraft 已经把旧正文覆盖，无法再从磁盘反推被改动的段落。
   */
  captureRevisionBaseline(
    rootPathInput: string,
    chapterNo: number,
    beforeText: string,
    afterText: string,
  ): RevisionBaseline | null {
    const { root } = this.handleFor(rootPathInput)
    const rawReview = this.readReview(root, chapterNo)
    if (!rawReview) return null
    const review = this.reviewDetail(root, chapterNo)
    const issues = Array.isArray(rawReview.issues) ? rawReview.issues : []
    const blocking = issues
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .filter((item) => item.severity === 'blocking')
    const blockingCodes = [
      ...new Set(blocking.map((item) => String(item.code ?? '').trim()).filter(Boolean)),
    ]
    const anchors = blocking
      .map((item) => {
        const anchor = item.anchor
        if (!anchor || typeof anchor !== 'object') return ''
        return String((anchor as { quote?: unknown }).quote ?? '').trim()
      })
      .filter((quote) => quote.length > 0)
    let touchedIssueAnchors: boolean | null = null
    if (anchors.length > 0 && beforeText.trim() && afterText.trim()) {
      const changed = diffParagraphs(beforeText, afterText).filter((hunk) => hunk.changed)
      touchedIssueAnchors = anchors.some((quote) =>
        changed.some(
          (hunk) =>
            hunk.before.some((paragraph) => paragraph.includes(quote)) ||
            hunk.after.some((paragraph) => paragraph.includes(quote)),
        ),
      )
    }
    const baseline: RevisionBaseline = {
      schema: 'inkcube/revision-baseline@1',
      chapter: chapterNo,
      subjectHash: sha256(afterText),
      score: review?.total ?? null,
      blockingCodes,
      touchedIssueAnchors,
      capturedAt: new Date().toISOString(),
    }
    this.writeYaml(root, 'state', `revision-baseline-${padded(chapterNo)}.json`, {
      ...baseline,
    })
    return baseline
  }

  readRevisionBaseline(rootPathInput: string, chapterNo: number): RevisionBaseline | null {
    const { root } = this.handleFor(rootPathInput)
    const raw = readYamlObject(join(root, 'state', `revision-baseline-${padded(chapterNo)}.json`))
    if (!raw || raw.schema !== 'inkcube/revision-baseline@1') return null
    const subjectHash = typeof raw.subjectHash === 'string' ? raw.subjectHash : ''
    if (!subjectHash) return null
    return {
      schema: 'inkcube/revision-baseline@1',
      chapter: chapterNo,
      subjectHash,
      score: typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : null,
      blockingCodes: Array.isArray(raw.blockingCodes)
        ? [...new Set(raw.blockingCodes.map(String).filter(Boolean))]
        : [],
      touchedIssueAnchors:
        raw.touchedIssueAnchors === true || raw.touchedIssueAnchors === false
          ? raw.touchedIssueAnchors
          : null,
      capturedAt: typeof raw.capturedAt === 'string' ? raw.capturedAt : '',
    }
  }

  clearRevisionBaseline(rootPathInput: string, chapterNo: number): void {
    const { root } = this.handleFor(rootPathInput)
    for (const target of [
      join(root, 'state', `revision-baseline-${padded(chapterNo)}.json`),
      join(root, 'state', `revision-baseline-${padded(chapterNo)}.json.bak`),
    ]) {
      rmSync(target, { force: true })
    }
  }

  private writeRevisionRoundStats(
    rootPathInput: string,
    chapterNo: number,
    manual: number,
    auto: number,
  ): number {
    const { root } = this.handleFor(rootPathInput)
    this.writeYaml(root, 'state', `revise-${padded(chapterNo)}.json`, {
      schema: 'inkcube/revise-rounds@2',
      chapterNo,
      // 兼容旧读取方：rounds 仍表示人工修订轮数。
      rounds: manual,
      manualRounds: manual,
      autoRounds: auto,
      totalRounds: manual + auto,
      updatedAt: new Date().toISOString(),
    })
    return manual + auto
  }

  snapshotRevision(
    rootPathInput: string,
    chapterNo: number,
    revisionId: string,
    name: string,
  ): ChapterSnapshotFile {
    const { root, handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare('SELECT content FROM revision WHERE id = ? AND project_id = ? AND chapter_no = ?')
      .get(revisionId, handle.id, chapterNo) as { content: string } | undefined
    if (!row) throw new InkError('INK_PROJECT_NOT_FOUND', '修订版本不存在')
    const safeName =
      name
        .trim()
        .replace(/[^\p{L}\p{N}_-]+/gu, '-')
        .replace(/^-+|-+$/gu, '')
        .slice(0, 40) || 'snapshot'
    const createdAt = new Date().toISOString()
    const filename = `ch${padded(chapterNo)}-${safeName}-${Date.now()}.md`
    const path = join(root, 'snapshots', filename)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, row.content, 'utf8')
    return { name: filename, path, createdAt }
  }

  /**
   * 读取 `resources/agents/*.yaml` 的内置角色配置。
   *
   * 这些 YAML 不是装饰性文档：模型调用的温度、单次输出上限和预算元数据
   * 由这里进入 Agent 运行时；同名插件 Agent 仍可在主进程覆盖。
   */
  agentProfile(agentId: string): AgentProfile | null {
    if (this.agentProfiles.has(agentId)) return this.agentProfiles.get(agentId) ?? null
    const path = join(this.resourcesDir, 'agents', `${agentId}.yaml`)
    let profile: AgentProfile | null = null
    try {
      const raw = parseYaml(readFileSync(path, 'utf8')) as Record<string, unknown> | null
      if (raw && typeof raw === 'object') {
        const temperature = Number(raw.temperature)
        const maxOutputTokens = Number(raw.maxOutputTokens)
        const budget = raw.budget as
          { maxCallsPerChapter?: unknown; maxTokensPerChapter?: unknown } | undefined
        if (
          typeof raw.id === 'string' &&
          raw.id === agentId &&
          Number.isFinite(temperature) &&
          Number.isInteger(maxOutputTokens) &&
          maxOutputTokens > 0
        ) {
          profile = {
            id: raw.id,
            title: String(raw.title ?? raw.id),
            modelRole: String(raw.modelRole ?? agentId),
            allowedTools: Array.isArray(raw.allowedTools)
              ? raw.allowedTools.map(String).filter(Boolean)
              : [],
            temperature: Math.min(2, Math.max(0, temperature)),
            maxOutputTokens,
            budget: {
              maxCallsPerChapter: Math.max(1, Number(budget?.maxCallsPerChapter) || 1),
              maxTokensPerChapter: Math.max(
                1,
                Number(budget?.maxTokensPerChapter) || maxOutputTokens,
              ),
            },
            ...(typeof raw.outputSchema === 'string' ? { outputSchema: raw.outputSchema } : {}),
            ...(typeof raw.onFailure === 'string' ? { onFailure: raw.onFailure } : {}),
          }
        }
      }
    } catch {
      profile = null
    }
    this.agentProfiles.set(agentId, profile)
    return profile
  }

  brief(rootPathInput: string, stage: PipelineStage): BriefInfo {
    const { root } = this.handleFor(rootPathInput)
    const project = this.projects.summary(root)
    const path = join(this.resourcesDir, 'briefs', `${stage}.yaml`)
    if (!existsSync(path)) {
      throw new InkError('INK_BRIEF_STALE', `任务书模板不存在：${stage}`)
    }
    const parsed = parseYaml(readFileSync(path, 'utf8')) as Record<string, unknown> | null
    if (!parsed || typeof parsed !== 'object') {
      throw new InkError('INK_BRIEF_STALE', `任务书模板损坏：${stage}`)
    }
    const { digest: _digest, ...briefTemplate } = parsed
    const rulepackVersion = RULEPACK_VERSION
    const stylePack = project.stylePack
    const projectSeed = `${project.id}:${project.title}`
    const digest = `sha256:${sha256(
      JSON.stringify({ briefTemplate, rulepackVersion, stylePack, projectSeed }),
    )}`
    return {
      stage,
      role: String(briefTemplate.role ?? ''),
      objective: String(briefTemplate.objective ?? ''),
      digest,
      rulepackVersion,
      stylePack,
    }
  }

  /**
   * 只根据真实存在的文件/DB 产物生成 PG-01 快照。
   * 缺失的产物绝不会被伪造成“已存在”，从而避免门控假绿。
   */
  gateArtifacts(rootPathInput: string, chapterNo: number, subjectHash: string): GateArtifacts {
    const { root } = this.handleFor(rootPathInput)
    const artifacts: GateArtifacts = {
      project: { schema: 'inkcube/project@1', hash: subjectHash },
    }
    const yamlAt = (directory: string, filename: string): Record<string, unknown> | null =>
      readYamlObject(join(root, directory, filename))
    const add = (
      key: keyof GateArtifacts,
      fallbackSchema: string,
      value: Record<string, unknown> | null,
      path: string,
      hashOverride?: unknown,
    ): void => {
      if (!value) return
      artifacts[key] = {
        schema: typeof value.schema === 'string' ? value.schema : fallbackSchema,
        hash: typeof hashOverride === 'string' && hashOverride ? hashOverride : subjectHash,
        path,
      }
    }

    const planPath = `plans/ch${padded(chapterNo)}.chapter.yaml`
    add(
      'world_plan',
      'inkcube/world-plan@1',
      yamlAt('plans', `ch${padded(chapterNo)}.world.yaml`),
      `plans/ch${padded(chapterNo)}.world.yaml`,
    )
    add(
      'chapter_plan',
      'inkcube/chapter-plan@1',
      this.readChapterPlan(root, chapterNo) as unknown as Record<string, unknown> | null,
      planPath,
    )
    const chapter = this.readChapter(root, chapterNo)
    if (chapter.text.trim()) {
      artifacts.draft = {
        schema: 'inkcube/draft@1',
        hash: subjectHash,
        path: `chapters/chapter-${padded(chapterNo)}.md`,
      }
    }
    const review = this.readReview(root, chapterNo)
    add(
      'review',
      'inkcube/review@1',
      review,
      `reviews/ch${padded(chapterNo)}.review.yaml`,
      review?.subjectHash,
    )
    const check = yamlAt('checks', `ch${padded(chapterNo)}.check.yaml`)
    add(
      'check',
      'inkcube/check@1',
      check,
      `checks/ch${padded(chapterNo)}.check.yaml`,
      check?.subjectHash,
    )
    const ledgerDelta = yamlAt('ledger', `ch${padded(chapterNo)}.delta.yaml`)
    if (ledgerDelta) {
      artifacts.ledger = {
        schema: 'inkcube/ledger@1',
        hash:
          typeof ledgerDelta.subjectHash === 'string' && ledgerDelta.subjectHash
            ? ledgerDelta.subjectHash
            : subjectHash,
        path: `ledger/ch${padded(chapterNo)}.delta.yaml`,
      }
    }
    const final = yamlAt('reviews', `ch${padded(chapterNo)}.final.yaml`)
    add(
      'final',
      'inkcube/final@1',
      final,
      `reviews/ch${padded(chapterNo)}.final.yaml`,
      final?.subjectHash,
    )
    const summaryCard = yamlAt('summary', `ch${padded(chapterNo)}.card.yaml`)
    add(
      'summary',
      'inkcube/summary@1',
      summaryCard,
      `summary/ch${padded(chapterNo)}.card.yaml`,
      summaryCard?.subjectHash,
    )
    const handoffCard = yamlAt('handoff', `ch${padded(chapterNo)}.yaml`)
    add(
      'handoff',
      'inkcube/handoff@1',
      handoffCard,
      `handoff/ch${padded(chapterNo)}.yaml`,
      handoffCard?.subjectHash,
    )
    return artifacts
  }

  pipelineStatus(
    rootPathInput: string,
    chapterNo: number,
  ): {
    stage: string
    score: number | null
    blockingCount: number
    updatedAt: string
  } {
    const { handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare(
        'SELECT stage, score, blocking_count, updated_at FROM pipeline_state WHERE project_id = ? AND chapter_no = ?',
      )
      .get(handle.id, chapterNo) as
      | { stage: string; score: number | null; blocking_count: number; updated_at: number }
      | undefined
    if (row) {
      return {
        stage: row.stage,
        score: row.score,
        blockingCount: row.blocking_count,
        updatedAt: new Date(row.updated_at).toISOString(),
      }
    }
    const chapter = this.readChapter(rootPathInput, chapterNo)
    return {
      stage: chapter.status,
      score: chapter.score,
      blockingCount: 0,
      updatedAt: new Date().toISOString(),
    }
  }

  transitionStage(
    rootPathInput: string,
    chapterNo: number,
    to: Stage,
    reason?: string,
  ): {
    stage: Stage
    updatedAt: string
  } {
    const checkpoint = this.checkpointStatus(rootPathInput)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    const { root, handle } = this.handleFor(rootPathInput)
    const current = this.pipelineStatus(rootPathInput, chapterNo).stage as Stage
    if (to === 'done') {
      throw new InkError(
        'INK_STAGE_ILLEGAL_TRANSITION',
        '归档必须通过归档事务完成，不能直接迁移到 done',
        { from: current, to },
      )
    }
    assertLegalTransition(current, to)
    this.assertStageAdvanceAllowed(root, chapterNo, current, to)
    const crossRollback = STAGE_INDEX[current] - STAGE_INDEX[to] > 1
    const backward =
      STAGE_INDEX[to] < STAGE_INDEX[current] &&
      !(current === 'P5' && to === 'P4') &&
      !(current === 'P6' && to === 'P5')
    if (
      (to === 'idle' || (current === 'done' && to === 'P3') || crossRollback || backward) &&
      !reason?.trim()
    ) {
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', '该阶段迁移必须填写 reason', {
        from: current,
        to,
      })
    }
    const now = Date.now()
    const clearScore = to === 'P3' || to === 'idle' || STAGE_INDEX[to] < STAGE_INDEX[current]
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, ?, NULL, 0, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = excluded.stage,
             score = CASE WHEN ? THEN NULL ELSE pipeline_state.score END,
             blocking_count = CASE WHEN ? THEN 0 ELSE pipeline_state.blocking_count END,
             updated_at = excluded.updated_at`,
        )
        .run(handle.id, chapterNo, to, now, clearScore ? 1 : 0, clearScore ? 1 : 0)
      handle.database.db
        .prepare(
          `UPDATE chapter SET status = ?, score = CASE WHEN ? THEN NULL ELSE score END
           WHERE project_id = ? AND no = ?`,
        )
        .run(to, clearScore ? 1 : 0, handle.id, chapterNo)
      if (clearScore) {
        handle.database.db
          .prepare('DELETE FROM gate_result WHERE project_id = ? AND chapter_no = ?')
          .run(handle.id, chapterNo)
        handle.database.db
          .prepare('DELETE FROM machine_score WHERE project_id = ? AND chapter_no = ?')
          .run(handle.id, chapterNo)
      }
    })
    this.appendJournalNote(root, handle.id, 'stage.transition', reason?.trim() ?? '', {
      chapterNo,
      from: current,
      to,
    })
    if (to === 'P3') {
      this.clearRevisionRounds(root, chapterNo)
    }
    if (to === 'P3' || to === 'idle') {
      this.clearRevisionBaseline(root, chapterNo)
    }
    return { stage: to, updatedAt: new Date(now).toISOString() }
  }

  /**
   * 落库一次门控求值快照。
   *
   * `submitStage` 用于“提交并推进”的人工链路；后台夜航/整章生成不走人工
   * 提交，但同样必须把 P4/P6/P7/P8/P9 的门控结果写入 gate_result，否则质量台、
   * 稿件台 issue 和阻断计数只能看到 review.yaml，看不到真实机检/语义门控。
   */
  recordGateReport(
    rootPathInput: string,
    chapterNo: number,
    stage: PipelineStage,
    report: GateReport,
    options: { score?: number | null; pipelineStage?: Stage } = {},
  ): void {
    const { handle } = this.handleFor(rootPathInput)
    const current = this.pipelineStatus(rootPathInput, chapterNo)
    const pipelineStage =
      options.pipelineStage ?? (current.stage === 'idle' ? stage : current.stage)
    const score = options.score === undefined ? current.score : options.score
    const now = Date.now()
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO gate_result
           (id, project_id, chapter_no, stage, rulepack_version, pass, blocking_json, advisory_json, evaluated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          handle.id,
          chapterNo,
          stage,
          report.rulepackVersion,
          report.pass ? 1 : 0,
          JSON.stringify(report.blocking),
          JSON.stringify(report.advisory),
          report.evaluatedAt,
        )
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = excluded.stage,
             score = excluded.score,
             blocking_count = excluded.blocking_count,
             updated_at = excluded.updated_at`,
        )
        .run(handle.id, chapterNo, pipelineStage, score ?? null, report.blocking.length, now)
    })
    this.traceGate(handle, handle.id, chapterNo, stage, report)
  }

  submitStage(
    rootPathInput: string,
    chapterNo: number,
    stage: PipelineStage,
    textInput?: string,
    idemKey?: string,
    briefDigest?: string,
    options: { dryRun?: boolean; contentOnly?: boolean } = {},
  ): GateReport {
    if (briefDigest !== undefined) {
      const expected = this.brief(rootPathInput, stage)
      if (expected.digest !== briefDigest) {
        throw new InkError('INK_BRIEF_STALE', '任务书 digest 不匹配，请重新领取', {
          expected: expected.digest,
          actual: briefDigest,
        })
      }
    }
    const checkpoint = this.checkpointStatus(rootPathInput)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    if ((stage === 'P1' || stage === 'P2') && this.blueprintGate(rootPathInput).pending) {
      throw new InkError('INK_GATE_BLOCKED', 'G-B 蓝图待确认，请先在指挥台接受蓝图')
    }
    const { root, handle } = this.handleFor(rootPathInput)
    const currentStage = this.pipelineStatus(root, chapterNo).stage as Stage
    if (currentStage === 'done') {
      throw new InkError('INK_GATE_BLOCKED', '已归档章只读；重开请通过阶段迁移（P3）并填写原因', {
        from: currentStage,
        to: stage,
      })
    }
    if (currentStage !== stage) {
      if (!isLegalTransition(currentStage, stage)) {
        throw new InkError(
          'INK_STAGE_ILLEGAL_TRANSITION',
          `当前阶段 ${currentStage} 不能提交 ${stage}`,
          { from: currentStage, to: stage },
        )
      }
      const backwardSubmission = STAGE_INDEX[stage] < STAGE_INDEX[currentStage]
      if (
        backwardSubmission &&
        !(currentStage === 'P5' && stage === 'P4') &&
        !(currentStage === 'P6' && stage === 'P5')
      ) {
        throw new InkError(
          'INK_STAGE_ILLEGAL_TRANSITION',
          `阶段回退/重开必须通过阶段迁移并填写原因：${currentStage} → ${stage}`,
          { from: currentStage, to: stage },
        )
      }
    }
    const chapter = this.readChapter(root, chapterNo)
    const text = textInput ?? chapter.text
    const subjectHash = sha256(text)
    if (idemKey) {
      // 幂等键必须绑定正文快照：同一 key 在正文变化后重放，不能返回旧报告。
      const expectedCaller = `pipeline.submit:${handle.id}:${stage}:${chapterNo}:${subjectHash}`
      const cached = handle.database.db
        .prepare('SELECT result_json, created_at, caller FROM idem_key WHERE key = ?')
        .get(idemKey) as
        { result_json: string | null; created_at: number; caller: string } | undefined
      if (
        cached?.caller === expectedCaller &&
        cached.result_json &&
        Date.now() - cached.created_at <= 10 * 60 * 1000
      ) {
        return { ...(JSON.parse(cached.result_json) as GateReport), idempotent: true }
      }
      if (cached) handle.database.db.prepare('DELETE FROM idem_key WHERE key = ?').run(idemKey)
    }
    const project = this.projects.summary(root)
    const settings = this.projectSettings(root)

    const reviewRaw = this.readReview(root, chapterNo)
    const plan = this.readChapterPlan(root, chapterNo)
    const worldPlan = this.readWorldPlan(root, chapterNo)
    const summaryCard = readYamlObject(join(root, 'summary', `ch${padded(chapterNo)}.card.yaml`))
    const handoff = readYamlObject(join(root, 'handoff', `ch${padded(chapterNo)}.yaml`))
    const checkRaw = readYamlObject(join(root, 'checks', `ch${padded(chapterNo)}.check.yaml`))
    // P5 修订会直接改写正文并把阶段推进到 P5。若不在 P6 前校验评审快照，
    // 旧 P4 结论会带着新正文一路走进 P6/P7，直到 PG-12 才失败；那时
    // P7 的账本写入已经发生，留下与正文不一致的状态。
    if (stage === 'P6' || stage === 'P7' || stage === 'P8' || stage === 'P9') {
      this.assertReviewFreshAndPassing(root, chapterNo, stage)
      if (stage !== 'P6') this.assertP6Passed(root, chapterNo)
    }
    const semantic = Array.isArray(checkRaw?.semantic)
      ? checkRaw.semantic
          .filter(
            (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
          )
          .map((item) => ({
            id: String(item.id ?? 'SEM-00'),
            pass: parseSemanticPass(item.pass),
            note: typeof item.note === 'string' ? item.note : undefined,
          }))
      : []
    const ledger = this.ledgerSnapshot(root)
    const entityNames = (ledger.entities ?? []).flatMap((entity) => [
      entity.name,
      ...(entity.aliases ?? []),
    ])
    const wordTarget = resolveWordTarget(plan, settings)
    const machine = scoreMachine(text, {
      chapterNo,
      plan: plan ?? undefined,
      ledger,
      prevChapterText: chapterNo > 1 ? this.readChapter(root, chapterNo - 1).text : undefined,
      genre: project.genre,
      platform: project.platform,
      stylePack: project.stylePack,
      styleTargets: this.styleTargets(project.stylePack),
      wordsMin: wordTarget.min,
      wordsMax: wordTarget.max,
      entityNames,
      semantic,
    })
    let review: GateReview | undefined
    if (reviewRaw && stage === 'P4') {
      const mergedReview: Record<string, unknown> = {
        ...reviewRaw,
        // 只补齐缺失的绑定；已有 subjectHash 即使 stale 也必须保留，
        // 让 PG-01/PG-12 能看见真实的快照不一致。
        ...(typeof reviewRaw.subjectHash === 'string' && reviewRaw.subjectHash
          ? {}
          : { subjectHash }),
        modelScores: reviewRaw.modelScores ?? reviewRaw.scores,
        scores: mergeMachineScores(reviewRaw.scores, machine.dimensions),
        machine: { dimensions: machine.dimensions, hits: machine.hits },
        machineScoredAt: new Date().toISOString(),
        reviewedAt: reviewRaw.reviewedAt ?? new Date().toISOString(),
      }
      review = toGateReview(mergedReview, subjectHash)
      if (review?.scores) mergedReview.total = computeScore(chapterNo, review.scores).total
      if (!options.dryRun) this.saveReview(root, chapterNo, mergedReview)
    } else if (reviewRaw) {
      // P6/P7/P8/P9 只做门控校验，不能借机重算机检维度并覆盖 P4 评审记录。
      review = toGateReview(reviewRaw, subjectHash)
    }
    const previousRow = handle.database.db
      .prepare(
        'SELECT score, blocking_count FROM pipeline_state WHERE project_id = ? AND chapter_no = ?',
      )
      .get(handle.id, chapterNo) as { score: number | null; blocking_count: number } | undefined
    const revisionStats = this.revisionRoundStats(root, chapterNo)
    const baseline = this.readRevisionBaseline(root, chapterNo)
    const baselineFresh = Boolean(baseline && baseline.subjectHash === subjectHash)
    // 修订落盘时 saveDraft 会清空 pipeline_state.score；有基线时必须以修订前
    // 评分为准，否则 PG-08 的“倒退 >5 分”永远不会触发。
    const previousScore = baselineFresh
      ? (baseline?.score ?? undefined)
      : (previousRow?.score ?? chapter.score ?? undefined)
    const rounds = revisionStats.manual
    const artifacts = this.gateArtifacts(root, chapterNo, subjectHash)
    const journal = (
      handle.database.db
        .prepare(
          'SELECT txid, state, manifest_json FROM journal WHERE project_id = ? ORDER BY at DESC LIMIT 50',
        )
        .all(handle.id) as Array<{ txid: string; state: string; manifest_json: string }>
    ).map((row) => ({
      txid: row.txid,
      state: row.state,
      manifestHash: sha256(row.manifest_json),
    }))
    const runEvents = handle.database.db
      .prepare('SELECT seq FROM run_event ORDER BY seq LIMIT 2000')
      .all() as Array<{ seq: number }>
    const gateContext: GateContext = {
      stage,
      chapterNo,
      projectId: project.id,
      text,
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
      plan: plan ?? undefined,
      worldPlan: (worldPlan ?? undefined) as GateContext['worldPlan'],
      review,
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
      artifacts,
      summaryCard: summaryCard ?? undefined,
      handoff: handoff ?? undefined,
      ledger,
      prevChapterText: chapterNo > 1 ? this.readChapter(root, chapterNo - 1).text : undefined,
      previousScore,
      ...(baselineFresh
        ? {
            previousBlockingCodes: baseline?.blockingCodes ?? [],
            revisionTouchedIssueAnchors: baseline?.touchedIssueAnchors ?? null,
          }
        : {}),
      rounds,
      stylePack: project.stylePack,
      styleStrict: readYamlObject(join(root, 'state', 'style-gate.yaml'))?.strict === true,
      styleTargets: this.styleTargets(project.stylePack),
      minScore: settings.minScore,
      rulepackVersion: RULEPACK_VERSION,
      subjectHash,
      journal,
      runEvents,
      externalGates: this.pluginGates?.(),
    }
    // P8/P9 是人工链路的总闸：不能只评估 P8/P9 自己的门控，否则
    // 手动定稿可以绕过 P3/P5 字数与 P4 评分。P6/P7 仍由各自阶段
    // 提交时把关，这里补上内容质量与分数门槛，避免“字数超了也能归档”。
    // P5 只在发生过修订时参与“回归控制”；首稿没有修订却带上 P5，
    // 会把评审里的正常 blocker 误判成“修订后仍有 blocker”。
    const contentStages: PipelineStage[] =
      revisionStats.total > 0 ? ['P3', 'P5', 'P4'] : ['P3', 'P4']
    // P8/P9 必须重新评估 P6/P7，不能只查内容阶段与目标阶段；
    // 否则手动 transition 到 P6 后可以直接 finalize，绕过失败的一致性校验。
    const gateStages: PipelineStage[] = options.contentOnly
      ? contentStages
      : stage === 'P9'
        ? [...contentStages, 'P6', 'P7', 'P9']
        : stage === 'P8'
          ? [...contentStages, 'P6', 'P7', 'P8']
          : [stage]
    // 人工 P5 修订后点“P4 复审”时，必须补跑 P5 回归门控；否则
    // saveDraft 清空旧分数后，PG-08 永远看不到修订前基线。
    const reviewAfterRevision = stage === 'P4' && currentStage === 'P5' && revisionStats.total > 0
    if (reviewAfterRevision && !gateStages.includes('P5')) gateStages.unshift('P5')
    const reports = gateStages.map((gateStage) =>
      evaluateGates({ ...gateContext, stage: gateStage }),
    )
    const dedupe = (items: GateReport['blocking']): GateReport['blocking'] => {
      const seen = new Set<string>()
      return items.filter((item) => {
        const key = `${item.gate}:${item.code}:${item.message}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    }
    const rawReport: GateReport = {
      pass: reports.every((entry) => entry.pass),
      blocking: dedupe(reports.flatMap((entry) => entry.blocking)),
      advisory: dedupe(reports.flatMap((entry) => entry.advisory)),
      evaluatedAt: new Date().toISOString(),
      rulepackVersion: RULEPACK_VERSION,
    }
    const report = this.applyExemptions(root, chapterNo, rawReport)
    if (options.dryRun) return { ...report, idempotent: false }
    const nextStage = report.pass || currentStage === stage ? stage : currentStage
    const now = Date.now()
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO gate_result
           (id, project_id, chapter_no, stage, rulepack_version, pass, blocking_json, advisory_json, evaluated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          project.id,
          chapterNo,
          stage,
          report.rulepackVersion,
          report.pass ? 1 : 0,
          JSON.stringify(report.blocking),
          JSON.stringify(report.advisory),
          report.evaluatedAt,
        )
      if (reviewAfterRevision) {
        // 人工 P4 复审把 P5 回归合并进本次 P4 报告；旧 P5 失败行必须清掉，
        // 否则 issues()/qualityReport 会永久保留已修复的旧阻断。
        handle.database.db
          .prepare(
            "DELETE FROM gate_result WHERE project_id = ? AND chapter_no = ? AND stage = 'P5'",
          )
          .run(project.id, chapterNo)
      }
      handle.database.db
        .prepare('DELETE FROM machine_score WHERE project_id = ? AND chapter_no = ?')
        .run(project.id, chapterNo)
      const machineScores = [
        ['R-W-08', 8],
        ['R-W-10', 6],
        ['R-W-13', 6],
        ['R-W-14', 5],
        ['R-W-15', 4],
      ] as const
      for (const [dimension, max] of machineScores) {
        const effective = machine.dimensions[dimension]
        handle.database.db
          .prepare(
            `INSERT INTO machine_score (id, project_id, chapter_no, dimension, max, deduction, effective, hits_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            randomUUID(),
            project.id,
            chapterNo,
            dimension,
            max,
            Math.max(0, max - effective),
            effective,
            JSON.stringify(machine.hits.filter((hit) => hit.dimension === dimension)),
          )
      }
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = excluded.stage, score = excluded.score,
             blocking_count = excluded.blocking_count, updated_at = excluded.updated_at`,
        )
        .run(
          project.id,
          chapterNo,
          nextStage,
          review?.scores ? computeScore(chapterNo, review.scores).total : chapter.score,
          report.blocking.length,
          now,
        )
      handle.database.db
        .prepare('UPDATE chapter SET status = ? WHERE project_id = ? AND no = ?')
        .run(nextStage, project.id, chapterNo)
      if (idemKey) {
        handle.database.db
          .prepare('DELETE FROM idem_key WHERE created_at < ?')
          .run(now - 10 * 60 * 1000)
        handle.database.db
          .prepare(
            `INSERT INTO idem_key (key, caller, result_json, created_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET
               caller = excluded.caller, result_json = excluded.result_json, created_at = excluded.created_at`,
          )
          .run(
            idemKey,
            `pipeline.submit:${handle.id}:${stage}:${chapterNo}:${subjectHash}`,
            JSON.stringify(report),
            now,
          )
      }
    })
    this.traceGate(handle, project.id, chapterNo, stage, report)
    return { ...report, idempotent: false }
  }

  private traceGate(
    handle: ProjectHandle,
    projectId: string,
    chapterNo: number,
    stage: PipelineStage,
    report: GateReport,
  ): void {
    try {
      const trace = new TraceService(handle.database)
      const run = trace.startRun({
        projectId,
        chapterNo,
        agentId: 'engine',
        stage,
        model: 'machine',
      })
      trace.append(run.id, 'gate', {
        pass: report.pass,
        stage,
        blocking: report.blocking,
        advisory: report.advisory,
        rulepackVersion: report.rulepackVersion,
        exemptions: report.exemptions ?? [],
      })
      trace.finishRun(run.id, 'ok')
    } catch {
      // 轨迹写入失败不影响门控主流程；下一次提交或 run 仍可审计
    }
  }

  quality(rootPathInput: string): QualityRow[] {
    const { root, handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT c.no, c.title, c.status, c.word_count, c.score, c.content_hash,
                COALESCE(p.blocking_count, 0) AS blocking_count,
                COALESCE(r.cost_cents, 0) AS cost_cents
         FROM chapter c
         LEFT JOIN pipeline_state p ON p.project_id = c.project_id AND p.chapter_no = c.no
         LEFT JOIN (
           SELECT chapter_no, SUM(cost_cents) AS cost_cents
           FROM run WHERE project_id = ? AND chapter_no IS NOT NULL
           GROUP BY chapter_no
         ) r ON r.chapter_no = c.no
         WHERE c.project_id = ? ORDER BY c.no`,
      )
      .all(handle.id, handle.id) as Array<{
      no: number
      title: string
      status: string
      word_count: number
      score: number | null
      content_hash: string | null
      blocking_count: number
      cost_cents: number
    }>
    return rows.map((row) => {
      const review = this.readReview(root, row.no)
      const reviewHash = typeof review?.subjectHash === 'string' ? review.subjectHash : ''
      const fresh = !reviewHash || !row.content_hash || reviewHash === row.content_hash
      const modelValues = recordScores(
        review?.modelScores && typeof review.modelScores === 'object'
          ? review.modelScores
          : review?.scores,
      )
      const machine = review?.machine as { dimensions?: Record<string, unknown> } | undefined
      const machineTotal = machine?.dimensions
        ? Object.values(machine.dimensions).reduce<number>(
            (sum, value) => sum + (typeof value === 'number' ? value : 0),
            0,
          )
        : null
      const final = review ? computeScore(row.no, recordScores(review.scores)) : null
      const rounds = this.revisionRoundStats(root, row.no)
      const styleReview = fresh ? normalizeStyleReview(review?.styleReview) : undefined
      return {
        chapterNo: row.no,
        title: row.title,
        status: row.status,
        wordCount: row.word_count,
        // P4 已出分但尚未归档时，chapter.score 仍为空；质量台应显示真实评审分。
        // 正文改过之后旧评审必须失效，不能把上一版分数当成当前分。
        score: fresh ? (row.score ?? final?.total ?? null) : null,
        blockingCount: row.blocking_count,
        modelScore: fresh && review ? computeScore(row.no, modelValues).total : null,
        machineTotal: fresh ? machineTotal : null,
        groupA: fresh ? (final?.groupA ?? null) : null,
        groupB: fresh ? (final?.groupB ?? null) : null,
        groupC: fresh ? (final?.groupC ?? null) : null,
        manualRounds: rounds.manual,
        autoRounds: rounds.auto,
        costCents: Number(row.cost_cents) || 0,
        ...(styleReview
          ? { styleVerdict: styleReview.verdict, styleSummary: styleReview.summary }
          : {}),
      }
    })
  }

  outline(rootPathInput: string): OutlineRow[] {
    const { root } = this.handleFor(rootPathInput)
    return this.quality(root).map((row) => {
      const planPath = join(root, 'plans', `ch${padded(row.chapterNo)}.chapter.yaml`)
      let beats = 0
      if (existsSync(planPath)) {
        try {
          const plan = parseYaml(readFileSync(planPath, 'utf8')) as {
            beats?: unknown[]
          } | null
          beats = Array.isArray(plan?.beats) ? plan.beats.length : 0
        } catch {
          beats = 0
        }
      }
      return {
        chapterNo: row.chapterNo,
        title: row.title,
        status: row.status,
        wordCount: row.wordCount,
        score: row.score,
        beats,
      }
    })
  }

  entities(rootPathInput: string): WorldEntity[] {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT id, kind, name, aliases_json, fields_json, locked_json, first_chapter, status
         FROM ledger_entity WHERE project_id = ? ORDER BY kind, name`,
      )
      .all(handle.id) as Array<{
      id: string
      kind: string
      name: string
      aliases_json: string | null
      fields_json: string
      locked_json: string | null
      first_chapter: number | null
      status: string | null
    }>
    return rows.map((row) => {
      const fields = parseJsonObject(row.fields_json)
      return {
        id: row.id,
        kind: row.kind,
        name: row.name,
        aliases: parseStringArray(row.aliases_json),
        summary: typeof fields.summary === 'string' ? fields.summary : '',
        locked: describeLocked(parseJsonValue(row.locked_json)),
        firstChapter: row.first_chapter,
        status: row.status ?? 'active',
      }
    })
  }

  ledgerSnapshot(rootPathInput: string): LedgerSnapshot {
    const { handle } = this.handleFor(rootPathInput)
    const db = handle.database.db
    const entities = (
      db
        .prepare(
          `SELECT name, aliases_json, locked_json, status, first_chapter
           FROM ledger_entity WHERE project_id = ? ORDER BY kind, name`,
        )
        .all(handle.id) as Array<{
        name: string
        aliases_json: string | null
        locked_json: string | null
        status: string | null
        first_chapter: number | null
      }>
    ).map((row) => ({
      name: row.name,
      aliases: parseStringArray(row.aliases_json),
      locked: parseLockedRecord(row.locked_json),
      status: row.status ?? 'active',
      ...(row.first_chapter !== null ? { firstChapter: row.first_chapter } : {}),
    }))
    const foreshadows = (
      db
        .prepare(
          `SELECT code, title, state, planted_chapter, planned_payoff, paid_chapter
           FROM ledger_foreshadow WHERE project_id = ? ORDER BY code`,
        )
        .all(handle.id) as Array<{
        code: string
        title: string
        state: string
        planted_chapter: number
        planned_payoff: number | null
        paid_chapter: number | null
      }>
    ).map((row) => ({
      code: row.code,
      title: row.title,
      state: row.state,
      plantedChapter: row.planted_chapter,
      plannedPayoff: row.planned_payoff ?? undefined,
      ...(row.paid_chapter !== null ? { paidChapter: row.paid_chapter } : {}),
    }))
    const timeline = (
      db
        .prepare(
          `SELECT chapter_no, story_time, location, cast_json
           FROM ledger_timeline WHERE project_id = ? ORDER BY seq`,
        )
        .all(handle.id) as Array<{
        chapter_no: number
        story_time: string
        location: string | null
        cast_json: string | null
      }>
    ).map((row) => ({
      chapterNo: row.chapter_no,
      storyTime: row.story_time,
      location: row.location ?? undefined,
      cast: parseStringArray(row.cast_json),
    }))
    const items = (
      db
        .prepare(
          'SELECT name, owner, state, chapter_no FROM ledger_item WHERE project_id = ? ORDER BY name',
        )
        .all(handle.id) as Array<{
        name: string
        owner: string | null
        state: string
        chapter_no: number
      }>
    ).map((row) => ({
      name: row.name,
      owner: row.owner ?? undefined,
      state: row.state,
      chapterNo: row.chapter_no,
    }))
    const powers = (
      db
        .prepare(
          'SELECT owner, name, level FROM ledger_power WHERE project_id = ? ORDER BY owner, name',
        )
        .all(handle.id) as Array<{ owner: string; name: string; level: string | null }>
    ).map((row) => ({ owner: row.owner, name: row.name, level: row.level ?? undefined }))
    const factions = (
      db
        .prepare(
          'SELECT a, b, relation, since FROM ledger_faction WHERE project_id = ? ORDER BY a, b',
        )
        .all(handle.id) as Array<{ a: string; b: string; relation: string; since: number }>
    ).map((row) => ({ a: row.a, b: row.b, relation: row.relation, since: row.since }))
    const addresses = (
      db
        .prepare(
          'SELECT from_entity, to_entity, term FROM ledger_address WHERE project_id = ? ORDER BY from_entity, to_entity, term',
        )
        .all(handle.id) as Array<{ from_entity: string; to_entity: string; term: string }>
    ).map((row) => ({ from: row.from_entity, to: row.to_entity, term: row.term }))
    const taboos = (
      db
        .prepare('SELECT rule FROM ledger_taboo WHERE project_id = ? ORDER BY rule')
        .all(handle.id) as Array<{ rule: string }>
    ).map((row) => ({ rule: row.rule }))
    return {
      entities,
      foreshadows,
      timeline,
      items,
      powers,
      factions,
      addresses,
      taboos,
    }
  }

  reconcileLedger(rootPathInput: string, chapterNo: number): LedgerConflict[] {
    const { root } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    if (!chapter.text.trim()) return []
    const plan = this.readChapterPlan(root, chapterNo)
    const snapshot = this.ledgerSnapshot(root)
    const conflicts: LedgerConflict[] = detectAll(chapter.text, {
      chapterNo,
      ledger: snapshot,
      plan: plan ?? undefined,
    })
      .filter((finding) => finding.code.startsWith('R-C-'))
      .map((finding) => ({
        chapterNo,
        code: finding.code,
        severity: finding.severity,
        message: finding.message,
        ...(finding.quote !== undefined ? { quote: finding.quote } : {}),
      }))
    for (const conflict of conflicts) {
      if (conflict.code === 'R-C-03') {
        const match = /^锁定字段漂移：(.+)\.([^.]+)$/u.exec(conflict.message)
        if (match) {
          const entityName = match[1] ?? ''
          const field = match[2] ?? ''
          const expected =
            snapshot.entities?.find((entity) => entity.name === entityName)?.locked?.[field] ??
            conflict.quote
          conflict.diff = {
            type: 'locked_drift',
            entity: entityName,
            field,
            ...(expected !== undefined ? { expected } : {}),
          }
        }
      } else if (conflict.code === 'R-C-11' && conflict.quote) {
        conflict.diff = { type: 'missing_in_ledger', entity: conflict.quote }
      }
    }
    // 账本登记了首次出场章，但正文完全没提到该实体（含别称）时报告
    // missing_in_text；与 locked_drift / missing_in_ledger 一样只提示，不自动改稿。
    for (const entity of snapshot.entities ?? []) {
      if (entity.firstChapter !== chapterNo) continue
      const mentioned =
        chapter.text.includes(entity.name) ||
        (entity.aliases ?? []).some((alias) => alias.length > 0 && chapter.text.includes(alias))
      if (mentioned) continue
      conflicts.push({
        chapterNo,
        code: 'R-C-01',
        severity: 'advisory',
        message: `账本实体未在正文出现：${entity.name}`,
        diff: { type: 'missing_in_text', entity: entity.name, expected: entity.name },
      })
    }
    return conflicts
  }

  involvedEntities(rootPathInput: string, chapterNo: number): WorldEntity[] {
    const { root } = this.handleFor(rootPathInput)
    const text = this.readChapter(root, chapterNo).text
    if (!text.trim()) return []
    return this.entities(root).filter(
      (entity) =>
        text.includes(entity.name) ||
        entity.aliases.some((alias) => alias.length > 0 && text.includes(alias)),
    )
  }

  foreshadows(rootPathInput: string): ForeshadowLedgerRow[] {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT id, code, title, state, planted_chapter, planned_payoff, paid_chapter, weight
         FROM ledger_foreshadow WHERE project_id = ? ORDER BY code`,
      )
      .all(handle.id) as Array<{
      id: string
      code: string
      title: string
      state: string
      planted_chapter: number
      planned_payoff: number | null
      paid_chapter: number | null
      weight: number
    }>
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      title: row.title,
      state: row.state,
      plantedChapter: row.planted_chapter,
      plannedPayoff: row.planned_payoff,
      paidChapter: row.paid_chapter,
      weight: row.weight,
    }))
  }

  ledgerOverview(rootPathInput: string): WorldLedgerOverview {
    const { handle } = this.handleFor(rootPathInput)
    const db = handle.database.db
    const timeline = (
      db
        .prepare(
          `SELECT id, chapter_no, story_time, summary, location, cast_json FROM ledger_timeline
           WHERE project_id = ? ORDER BY seq`,
        )
        .all(handle.id) as Array<{
        id: string
        chapter_no: number
        story_time: string
        summary: string
        location: string | null
        cast_json: string | null
      }>
    ).map((row) => ({
      id: row.id,
      chapterNo: row.chapter_no,
      storyTime: row.story_time,
      summary: row.summary,
      location: row.location ?? '',
      cast: parseStringArray(row.cast_json),
    }))
    const factions = (
      db
        .prepare(
          `SELECT id, a, b, relation, since, evidence FROM ledger_faction
           WHERE project_id = ? ORDER BY a, b`,
        )
        .all(handle.id) as Array<{
        id: string
        a: string
        b: string
        relation: string
        since: number
        evidence: string | null
      }>
    ).map((row) => ({
      id: row.id,
      a: row.a,
      b: row.b,
      relation: row.relation,
      since: row.since,
      evidence: row.evidence ?? '',
    }))
    const powers = (
      db
        .prepare(
          `SELECT id, owner, name, level, cost, limits, evidence FROM ledger_power
           WHERE project_id = ? ORDER BY owner, name`,
        )
        .all(handle.id) as Array<{
        id: string
        owner: string
        name: string
        level: string | null
        cost: string | null
        limits: string | null
        evidence: string | null
      }>
    ).map((row) => ({
      id: row.id,
      owner: row.owner,
      name: row.name,
      level: row.level ?? '',
      cost: row.cost ?? '',
      limits: row.limits ?? '',
      evidence: row.evidence ?? '',
    }))
    const items = (
      db
        .prepare(
          `SELECT id, name, owner, state, chapter_no, evidence FROM ledger_item
           WHERE project_id = ? ORDER BY name`,
        )
        .all(handle.id) as Array<{
        id: string
        name: string
        owner: string | null
        state: string
        chapter_no: number
        evidence: string | null
      }>
    ).map((row) => ({
      id: row.id,
      name: row.name,
      owner: row.owner ?? '',
      state: row.state,
      chapterNo: row.chapter_no,
      evidence: row.evidence ?? '',
    }))
    const addresses = (
      db
        .prepare(
          `SELECT id, from_entity, to_entity, term, context, evidence FROM ledger_address
           WHERE project_id = ? ORDER BY from_entity, to_entity, term`,
        )
        .all(handle.id) as Array<{
        id: string
        from_entity: string
        to_entity: string
        term: string
        context: string | null
        evidence: string | null
      }>
    ).map((row) => ({
      id: row.id,
      from: row.from_entity,
      to: row.to_entity,
      term: row.term,
      context: row.context ?? '',
      evidence: row.evidence ?? '',
    }))
    const taboos = (
      db
        .prepare(
          `SELECT id, scope, rule, penalty FROM ledger_taboo
           WHERE project_id = ? ORDER BY scope, rule`,
        )
        .all(handle.id) as Array<{
        id: string
        scope: string
        rule: string
        penalty: string | null
      }>
    ).map((row) => ({
      id: row.id,
      scope: row.scope,
      rule: row.rule,
      penalty: row.penalty ?? '',
    }))
    return {
      foreshadows: this.foreshadows(rootPathInput),
      timeline,
      factions,
      powers,
      items,
      addresses,
      taboos,
    }
  }

  /**
   * 把 SQLite 中的 8 类账本同步为可读的 YAML 镜像。
   *
   * 规则书 §11.3 要求 ledger 目录下存在 entities/foreshadow/timeline 等文件，
   * `state/ledger.yaml` 作为汇总影子层。镜像不参与判定，但必须与 DB 同步，
   * 否则作者用外部工具审阅或 git diff 时会看到过期状态。
   */
  syncLedgerMirrors(rootPathInput: string): string[] {
    const { root, handle } = this.handleFor(rootPathInput)
    const now = new Date().toISOString()
    const overview = this.ledgerOverview(root)
    const entities = this.entities(root)
    const files: Record<string, Record<string, unknown>> = {
      'entities.yaml': {
        schema: 'inkcube/ledger-entities@1',
        projectId: handle.id,
        updatedAt: now,
        items: entities,
      },
      'foreshadows.yaml': {
        schema: 'inkcube/ledger-foreshadows@1',
        projectId: handle.id,
        updatedAt: now,
        items: overview.foreshadows,
      },
      'timeline.yaml': {
        schema: 'inkcube/ledger-timeline@1',
        projectId: handle.id,
        updatedAt: now,
        items: overview.timeline,
      },
      'factions.yaml': {
        schema: 'inkcube/ledger-factions@1',
        projectId: handle.id,
        updatedAt: now,
        items: overview.factions,
      },
      'powers.yaml': {
        schema: 'inkcube/ledger-powers@1',
        projectId: handle.id,
        updatedAt: now,
        items: overview.powers,
      },
      'items.yaml': {
        schema: 'inkcube/ledger-items@1',
        projectId: handle.id,
        updatedAt: now,
        items: overview.items,
      },
      'addresses.yaml': {
        schema: 'inkcube/ledger-addresses@1',
        projectId: handle.id,
        updatedAt: now,
        items: overview.addresses,
      },
      'taboos.yaml': {
        schema: 'inkcube/ledger-taboos@1',
        projectId: handle.id,
        updatedAt: now,
        items: overview.taboos,
      },
    }
    const paths: string[] = []
    for (const [filename, value] of Object.entries(files)) {
      paths.push(this.writeYaml(root, 'ledger', filename, value))
    }
    paths.push(
      this.writeYaml(root, 'state', 'ledger.yaml', {
        schema: 'inkcube/ledger-mirror@1',
        projectId: handle.id,
        updatedAt: now,
        entities: entities.length,
        foreshadows: overview.foreshadows.length,
        timeline: overview.timeline.length,
        factions: overview.factions.length,
        powers: overview.powers.length,
        items: overview.items.length,
        addresses: overview.addresses.length,
        taboos: overview.taboos.length,
      }),
    )
    return paths
  }

  saveEntity(rootPathInput: string, input: WorldEntityInput): WorldEntity {
    const { root, handle } = this.handleFor(rootPathInput)
    const kind = input.kind.trim()
    const name = input.name.trim()
    if (!kind || !name) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '实体 kind/name 不能为空')
    }
    const existing = (
      input.id
        ? handle.database.db
            .prepare(
              `SELECT id, fields_json, locked_json, first_chapter, status
               FROM ledger_entity WHERE project_id = ? AND id = ?`,
            )
            .get(handle.id, input.id)
        : handle.database.db
            .prepare(
              `SELECT id, fields_json, locked_json, first_chapter, status
               FROM ledger_entity WHERE project_id = ? AND kind = ? AND name = ?`,
            )
            .get(handle.id, kind, name)
    ) as
      | {
          id: string
          fields_json: string
          locked_json: string | null
          first_chapter: number | null
          status: string | null
        }
      | undefined
    const id = existing?.id ?? input.id ?? randomUUID()
    const fields = { ...parseJsonObject(existing?.fields_json ?? '{}'), summary: input.summary }
    // 可选字段缺省表示“保留原值”；显式 null/空串才清空或改状态。
    const locked =
      input.locked === undefined
        ? (existing?.locked_json ?? null)
        : input.locked?.trim()
          ? JSON.stringify(input.locked.trim())
          : null
    // 首次由蓝图/人工提供锁定字段属于初始化；已有锁定字段的修改仍必须走 G-D。
    const settingInitialLock = !existing?.locked_json && locked !== null
    if (
      existing &&
      !settingInitialLock &&
      (existing.locked_json ?? null) !== locked &&
      !input.reason?.trim()
    ) {
      throw new InkError('INK_GATE_BLOCKED', '修改锁定字段必须走 G-D 并填写 reason')
    }
    const firstChapter =
      input.firstChapter === undefined ? (existing?.first_chapter ?? null) : input.firstChapter
    const status =
      input.status === undefined
        ? (existing?.status ?? 'active')
        : input.status.trim() || (existing?.status ?? 'active')
    if (existing) {
      handle.database.db
        .prepare(
          `UPDATE ledger_entity SET kind = ?, name = ?, aliases_json = ?, fields_json = ?,
             locked_json = ?, first_chapter = ?, status = ?, version = version + 1
           WHERE project_id = ? AND id = ?`,
        )
        .run(
          kind,
          name,
          JSON.stringify(input.aliases.filter(Boolean)),
          JSON.stringify(fields),
          locked,
          firstChapter,
          status,
          handle.id,
          id,
        )
    } else {
      handle.database.db
        .prepare(
          `INSERT INTO ledger_entity
           (id, project_id, kind, name, aliases_json, fields_json, locked_json, first_chapter, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          handle.id,
          kind,
          name,
          JSON.stringify(input.aliases.filter(Boolean)),
          JSON.stringify(fields),
          locked,
          firstChapter,
          status,
        )
    }
    const entity = {
      id,
      kind,
      name,
      aliases: input.aliases.filter(Boolean),
      summary: input.summary,
      locked:
        input.locked === undefined
          ? describeLocked(parseJsonValue(existing?.locked_json ?? null))
          : input.locked?.trim() || null,
      firstChapter,
      status,
    }
    this.recordLedgerAudit(
      handle,
      root,
      firstChapter ?? 1,
      'entity',
      {
        id,
        kind,
        name,
        aliases: input.aliases,
        summary: input.summary,
        locked: entity.locked,
        status,
        ...(input.reason ? { reason: input.reason } : {}),
      },
      existing ? 'updated' : 'created',
    )
    if (existing && (existing.locked_json ?? null) !== locked) {
      this.appendJournalNote(root, handle.id, 'ledger.locked-change', input.reason?.trim() ?? '', {
        entityId: id,
        name,
        before: existing.locked_json,
        after: locked,
      })
    }
    this.syncLedgerMirrors(root)
    return entity
  }

  saveForeshadow(rootPathInput: string, input: ForeshadowUpdateInput): ForeshadowLedgerRow {
    const { root, handle } = this.handleFor(rootPathInput)
    const code = input.code.trim().toUpperCase()
    if (!/^FS-\d{3,}$/u.test(code)) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '伏笔代码必须形如 FS-001')
    }
    const states = ['planted', 'advanced', 'paid', 'abandoned'] as const
    if (!states.includes(input.state)) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '伏笔状态非法')
    }
    const existing = handle.database.db
      .prepare(
        `SELECT id, title, state, planted_chapter, planned_payoff, paid_chapter, weight
         FROM ledger_foreshadow WHERE project_id = ? AND UPPER(code) = ?`,
      )
      .get(handle.id, code) as
      | {
          id: string
          title: string
          state: (typeof states)[number]
          planted_chapter: number
          planned_payoff: number | null
          paid_chapter: number | null
          weight: number
        }
      | undefined
    const plantedChapter = Math.max(
      1,
      Math.round(input.plantedChapter ?? existing?.planted_chapter ?? 1),
    )
    const plannedPayoff =
      input.plannedPayoff === undefined ? (existing?.planned_payoff ?? null) : input.plannedPayoff
    const paidChapter =
      input.paidChapter === undefined ? (existing?.paid_chapter ?? null) : input.paidChapter
    if (plannedPayoff !== null && plannedPayoff < plantedChapter) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '计划回收章不能早于埋设章')
    }
    if (input.state === 'paid') {
      if (paidChapter === null || paidChapter < plantedChapter) {
        throw new InkError('INK_PROJECT_INVALID_FIELD', '伏笔回收必须填写不早于埋设章的回收章')
      }
    }
    if (input.state === 'abandoned' && (input.reason?.trim().length ?? 0) < 10) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '放弃伏笔必须填写至少 10 个字的理由')
    }
    const allowed: Record<string, string[]> = {
      planted: ['advanced', 'paid', 'abandoned'],
      advanced: ['paid', 'abandoned'],
      paid: [],
      abandoned: [],
    }
    if (existing && existing.state !== input.state) {
      if (!(allowed[existing.state] ?? []).includes(input.state)) {
        throw new InkError(
          'INK_STAGE_ILLEGAL_TRANSITION',
          `伏笔状态不能从 ${existing.state} 变为 ${input.state}`,
        )
      }
    }
    if (!existing && input.state !== 'planted' && input.state !== 'advanced') {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '新伏笔只能从 planted 或 advanced 开始')
    }
    const title = (input.title ?? existing?.title ?? '').trim()
    if (!title) throw new InkError('INK_PROJECT_INVALID_FIELD', '伏笔标题不能为空')
    const weight = Math.max(1, Math.round(input.weight ?? existing?.weight ?? 1))
    const id = existing?.id ?? randomUUID()
    if (existing) {
      handle.database.db
        .prepare(
          `UPDATE ledger_foreshadow SET code = ?, title = ?, planted_chapter = ?, planned_payoff = ?,
             paid_chapter = ?, state = ?, weight = ? WHERE project_id = ? AND id = ?`,
        )
        .run(
          code,
          title,
          plantedChapter,
          plannedPayoff,
          paidChapter,
          input.state,
          weight,
          handle.id,
          id,
        )
    } else {
      handle.database.db
        .prepare(
          `INSERT INTO ledger_foreshadow
           (id, project_id, code, title, planted_chapter, planned_payoff, paid_chapter, state, weight)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          handle.id,
          code,
          title,
          plantedChapter,
          plannedPayoff,
          paidChapter,
          input.state,
          weight,
        )
    }
    this.recordLedgerAudit(
      handle,
      root,
      paidChapter ?? plantedChapter,
      'foreshadow',
      {
        code,
        title,
        state: input.state,
        plantedChapter,
        plannedPayoff,
        paidChapter,
        weight,
        ...(input.reason ? { reason: input.reason } : {}),
      },
      existing ? 'updated' : 'created',
    )
    if (input.state === 'abandoned' || input.state === 'paid') {
      this.appendJournalNote(root, handle.id, 'ledger.foreshadow', input.reason?.trim() ?? '', {
        code,
        state: input.state,
        paidChapter,
      })
    }
    this.syncLedgerMirrors(root)
    return this.foreshadows(root).find((item) => item.code === code)!
  }

  saveLedgerEntry(rootPathInput: string, input: LedgerEntryInput): WorldLedgerOverview {
    const { root, handle } = this.handleFor(rootPathInput)
    const db = handle.database.db
    const tableName: Record<LedgerTable, string> = {
      timeline: 'ledger_timeline',
      faction: 'ledger_faction',
      power: 'ledger_power',
      item: 'ledger_item',
      address: 'ledger_address',
      taboo: 'ledger_taboo',
    }
    const tableColumns: Record<LedgerTable, string> = {
      timeline: 'chapter_no, story_time, summary, location, cast_json',
      faction: 'chapter_no, a, b, relation, since, evidence',
      power: 'chapter_no, owner, name, level, cost, limits, evidence',
      item: 'chapter_no, name, owner, state, evidence',
      address: 'chapter_no, from_entity, to_entity, term, context, evidence',
      taboo: 'scope, rule, penalty',
    }
    const id = input.id ?? randomUUID()
    if (!tableName[input.table]) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', `未知账本表：${String(input.table)}`)
    }
    const existingRow = input.id
      ? (db
          .prepare(
            `SELECT ${tableColumns[input.table]} FROM "${tableName[input.table]}" WHERE project_id = ? AND id = ?`,
          )
          .get(handle.id, id) as Record<string, unknown> | undefined)
      : undefined
    // 带 id 的纠错必须是真实存在的行；否则 UPDATE 0 行后仍写审计并返回成功，
    // 界面会以为已保存，实际账本没有任何变化。
    if (input.id && !existingRow) {
      throw new InkError('INK_PROJECT_NOT_FOUND', `账本条目不存在或已被删除：${id}`)
    }
    const fallbackText = (column: string): string =>
      existingRow && existingRow[column] !== null && existingRow[column] !== undefined
        ? String(existingRow[column])
        : ''
    const fallbackNumber = (column: string, fallback: number): number =>
      existingRow && typeof existingRow[column] === 'number'
        ? (existingRow[column] as number)
        : fallback
    const text = (field: string, max = 5000, fallback = ''): string => {
      const value = input.data[field]
      const raw =
        value === undefined
          ? fallback
          : value === null
            ? ''
            : typeof value === 'string'
              ? value
              : String(value)
      const result = raw.trim()
      if (result.length > max) {
        throw new InkError('INK_PROJECT_INVALID_FIELD', `字段 ${field} 过长`)
      }
      return result
    }
    const number = (field: string, fallback = 1): number => {
      const value = Number(input.data[field] === undefined ? fallback : input.data[field])
      if (!Number.isFinite(value) || value < 1) {
        throw new InkError('INK_PROJECT_INVALID_FIELD', `字段 ${field} 必须是正整数`)
      }
      return Math.round(value)
    }
    const cast = (field: string, fallback: string[]): string[] => {
      const value = input.data[field]
      if (value === undefined) return fallback
      return Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : []
    }
    const chapterNo = number('chapterNo', fallbackNumber('chapter_no', 1))
    db.transaction(() => {
      switch (input.table) {
        case 'timeline': {
          const row = {
            story_time: text('storyTime', 200, fallbackText('story_time')),
            summary: text('summary', 20_000, fallbackText('summary')),
            location: text('location', 500, fallbackText('location')) || null,
            cast_json: JSON.stringify(
              cast('cast', parseStringArray(existingRow ? fallbackText('cast_json') : null)),
            ),
          }
          if (!row.story_time || !row.summary) {
            throw new InkError('INK_PROJECT_INVALID_FIELD', '时间线条目必须有 storyTime/summary')
          }
          if (input.id) {
            db.prepare(
              `UPDATE ledger_timeline SET chapter_no = ?, story_time = ?, summary = ?, location = ?, cast_json = ?
               WHERE project_id = ? AND id = ?`,
            ).run(
              chapterNo,
              row.story_time,
              row.summary,
              row.location,
              row.cast_json,
              handle.id,
              id,
            )
          } else {
            const seq =
              (
                db
                  .prepare(
                    'SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_timeline WHERE project_id = ?',
                  )
                  .get(handle.id) as { seq: number }
              ).seq + 1
            db.prepare(
              `INSERT INTO ledger_timeline (id, project_id, seq, story_time, chapter_no, summary, location, cast_json)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            ).run(
              id,
              handle.id,
              seq,
              row.story_time,
              chapterNo,
              row.summary,
              row.location,
              row.cast_json,
            )
          }
          break
        }
        case 'faction': {
          const a = text('a', 5000, fallbackText('a'))
          const b = text('b', 5000, fallbackText('b'))
          const relation = text('relation', 5000, fallbackText('relation'))
          if (!a || !b || !relation) {
            throw new InkError('INK_PROJECT_INVALID_FIELD', '势力关系必须有 a/b/relation')
          }
          const since = number('since', fallbackNumber('since', chapterNo))
          const evidence = text('evidence', 20_000, fallbackText('evidence')) || null
          if (input.id) {
            db.prepare(
              `UPDATE ledger_faction SET chapter_no = ?, a = ?, b = ?, relation = ?, since = ?, evidence = ?
               WHERE project_id = ? AND id = ?`,
            ).run(chapterNo, a, b, relation, since, evidence, handle.id, id)
          } else {
            db.prepare(
              `INSERT INTO ledger_faction (id, project_id, chapter_no, a, b, relation, since, evidence)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            ).run(id, handle.id, chapterNo, a, b, relation, since, evidence)
          }
          break
        }
        case 'power': {
          const owner = text('owner', 5000, fallbackText('owner'))
          const name = text('name', 5000, fallbackText('name'))
          if (!owner || !name) {
            throw new InkError('INK_PROJECT_INVALID_FIELD', '能力条目必须有 owner/name')
          }
          const level = text('level', 200, fallbackText('level')) || null
          const cost = text('cost', 5000, fallbackText('cost')) || null
          const limits = text('limits', 5000, fallbackText('limits')) || null
          const evidence = text('evidence', 20_000, fallbackText('evidence')) || null
          if (input.id) {
            db.prepare(
              `UPDATE ledger_power SET chapter_no = ?, owner = ?, name = ?, level = ?, cost = ?, limits = ?, evidence = ?
               WHERE project_id = ? AND id = ?`,
            ).run(chapterNo, owner, name, level, cost, limits, evidence, handle.id, id)
          } else {
            db.prepare(
              `INSERT INTO ledger_power (id, project_id, chapter_no, owner, name, level, cost, limits, evidence)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            ).run(id, handle.id, chapterNo, owner, name, level, cost, limits, evidence)
          }
          break
        }
        case 'item': {
          const name = text('name', 5000, fallbackText('name'))
          const state = text('state', 5000, fallbackText('state')) || 'holding'
          if (!name || !['holding', 'destroyed', 'transferred', 'missing'].includes(state)) {
            throw new InkError('INK_PROJECT_INVALID_FIELD', '物品条目必须有 name 与合法 state')
          }
          const owner = text('owner', 5000, fallbackText('owner')) || null
          const evidence = text('evidence', 20_000, fallbackText('evidence')) || null
          if (input.id) {
            db.prepare(
              `UPDATE ledger_item SET chapter_no = ?, name = ?, owner = ?, state = ?, evidence = ?
               WHERE project_id = ? AND id = ?`,
            ).run(chapterNo, name, owner, state, evidence, handle.id, id)
          } else {
            db.prepare(
              `INSERT INTO ledger_item (id, project_id, chapter_no, name, owner, state, evidence)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
            ).run(id, handle.id, chapterNo, name, owner, state, evidence)
          }
          break
        }
        case 'address': {
          const from = text('from', 5000, fallbackText('from_entity'))
          const to = text('to', 5000, fallbackText('to_entity'))
          const term = text('term', 5000, fallbackText('term'))
          if (!from || !to || !term) {
            throw new InkError('INK_PROJECT_INVALID_FIELD', '称谓条目必须有 from/to/term')
          }
          const context = text('context', 5000, fallbackText('context')) || null
          const evidence = text('evidence', 20_000, fallbackText('evidence')) || null
          if (input.id) {
            db.prepare(
              `UPDATE ledger_address SET chapter_no = ?, from_entity = ?, to_entity = ?, term = ?, context = ?, evidence = ?
               WHERE project_id = ? AND id = ?`,
            ).run(chapterNo, from, to, term, context, evidence, handle.id, id)
          } else {
            db.prepare(
              `INSERT INTO ledger_address (id, project_id, chapter_no, from_entity, to_entity, term, context, evidence)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            ).run(id, handle.id, chapterNo, from, to, term, context, evidence)
          }
          break
        }
        case 'taboo': {
          const scope = text('scope', 5000, fallbackText('scope'))
          const rule = text('rule', 5000, fallbackText('rule'))
          if (!scope || !rule) {
            throw new InkError('INK_PROJECT_INVALID_FIELD', '禁忌条目必须有 scope/rule')
          }
          const penalty = text('penalty', 5000, fallbackText('penalty')) || null
          if (input.id) {
            db.prepare(
              'UPDATE ledger_taboo SET scope = ?, rule = ?, penalty = ? WHERE project_id = ? AND id = ?',
            ).run(scope, rule, penalty, handle.id, id)
          } else {
            db.prepare(
              'INSERT INTO ledger_taboo (id, project_id, scope, rule, penalty) VALUES (?, ?, ?, ?, ?)',
            ).run(id, handle.id, scope, rule, penalty)
          }
          break
        }
        default:
          throw new InkError('INK_PROJECT_INVALID_FIELD', `未知账本表：${String(input.table)}`)
      }
    })()
    this.recordLedgerAudit(
      handle,
      root,
      chapterNo,
      input.table,
      { id, ...input.data, ...(input.reason ? { reason: input.reason } : {}) },
      input.id ? 'updated' : 'created',
    )
    this.syncLedgerMirrors(root)
    return this.ledgerOverview(root)
  }

  private recordLedgerAudit(
    handle: ProjectHandle,
    root: string,
    chapterNo: number,
    kind: string,
    data: Record<string, unknown>,
    action: 'created' | 'updated',
  ): void {
    const at = new Date().toISOString()
    const payload = { at, kind, action, chapterNo, data }
    const auditPath = join(root, 'state', 'ledger-audit.jsonl')
    mkdirSync(dirname(auditPath), { recursive: true })
    appendFileSync(auditPath, `${JSON.stringify(payload)}\n`, 'utf8')
    const content = JSON.stringify(payload)
    handle.database.db
      .prepare(
        `INSERT INTO revision (id, project_id, chapter_no, kind, content, content_hash, parent_hash, created_at, actor)
         VALUES (?, ?, ?, 'patch', ?, ?, NULL, ?, ?)`,
      )
      .run(randomUUID(), handle.id, chapterNo, content, sha256(content), at, `human:ledger:${kind}`)
  }

  reviewDetail(rootPathInput: string, chapterNo: number): ReviewDetail | null {
    const { root } = this.handleFor(rootPathInput)
    const raw = this.readReview(root, chapterNo)
    if (!raw?.scores || typeof raw.scores !== 'object') return null
    const normalizeValues = (source: unknown): Record<string, number> =>
      Object.fromEntries(
        Object.entries(
          source && typeof source === 'object' ? (source as Record<string, unknown>) : {},
        ).map(([id, value]) => [
          id,
          typeof value === 'number'
            ? value
            : value &&
                typeof value === 'object' &&
                typeof (value as { score?: unknown }).score === 'number'
              ? (value as { score: number }).score
              : 0,
        ]),
      )
    const values = normalizeValues(raw.scores)
    const score = computeScore(chapterNo, values)
    const settings = this.projectSettings(root)
    const chapter = this.readChapter(root, chapterNo)
    const subjectHash = typeof raw.subjectHash === 'string' ? raw.subjectHash : ''
    const stale = Boolean(subjectHash && chapter.contentHash && subjectHash !== chapter.contentHash)
    const modelValues = raw.modelScores ? normalizeValues(raw.modelScores) : values
    const modelTotal = computeScore(chapterNo, modelValues).total
    const baseline = this.readRevisionBaseline(root, chapterNo)
    const revisionFresh = Boolean(
      baseline && chapter.contentHash && baseline.subjectHash === chapter.contentHash,
    )
    const overrides = reviewOverrideCodes(raw, chapter.text)
    const currentBlockingCodes = Array.isArray(raw.issues)
      ? [
          ...new Set(
            raw.issues
              .filter(
                (item): item is Record<string, unknown> =>
                  Boolean(item) && typeof item === 'object' && item.severity === 'blocking',
              )
              .map((item) => String(item.code ?? '').trim())
              .filter((code) => code.length > 0 && !overrides.has(code)),
          ),
        ]
      : []
    const revision =
      revisionFresh && baseline && !stale
        ? {
            previousScore: baseline.score,
            scoreDelta: baseline.score === null ? null : score.total - baseline.score,
            newBlockerCodes: currentBlockingCodes.filter(
              (code) => !baseline.blockingCodes.includes(code),
            ),
            touchedIssueAnchors: baseline.touchedIssueAnchors,
            capturedAt: baseline.capturedAt,
          }
        : undefined
    const blockingReasons: string[] = []
    if (score.total < settings.minScore) {
      blockingReasons.push(`总分 ${score.total} < ${settings.minScore}`)
    }
    if (score.groupA < 60) blockingReasons.push(`A 组 ${score.groupA} < 60`)
    for (const dimension of SCORE_DIMENSIONS) {
      if (dimension.source !== 'machine' && (score.dimensions[dimension.id] ?? 0) <= 0) {
        blockingReasons.push(`维度 ${dimension.id} ${dimension.name} 为 0（视为未评）`)
      }
    }
    if (currentBlockingCodes.length > 0) {
      blockingReasons.push(
        `评审仍有 ${currentBlockingCodes.length} 个 blocker：${currentBlockingCodes.join('、')}`,
      )
    }
    const styleReview = normalizeStyleReview(raw.styleReview)
    let reviewedAt: string | null = typeof raw.reviewedAt === 'string' ? raw.reviewedAt : null
    if (!reviewedAt) {
      try {
        reviewedAt = statSync(
          join(root, 'reviews', `ch${padded(chapterNo)}.review.yaml`),
        ).mtime.toISOString()
      } catch {
        reviewedAt = null
      }
    }
    return {
      chapterNo,
      total: score.total,
      groupA: score.groupA,
      groupB: score.groupB,
      groupC: score.groupC,
      machineTotal: score.machineTotal,
      dimensions: score.dimensions,
      minScore: settings.minScore,
      pass: score.total >= settings.minScore && score.groupA >= 60 && blockingReasons.length === 0,
      stale,
      subjectHash,
      reviewedAt,
      issueCount: Array.isArray(raw.issues) ? raw.issues.length : 0,
      modelTotal,
      blockingReasons,
      ...(revision ? { revision } : {}),
      ...(styleReview ? { styleReview } : {}),
    }
  }

  async archive(
    rootPathInput: string,
    chapterNo: number,
    title: string,
    text: string,
    score?: number,
  ) {
    const { root, handle } = this.handleFor(rootPathInput)
    const checkpoint = this.checkpointStatus(root)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    const receipt = await new ArchiveService(root, handle.database).archive({
      projectId: handle.id,
      chapterNo,
      title,
      content: text,
      score,
      files: this.archiveFiles(root, chapterNo),
    })
    this.traceTx(handle, handle.id, chapterNo, receipt)
    this.markStage(root, chapterNo, 'done')
    this.clearRevisionBaseline(root, chapterNo)
    if (!receipt.idempotent) this.maybeCreateCheckpoint(root, chapterNo)
    return receipt
  }

  private traceTx(
    handle: ProjectHandle,
    projectId: string,
    chapterNo: number,
    receipt: { txid: string; idempotent: boolean; committedAt: string },
  ): void {
    try {
      const trace = new TraceService(handle.database)
      const run = trace.startRun({
        projectId,
        chapterNo,
        agentId: 'engine',
        stage: 'P9',
        model: 'transaction',
      })
      trace.append(run.id, 'tx', receipt)
      trace.finishRun(run.id, 'ok')
    } catch {
      // 同上：事务审计失败不回滚归档
    }
  }

  async archiveChapter(rootPathInput: string, chapterNo: number) {
    const { root } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    if (!chapter.text.trim()) {
      throw new InkError('INK_GATE_BLOCKED', '空章节不得归档')
    }
    const contentHash = sha256(chapter.text)
    if (chapter.contentHash && chapter.contentHash !== contentHash) {
      throw new InkError(
        'INK_SCHEMA_DIGEST_MISMATCH',
        '正文文件在磁盘上被修改，索引仍是旧 hash；请先保存正文并重新评审',
      )
    }
    const stage = this.pipelineStatus(root, chapterNo).stage
    if (stage !== 'P8' && stage !== 'P9') {
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', 'P9 归档前必须先完成 P8 定稿')
    }
    const review = this.assertReviewFreshAndPassing(root, chapterNo, 'P9')
    this.assertP6Passed(root, chapterNo)
    this.assertP7Passed(root, chapterNo)
    this.assertP8Finalized(root, chapterNo)
    const report = this.submitStage(root, chapterNo, 'P9', chapter.text)
    if (!report.pass) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `P9 门控未通过：${report.blocking.map((finding) => finding.code).join(', ')}`,
        report,
      )
    }
    const receipt = await this.archive(
      root,
      chapterNo,
      chapter.title,
      chapter.text,
      review.total ?? chapter.score ?? undefined,
    )
    this.markStage(root, chapterNo, 'done')
    this.clearRevisionBaseline(root, chapterNo)
    return receipt
  }

  runs(rootPathInput: string): TraceRun[] {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).listRuns(handle.id)
  }

  events(rootPathInput: string, runId: string): TraceEvent[] {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).events(runId)
  }

  traceDetail(rootPathInput: string, runId: string): TraceRunDetail {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).detail(runId)
  }

  eventsSince(rootPathInput: string, since: number, limit = 500): TraceEvent[] {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT e.seq, e.run_id, e.trace_id, e.at, e.kind, e.payload_json
         FROM run_event e JOIN run r ON r.id = e.run_id
         WHERE r.project_id = ? AND e.seq > ?
         ORDER BY e.seq LIMIT ?`,
      )
      .all(handle.id, since, limit) as Array<{
      seq: number
      run_id: string
      trace_id: string
      at: string
      kind: RunEvent['kind']
      payload_json: string
    }>
    return rows.map((row) => ({
      seq: row.seq,
      runId: row.run_id,
      traceId: row.trace_id,
      at: row.at,
      kind: row.kind,
      payload: JSON.parse(row.payload_json) as unknown,
    }))
  }

  replay(rootPathInput: string, runId: string): string {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).replay(runId)
  }

  fork(rootPathInput: string, runId: string, atSeq: number): string {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).fork(runId, atSeq)
  }

  traceReport(rootPathInput: string, runId: string): string {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).report(runId)
  }

  verifyTrace(
    rootPathInput: string,
    runId: string,
  ): { trace: boolean; sequence: boolean; transaction: boolean; error?: string } {
    const { root, handle } = this.handleFor(rootPathInput)
    const trace = new TraceService(handle.database)
    let traceOk = true
    let sequenceOk = true
    let transactionOk = true
    let error: string | undefined
    try {
      trace.assertInvariant(runId)
    } catch (cause) {
      traceOk = false
      error = cause instanceof Error ? cause.message : String(cause)
    }
    try {
      trace.assertSequence()
    } catch (cause) {
      sequenceOk = false
      error = error ?? (cause instanceof Error ? cause.message : String(cause))
    }
    try {
      const txEvent = trace
        .events(runId)
        .filter((event) => event.kind === 'tx')
        .at(-1)
      const txid = (txEvent?.payload as { txid?: unknown } | undefined)?.txid
      if (typeof txid === 'string' && txid) {
        const row = handle.database.db
          .prepare('SELECT state, manifest_json FROM journal WHERE txid = ? AND project_id = ?')
          .get(txid, handle.id) as { state: string; manifest_json: string } | undefined
        if (!row) {
          transactionOk = false
          error = error ?? `INV-TX 缺少 journal：${txid}`
        } else if (row.state !== 'committed') {
          transactionOk = false
          error = error ?? `INV-TX journal 状态为 ${row.state}：${txid}`
        } else {
          const manifest = parseJsonObject(row.manifest_json)
          const files = Array.isArray(manifest.files) ? manifest.files : []
          // 同一章重新归档后，旧事务的章节文件已被新版本覆盖。
          // 旧事务只校验 journal 状态；文件 hash 只对每章最新归档事务校验。
          const runRow = handle.database.db
            .prepare('SELECT chapter_no FROM run WHERE id = ?')
            .get(runId) as { chapter_no: number | null } | undefined
          const chapterNo = runRow?.chapter_no
          let superseded = false
          if (typeof chapterNo === 'number') {
            const latest = handle.database.db
              .prepare(
                `SELECT txid FROM archive_digest
                 WHERE project_id = ? AND chapter_no = ?
                 ORDER BY created_at DESC, rowid DESC LIMIT 1`,
              )
              .get(handle.id, chapterNo) as { txid: string } | undefined
            superseded = Boolean(latest?.txid && latest.txid !== txid)
          }
          // 八类账本聚合文件与 state/ledger.yaml 会被后续章节继续更新；
          // 账本 delta、评审/机检/摘要/交接/章卡可在人工修复中重新生成；
          // 归档是幂等的，同正文重新归档不会产生新事务。历史事务追溯只校验
          // 章节正文；其余文件在事务 staging/readback 阶段已逐文件校验。
          const immutableTransactionFile = (path: string): boolean =>
            /^chapters\/chapter-\d{3,}\.md$/u.test(path)
          if (!superseded) {
            for (const item of files) {
              if (!item || typeof item !== 'object') continue
              const file = item as { path?: unknown; hash?: unknown }
              if (typeof file.path !== 'string' || typeof file.hash !== 'string') continue
              if (!immutableTransactionFile(file.path)) continue
              const absolute = join(root, file.path)
              if (!existsSync(absolute) || sha256(readFileSync(absolute, 'utf8')) !== file.hash) {
                transactionOk = false
                error = error ?? `INV-TX 文件与 manifest 不一致：${file.path}`
                break
              }
            }
          }
        }
      }
    } catch (cause) {
      transactionOk = false
      error = error ?? (cause instanceof Error ? cause.message : String(cause))
    }
    return { trace: traceOk, sequence: sequenceOk, transaction: transactionOk, error }
  }

  traceStart(
    rootPathInput: string,
    input: {
      projectId?: string | null
      chapterNo?: number | null
      agentId: string
      stage?: string | null
      model: string
    },
  ): TraceRun {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).startRun(input)
  }

  traceAppend(rootPathInput: string, runId: string, kind: RunEvent['kind'], payload: unknown) {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).append(runId, kind, payload)
  }

  traceRequest(
    rootPathInput: string,
    runId: string,
    request: {
      messages: Array<{ role: 'system' | 'user' | 'assistant' | 'tool'; content: string }>
      model?: string
      temperature?: number
      maxOutputTokens?: number
      context_meta?: unknown
      stream?: boolean
      thinking?: unknown
      purpose?: string
    },
  ): void {
    const { handle } = this.handleFor(rootPathInput)
    new TraceService(handle.database).appendRequest(runId, request)
  }

  traceFinish(
    rootPathInput: string,
    runId: string,
    status: 'ok' | 'failed' | 'aborted',
    usage?: { tokensIn?: number; tokensOut?: number; cacheHitTokens?: number; costCents?: number },
  ): void {
    const { handle } = this.handleFor(rootPathInput)
    new TraceService(handle.database).finishRun(runId, status, usage)
  }

  /** 本章某 Agent 已实际消耗的输出 token，用于执行 Agent YAML 的硬上限。 */
  agentTokensUsed(rootPathInput: string, chapterNo: number, agentId: string): number {
    const { handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare(
        `SELECT COALESCE(SUM(tokens_out), 0) AS total
         FROM run WHERE project_id = ? AND chapter_no = ? AND agent_id = ?`,
      )
      .get(handle.id, chapterNo, agentId) as { total: number }
    return Number(row.total) || 0
  }

  traceRetargetModel(rootPathInput: string, runId: string, model: string): void {
    const { handle } = this.handleFor(rootPathInput)
    new TraceService(handle.database).retargetModel(runId, model)
  }

  projectIdForRun(runId: string): string | undefined {
    for (const root of this.shelfRoots()) {
      try {
        const { handle } = this.handleFor(root)
        const row = handle.database.db
          .prepare('SELECT project_id FROM run WHERE id = ?')
          .get(runId) as { project_id: string | null } | undefined
        if (row?.project_id) return row.project_id
      } catch {
        continue
      }
    }
    return undefined
  }

  traceReplayRequest(
    rootPathInput: string,
    runId: string,
    atSeq?: number,
  ): {
    run: TraceRun
    messages: Array<{ role: 'system' | 'user' | 'assistant' | 'tool'; content: string }>
    model?: string
    temperature?: number
    maxOutputTokens?: number
    stream?: boolean
    thinking?: unknown
    purpose?: string
  } {
    const { handle } = this.handleFor(rootPathInput)
    const trace = new TraceService(handle.database)
    const run = trace.getRun(runId)
    if (!run) throw new InkError('INK_PROJECT_NOT_FOUND', `run 不存在：${runId}`)
    const events = trace.events(runId).filter((event) => atSeq === undefined || event.seq <= atSeq)
    const requestIndex = events.findLastIndex(
      (event) =>
        event.kind === 'inject' && (event.payload as { kind?: string })?.kind === 'request',
    )
    const scoped = requestIndex >= 0 ? events.slice(0, requestIndex + 1) : events
    const messages: Array<{ role: 'system' | 'user' | 'assistant' | 'tool'; content: string }> = []
    for (const event of scoped) {
      if (
        event.kind === 'system' ||
        event.kind === 'user' ||
        event.kind === 'assistant' ||
        event.kind === 'tool'
      ) {
        const content = (event.payload as { content?: string } | undefined)?.content
        if (typeof content === 'string' && content.length > 0) {
          messages.push({ role: event.kind, content })
        }
      }
    }
    const requestEvent = scoped.filter((event) => event.kind === 'inject').at(-1)
    const meta = requestEvent?.payload as
      | {
          model?: string
          temperature?: number
          maxOutputTokens?: number
          stream?: boolean
          thinking?: unknown
          purpose?: string
        }
      | undefined
    return {
      run,
      messages,
      model: meta?.model ?? run.model,
      temperature: meta?.temperature,
      maxOutputTokens: meta?.maxOutputTokens,
      stream: meta?.stream,
      thinking: meta?.thinking,
      ...(meta?.purpose ? { purpose: meta.purpose } : {}),
    }
  }

  projectSettings(rootPathInput: string): ProjectSettings {
    const { handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare('SELECT words_min, words_max, min_score, budget_cents FROM project WHERE id = ?')
      .get(handle.id) as
      { words_min: number; words_max: number; min_score: number; budget_cents: number } | undefined
    if (!row) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${handle.id}`)
    return {
      wordsMin: row.words_min,
      wordsMax: row.words_max,
      minScore: row.min_score,
      budgetCents: row.budget_cents,
    }
  }

  checkpointSettings(rootPathInput: string): CheckpointSettings {
    const { root } = this.handleFor(rootPathInput)
    const raw = readYamlObject(join(root, 'state', 'checkpoint-settings.yaml'))
    const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : true
    const rawEvery = Number(raw?.every ?? 10)
    const every = Number.isInteger(rawEvery) && rawEvery >= 1 && rawEvery <= 100 ? rawEvery : 10
    return { enabled, every }
  }

  saveCheckpointSettings(rootPathInput: string, settings: CheckpointSettings): CheckpointSettings {
    const { root } = this.handleFor(rootPathInput)
    if (!Number.isInteger(settings.every) || settings.every < 1 || settings.every > 100) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', 'G-C 间隔必须是 1–100 的整数')
    }
    this.writeYaml(root, 'state', 'checkpoint-settings.yaml', {
      schema: 'inkcube/checkpoint-settings@1',
      enabled: settings.enabled,
      every: settings.every,
    })
    return { enabled: settings.enabled, every: settings.every }
  }

  checkpointStatus(rootPathInput: string): CheckpointStatus {
    const { root, handle } = this.handleFor(rootPathInput)
    const settings = this.checkpointSettings(root)
    const archivedChapters = this.archivedCount(handle)
    const raw = readYamlObject(join(root, 'state', 'checkpoint.yaml'))
    const pending = settings.enabled && Boolean(raw) && typeof raw?.passedAt !== 'string'
    return {
      ...settings,
      pending,
      chapterNo: typeof raw?.chapterNo === 'number' ? raw.chapterNo : null,
      archivedChapters,
      createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : undefined,
      passedAt: typeof raw?.passedAt === 'string' ? raw.passedAt : undefined,
      note: typeof raw?.note === 'string' ? raw.note : undefined,
    }
  }

  passCheckpoint(rootPathInput: string, note?: string): CheckpointStatus {
    const { root } = this.handleFor(rootPathInput)
    const current = this.checkpointStatus(root)
    if (!current.pending) return current
    const raw = readYamlObject(join(root, 'state', 'checkpoint.yaml')) ?? {}
    this.writeYaml(root, 'state', 'checkpoint.yaml', {
      schema: 'inkcube/checkpoint@1',
      chapterNo: raw.chapterNo ?? current.chapterNo ?? 0,
      archivedChapters: raw.archivedChapters ?? current.archivedChapters,
      createdAt: raw.createdAt ?? new Date().toISOString(),
      passedAt: new Date().toISOString(),
      note: note?.trim() || String(raw.note ?? ''),
    })
    return this.checkpointStatus(root)
  }

  checkpointSample(rootPathInput: string, chapterNo: number): CheckpointSample {
    const { root, handle } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    const summary = readYamlObject(join(root, 'summary', `ch${padded(chapterNo)}.card.yaml`))
    const handoff = readYamlObject(join(root, 'handoff', `ch${padded(chapterNo)}.yaml`))
    const counts = handle.database.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM ledger_entity WHERE project_id = ?) AS entities,
           (SELECT COUNT(*) FROM ledger_foreshadow WHERE project_id = ?) AS foreshadows,
           (SELECT COUNT(*) FROM ledger_timeline WHERE project_id = ?) AS timeline,
           (SELECT COUNT(*) FROM ledger_item WHERE project_id = ?) AS items`,
      )
      .get(handle.id, handle.id, handle.id, handle.id) as {
      entities: number
      foreshadows: number
      timeline: number
      items: number
    }
    const gateRow = handle.database.db
      .prepare(
        `SELECT pass, blocking_json, advisory_json FROM gate_result
         WHERE project_id = ? AND chapter_no = ?
         ORDER BY evaluated_at DESC, rowid DESC LIMIT 1`,
      )
      .get(handle.id, chapterNo) as
      { pass: number; blocking_json: string; advisory_json: string } | undefined
    const countJson = (value: string): number => {
      const parsed = parseJsonValue(value)
      return Array.isArray(parsed) ? parsed.length : 0
    }
    return {
      chapterNo,
      title: chapter.title,
      status: chapter.status,
      score: chapter.score,
      wordCount: chapter.wordCount,
      summary,
      handoff,
      entities: counts.entities,
      foreshadows: counts.foreshadows,
      timeline: counts.timeline,
      items: counts.items,
      gate: gateRow
        ? {
            pass: Boolean(gateRow.pass),
            blocking: countJson(gateRow.blocking_json),
            advisory: countJson(gateRow.advisory_json),
          }
        : null,
    }
  }

  private archivedCount(handle: ProjectHandle): number {
    const row = handle.database.db
      .prepare("SELECT COUNT(*) AS count FROM chapter WHERE project_id = ? AND status = 'done'")
      .get(handle.id) as { count: number }
    return row.count
  }

  private maybeCreateCheckpoint(root: string, chapterNo: number): void {
    const settings = this.checkpointSettings(root)
    if (!settings.enabled) return
    const { handle } = this.handleFor(root)
    const archivedChapters = this.archivedCount(handle)
    if (archivedChapters === 0 || archivedChapters % settings.every !== 0) return
    this.writeYaml(root, 'state', 'checkpoint.yaml', {
      schema: 'inkcube/checkpoint@1',
      chapterNo,
      archivedChapters,
      createdAt: new Date().toISOString(),
      passedAt: null,
    })
  }

  costService(rootPathInput: string, budgets: CostBudgets, persist = true): CostService {
    const { handle } = this.handleFor(rootPathInput)
    return new CostService(handle.database, budgets, { persist })
  }

  recordCost(
    rootPathInput: string,
    entry: {
      agentId: string
      model: string
      tokensIn: number
      tokensOut: number
      cacheHitTokens?: number
      costCents: number
    },
  ): void {
    const { handle } = this.handleFor(rootPathInput)
    handle.database.db
      .prepare(
        `INSERT INTO cost_ledger
         (id, project_id, day, agent_id, model, tokens_in, tokens_out, cache_hit_tokens, cost_cents, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        handle.id,
        new Date().toISOString().slice(0, 10),
        entry.agentId,
        entry.model,
        entry.tokensIn,
        entry.tokensOut,
        entry.cacheHitTokens ?? 0,
        Math.round(entry.costCents),
        new Date().toISOString(),
      )
  }

  /** 某章已记录的真实成本（含失败/截断调用）；用于夜航异常结算。 */
  chapterCostCents(rootPathInput: string, chapterNo: number): number {
    const { handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare(
        'SELECT COALESCE(SUM(cost_cents), 0) AS total FROM run WHERE project_id = ? AND chapter_no = ?',
      )
      .get(handle.id, chapterNo) as { total: number }
    return Number(row.total) || 0
  }

  costSummary(rootPathInput: string): CostSummary {
    const { root, handle } = this.handleFor(rootPathInput)
    const settings = this.projectSettings(root)
    const totals = handle.database.db
      .prepare(
        `SELECT COALESCE(SUM(cost_cents), 0) AS total,
                COALESCE(SUM(tokens_in), 0) AS tokens_in,
                COALESCE(SUM(tokens_out), 0) AS tokens_out,
                COALESCE(SUM(cache_hit_tokens), 0) AS cache_hit_tokens
         FROM cost_ledger WHERE project_id = ?`,
      )
      .get(handle.id) as {
      total: number
      tokens_in: number
      tokens_out: number
      cache_hit_tokens: number
    }
    const today = handle.database.db
      .prepare(
        `SELECT COALESCE(SUM(cost_cents), 0) AS total FROM cost_ledger
         WHERE project_id = ? AND day = ?`,
      )
      .get(handle.id, new Date().toISOString().slice(0, 10)) as { total: number }
    const chapterRows = handle.database.db
      .prepare(
        `SELECT chapter_no, SUM(cost_cents) AS cost, SUM(tokens_in) AS tokens_in,
                SUM(tokens_out) AS tokens_out
         FROM run WHERE project_id = ? AND chapter_no IS NOT NULL
         GROUP BY chapter_no ORDER BY chapter_no`,
      )
      .all(handle.id) as Array<{
      chapter_no: number
      cost: number
      tokens_in: number
      tokens_out: number
    }>
    return {
      projectCents: totals.total,
      todayCents: today.total,
      totalCents: totals.total,
      tokensIn: totals.tokens_in,
      tokensOut: totals.tokens_out,
      cacheHitTokens: totals.cache_hit_tokens,
      chapterUsage: chapterRows.map((row) => ({
        chapterNo: row.chapter_no,
        costCents: row.cost,
        tokensIn: row.tokens_in,
        tokensOut: row.tokens_out,
      })),
      budgetCents: settings.budgetCents,
    }
  }

  /**
   * 跨项目当日成本合计。
   *
   * `dayBudgetCents` 是应用级硬上限，不是每本书各一份；多项目并行时
   * 必须把所有已登记项目的 cost_ledger 加起来，否则每本书都能刷满日预算。
   */
  globalTodayCostCents(day = new Date().toISOString().slice(0, 10)): number {
    const seen = new Set<string>()
    let total = 0
    for (const root of this.shelfRoots()) {
      const resolved = resolve(root)
      if (seen.has(resolved)) continue
      seen.add(resolved)
      try {
        total += this.projects.costTotal(resolved, day)
      } catch (error) {
        console.error('[inkcube] global cost skipped:', root, error)
      }
    }
    return total
  }

  search(rootPathInput: string, query: string, limit = 30): SearchHit[] {
    const { root } = this.handleFor(rootPathInput)
    return searchProject(root, query, { limit })
  }

  qualityReport(rootPathInput: string): string {
    const { root, handle } = this.handleFor(rootPathInput)
    const project = this.projects.summary(root)
    const rows = this.quality(root)
    const details = Object.fromEntries(
      rows.map((row) => {
        const detail = this.reviewDetail(root, row.chapterNo)
        return [row.chapterNo, detail && !detail.stale ? detail : null]
      }),
    )
    const issues: QualityReportIssue[] = []
    const seen = new Set<string>()
    const pushIssue = (
      chapterNo: number,
      code: unknown,
      severity: unknown,
      message: unknown,
    ): void => {
      const normalized = {
        chapterNo,
        code: String(code ?? 'R-X-00'),
        severity: String(severity ?? 'advisory'),
        message: String(message ?? ''),
      }
      const key = `${normalized.chapterNo}:${normalized.code}:${normalized.message}`
      if (seen.has(key)) return
      seen.add(key)
      issues.push(normalized)
    }
    for (const row of rows) {
      // 质量报告不能只看 review.yaml：P6/P7/P8 的机检与语义门控可能
      // 由后台生成链路写入 gate_result，同样属于“未解决 issue”。
      // 每个阶段只取最新一条，避免 P4 通过报告盖掉 P3/P5 的字数阻断。
      for (const gateRow of this.latestGateRows(handle, row.chapterNo)) {
        for (const item of [
          ...parseJsonArray(gateRow.blocking_json),
          ...parseJsonArray(gateRow.advisory_json),
        ]) {
          if (!item || typeof item !== 'object') continue
          const finding = item as { code?: unknown; severity?: unknown; message?: unknown }
          pushIssue(row.chapterNo, finding.code, finding.severity, finding.message)
        }
      }
      const review = this.readReview(root, row.chapterNo)
      const chapter = this.readChapter(root, row.chapterNo)
      const reviewHash = typeof review?.subjectHash === 'string' ? review.subjectHash : ''
      if (reviewHash && chapter.contentHash && reviewHash !== chapter.contentHash) continue
      const overrides = reviewOverrideCodes(review, chapter.text)
      const reviewItems = Array.isArray(review?.issues) ? review.issues : []
      for (const item of reviewItems) {
        if (!item || typeof item !== 'object') continue
        const issue = item as { code?: unknown; severity?: unknown; message?: unknown }
        if (overrides.has(String(issue.code ?? ''))) continue
        pushIssue(row.chapterNo, issue.code, issue.severity, issue.message)
      }
    }
    const currentChapter = this.nextChapterNo(root)
    const overdue = collectForeshadowFocus(this.foreshadows(root), currentChapter).overdue.map(
      (item) => ({
        id: item.code,
        title: item.title,
        dueChapter: foreshadowDueChapter(item),
        currentChapter,
      }),
    )
    return buildQualityReport({
      project,
      rows,
      details,
      issues,
      overdue,
      minScore: this.projectSettings(root).minScore,
    })
  }

  /**
   * 数据库维护：完整性校验 + 外键校验 + VACUUM 压缩。
   * 返回真实检查结果，失败不伪造 ok。
   */
  maintain(rootPathInput: string): {
    projectId: string
    integrity: string
    foreignKeys: number
    tables: number
    sizeBytes: number
    durationMs: number
  } {
    const { root, handle } = this.handleFor(rootPathInput)
    const started = Date.now()
    const integrity = String(handle.database.db.pragma('integrity_check', { simple: true }))
    const foreignKeys = (handle.database.db.pragma('foreign_key_check') as unknown[]).length
    const tables = Number(
      (
        handle.database.db
          .prepare(
            "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
          )
          .get() as { count: number }
      ).count,
    )
    handle.database.db.exec('VACUUM')
    return {
      projectId: handle.id,
      integrity,
      foreignKeys,
      tables,
      sizeBytes: statSync(join(root, 'inkcube.db')).size,
      durationMs: Date.now() - started,
    }
  }

  /**
   * 每日首次启动备份：同一天已有快照则跳过，避免每次启动重复写盘。
   * 返回新备份路径；当天已备份或无需备份时返回 null。
   */
  backupIfDue(rootPathInput: string, destinationDir?: string, retain = 7): string | null {
    const { root, handle } = this.handleFor(rootPathInput)
    const dir = destinationDir ?? join(root, 'backups')
    const day = new Date().toISOString().slice(0, 10)
    const label = handle.id.slice(0, 8)
    if (existsSync(dir)) {
      if (
        readdirSync(dir).some(
          (name) =>
            name.startsWith(`inkcube-${day}`) &&
            name.includes(`-${label}-`) &&
            name.endsWith('.db'),
        )
      ) {
        return null
      }
    }
    return this.backup(root, destinationDir, retain, label)
  }

  /**
   * 项目级数据库备份：VACUUM INTO 生成一致性快照，保留最近 retain 份。
   * 正文文件仍在 chapters/，备份目录由调用方决定（默认 backups/）。
   */
  backup(rootPathInput: string, destinationDir?: string, retain = 5, label = ''): string {
    const { root, handle } = this.handleFor(rootPathInput)
    const dir = destinationDir ?? join(root, 'backups')
    mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const target = join(
      dir,
      `inkcube-${stamp}${label ? `-${label}` : ''}-${process.hrtime.bigint()}-${randomUUID().slice(0, 8)}.db`,
    )
    const temporary = `${target}.tmp`
    try {
      // 先写 .tmp：VACUUM 中断留下半成品时，backupIfDue 不会把它当成当天有效备份。
      handle.database.db.prepare('VACUUM INTO ?').run(temporary)
      if (!existsSync(temporary) || statSync(temporary).size === 0) {
        throw new InkError('INK_SCHEMA_PARSE_FAILED', '数据库备份为空')
      }
      renameSync(temporary, target)
    } catch (error) {
      rmSync(temporary, { force: true })
      throw error
    }
    if (retain > 0) {
      const marker = label ? `-${label}-` : undefined
      const backups = readdirSync(dir)
        // 共享备份目录里必须只轮转当前项目，不能把别的书一起删掉。
        .filter(
          (name) =>
            /^inkcube-.*\.db$/u.test(name) && (marker === undefined || name.includes(marker)),
        )
        .map((name) => {
          const path = join(dir, name)
          return { name, mtime: statSync(path).mtimeMs }
        })
        .sort((left, right) => left.mtime - right.mtime || left.name.localeCompare(right.name))
      for (const item of backups.slice(0, Math.max(0, backups.length - retain))) {
        rmSync(join(dir, item.name), { force: true })
      }
    }
    return target
  }

  savePlan(rootPathInput: string, chapterNo: number, plan: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'plans', `ch${padded(chapterNo)}.chapter.yaml`, plan)
  }

  readChapterPlan(rootPathInput: string, chapterNo: number): ChapterPlanInput | null {
    const { root } = this.handleFor(rootPathInput)
    const path = join(root, 'plans', `ch${padded(chapterNo)}.chapter.yaml`)
    const raw = readYamlObject(path) as Partial<ChapterPlanInput> | null
    if (!raw) return null
    return {
      title: String(raw.title ?? ''),
      pov: String(raw.pov ?? ''),
      goal: String(raw.goal ?? ''),
      obstacle: String(raw.obstacle ?? ''),
      hook: String(raw.hook ?? ''),
      beats: Array.isArray(raw.beats)
        ? raw.beats.map((beat) => ({
            goal: String(beat.goal ?? ''),
            obstacle: String(beat.obstacle ?? ''),
            turn: String(beat.turn ?? ''),
          }))
        : [],
      wordTarget:
        raw.wordTarget &&
        typeof raw.wordTarget === 'object' &&
        typeof raw.wordTarget.min === 'number' &&
        typeof raw.wordTarget.max === 'number'
          ? { min: raw.wordTarget.min, max: raw.wordTarget.max }
          : undefined,
      // 旧章卡没有来源标记：按项目设置处理，避免模型缩窄区间后
      // 继续覆盖用户在设置页看到的字数合同。
      wordTargetSource: raw.wordTargetSource === 'manual' ? 'manual' : 'project',
    }
  }

  saveChapterPlan(rootPathInput: string, chapterNo: number, plan: ChapterPlanInput): void {
    if (!plan.title.trim()) throw new InkError('INK_PROJECT_INVALID_FIELD', '章卡标题不能为空')
    if (plan.beats.length < 5 || plan.beats.length > 8) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '章卡节拍必须 5–8 个')
    }
    if (
      plan.beats.some((beat) => !beat.goal.trim() || !beat.obstacle.trim() || !beat.turn.trim())
    ) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '节拍 goal/obstacle/turn 不能为空')
    }
    if (
      plan.wordTarget &&
      (!Number.isInteger(plan.wordTarget.min) ||
        !Number.isInteger(plan.wordTarget.max) ||
        plan.wordTarget.min < 1 ||
        plan.wordTarget.max > 60_000 ||
        plan.wordTarget.min >= plan.wordTarget.max)
    ) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        '章卡目标字数必须为正整数、最大值 ≤60000 且最小值小于最大值',
      )
    }
    const projectSettings = this.projectSettings(rootPathInput)
    // 章卡表的显式保存默认视为作者手动设置；蓝图/生成链必须显式传
    // project，才能保证自动卡跟随项目字数区间。
    const wordTargetSource = plan.wordTargetSource ?? 'manual'
    const wordTarget =
      wordTargetSource === 'manual' && plan.wordTarget
        ? plan.wordTarget
        : { min: projectSettings.wordsMin, max: projectSettings.wordsMax }
    this.savePlan(rootPathInput, chapterNo, {
      title: plan.title.trim(),
      pov: plan.pov?.trim() ?? '',
      goal: plan.goal?.trim() ?? '',
      obstacle: plan.obstacle?.trim() ?? '',
      hook: plan.hook?.trim() ?? '',
      beats: plan.beats.map((beat) => ({
        goal: beat.goal.trim(),
        obstacle: beat.obstacle.trim(),
        turn: beat.turn.trim(),
      })),
      wordTarget,
      wordTargetSource,
    })
    this.savePlannedChapter(rootPathInput, chapterNo, plan.title.trim())
  }

  saveNightRunReport(rootPathInput: string, report: NightRunReport): string {
    const { root } = this.handleFor(rootPathInput)
    const path = join(
      root,
      'state',
      `nightrun-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    )
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    return path
  }

  saveWorldPlan(rootPathInput: string, chapterNo: number, plan: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'plans', `ch${padded(chapterNo)}.world.yaml`, plan)
  }

  readWorldPlan(rootPathInput: string, chapterNo: number): Record<string, unknown> | null {
    const { root } = this.handleFor(rootPathInput)
    return readYamlObject(join(root, 'plans', `ch${padded(chapterNo)}.world.yaml`))
  }

  readSummary(
    rootPathInput: string,
    chapterNo: number,
  ): { summary: Record<string, unknown>; handoff: Record<string, unknown> } | null {
    const { root } = this.handleFor(rootPathInput)
    const summary = readYamlObject(join(root, 'summary', `ch${padded(chapterNo)}.card.yaml`))
    if (!summary) return null
    const handoff = readYamlObject(join(root, 'handoff', `ch${padded(chapterNo)}.yaml`)) ?? {}
    return { summary, handoff }
  }

  saveCheck(rootPathInput: string, chapterNo: number, check: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'checks', `ch${padded(chapterNo)}.check.yaml`, check)
  }

  readCheck(rootPathInput: string, chapterNo: number): Record<string, unknown> | null {
    const { root } = this.handleFor(rootPathInput)
    return readYamlObject(join(root, 'checks', `ch${padded(chapterNo)}.check.yaml`))
  }

  /**
   * P4 评审必须与当前正文逐字绑定、分数/阻断达标，并且 P4 门控已经真实通过。
   *
   * 旧实现只在 `reviewHash && reviewHash !== subjectHash` 时拒绝：缺少
   * subjectHash 的旧评审、或手工写入的无效评审可以绕过快照守卫；P5 修订后
   * 也可能靠旧评审直接进入 P6/P7。这里统一补齐缺失 hash、阻断项和 P4 门控结果。
   */
  assertReviewFreshAndPassing(
    rootPathInput: string,
    chapterNo: number,
    target: Stage = 'P6',
  ): ReviewDetail {
    const { handle } = this.handleFor(rootPathInput)
    const subjectHash = this.verifyChapterHash(rootPathInput, chapterNo)
    const review = this.reviewDetail(rootPathInput, chapterNo)
    if (!review) {
      throw new InkError(
        'INK_SCORE_BELOW_THRESHOLD',
        `进入 ${target} 前必须先完成 P4 评审；请先运行 P4 评审或定向修订`,
      )
    }
    const rawReview = this.readReview(rootPathInput, chapterNo)
    const reviewHash =
      typeof rawReview?.subjectHash === 'string' ? rawReview.subjectHash.trim() : ''
    if (!reviewHash) {
      throw new InkError(
        'INK_SCHEMA_DIGEST_MISMATCH',
        `P4 评审缺少正文快照绑定；请先重新评审 P4，再进入 ${target}`,
        { target, subjectHash },
      )
    }
    if (reviewHash !== subjectHash) {
      throw new InkError(
        'INK_SCHEMA_DIGEST_MISMATCH',
        `正文在 P4 评审后已变化；请先重新评审 P4，再进入 ${target}`,
        { target, reviewHash, subjectHash },
      )
    }
    if (!review.pass) {
      const reasons = (review.blockingReasons ?? []).slice(0, 4).join('；')
      throw new InkError(
        'INK_SCORE_BELOW_THRESHOLD',
        `进入 ${target} 前必须先通过 P4 评审门槛${
          reasons ? `：${reasons}` : ''
        }；请先运行 P4 评审或定向修订`,
      )
    }
    // P4 门控（PG-07/PG-09/PG-14）必须真实通过：reviewDetail.pass 只覆盖分数与
    // blocker，不覆盖阅读证明、严格风格等门控结论；没有门控记录不能当通过。
    const p4Gate = this.latestGateResult(handle, chapterNo, 'P4')
    if (!p4Gate || !p4Gate.pass) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `进入 ${target} 前必须先通过 P4 门控；请先重新评审 P4 并处理阻断`,
      )
    }
    // P5 修订后的正文若带有最新修订基线，回归门控（PG-08）必须已通过；
    // pipeline 会按阶段记录 P5 gate_result，人工复审则把 P5 合并进 P4 门控结果。
    const baseline = this.readRevisionBaseline(rootPathInput, chapterNo)
    if (baseline?.subjectHash === subjectHash) {
      const p5Gate = this.latestGateResult(handle, chapterNo, 'P5')
      // 只有比当前 P4 通过记录更新的 P5 失败才代表“复审后回归仍失败”；
      // 人工 P4 复审会把 P5 回归合并进 P4 门控，旧的 P5 失败记录应被覆盖。
      if (p5Gate && p5Gate.rowid > p4Gate.rowid && !p5Gate.pass) {
        throw new InkError(
          'INK_GATE_BLOCKED',
          `P5 修订回归门控未通过；请先重新评审 P4 并处理阻断，再进入 ${target}`,
        )
      }
    }
    return review
  }

  /** P7+ 的前置不变式：账本 delta 必须存在、绑定当前正文，且 P7 门控已通过。 */
  assertP7Passed(rootPathInput: string, chapterNo: number): void {
    const { root, handle } = this.handleFor(rootPathInput)
    const subjectHash = this.verifyChapterHash(rootPathInput, chapterNo)
    const delta = readYamlObject(join(root, 'ledger', `ch${padded(chapterNo)}.delta.yaml`))
    if (!delta) {
      throw new InkError('INK_PROOF_MISSING', '缺少 P7 账本 delta 产物；请先运行 P7 账本同步')
    }
    const deltaHash = typeof delta.subjectHash === 'string' ? delta.subjectHash.trim() : ''
    if (!deltaHash || deltaHash !== subjectHash) {
      throw new InkError(
        'INK_SCHEMA_DIGEST_MISMATCH',
        'P7 账本 delta 与当前正文不一致；请先重新运行 P7 账本同步',
        { deltaHash, subjectHash },
      )
    }
    const p7Gate = this.latestGateResult(handle, chapterNo, 'P7')
    if (!p7Gate || !p7Gate.pass) {
      throw new InkError('INK_GATE_BLOCKED', 'P7 账本同步尚未通过 PG-12 门控；请先完成 P7 账本同步')
    }
  }

  private latestGateResult(
    handle: ProjectHandle,
    chapterNo: number,
    stage: PipelineStage,
  ): { pass: boolean; evaluatedAt: string; rowid: number } | null {
    const row = handle.database.db
      .prepare(
        `SELECT rowid, pass, evaluated_at FROM gate_result
         WHERE project_id = ? AND chapter_no = ? AND stage = ?
         ORDER BY evaluated_at DESC, rowid DESC LIMIT 1`,
      )
      .get(handle.id, chapterNo, stage) as
      { rowid: number; pass: number; evaluated_at: string } | undefined
    return row ? { rowid: row.rowid, pass: Boolean(row.pass), evaluatedAt: row.evaluated_at } : null
  }

  /** 手动推进阶段也必须遵守门控链：不能绕过 P4 复审 / P6 校验 / P7 同步。 */
  private assertStageAdvanceAllowed(
    rootPathInput: string,
    chapterNo: number,
    from: Stage,
    to: Stage,
  ): void {
    if (STAGE_INDEX[to] <= STAGE_INDEX[from]) return
    if (to === 'P6' || to === 'P7' || to === 'P8' || to === 'P9') {
      this.assertReviewFreshAndPassing(rootPathInput, chapterNo, to)
    }
    if (to === 'P7' || to === 'P8' || to === 'P9') {
      this.assertP6Passed(rootPathInput, chapterNo)
    }
    if (to === 'P8' || to === 'P9') {
      this.assertP7Passed(rootPathInput, chapterNo)
    }
    if (to === 'P9') {
      this.assertP8Finalized(rootPathInput, chapterNo)
    }
  }

  /** P9 归档前必须存在绑定当前正文的 P8 定稿产物，且 P8 门控已通过。 */
  private assertP8Finalized(rootPathInput: string, chapterNo: number): void {
    const { root, handle } = this.handleFor(rootPathInput)
    const subjectHash = this.verifyChapterHash(rootPathInput, chapterNo)
    const final = readYamlObject(join(root, 'reviews', `ch${padded(chapterNo)}.final.yaml`))
    if (!final) {
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', 'P9 归档前必须先完成 P8 定稿')
    }
    const finalHash = typeof final.subjectHash === 'string' ? final.subjectHash.trim() : ''
    if (!finalHash || finalHash !== subjectHash) {
      throw new InkError(
        'INK_SCHEMA_DIGEST_MISMATCH',
        'P8 定稿产物与当前正文不一致；请重新定稿 P8',
        { finalHash, subjectHash },
      )
    }
    const p8Gate = this.latestGateResult(handle, chapterNo, 'P8')
    if (!p8Gate || !p8Gate.pass) {
      throw new InkError('INK_GATE_BLOCKED', 'P8 定稿门控尚未通过；请先完成 P8 定稿')
    }
  }

  /**
   * P7+ 的前置不变式：P6 检查必须存在、绑定当前正文、verdict=pass，
   * 且没有仍未通过的语义项/机检 blocking。缺失 check 不能当成通过。
   */
  assertP6Passed(rootPathInput: string, chapterNo: number): void {
    const { root, handle } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    const subjectHash = sha256(chapter.text)
    const check = this.readCheck(root, chapterNo)
    if (!check) {
      throw new InkError('INK_PROOF_MISSING', '缺少 P6 检查产物；请先运行 P6 一致性校验')
    }
    const checkHash = typeof check.subjectHash === 'string' ? check.subjectHash : ''
    if (!checkHash || checkHash !== subjectHash) {
      throw new InkError(
        'INK_SCHEMA_DIGEST_MISMATCH',
        'P6 检查快照与当前正文不一致；请先重新运行 P6',
        { checkHash, subjectHash },
      )
    }
    // check.yaml 保存的是原始机检/语义结果；作者豁免或 P4 machineOverrides 复核后，
    // 最新 P6 gate_result 才是应用豁免后的最终结论。存在 P6 门控记录时必须以其为准，
    // 否则合法豁免会在 P7/P8 被更早的原始 verdict 永久拦截。
    const p6Gate = this.latestGateResult(handle, chapterNo, 'P6')
    if (p6Gate) {
      if (!p6Gate.pass) {
        throw new InkError('INK_GATE_BLOCKED', 'P6 一致性校验未通过，不能进入 P7 及后续阶段')
      }
      return
    }
    if (check.verdict !== 'pass') {
      throw new InkError('INK_GATE_BLOCKED', 'P6 一致性校验未通过，不能进入 P7 及后续阶段')
    }
    const semantic = Array.isArray(check.semantic) ? check.semantic : []
    if (
      semantic.some(
        (item) => item && typeof item === 'object' && (item as { pass?: unknown }).pass === false,
      )
    ) {
      throw new InkError('INK_GATE_BLOCKED', 'P6 语义检查仍有未通过项')
    }
    const machine = check.machine
    const hits =
      machine && typeof machine === 'object' && Array.isArray((machine as { hits?: unknown }).hits)
        ? ((machine as { hits: unknown[] }).hits ?? [])
        : []
    const hasBlocking = hits.some((hit) => {
      if (!hit || typeof hit !== 'object') return false
      const item = hit as { severity?: unknown; count?: unknown }
      return item.severity === 'blocking' && (typeof item.count !== 'number' || item.count > 0)
    })
    if (hasBlocking) {
      throw new InkError('INK_GATE_BLOCKED', 'P6 机检仍有 blocking 命中，不能进入 P7 及后续阶段')
    }
  }

  /** 项目素材清单（不含全文）；设置页/诊断/未来资料视图使用。 */
  materials(rootPathInput: string): ProjectMaterial[] {
    const { root } = this.handleFor(rootPathInput)
    return listProjectMaterials(root)
  }

  /** 保存开书向导上传的素材并返回去重后的项目清单。 */
  saveMaterials(
    rootPathInput: string,
    drafts: readonly MaterialDraft[],
  ): ProjectMaterialImportResult {
    const { root } = this.handleFor(rootPathInput)
    return saveMaterialDrafts(root, drafts)
  }

  /** 开书向导全量替换素材；用户删除文件后重试时不会残留旧设定。 */
  replaceMaterials(
    rootPathInput: string,
    drafts: readonly MaterialDraft[],
  ): ProjectMaterialImportResult {
    const { root } = this.handleFor(rootPathInput)
    return saveMaterialDrafts(root, drafts, { replace: true })
  }

  /** 读取素材全文；蓝图与章节提示词装配使用。 */
  materialSnapshots(rootPathInput: string): MaterialSnapshot[] {
    const { root } = this.handleFor(rootPathInput)
    return loadProjectMaterials(root)
  }

  saveBlueprint(rootPathInput: string, blueprint: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'outline', 'blueprint.yaml', blueprint)
  }

  blueprintDetail(rootPathInput: string): BlueprintDocument | null {
    const { root, handle } = this.handleFor(rootPathInput)
    const raw = readYamlObject(join(root, 'outline', 'blueprint.yaml'))
    if (!raw) return null
    return normalizeBlueprintDocument(raw, handle.id)
  }

  saveBlueprintDocument(rootPathInput: string, document: BlueprintDocument): BlueprintDocument {
    const { root, handle } = this.handleFor(rootPathInput)
    const normalized = normalizeBlueprintDocument(
      {
        ...document,
        schema: 'inkcube/blueprint@1',
        generatedAt: document.generatedAt ?? new Date().toISOString(),
      } as Record<string, unknown>,
      handle.id,
    )
    this.writeYaml(
      root,
      'outline',
      'blueprint.yaml',
      normalized as unknown as Record<string, unknown>,
    )
    return normalized
  }

  blueprintGate(rootPathInput: string): BlueprintGateStatus {
    const { root } = this.handleFor(rootPathInput)
    const blueprintPath = join(root, 'outline', 'blueprint.yaml')
    if (!existsSync(blueprintPath)) return { exists: false, pending: false }
    const digest = `sha256:${sha256(readFileSync(blueprintPath, 'utf8'))}`
    const accepted = readYamlObject(join(root, 'state', 'blueprint-gate.yaml'))
    return {
      exists: true,
      pending: accepted?.digest !== digest,
      digest,
      acceptedAt: typeof accepted?.acceptedAt === 'string' ? accepted.acceptedAt : undefined,
    }
  }

  confirmBlueprint(rootPathInput: string): BlueprintGateStatus {
    const { root } = this.handleFor(rootPathInput)
    const status = this.blueprintGate(root)
    if (!status.exists) {
      throw new InkError('INK_GATE_BLOCKED', '蓝图尚未生成，无法通过 G-B')
    }
    this.writeYaml(root, 'state', 'blueprint-gate.yaml', {
      schema: 'inkcube/g-b@1',
      digest: status.digest,
      acceptedAt: new Date().toISOString(),
    })
    return this.blueprintGate(root)
  }

  savePlannedChapter(rootPathInput: string, chapterNo: number, title: string): void {
    const { handle } = this.handleFor(rootPathInput)
    const now = Date.now()
    const existing = handle.database.db
      .prepare('SELECT status FROM chapter WHERE project_id = ? AND no = ?')
      .get(handle.id, chapterNo) as { status: string } | undefined
    const stage = existing && existing.status !== 'idle' ? existing.status : 'P2'
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at)
           VALUES (?, ?, ?, 'P2', 0, NULL, NULL, NULL)
           ON CONFLICT(project_id, no) DO UPDATE SET
             title = excluded.title,
             status = CASE WHEN chapter.status = 'idle' THEN 'P2' ELSE chapter.status END`,
        )
        .run(handle.id, chapterNo, title)
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, ?, NULL, 0, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = CASE WHEN pipeline_state.stage = 'idle' THEN excluded.stage ELSE pipeline_state.stage END,
             updated_at = excluded.updated_at`,
        )
        .run(handle.id, chapterNo, stage, now)
    })
  }

  markStage(rootPathInput: string, chapterNo: number, stage: string): void {
    const { handle } = this.handleFor(rootPathInput)
    const now = Date.now()
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, ?, NULL, 0, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = excluded.stage, updated_at = excluded.updated_at`,
        )
        .run(handle.id, chapterNo, stage, now)
      handle.database.db
        .prepare('UPDATE chapter SET status = ? WHERE project_id = ? AND no = ?')
        .run(stage, handle.id, chapterNo)
    })
  }

  applyLedgerDelta(
    rootPathInput: string,
    chapterNo: number,
    operations: readonly LedgerDeltaOperation[],
    subjectHash?: string,
  ): LedgerDeltaResult {
    const { root, handle } = this.handleFor(rootPathInput)
    const result = {
      entities: 0,
      items: 0,
      foreshadows: 0,
      timeline: 0,
      factions: 0,
      powers: 0,
      addresses: 0,
    }
    const now = new Date().toISOString()
    handle.database.transaction(() => {
      for (const operation of operations) {
        switch (operation.op) {
          case 'entity.upsert': {
            const kind = String(operation.kind ?? '').trim()
            const name = String(operation.name ?? '').trim()
            if (!kind || !name) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'entity.upsert 缺 kind/name')
            }
            const existing = handle.database.db
              .prepare(
                'SELECT id, fields_json, status FROM ledger_entity WHERE project_id = ? AND kind = ? AND name = ?',
              )
              .get(handle.id, kind, name) as
              { id: string; fields_json: string; status: string | null } | undefined
            const summary = typeof operation.summary === 'string' ? operation.summary.trim() : ''
            const fields = {
              ...parseJsonObject(existing?.fields_json ?? '{}'),
              // 模型经常在后续章节省略 summary；空值不能把已有摘要清空。
              ...(summary ? { summary } : {}),
            }
            const aliases = Array.isArray(operation.aliases)
              ? operation.aliases.map(String).filter(Boolean)
              : null
            const status =
              typeof operation.status === 'string' && operation.status.trim()
                ? operation.status.trim()
                : (existing?.status ?? 'active')
            const locked =
              typeof operation.locked === 'string' && operation.locked.trim()
                ? JSON.stringify(operation.locked.trim())
                : null
            if (existing) {
              // P7 模型只能补充摘要/别称/状态，不得覆盖作者锁定的硬设定；
              // 锁定字段的修改必须走 saveEntity + G-D 原因。
              handle.database.db
                .prepare(
                  `UPDATE ledger_entity SET aliases_json = COALESCE(?, aliases_json),
                     fields_json = ?, status = ?, version = version + 1 WHERE id = ?`,
                )
                .run(
                  // 空 aliases 视为“本次没提别称”，不是“清空已有别称”。
                  aliases && aliases.length > 0 ? JSON.stringify(aliases) : null,
                  JSON.stringify(fields),
                  status,
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_entity
                   (id, project_id, kind, name, aliases_json, fields_json, locked_json, first_chapter, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  kind,
                  name,
                  JSON.stringify(aliases ?? []),
                  JSON.stringify(fields),
                  locked,
                  chapterNo,
                  status,
                )
            }
            result.entities += 1
            break
          }
          case 'item.upsert': {
            const name = String(operation.name ?? '').trim()
            const rawState =
              operation.state === undefined ? undefined : String(operation.state).trim()
            // 模型常用 missing/lost 表示“卷宗/物品下落不明”，这是有效叙事状态；
            // 旧表只允许 holding/destroyed/transferred 会让真实章节在 P7 直接失败。
            const state = rawState === undefined ? undefined : normalizeLedgerItemState(rawState)
            if (!name || (rawState !== undefined && !state)) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'item.upsert 参数非法')
            }
            const existing = handle.database.db
              .prepare('SELECT id FROM ledger_item WHERE project_id = ? AND name = ?')
              .get(handle.id, name) as { id: string } | undefined
            if (existing) {
              handle.database.db
                .prepare(
                  `UPDATE ledger_item
                   SET chapter_no = ?, owner = COALESCE(?, owner), state = COALESCE(?, state),
                       evidence = COALESCE(?, evidence)
                   WHERE id = ?`,
                )
                .run(
                  chapterNo,
                  operation.owner === undefined ? null : String(operation.owner),
                  state ?? null,
                  operation.evidence === undefined ? null : String(operation.evidence),
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_item (id, project_id, chapter_no, name, owner, state, evidence)
                   VALUES (?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  chapterNo,
                  name,
                  String(operation.owner ?? ''),
                  state ?? 'holding',
                  String(operation.evidence ?? ''),
                )
            }
            result.items += 1
            break
          }
          case 'foreshadow.upsert': {
            const code = String(operation.code ?? '')
              .trim()
              .toUpperCase()
            const title = String(operation.title ?? '').trim()
            if (!code || !title) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'foreshadow.upsert 缺 code/title')
            }
            const existing = handle.database.db
              .prepare(
                `SELECT id, code, state, planned_payoff, paid_chapter
                 FROM ledger_foreshadow WHERE project_id = ? AND UPPER(code) = ?`,
              )
              .get(handle.id, code) as
              | {
                  id: string
                  code: string
                  state: string
                  planned_payoff: number | null
                  paid_chapter: number | null
                }
              | undefined
            const requested = String(operation.state ?? existing?.state ?? 'advanced')
            if (!['planted', 'advanced', 'paid', 'abandoned'].includes(requested)) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'foreshadow state 非法')
            }
            const allowed: Record<string, string[]> = {
              planted: ['advanced', 'paid', 'abandoned'],
              advanced: ['paid', 'abandoned'],
              paid: [],
              abandoned: [],
            }
            if (!existing && requested !== 'planted' && requested !== 'advanced') {
              throw new InkError(
                'INK_DELTA_LEDGER_INCONSISTENT',
                '新伏笔只能从 planted 或 advanced 开始',
              )
            }
            // 增量抽取是幂等的：模型在后续章节可能把已推进的伏笔重新写成
            // planted。状态只允许单向前进，回退请求按“保持当前状态”处理。
            const state =
              existing &&
              existing.state !== requested &&
              !(allowed[existing.state] ?? []).includes(requested)
                ? existing.state
                : requested
            const plannedPayoff =
              operation.plannedPayoff === undefined
                ? (existing?.planned_payoff ?? null)
                : Number(operation.plannedPayoff) || null
            const paidChapter =
              state === 'paid'
                ? existing?.state === 'paid'
                  ? (existing.paid_chapter ?? chapterNo)
                  : chapterNo
                : null
            if (existing) {
              handle.database.db
                .prepare(
                  `UPDATE ledger_foreshadow
                   SET code = ?, title = ?, state = ?, planned_payoff = ?, paid_chapter = ?
                   WHERE id = ?`,
                )
                .run(code, title, state, plannedPayoff, paidChapter, existing.id)
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_foreshadow
                   (id, project_id, code, title, planted_chapter, planned_payoff, paid_chapter, state, weight)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  code,
                  title,
                  finiteInteger(operation.plantedChapter, chapterNo),
                  plannedPayoff,
                  paidChapter,
                  state,
                  Math.max(1, finiteInteger(operation.weight, 1)),
                )
            }
            result.foreshadows += 1
            break
          }
          case 'timeline.add': {
            const summary = String(operation.summary ?? '').trim()
            const storyTime = String(operation.storyTime ?? '').trim()
            if (!summary || !storyTime) {
              throw new InkError(
                'INK_DELTA_LEDGER_INCONSISTENT',
                'timeline.add 缺 summary/storyTime',
              )
            }
            const existing = handle.database.db
              .prepare(
                `SELECT id FROM ledger_timeline
                 WHERE project_id = ? AND chapter_no = ? AND story_time = ? AND summary = ?
                 LIMIT 1`,
              )
              .get(handle.id, chapterNo, storyTime, summary) as { id: string } | undefined
            const castJson = JSON.stringify(
              Array.isArray(operation.cast) ? operation.cast.map(String) : [],
            )
            if (existing) {
              handle.database.db
                .prepare(
                  `UPDATE ledger_timeline
                   SET location = COALESCE(?, location), cast_json = COALESCE(?, cast_json)
                   WHERE id = ?`,
                )
                .run(
                  operation.location === undefined ? null : String(operation.location),
                  Array.isArray(operation.cast) ? castJson : null,
                  existing.id,
                )
              result.timeline += 1
              break
            }
            const seq = (
              handle.database.db
                .prepare(
                  'SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_timeline WHERE project_id = ?',
                )
                .get(handle.id) as { seq: number }
            ).seq
            handle.database.db
              .prepare(
                `INSERT INTO ledger_timeline
                 (id, project_id, seq, story_time, chapter_no, summary, location, cast_json)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(
                randomUUID(),
                handle.id,
                seq + 1,
                storyTime,
                chapterNo,
                summary,
                String(operation.location ?? ''),
                castJson,
              )
            result.timeline += 1
            break
          }
          case 'faction.upsert': {
            const a = String(operation.a ?? '').trim()
            const b = String(operation.b ?? '').trim()
            const relation = String(operation.relation ?? '').trim()
            if (!a || !b || !relation) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'faction.upsert 缺 a/b/relation')
            }
            const existing = handle.database.db
              .prepare(
                'SELECT id, since FROM ledger_faction WHERE project_id = ? AND a = ? AND b = ?',
              )
              .get(handle.id, a, b) as { id: string; since: number } | undefined
            const since =
              operation.since === undefined
                ? (existing?.since ?? chapterNo)
                : finiteInteger(operation.since, chapterNo)
            if (existing) {
              handle.database.db
                .prepare(
                  `UPDATE ledger_faction
                   SET chapter_no = ?, relation = ?, since = ?, evidence = COALESCE(?, evidence)
                   WHERE id = ?`,
                )
                .run(
                  chapterNo,
                  relation,
                  since,
                  operation.evidence === undefined ? null : String(operation.evidence),
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_faction
                   (id, project_id, chapter_no, a, b, relation, since, evidence)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  chapterNo,
                  a,
                  b,
                  relation,
                  since,
                  String(operation.evidence ?? ''),
                )
            }
            result.factions += 1
            break
          }
          case 'power.upsert': {
            const owner = String(operation.owner ?? '').trim()
            const name = String(operation.name ?? '').trim()
            if (!owner || !name) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'power.upsert 缺 owner/name')
            }
            const existing = handle.database.db
              .prepare(
                'SELECT id FROM ledger_power WHERE project_id = ? AND owner = ? AND name = ?',
              )
              .get(handle.id, owner, name) as { id: string } | undefined
            if (existing) {
              handle.database.db
                .prepare(
                  `UPDATE ledger_power
                   SET chapter_no = ?, level = COALESCE(?, level), cost = COALESCE(?, cost),
                       limits = COALESCE(?, limits), evidence = COALESCE(?, evidence)
                   WHERE id = ?`,
                )
                .run(
                  chapterNo,
                  operation.level === undefined ? null : String(operation.level),
                  operation.cost === undefined ? null : String(operation.cost),
                  operation.limits === undefined ? null : String(operation.limits),
                  operation.evidence === undefined ? null : String(operation.evidence),
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_power
                   (id, project_id, chapter_no, owner, name, level, cost, limits, evidence)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  chapterNo,
                  owner,
                  name,
                  String(operation.level ?? ''),
                  String(operation.cost ?? ''),
                  String(operation.limits ?? ''),
                  String(operation.evidence ?? ''),
                )
            }
            result.powers += 1
            break
          }
          case 'address.upsert': {
            const fromEntity = String(operation.from ?? '').trim()
            const toEntity = String(operation.to ?? '').trim()
            const term = String(operation.term ?? '').trim()
            if (!fromEntity || !toEntity || !term) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'address.upsert 缺 from/to/term')
            }
            const existing = handle.database.db
              .prepare(
                'SELECT id FROM ledger_address WHERE project_id = ? AND from_entity = ? AND to_entity = ? AND term = ?',
              )
              .get(handle.id, fromEntity, toEntity, term) as { id: string } | undefined
            if (existing) {
              handle.database.db
                .prepare(
                  `UPDATE ledger_address
                   SET chapter_no = ?, context = COALESCE(?, context), evidence = COALESCE(?, evidence)
                   WHERE id = ?`,
                )
                .run(
                  chapterNo,
                  operation.context === undefined ? null : String(operation.context),
                  operation.evidence === undefined ? null : String(operation.evidence),
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_address
                   (id, project_id, chapter_no, from_entity, to_entity, term, context, evidence)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  chapterNo,
                  fromEntity,
                  toEntity,
                  term,
                  String(operation.context ?? ''),
                  String(operation.evidence ?? ''),
                )
            }
            result.addresses += 1
            break
          }
          default:
            throw new InkError(
              'INK_DELTA_LEDGER_INCONSISTENT',
              `未知账本操作：${String(operation.op)}`,
            )
        }
      }
    })
    const deltaPath = this.writeYaml(root, 'ledger', `ch${padded(chapterNo)}.delta.yaml`, {
      schema: 'inkcube/ledger-delta@1',
      chapter: chapterNo,
      ...(subjectHash ? { subjectHash } : {}),
      appliedAt: now,
      delta: operations,
    })
    this.syncLedgerMirrors(root)
    return { ...result, deltaPath }
  }

  /**
   * 导入既有稿：逐章落盘为 P3 草稿，revision actor 标记 human:import，
   * 并写 state/import.json + ledger 待复核文件，提醒后续模型辅助对账。
   */
  importChapters(
    rootPathInput: string,
    chapters: readonly RawChapter[],
    source = 'import',
  ): ChapterSnapshot[] {
    if (chapters.length === 0) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '没有可导入的章节')
    }
    if (chapters.length > 2000) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '单次导入最多 2000 章')
    }
    const { root, handle } = this.handleFor(rootPathInput)
    // 起始章只按“已有正文/归档”的章节计算；蓝图预建的 P2 空白章卡行
    // （content_hash 为空且 word_count=0）不应把导入推到第 N+1 章。
    const maxRow = handle.database.db
      .prepare(
        `SELECT COALESCE(MAX(no), 0) AS max_no FROM chapter
         WHERE project_id = ? AND (status = 'done' OR content_hash IS NOT NULL OR word_count > 0)`,
      )
      .get(handle.id) as { max_no: number }
    const fingerprint = sha256(
      JSON.stringify(chapters.map((chapter) => [chapter.title, chapter.content])),
    )
    const statePath = join(root, 'state', 'import.json')
    const previous = (() => {
      try {
        return JSON.parse(readFileSync(statePath, 'utf8')) as {
          status?: string
          fingerprint?: string
          startChapter?: number
        }
      } catch {
        return null
      }
    })()
    // 同一份稿件的上次导入未完成时续传，而不是从 max+1 再导一遍造成重复章。
    const resumable =
      previous?.status === 'pending' &&
      previous.fingerprint === fingerprint &&
      Number.isInteger(previous.startChapter) &&
      (previous.startChapter ?? 0) > 0
    // 导入到已有项目时追加到最后一章之后，绝不覆盖现有正文。
    const startChapter = resumable
      ? (previous?.startChapter as number)
      : Math.max(1, maxRow.max_no + 1)
    const contentFor = (chapter: RawChapter, chapterNo: number): string => {
      const title = importHeading(chapter.title, chapterNo)
      // 导入稿同样遵守“正文零 Markdown 标签”：分割线转 ……，强调/列表/引用/
      // 链接/表格/HTML 降级为纯文本，避免旧稿把 Markdown 带进新项目。
      return `# ${title}\n\n${sanitizeGeneratedMarkdown(chapter.content)}`.trimEnd()
    }
    const writeState = (status: 'pending' | 'complete', imported: number): void => {
      mkdirSync(join(root, 'state'), { recursive: true })
      writeJsonAtomic(statePath, {
        schema: 'inkcube/import@1',
        status,
        source,
        fingerprint,
        startChapter,
        imported,
        importedAt: new Date().toISOString(),
        needsReview: status === 'complete',
        chapters: [],
      })
    }
    writeState('pending', 0)
    let startIndex = 0
    if (resumable) {
      startIndex = chapters.length
      for (let index = 0; index < chapters.length; index += 1) {
        const chapterNo = startChapter + index
        if (this.readChapter(root, chapterNo).text !== contentFor(chapters[index]!, chapterNo)) {
          startIndex = index
          break
        }
      }
    }
    for (let index = startIndex; index < chapters.length; index += 1) {
      const chapterNo = startChapter + index
      this.saveDraft(root, chapterNo, contentFor(chapters[index]!, chapterNo), 'human:import')
      writeState('pending', index + 1)
    }
    const snapshots = chapters.map((_, index) => this.readChapter(root, startChapter + index))
    const maxImported = snapshots.at(-1)?.chapterNo ?? startChapter
    const projectRow = handle.database.db
      .prepare('SELECT total_chapters FROM project WHERE id = ?')
      .get(handle.id) as { total_chapters: number }
    if (maxImported > projectRow.total_chapters) {
      handle.database.db
        .prepare('UPDATE project SET total_chapters = ? WHERE id = ?')
        .run(maxImported, handle.id)
    }
    mkdirSync(join(root, 'ledger'), { recursive: true })
    writeFileSync(
      join(root, 'ledger', 'import-pending.yaml'),
      stringifyYaml({
        schema: 'inkcube/ledger-import@1',
        needsReview: true,
        entities: [],
        note: '导入稿实体/时间线待模型辅助抽取与人工复核',
      }),
      'utf8',
    )
    this.syncLedgerMirrors(root)
    // 只有全部副作用成功后才标记 complete；失败时保留 pending 供下次续传。
    mkdirSync(join(root, 'state'), { recursive: true })
    writeJsonAtomic(statePath, {
      schema: 'inkcube/import@1',
      status: 'complete',
      source,
      fingerprint,
      startChapter,
      imported: chapters.length,
      importedAt: new Date().toISOString(),
      needsReview: true,
      chapters: snapshots.map((chapter) => ({
        no: chapter.chapterNo,
        title: chapter.title,
        words: chapter.wordCount,
      })),
    })
    return snapshots
  }

  saveReview(rootPathInput: string, chapterNo: number, review: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'reviews', `ch${padded(chapterNo)}.review.yaml`, review)
  }

  saveSummary(
    rootPathInput: string,
    chapterNo: number,
    summary: Record<string, unknown>,
    handoff: Record<string, unknown>,
  ): { summaryPath: string; handoffPath: string } {
    const { root } = this.handleFor(rootPathInput)
    const subjectHash = this.verifyChapterHash(root, chapterNo)
    const bound = subjectHash ? { subjectHash } : {}
    // 摘要/交接没有正文时可对比的 hash 字段；写入时绑定，正文改动后 PG-01 能发现陈旧。
    return {
      summaryPath: this.writeYaml(root, 'summary', `ch${padded(chapterNo)}.card.yaml`, {
        ...summary,
        ...bound,
      }),
      handoffPath: this.writeYaml(root, 'handoff', `ch${padded(chapterNo)}.yaml`, {
        ...handoff,
        ...bound,
      }),
    }
  }

  saveFinal(rootPathInput: string, chapterNo: number, final: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'reviews', `ch${padded(chapterNo)}.final.yaml`, final)
  }

  readReview(rootPathInput: string, chapterNo: number): Record<string, unknown> | null {
    const { root } = this.handleFor(rootPathInput)
    return readYamlObject(join(root, 'reviews', `ch${padded(chapterNo)}.review.yaml`))
  }

  private copyLedgerTables(
    handle: ProjectHandle,
    sourceRoot: string,
    sourceProjectId: string,
  ): void {
    const sourceDatabase = join(sourceRoot, 'inkcube.db')
    if (!existsSync(sourceDatabase)) return
    const db = handle.database.db
    db.prepare('ATTACH DATABASE ? AS ink_source').run(sourceDatabase)
    try {
      const tables = [
        'ledger_entity',
        'ledger_foreshadow',
        'ledger_timeline',
        'ledger_faction',
        'ledger_power',
        'ledger_item',
        'ledger_address',
        'ledger_taboo',
      ]
      for (const table of tables) {
        const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>
        const names = columns.map((column) => column.name)
        if (names.length === 0) continue
        const selects = names.map((name) => (name === 'project_id' ? '?' : `"${name}"`)).join(', ')
        db.prepare(
          `INSERT OR IGNORE INTO "${table}" (${names.map((name) => `"${name}"`).join(', ')})
           SELECT ${selects} FROM ink_source."${table}" WHERE project_id = ?`,
        ).run(handle.id, sourceProjectId)
      }
    } finally {
      db.prepare('DETACH DATABASE ink_source').run()
    }
  }

  /**
   * 供夜航/自动链路复用：把已批准的单条豁免应用到门控报告。
   * 人工 submitStage 与夜航必须使用同一份豁免语义。
   */
  applyGateExemptions(rootPathInput: string, chapterNo: number, report: GateReport): GateReport {
    const { root } = this.handleFor(rootPathInput)
    return this.applyExemptions(root, chapterNo, report)
  }

  private applyExemptions(root: string, chapterNo: number, report: GateReport): GateReport {
    const exemptions = this.exemptions(root, chapterNo)
    if (exemptions.length === 0) return report
    const runtime = this.rulepackForRoot(root)
    const blocking: GateReport['blocking'] = []
    const advisory = [...report.advisory]
    const used: GateExemption[] = []
    for (const finding of report.blocking) {
      const exemption = exemptions.find((item) => item.code === finding.code)
      if (exemption && this.canExempt(finding.code, root, runtime)) {
        used.push(exemption)
        advisory.push({
          ...finding,
          severity: 'advisory',
          message: `${finding.message}（已豁免：${exemption.reason}）`,
        })
      } else {
        blocking.push(finding)
      }
    }
    return {
      ...report,
      pass: blocking.length === 0,
      blocking,
      advisory,
      exemptions: used,
    }
  }

  private appendJournalNote(
    root: string,
    projectId: string,
    kind: string,
    note: string,
    details: Record<string, unknown> = {},
  ): void {
    try {
      appendFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({
          type: kind,
          txid: randomUUID(),
          at: new Date().toISOString(),
          projectId,
          note,
          ...details,
        })}\n`,
        'utf8',
      )
    } catch {
      // 审计文件不可写时不能回滚已完成的状态迁移；由日志与诊断包兜底。
    }
  }

  private writeRevisionNote(
    root: string,
    chapterNo: number,
    reason: string,
    projectId: string,
  ): void {
    const path = join(root, 'state', 'revision-notes.yaml')
    const raw = readYamlObject(path)
    const items = Array.isArray(raw?.items) ? raw.items : []
    this.writeYaml(root, 'state', 'revision-notes.yaml', {
      schema: 'inkcube/revision-notes@1',
      items: [
        ...items,
        {
          chapterNo,
          projectId,
          reason,
          at: new Date().toISOString(),
        },
      ],
    })
  }

  /**
   * 归档事务必须覆盖本章全部受影响的产物，而不只是正文。
   * 缺失的产物不会凭空生成；存在什么就 staging / backup / readback 什么。
   */
  private archiveFiles(root: string, chapterNo: number): Record<string, string> {
    const paddedNo = padded(chapterNo)
    const candidates = [
      `plans/ch${paddedNo}.chapter.yaml`,
      `plans/ch${paddedNo}.world.yaml`,
      `reviews/ch${paddedNo}.review.yaml`,
      `reviews/ch${paddedNo}.final.yaml`,
      `checks/ch${paddedNo}.check.yaml`,
      `ledger/ch${paddedNo}.delta.yaml`,
      'ledger/entities.yaml',
      'ledger/foreshadows.yaml',
      'ledger/timeline.yaml',
      'ledger/factions.yaml',
      'ledger/powers.yaml',
      'ledger/items.yaml',
      'ledger/addresses.yaml',
      'ledger/taboos.yaml',
      'state/ledger.yaml',
      `summary/ch${paddedNo}.card.yaml`,
      `handoff/ch${paddedNo}.yaml`,
    ]
    const files: Record<string, string> = {}
    for (const relativePath of candidates) {
      const absolute = join(root, relativePath)
      if (existsSync(absolute)) files[relativePath] = readFileSync(absolute, 'utf8')
    }
    return files
  }

  private writeYaml(
    root: string,
    directory: string,
    filename: string,
    value: Record<string, unknown>,
  ): string {
    const path = join(root, directory, filename)
    mkdirSync(dirname(path), { recursive: true })
    const temporary = `${path}.${randomUUID()}.tmp`
    writeFileSync(temporary, stringifyYaml(value), 'utf8')
    try {
      // 先留一份可解析的旧版本。稿件台会在流水线运行时刷新章卡/评分，
      // 非原子写入会让读取方偶尔 parse 到半个 YAML，表现为“数据时有时无”。
      if (existsSync(path)) {
        try {
          parseYaml(readFileSync(path, 'utf8'))
          cpSync(path, `${path}.bak`)
        } catch {
          // 旧文件本身已损坏时不要覆盖掉上一份健康备份。
        }
      }
      try {
        renameSync(temporary, path)
      } catch {
        // Windows 上 rename 覆盖已存在文件可能失败；退化为复制后清理临时文件。
        cpSync(temporary, path)
        rmSync(temporary, { force: true })
      }
    } finally {
      if (existsSync(temporary)) rmSync(temporary, { force: true })
    }
    return path
  }

  /**
   * 服务层同时接受“项目根目录”和“projectId”。
   *
   * IPC 多数入口先 rootFor(projectId) 再传根目录；但模型回调、成本守卫和
   * trace 服务手上只有 projectId。若 handleFor 只认路径，真实生成第一次
   * costSummary/traceStart 就会把 UUID 当成目录并抛 INK_PROJECT_NOT_FOUND。
   */
  private resolveRoot(rootPathInput: string): string {
    const direct = resolve(rootPathInput)
    if (existsSync(join(direct, 'inkcube.db'))) return direct
    const cached = this.projectRoots.get(rootPathInput)
    if (cached && existsSync(join(cached, 'inkcube.db'))) return cached
    const byId = this.shelfRoots().find((root) => {
      try {
        return this.projects.summary(root).id === rootPathInput
      } catch {
        return false
      }
    })
    if (byId) this.bindProject(rootPathInput, byId)
    return byId ?? direct
  }

  private handleFor(rootPathInput: string): { root: string; handle: ProjectHandle } {
    const root = this.resolveRoot(rootPathInput)
    let handle = this.handles.get(root)
    if (!handle) {
      handle = this.projects.open(root)
      this.handles.set(root, handle)
      this.bindProject(handle.id, root)
      this.register(root)
    }
    return { root, handle }
  }

  /**
   * 同一路径可能先被旧项目占用，删除后又创建了新项目。
   * 绑定新 ID 时必须清掉指向同一路径的旧映射，否则旧 ID 会误命中新库。
   */
  private bindProject(projectId: string, rootPath: string): void {
    const resolved = resolve(rootPath)
    for (const [id, root] of this.projectRoots) {
      if (id !== projectId && resolve(root) === resolved) this.projectRoots.delete(id)
    }
    this.projectRoots.set(projectId, resolved)
  }

  private register(rootPath: string): void {
    const resolved = resolve(rootPath)
    const roots = this.shelfRoots()
    if (!roots.some((item) => resolve(item) === resolved)) {
      roots.push(resolved)
      writeJsonAtomic(this.shelfPath, roots)
    }
  }

  private removeFromShelf(rootPath: string): void {
    const resolved = resolve(rootPath)
    const roots = this.shelfRoots().filter((item) => resolve(item) !== resolved)
    writeJsonAtomic(this.shelfPath, roots)
  }

  private shelfRoots(): string[] {
    const read = (path: string): unknown => {
      if (!existsSync(path)) return undefined
      try {
        return JSON.parse(readFileSync(path, 'utf8')) as unknown
      } catch {
        return undefined
      }
    }
    // 主文件损坏时回退上一次成功写入的 .bak，避免书架瞬间变成空白。
    const value = read(this.shelfPath) ?? read(`${this.shelfPath}.bak`)
    if (!Array.isArray(value)) return []
    const roots = value
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => resolve(item))
    return [...new Set(roots)]
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

/** 书架索引必须原子写：崩溃留下半个 JSON 会让整本书从书架消失。 */
function writeJsonAtomic(path: string, value: unknown): void {
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`
  writeFileSync(temporary, JSON.stringify(value, null, 2), 'utf8')
  try {
    if (existsSync(path)) {
      try {
        JSON.parse(readFileSync(path, 'utf8'))
        cpSync(path, `${path}.bak`)
      } catch {
        // 旧文件已损坏时保留上一份健康备份。
      }
    }
    try {
      renameSync(temporary, path)
    } catch {
      // Windows 上 rename 覆盖已存在文件可能失败；退化为复制后清理。
      cpSync(temporary, path)
      rmSync(temporary, { force: true })
    }
  } finally {
    if (existsSync(temporary)) rmSync(temporary, { force: true })
  }
}

function mergeMachineScores(
  raw: unknown,
  dimensions: Record<string, number>,
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const scores = { ...(raw as Record<string, unknown>) }
  for (const [id, value] of Object.entries(dimensions)) {
    const current = scores[id]
    if (current && typeof current === 'object' && !Array.isArray(current)) {
      scores[id] = { ...(current as Record<string, unknown>), score: value, machine: true }
    } else {
      scores[id] = { score: value, machine: true }
    }
  }
  return scores
}

function parseJsonArray(value: string): unknown[] {
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function recordScores(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .map(([id, score]) => {
        if (typeof score === 'number') return [id, score] as const
        if (
          score &&
          typeof score === 'object' &&
          typeof (score as { score?: unknown }).score === 'number'
        ) {
          return [id, (score as { score: number }).score] as const
        }
        return null
      })
      .filter((entry): entry is readonly [string, number] => entry !== null),
  )
}

function samplePlan(chapterNo: number) {
  return {
    title: ['雾港夜航', '旧船票', '第七码头', '账本末页'][chapterNo - 1] ?? `第${chapterNo}章`,
    pov: '沈砚',
    goal: '找到账本',
    obstacle: '管事老刁阻拦',
    hook: '账本最后一页写着他自己的名字。',
    beats: [
      { goal: '混入码头', obstacle: '宵禁盘查', turn: '用鱼筐掩护' },
      { goal: '找到账本', obstacle: '管事在场', turn: '阿棠引开' },
      { goal: '与老刁对峙', obstacle: '对方人多', turn: '东区断电' },
      { goal: '拿到账本', obstacle: '账本上锁', turn: '用旧船票撬开' },
      { goal: '离开雾港', obstacle: '追兵封路', turn: '翻上货船' },
      { goal: '看清名字', obstacle: '雾太浓', turn: '最后一页' },
    ],
    wordTarget: { min: 120, max: 3000 },
  }
}

function sampleChapterText(chapterNo: number): string {
  const quote = '雾把码头吃掉了，连灯都只剩一团黄。'
  const hook = '账本最后一页写着他自己的名字。'
  const paragraphs = [
    `# 第${chapterNo}章 ${samplePlan(chapterNo).title}`,
    quote,
    '沈砚把鱼筐往上提了提，筐底压着那本账册。他数着自己的脚步，一、二、三，数到第十七步时，管事老刁的影子从雾里浮出来。',
    '沈砚想要找到账本，却听见身后有人喊他。阿棠从雾里走出来，把一张旧船票塞进他手里。',
    '管事老刁拦住了路。沈砚必须做出选择，他向前一步，雾更浓了。',
    '……',
    '东区的灯忽然灭了。黑暗里只剩煤油灯的一小团黄，沈砚听见铁链拖过石板的声音。',
    '阿棠低声说，旧船票只能开一次门。沈砚把票按在账本锁扣上，铜簧轻轻一响。',
    '老刁在雾里喊他的名字。沈砚没有回头，他翻开账本，纸页上全是潮湿的盐味。',
    '第一页是货单，第二页是欠款，第三页只有一行被水泡开的字。',
    '沈砚把灯凑近，看见自己的名字写在最后一页。他忽然明白，这本账不是记货的。',
    hook,
  ]
  return `${paragraphs.join('\n\n')}\n`
}

function sampleScores(): Record<string, number> {
  return {
    'R-W-01': 15,
    'R-W-02': 14,
    'R-W-03': 15,
    'R-W-04': 14,
    'R-W-05': 12,
    'R-W-06': 11,
    'R-W-07': 8,
    'R-W-08': 6,
    'R-W-09': 7,
    'R-W-10': 5,
    'R-W-11': 5,
    'R-W-12': 4,
    'R-W-13': 5,
    'R-W-14': 4,
    'R-W-15': 3,
  }
}

function sampleProofs() {
  return [
    { kind: 'strength', quote: '雾把码头吃掉了，连灯都只剩一团黄。' },
    { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
    { kind: 'risk', quote: '账本最后一页写着他自己的名字。' },
  ]
}

function sampleSummary(chapterNo: number): Record<string, unknown> {
  return {
    主线推进: `第 ${chapterNo} 章：沈砚继续追查账本`,
    场景: '第七码头',
    cast: ['沈砚', '阿棠', '老刁'],
    道具变动: '账本易手',
    时间跨度: '一夜',
    伏笔动作: '账本名字推进',
    情绪曲线: '紧张到震动',
    钩子: '账本最后一页写着他自己的名字。',
    风险: '老刁可能追来',
    下章接口: '沈砚离开码头',
  }
}

function sampleLedger(): LedgerDeltaOperation[] {
  return [
    {
      op: 'entity.upsert',
      kind: '人物',
      name: '沈砚',
      aliases: ['阿砚'],
      summary: '主角，前巡夜人，现替人跑码头。',
      locked: '左眼有疤',
      status: 'active',
    },
    {
      op: 'entity.upsert',
      kind: '人物',
      name: '阿棠',
      aliases: [],
      summary: '码头引路人，说话总留半句。',
      locked: '旧船票编号 0713',
      status: 'active',
    },
    {
      op: 'entity.upsert',
      kind: '人物',
      name: '老刁',
      aliases: ['管事老刁'],
      summary: '第七码头管事。',
      locked: '',
      status: 'active',
    },
    {
      op: 'entity.upsert',
      kind: '地点',
      name: '第七码头',
      aliases: ['老码头'],
      summary: '常年浓雾，东区入夜断电。',
      locked: '分东西两区',
      status: 'active',
    },
    {
      op: 'entity.upsert',
      kind: '势力',
      name: '码头公会',
      aliases: [],
      summary: '垄断雾港夜间货运。',
      locked: '',
      status: 'active',
    },
    {
      op: 'item.upsert',
      name: '账本',
      owner: '沈砚',
      state: 'holding',
      evidence: '最后一页',
    },
    {
      op: 'foreshadow.upsert',
      code: 'FS-001',
      title: '账本最后一页的名字',
      state: 'advanced',
      plannedPayoff: 9,
    },
    {
      op: 'timeline.add',
      storyTime: '雾港夜-01',
      summary: '沈砚拿到账本',
      location: '第七码头',
      cast: ['沈砚', '阿棠'],
    },
    {
      op: 'faction.upsert',
      a: '沈砚',
      b: '老刁',
      relation: '敌对',
      since: 1,
      evidence: '码头对峙',
    },
    {
      op: 'power.upsert',
      owner: '沈砚',
      name: '心眼',
      level: '一阶',
      cost: '记忆',
      limits: '每日一次',
      evidence: '看穿谎话',
    },
    {
      op: 'address.upsert',
      from: '阿棠',
      to: '沈砚',
      term: '砚哥',
      context: '私下',
      evidence: '雾里相认',
    },
  ]
}

function assertChapterNo(chapterNo: number): number {
  if (!Number.isInteger(chapterNo) || chapterNo < 1 || chapterNo > 100_000) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '章节号必须是 [1,100000] 的整数')
  }
  return chapterNo
}

function padded(chapterNo: number): string {
  return String(assertChapterNo(chapterNo)).padStart(3, '0')
}

function importHeading(title: string, chapterNo: number): string {
  const trimmed = title.trim() || `第${chapterNo}章`
  // 导入稿允许“第一章 / 第1章 / 楔子 / 番外”混排；落盘统一为引擎与机检
  // 都认可的 `第N章 标题`，避免 R-F-08 把合法的中文数字标题误判为 blocking。
  const numbered = /^第[0-9一二三四五六七八九十百千零两]+章[\s:：、.．·-]*(.*)$/u.exec(trimmed)
  if (numbered) {
    const rest = numbered[1]?.trim() ?? ''
    return rest ? `第${chapterNo}章 ${rest}` : `第${chapterNo}章`
  }
  if (/^(?:楔子|序章|尾声|后记|番外|前言)/u.test(trimmed)) {
    return `第${chapterNo}章 ${trimmed}`
  }
  return `第${chapterNo}章 ${trimmed}`
}

function parseJsonValue(value: string | null): unknown {
  if (!value) return null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

function parseJsonObject(value: string | null): Record<string, unknown> {
  const parsed = parseJsonValue(value)
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {}
}

function parseStringArray(value: string | null): string[] {
  const parsed = parseJsonValue(value)
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === 'string')
    : []
}

function describeLocked(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(String).join('、')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function parseLockedRecord(raw: string | null): Record<string, string> | undefined {
  const value = parseJsonValue(raw)
  if (value === null || value === undefined) return undefined
  if (typeof value === 'object' && !Array.isArray(value)) {
    const record = Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        typeof item === 'string' ? item : String(item),
      ]),
    )
    if (Object.keys(record).length === 1 && typeof record.detail === 'string') {
      return classifyLocked(record.detail)
    }
    return record
  }
  if (typeof value === 'string') return classifyLocked(value)
  return classifyLocked(String(value))
}

function normalizeBlueprintDocument(
  raw: Record<string, unknown>,
  projectId?: string,
): BlueprintDocument {
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : []
  const objects = (value: unknown): Array<Record<string, unknown>> =>
    Array.isArray(value)
      ? value.filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
      : []
  const document: BlueprintDocument = {
    schema: typeof raw.schema === 'string' ? raw.schema : 'inkcube/blueprint@1',
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : new Date().toISOString(),
    projectId: typeof raw.projectId === 'string' ? raw.projectId : (projectId ?? undefined),
    logline: String(raw.logline ?? '').trim(),
    themes: strings(raw.themes),
    worldRules: objects(raw.worldRules).map((item) => ({
      title: String(item.title ?? '').trim(),
      detail: String(item.detail ?? '').trim(),
    })),
    factions: objects(raw.factions).map((item) => ({
      name: String(item.name ?? '').trim(),
      goal: String(item.goal ?? '').trim(),
    })),
    characters: objects(raw.characters).map((item) => ({
      name: String(item.name ?? '').trim(),
      role: String(item.role ?? '').trim(),
      motivation: String(item.motivation ?? '').trim(),
      ...(typeof item.locked === 'string' && item.locked.trim()
        ? { locked: item.locked.trim() }
        : {}),
    })),
    volumes: objects(raw.volumes).map((item) => ({
      title: String(item.title ?? '').trim(),
      chapters: Math.max(1, Math.round(Number(item.chapters ?? 1))),
      arc: String(item.arc ?? '').trim(),
    })),
    foreshadows: objects(raw.foreshadows).map((item) => ({
      code: String(item.code ?? '').trim(),
      title: String(item.title ?? '').trim(),
      ...(typeof item.payoffChapter === 'number'
        ? { payoffChapter: Math.round(item.payoffChapter) }
        : {}),
    })),
  }
  if (!document.logline) throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图缺 logline')
  if (document.characters.length < 1 || document.characters.length > 12) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图 characters 必须 1–12 个')
  }
  if (document.worldRules.length < 1 || document.worldRules.length > 20) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图 worldRules 必须 1–20 个')
  }
  if (document.volumes.length < 1) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图至少 1 卷')
  }
  if (
    document.characters.some((item) => !item.name) ||
    document.worldRules.some((item) => !item.title || !item.detail) ||
    document.volumes.some((item) => !item.title)
  ) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图条目字段不完整')
  }
  return document
}

function classifyLocked(value: string): Record<string, string> {
  if (value.includes('左眼') || value.includes('右眼') || value.includes('眼睛')) {
    return { eye: value }
  }
  if (value.includes('岁')) return { age: value }
  if (value.includes('身份')) return { identity: value }
  return { detail: value }
}

/** 模型可能把数值字段写成“三年前/高”等文本；SQLite NOT NULL 列必须有有限整数。 */
function finiteInteger(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback
}

function reviewOverrideCodes(review: Record<string, unknown> | null, text: string): Set<string> {
  const codes = new Set<string>()
  const overrideable = /^R-(P|L)-\d{2}$/u
  const overrides = Array.isArray(review?.machineOverrides) ? review.machineOverrides : []
  for (const item of overrides) {
    if (!item || typeof item !== 'object') continue
    const record = item as { code?: unknown; reason?: unknown; quote?: unknown }
    const code = String(record.code ?? '')
    const quote = typeof record.quote === 'string' ? record.quote.trim() : ''
    if (
      overrideable.test(code) &&
      String(record.reason ?? '').trim().length >= 2 &&
      quote.length >= 2 &&
      text.includes(quote)
    ) {
      codes.add(code)
    }
  }
  const issues = Array.isArray(review?.issues) ? review.issues : []
  for (const item of issues) {
    if (!item || typeof item !== 'object') continue
    const issue = item as {
      code?: unknown
      message?: unknown
      quote?: unknown
      anchor?: { quote?: unknown }
    }
    const code = String(issue.code ?? '')
    const quote =
      typeof issue.quote === 'string'
        ? issue.quote.trim()
        : typeof issue.anchor?.quote === 'string'
          ? issue.anchor.quote.trim()
          : ''
    if (
      overrideable.test(code) &&
      /机检误报|机器误报/u.test(String(issue.message ?? '')) &&
      quote.length >= 2 &&
      text.includes(quote)
    ) {
      codes.add(code)
    }
  }
  return codes
}

function styleTextList(value: unknown, maxItems = 8, maxLength = 240): string[] {
  if (!Array.isArray(value)) return []
  return [
    ...new Set(
      value
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter((item) => item.length > 0 && item.length <= maxLength),
    ),
  ].slice(0, maxItems)
}

/** 风格包定性说明与指标同源读取；旧 YAML 没有 guidance 时保持兼容。 */
function parseStyleGuidance(value: unknown): StyleGuidance | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 600)
      : ''
  const guidance: StyleGuidance = {
    ...(description ? { description } : {}),
    ...(styleTextList(raw.narrativeVoice).length
      ? { narrativeVoice: styleTextList(raw.narrativeVoice) }
      : {}),
    ...(styleTextList(raw.sentenceRhythm).length
      ? { sentenceRhythm: styleTextList(raw.sentenceRhythm) }
      : {}),
    ...(styleTextList(raw.dialogueStyle).length
      ? { dialogueStyle: styleTextList(raw.dialogueStyle) }
      : {}),
    ...(styleTextList(raw.imageryStyle).length
      ? { imageryStyle: styleTextList(raw.imageryStyle) }
      : {}),
    ...(styleTextList(raw.pacing).length ? { pacing: styleTextList(raw.pacing) } : {}),
    ...(styleTextList(raw.sensory).length ? { sensory: styleTextList(raw.sensory) } : {}),
    ...(styleTextList(raw.avoid).length ? { avoid: styleTextList(raw.avoid) } : {}),
  }
  return Object.keys(guidance).length > 0 ? guidance : undefined
}

function normalizeStyleReview(value: unknown): StyleReview | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const verdict =
    raw.verdict === 'aligned' || raw.verdict === 'deviates' || raw.verdict === 'unknown'
      ? raw.verdict
      : 'unknown'
  const summary = typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 1200) : ''
  if (!summary) return undefined
  return { verdict, summary }
}

function readYamlObject(path: string): Record<string, unknown> | null {
  const read = (candidate: string): Record<string, unknown> | null => {
    if (!existsSync(candidate)) return null
    try {
      const value = parseYaml(readFileSync(candidate, 'utf8')) as unknown
      return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null
    } catch {
      return null
    }
  }
  // 主文件损坏或写入中途被读到时，回退到上一份健康快照。
  return read(path) ?? read(`${path}.bak`)
}

function toGateReview(
  raw: Record<string, unknown> | null,
  subjectHash: string,
): GateReview | undefined {
  if (!raw) return undefined
  const rawScores = raw.scores
  const scores =
    rawScores && typeof rawScores === 'object' && !Array.isArray(rawScores)
      ? Object.fromEntries(
          Object.entries(rawScores as Record<string, unknown>)
            .map(([id, value]) => {
              if (typeof value === 'number') return [id, value] as const
              if (
                value &&
                typeof value === 'object' &&
                typeof (value as { score?: unknown }).score === 'number'
              ) {
                return [id, (value as { score: number }).score] as const
              }
              return null
            })
            .filter((entry): entry is readonly [string, number] => entry !== null),
        )
      : undefined
  const issues = Array.isArray(raw.issues)
    ? raw.issues
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          code: String(item.code ?? 'R-X-00'),
          severity: (item.severity === 'blocking' || item.severity === 'report'
            ? item.severity
            : 'advisory') as 'blocking' | 'advisory' | 'report',
          message: typeof item.message === 'string' ? item.message : '',
          anchor:
            item.anchor && typeof item.anchor === 'object'
              ? { quote: String((item.anchor as { quote?: unknown }).quote ?? '') }
              : undefined,
        }))
    : []
  const machineOverrides = Array.isArray(raw.machineOverrides)
    ? raw.machineOverrides
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          code: String(item.code ?? ''),
          reason: String(item.reason ?? ''),
          quote: String(item.quote ?? '') || undefined,
        }))
        .filter((item) => item.code && item.reason.trim().length >= 2)
    : []
  const proofs = Array.isArray(raw.proofs)
    ? raw.proofs
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          kind: String(item.kind ?? 'quote'),
          quote: String(item.quote ?? ''),
        }))
    : []
  const styleReview = normalizeStyleReview(raw.styleReview)
  return {
    subjectHash: typeof raw.subjectHash === 'string' ? raw.subjectHash : subjectHash,
    scores,
    issues,
    proofs,
    ...(machineOverrides.length ? { machineOverrides } : {}),
    ...(styleReview ? { styleReview } : {}),
  }
}
