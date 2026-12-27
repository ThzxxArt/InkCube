/**
 * @inkcube/contract
 *
 * 单一契约源：主进程 / preload / renderer / CLI / 插件共享。
 * 本包不得依赖任何其它 @inkcube/*，保持零环。
 */

export const RULEPACK_VERSION = '1.1.1'
export const DEFAULT_MIN_SCORE = 120
export const DEFAULT_MAX_REVISE_ROUNDS = 3
export const DEFAULT_NIGHT_RUN_CHAPTERS = 5
export const DEFAULT_NIGHT_RUN_BUDGET_CENTS = 800

/**
 * 模型请求默认总超时：覆盖 effort=max 的长推理窗口。
 * 桌面设置、CLI 与 Provider 文档统一引用这组常量，避免各入口默认值漂移。
 */
export const DEFAULT_LLM_REQUEST_TIMEOUT_MS = 2_700_000
export const DEFAULT_LLM_CATALOG_TIMEOUT_MS = 30_000
export const DEFAULT_LLM_MAX_RETRIES = 2
export const DEFAULT_LLM_RETRY_DELAY_MS = 800

export const STAGES = [
  'idle',
  'P0',
  'P1',
  'P2',
  'P3',
  'P4',
  'P5',
  'P6',
  'P7',
  'P8',
  'P9',
  'done',
] as const
export type Stage = (typeof STAGES)[number]
export type PipelineStage = Exclude<Stage, 'idle' | 'done'>

export const PIPELINE_STAGES = STAGES.filter(
  (stage): stage is PipelineStage => stage !== 'idle' && stage !== 'done',
)

export const GENRES = [
  '玄幻',
  '仙侠',
  '奇幻',
  '武侠',
  '都市',
  '历史',
  '军事',
  '言情',
  '悬疑',
  '科幻',
  '游戏竞技',
  '现实题材',
] as const
export type Genre = (typeof GENRES)[number]

export const PLATFORMS = ['fanqie', 'qidian', 'qimao', 'jinjiang', 'none'] as const
export type Platform = (typeof PLATFORMS)[number]

export const STYLE_PACKS = [
  'cold-suspense',
  'hot-xuanhuan',
  'sweet-romance',
  'ancient-elegant',
  'urban-realist',
  'sci-fi-hard',
  'wuxia-classic',
  'light-comedy',
  'none',
] as const
export type StylePackId = (typeof STYLE_PACKS)[number]

/**
 * 定点去 AI 味精修（Human Polish）的修改类别。
 * 与规则层人味体检的 hit kind 对齐，并保留改写用途分类。
 */
export const HUMAN_POLISH_CATEGORIES = [
  'translationese',
  'ai-cliche',
  'abstract',
  'summary',
  'contrast',
  'weak-modifier',
  'omniscient',
  'parallel',
  'telegraph',
  'dialogue',
  'rhythm',
  'other',
] as const
export type HumanPolishCategory = (typeof HUMAN_POLISH_CATEGORIES)[number]

export interface StyleMetricRange {
  min: number
  max: number
}

/**
 * 风格包的定性说明。
 *
 * 指标区间只能告诉模型“数字大概是多少”，无法告诉它“这种文风读起来是什么感觉”。
 * 这里把叙述声音、句法、对话、意象、节奏与禁忌一并注入执笔/评审提示词，
 * 让 P4 能在正文里指出具体偏离，而不是拿单一数字判生死。
 */
export interface StyleGuidance {
  description?: string
  narrativeVoice?: string[]
  sentenceRhythm?: string[]
  dialogueStyle?: string[]
  imageryStyle?: string[]
  pacing?: string[]
  sensory?: string[]
  avoid?: string[]
}

/** 运行时风格包画像，来自 resources/styles/<id>.yaml。 */
export interface StyleProfile {
  id: StylePackId
  name: string
  guidance?: StyleGuidance
  metrics: Record<string, StyleMetricRange>
  tolerance: number
}

/** P4 评审对本章风格是否偏离风格包的明确结论。 */
export interface StyleReview {
  verdict: 'aligned' | 'deviates' | 'unknown'
  summary: string
}

export const PLUGIN_KINDS = [
  'provider:llm',
  'provider:store',
  'tool',
  'agent',
  'stage',
  'gate',
  'rulepack',
  'ui',
  'exporter',
  'theme',
] as const
export type PluginKind = (typeof PLUGIN_KINDS)[number]

export const UI_SLOTS = [
  'titlebar.actions',
  'titlebar.status',
  'sidebar.sections',
  'sidebar.footer',
  'stage.views',
  'drawer.cards',
  'drawer.tabs',
  'dock.panels',
  'settings.section',
  'shelf.card.badge',
  'command.widget',
  'manuscript.right.tab',
  'quality.column',
  'trace.detail.section',
  'editor.provider',
  'theme.tokens',
] as const
export type UiSlot = (typeof UI_SLOTS)[number]

export const AGENT_IDS = [
  'planner',
  'worldsmith',
  'caster',
  'outliner',
  'drafter',
  'reviewer',
  'continuity',
  'showrunner',
] as const
export type AgentId = (typeof AGENT_IDS)[number]

export type GateSeverity = 'blocking' | 'advisory' | 'report'
export type GateId = `PG-${string}` | `XG-${string}`
export type RuleCodeGroup = 'F' | 'L' | 'P' | 'C' | 'X' | 'S'

export interface Anchor {
  paragraph: number
  offsetFrom: number
  offsetTo: number
  quote: string
}

export interface GateFinding {
  gate: GateId
  code: string
  severity: GateSeverity
  message: string
  anchor?: Anchor
  expect?: unknown
  actual?: unknown
  fixHint?: string
}

export interface GateReport {
  pass: boolean
  blocking: GateFinding[]
  advisory: GateFinding[]
  evaluatedAt: string
  rulepackVersion: string
  idempotent?: boolean
  exemptions?: GateExemption[]
}

export interface ScoreDimension {
  id: `R-W-${string}`
  name: string
  max: number
  group: 'A' | 'B' | 'C'
  source: 'machine' | 'model' | 'hybrid'
}

export interface ChapterScore {
  chapterNo: number
  total: number
  groupA: number
  groupB: number
  groupC: number
  machineTotal: number
  dimensions: Record<string, number>
}

export interface PipelineStatus {
  projectId: string
  chapterNo: number
  stage: Stage
  score?: number
  blockingCount: number
  updatedAt: string
}

export interface ProjectMeta {
  author: string
  tags: string[]
  premise: string
  sellingPoint: string
  targetAudience: string
  pov: string
  mainline: string
  rhythm: string
  referenceWorks: string[]
  forbidden: string[]
  updateCadence: string
  notes: string
}

export type ProjectMetaInput = Partial<ProjectMeta>

export interface CreateProjectInput {
  title: string
  genre: Genre
  platform: Platform
  stylePack: StylePackId
  totalChapters: number
  wordsMin: number
  wordsMax: number
  /** P4 评分门槛；缺省 120。开书向导第 5 步可直接设置。 */
  minScore?: number
  budgetCents: number
  rootPath: string
  /** 创作档案：作者、标签、故事定位与蓝图偏好；全部可选。 */
  meta?: ProjectMetaInput
}

export interface ProjectSummary {
  id: string
  title: string
  genre: Genre
  platform: Platform
  stylePack: StylePackId
  archivedChapters: number
  totalChapters: number
  averageScore: number | null
  updatedAt: string
  createdAt?: string
  status?: ProjectStatus
  rootPath: string
  /** 创作档案摘要：作者笔名，旧项目可能为空。 */
  author?: string
  /** 创作档案摘要：作品标签，旧项目可能为空。 */
  tags?: string[]
  /** 按项目评分门槛计算的健康度；列表页不必再猜默认门槛。 */
  health?: ProjectHealth
}

export type ProjectHealth = 'green' | 'yellow' | 'red'
export type ProjectStatus = 'writing' | 'completed'

export interface RecoveryStatus {
  needsHumanReview: boolean
  partial: string[]
  at?: string
  note?: string
}

export interface ProjectDetail extends ProjectSummary {
  wordsMin: number
  wordsMax: number
  minScore: number
  budgetCents: number
  totalWords: number
  scoredChapters: number
  health: ProjectHealth
  recovery: RecoveryStatus
  /** 创作档案；旧项目缺失时返回空值。 */
  meta?: ProjectMeta
}

export interface ProjectSettingsInput {
  wordsMin?: number
  wordsMax?: number
  minScore?: number
  budgetCents?: number
  totalChapters?: number
}

/** 开书素材类型：大纲、设定集或其他作者资料。 */
export type ProjectMaterialKind = 'outline' | 'setting' | 'other'
/** 归一化后的素材格式；原件不落盘，只保存可注入的纯文本。 */
export type ProjectMaterialFormat = 'text' | 'markdown' | 'json' | 'yaml' | 'docx'

/** 渲染进程读取用户选择的文件后交给主进程解析；data 只存在于内存。 */
export interface MaterialFileInput {
  name: string
  data: Uint8Array
}

/** 主进程解析后的素材候选；token 用于稍后保存到新建项目。 */
export interface MaterialCandidate {
  token: string
  name: string
  kind: ProjectMaterialKind
  format: ProjectMaterialFormat
  bytes: number
  chars: number
  tokens: number
  digest: string
  preview: string
}

export interface ProjectMaterial {
  id: string
  name: string
  kind: ProjectMaterialKind
  format: ProjectMaterialFormat
  chars: number
  tokens: number
  digest: string
  importedAt: string
  preview: string
}

export interface ProjectMaterialImportInput {
  token: string
  kind?: ProjectMaterialKind
}

export interface ProjectMaterialImportResult {
  files: ProjectMaterial[]
  totalChars: number
  totalTokens: number
}

export const MATERIAL_LIMITS = {
  maxFiles: 20,
  maxFileBytes: 16 * 1024 * 1024,
  maxBatchBytes: 64 * 1024 * 1024,
  maxTotalChars: 2_000_000,
} as const

export interface ProjectCopyInput {
  projectId: string
  title: string
  rootPath: string
}

export interface ProjectDeleteInput {
  projectId: string
  confirmTitle: string
}

export interface ProjectSampleInput {
  rootPath?: string
}

export interface ProjectRestoreInput {
  bundlePath: string
  targetPath: string
}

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

export interface ChapterRevisionSummary {
  id: string
  kind: string
  actor: string
  createdAt: string
  contentHash: string
  preview: string
}

export interface ChapterRevisionDetail extends ChapterRevisionSummary {
  content: string
}

/** 人工 P5 修订与自动修订分别计数；人工修订不设硬上限。 */
export interface ChapterRevisionStats {
  manual: number
  auto: number
  total: number
}

export interface ChapterIssue {
  code: string
  severity: GateSeverity
  message: string
  gate?: GateId
  anchor?: Anchor
  fixHint?: string
  exempted?: boolean
  exempt?: boolean
  exemptionReason?: string
}

export interface ChapterArchiveComparison {
  chapterNo: number
  archivedAt: string | null
  archivedRevisionId: string | null
  changedCharacters: number
  insertedCharacters: number
  deletedCharacters: number
  changedParagraphs: number
  hasArchivedVersion: boolean
}

export interface ChapterRestoreInput {
  revisionId: string
  reason?: string
}

export interface GateExemption {
  id: string
  projectId: string
  chapterNo: number
  code: string
  reason: string
  actor: string
  createdAt: string
  expiresAt?: string
}

export interface GateExemptionInput {
  chapterNo: number
  code: string
  reason: string
}

export interface ChapterSnapshotFile {
  name: string
  path: string
  createdAt: string
}

export interface ChapterGenerateRequest {
  minScore: number
  autoRevise: boolean
  drafterModel?: string
  reviewerModel?: string
}

export interface ChapterGenerateAttempt {
  attempt: number
  score: number
  minScore: number
  scorePassed: boolean
  /** false 表示 P3/P5 前置门控已阻断，本轮尚未进入 P4 评分。 */
  scoreAvailable?: boolean
  archived: boolean
  gatePass: boolean
  words: number
  blocking: number
  blockingCodes: string[]
}

export type ChapterGenerateStopReason =
  | 'archived'
  | 'score-below-threshold'
  | 'gate-blocked'
  | 'preflight-blocked'
  | 'no-progress'
  | 'max-rounds'

export interface ChapterGenerateReport {
  chapterNo: number
  score: number
  archived: boolean
  gatePass: boolean
  costCents: number
  blocking: number
  status: 'done' | 'skipped' | 'paused'
  minScore?: number
  scorePassed?: boolean
  scoreAvailable?: boolean
  blockingCodes?: string[]
  attempts?: ChapterGenerateAttempt[]
  maxAttempts?: number
  stopReason?: ChapterGenerateStopReason
}

/**
 * 主进程保留的本章最近一次生成状态。
 *
 * 页面切换会卸载 ManuscriptView；只把自动修订记录放在组件内会导致
 * “轨迹台 → 稿件台”后面板消失。这里由主进程持有快照，渲染层重新挂载时回读。
 */
export interface ChapterGenerationState {
  chapterNo: number
  running: boolean
  progress: string
  log: string[]
  attempts: ChapterGenerateAttempt[]
  stopReason: ChapterGenerateStopReason | null
  updatedAt: string
}

/**
 * 整章生成进度事件。
 *
 * 主进程允许不同项目并行生成；只传一行文本会让 A 书的进度出现在 B 书页面。
 * 事件必须带 projectId + chapterNo，渲染层按当前项目/章节过滤。
 */
export interface ChapterGenerateProgressEvent {
  projectId: string
  chapterNo: number
  message: string
  at: string
}

/**
 * 模型实时活动事件。
 *
 * 长任务里单次模型调用可能持续数分钟；只发“阶段开始”会让界面长时间静止。
 * 这里把思考/正文增量、已用时长和阶段一起送到渲染层，让用户能看见模型在动。
 */
export interface ModelActivity {
  scope: 'chapter' | 'blueprint' | 'nightrun'
  projectId: string
  chapterNo?: number
  active: boolean
  kind: 'stage' | 'reasoning' | 'text' | 'done' | 'error'
  stage?: string
  message?: string
  /** 仅 text 事件携带，最近一小段正文，用于界面预览。 */
  textTail?: string
  textChars: number
  reasoningChars: number
  elapsedMs: number
}

export type DataScope =
  | 'project'
  | 'chapter'
  | 'quality'
  | 'outline'
  | 'worldbook'
  | 'cost'
  | 'trace'
  | 'pipeline'
  | 'checkpoint'
  | 'plugins'
  | 'settings'
  | 'runtime'

/** 主进程在数据变更后广播；渲染层按 scope 做失效刷新，避免各页面各拿一份旧快照。 */
export interface DataChangedEvent {
  channel: string
  scopes: DataScope[]
  projectId?: string
  chapterNo?: number
  at: string
}

export type RuntimeOperationKind = 'chapter' | 'stage' | 'blueprint' | 'nightrun'

/** 主进程当前真正持有的项目级运行任务；渲染层重载后据此恢复后台状态。 */
export interface RuntimeOperation {
  /** 传给 run.cancel 的操作键。 */
  key: string
  projectId: string
  kind: RuntimeOperationKind
  label: string
  chapterNo?: number
  startedAt: string
}

export interface RuntimeSnapshot {
  operations: RuntimeOperation[]
  at: string
}

export type PipelineProgressStatus = 'running' | 'passed' | 'failed' | 'cancelled'

/** P0–P9 的结构化进度；与字符串 progress 并存，UI 用它驱动阶段灯带。 */
export interface PipelineProgressEvent {
  projectId: string
  chapterNo: number
  stage: Stage
  status: PipelineProgressStatus
  message?: string
  /** 自动修订的尝试序号；从 1 开始。 */
  attempt?: number
  /** 运行来源；用于全局中止选择正确的 run key。 */
  operation?: 'chapter' | 'nightrun' | 'blueprint'
  at: string
}

export interface ChapterReviseRequest {
  drafterModel?: string
}

export interface ChapterReviseReport {
  text: string
  costCents: number
  issues: number
}

/** 一条可逐字定位、可单独接受/拒绝的去 AI 味修改。 */
export interface HumanPolishEdit {
  id: string
  category: HumanPolishCategory
  /** 必须逐字出现在当前正文中且唯一，用于定位替换范围。 */
  before: string
  /** 替换后的文本；只改表达，不改剧情事实。 */
  after: string
  /** 给作者看的中文理由：问题在哪类表达、为何这样改。 */
  reason: string
}

export interface HumanPolishRejected {
  before: string
  reason: string
}

/** 人味体检摘要；用于修改前后对比，不是门控分数。 */
export interface HumanPolishAuditSummary {
  chars: number
  sentenceCount: number
  paragraphCount: number
  translationese: number
  aiCliche: number
  abstractDensity: number
  weakModifier: number
  weakModifierDensity: number
  omniscient: number
  parallel: number
  metaphorDensity: number
  sentenceLengthCv: number
  shortSentenceRatio: number
  shortSentenceRun: number
  paragraphLengthCv: number
  singleSentenceParagraphRatio: number
  dialogueRatio: number
  shortDialogueRatio: number
  signals: string[]
}

export interface ChapterHumanPolishRequest {
  drafterModel?: string
}

export interface ChapterHumanPolishReport {
  edits: HumanPolishEdit[]
  rejected: HumanPolishRejected[]
  costCents: number
  before: HumanPolishAuditSummary
  after: HumanPolishAuditSummary
  /** 应用全部有效 edits 后的候选正文（未落盘）。 */
  text: string
}

export interface ChapterHumanPolishApplyReport {
  applied: number
  rejected: HumanPolishRejected[]
  text: string
}

export interface ChapterReviewRequest {
  reviewerModel?: string
}

export interface ChapterReviewReport {
  total: number
  issues: number
  costCents: number
  report: GateReport
}

export interface ChapterWorldPlanRequest {
  drafterModel?: string
}

export interface ChapterWorldPlanReport {
  rules: number
  costCents: number
  report: GateReport
}

export interface ChapterSemanticItem {
  id: string
  pass: boolean
  note: string
  quote?: string
}

export interface ChapterSemanticRequest {
  reviewerModel?: string
}

export interface ChapterSemanticReport {
  issues: number
  costCents: number
  report: GateReport
  semantic: ChapterSemanticItem[]
}

export interface ChapterLedgerRequest {
  drafterModel?: string
}

export interface ChapterLedgerReport {
  entities: number
  items: number
  foreshadows: number
  timeline: number
  factions: number
  powers: number
  addresses: number
  deltaPath: string
  costCents: number
  report: GateReport
}

export interface ChapterFinalizeRequest {
  drafterModel?: string
}

export interface ChapterFinalizeReport {
  receipt: ArchiveReceipt
  costCents: number
  report: GateReport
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
  groupA?: number | null
  groupB?: number | null
  groupC?: number | null
  /** 人工 P5 修订轮数；来自 state/revise-NNN.json。 */
  manualRounds?: number
  /** 自动修订尝试次数；与人工轮数分开统计。 */
  autoRounds?: number
  /** 本章已记录的真实成本（分），含失败/截断调用。 */
  costCents?: number
  /** P4 对本章风格的明确结论；旧评审没有该字段。 */
  styleVerdict?: StyleReview['verdict']
  /** P4 风格结论的中文摘要。 */
  styleSummary?: string
}

/** 人工 P5 修订前的评分/阻断基线，用于 PG-08 回归判定与稿件台展示。 */
export interface ReviewRevisionInfo {
  /** 修订前总评分；没有旧评审时为 null。 */
  previousScore: number | null
  /** 当前评审总分相对修订前的变化；无法比较时为 null。 */
  scoreDelta: number | null
  /** 本次修订新增的 blocker 码（已排除修订前就存在的同码问题）。 */
  newBlockerCodes: string[]
  /** 修订是否触及修订前 blocker 的正文锚点；没有带锚点的旧 blocker 时为 null。 */
  touchedIssueAnchors: boolean | null
  capturedAt: string
}

export interface ReviewDetail {
  chapterNo: number
  total: number
  groupA: number
  groupB: number
  groupC: number
  machineTotal: number
  dimensions: Record<string, number>
  /** 当前项目门槛；用于稿件台直接显示“多少分算达标”。 */
  minScore?: number
  /** 总分/A 组/模型维度是否达到门槛（不代表正文未改）。 */
  pass?: boolean
  /** 评审快照是否已落后于当前正文。 */
  stale?: boolean
  subjectHash?: string
  reviewedAt?: string | null
  issueCount?: number
  modelTotal?: number | null
  /** 未达标的可读原因，直接展示给作者。 */
  blockingReasons?: string[]
  /** 本次修订相对修订前基线的变化；没有修订基线时省略。 */
  revision?: ReviewRevisionInfo
  /** P4 对本章风格的明确结论；旧评审没有该字段。 */
  styleReview?: StyleReview
}

export interface TraceRunSummary {
  id: string
  projectId: string | null
  agentId: string
  chapterNo: number | null
  stage: string | null
  model: string
  status: string
  startedAt: string
  endedAt: string | null
  durationMs: number | null
  traceId: string
  tokensIn: number
  tokensOut: number
  cacheHitTokens: number
  costCents: number
}

export interface ArchiveReceipt {
  txid: string
  idempotent: boolean
  committedAt: string
}

export interface NightRunRequest {
  chapters: number
  budgetCents: number
  minScore: number
  autoRevise: boolean
  /** 自动修订轮数；缺省使用应用设置。 */
  maxReviseRounds?: number
  onError: 'pause' | 'skip'
  drafterModel?: string
  reviewerModel?: string
}

export interface NightRunChapterRecord {
  chapterNo: number
  score: number
  words: number
  rejected: number
  costCents: number
  status: 'done' | 'skipped' | 'paused'
  scorePassed?: boolean
  scoreAvailable?: boolean
  blockingCodes?: string[]
  attempts?: number
}

export type NightRunPauseReason =
  'checkpoint' | 'blueprint' | 'quality' | 'budget' | 'cancelled' | 'external' | 'error'

export interface NightRunReport {
  chapters: number
  completed: number
  skipped: number
  paused: boolean
  costCents: number
  records: NightRunChapterRecord[]
  /** 挂起原因；区分 G-C/G-B 人工闸门、质量、预算、中止与外部暂停。 */
  pauseReason?: NightRunPauseReason
  error?: string
}

export interface SecretStatus {
  configured: boolean
  tail: string | null
}

export interface SearchHit {
  source: string
  title: string
  path: string
  snippet: string
  score: number
}

export interface OutlineRow {
  chapterNo: number
  title: string
  status: string
  wordCount: number
  score: number | null
  beats: number
}

export interface WorldEntity {
  id: string
  kind: string
  name: string
  aliases: string[]
  summary: string
  locked: string | null
  firstChapter: number | null
  status: string
}

export interface WorldEntityInput {
  id?: string
  kind: string
  name: string
  aliases: string[]
  summary: string
  locked?: string | null
  firstChapter?: number | null
  status?: string
  /** 修改 locked 字段时的 G-D 原因，必填 */
  reason?: string
}

export type LedgerDiffType = 'missing_in_ledger' | 'missing_in_text' | 'locked_drift'

export interface LedgerDiffDetail {
  type: LedgerDiffType
  entity?: string
  field?: string
  expected?: string
  actual?: string
}

export interface LedgerConflict {
  chapterNo: number
  code: string
  severity: GateSeverity
  message: string
  quote?: string
  /** 结构化对账差异；只报告不自动修复。 */
  diff?: LedgerDiffDetail
}

export interface ForeshadowLedgerRow {
  id: string
  code: string
  title: string
  state: string
  plantedChapter: number
  plannedPayoff: number | null
  paidChapter: number | null
  weight: number
}

export interface ForeshadowUpdateInput {
  code: string
  title?: string
  state: 'planted' | 'advanced' | 'paid' | 'abandoned'
  plantedChapter?: number
  plannedPayoff?: number | null
  paidChapter?: number | null
  weight?: number
  reason?: string
}

export interface WorldTimelineRow {
  id: string
  chapterNo: number
  storyTime: string
  summary: string
  location: string
  cast: string[]
}

export interface WorldFactionRow {
  id: string
  a: string
  b: string
  relation: string
  since: number
  evidence: string
}

export interface WorldPowerRow {
  id: string
  owner: string
  name: string
  level: string
  cost: string
  limits: string
  evidence: string
}

export interface WorldItemRow {
  id: string
  name: string
  owner: string
  state: string
  chapterNo: number
  evidence: string
}

export interface WorldAddressRow {
  id: string
  from: string
  to: string
  term: string
  context: string
  evidence: string
}

export interface WorldTabooRow {
  id: string
  scope: string
  rule: string
  penalty: string
}

export type LedgerTable = 'timeline' | 'faction' | 'power' | 'item' | 'address' | 'taboo'

export interface LedgerEntryInput {
  table: LedgerTable
  id?: string
  data: Record<string, unknown>
  reason?: string
}

export interface WorldLedgerOverview {
  foreshadows: ForeshadowLedgerRow[]
  timeline: WorldTimelineRow[]
  factions: WorldFactionRow[]
  powers: WorldPowerRow[]
  items: WorldItemRow[]
  addresses: WorldAddressRow[]
  taboos: WorldTabooRow[]
}

export interface CheckpointSettings {
  enabled: boolean
  every: number
}

export interface CheckpointStatus extends CheckpointSettings {
  pending: boolean
  chapterNo: number | null
  archivedChapters: number
  createdAt?: string
  passedAt?: string
  note?: string
}

export interface CheckpointSample {
  chapterNo: number
  title: string
  status: string
  score: number | null
  wordCount: number
  summary: Record<string, unknown> | null
  handoff: Record<string, unknown> | null
  entities: number
  foreshadows: number
  timeline: number
  items: number
  gate: { pass: boolean; blocking: number; advisory: number } | null
}

export interface BriefInfo {
  stage: PipelineStage
  role: string
  objective: string
  digest: string
  rulepackVersion: string
  stylePack: string
}

export interface ChapterPlanInput {
  title: string
  pov?: string
  goal?: string
  obstacle?: string
  hook?: string
  beats: Array<{ goal: string; obstacle: string; turn: string }>
  wordTarget?: { min: number; max: number }
  /**
   * 章卡字数区间来源。
   * - project：模型/蓝图自动生成，跟随项目设置；
   * - manual：作者在章卡表显式修改，作为本章合同。
   * 旧计划没有该字段时按 project 处理，避免模型缩窄区间后覆盖项目设置。
   */
  wordTargetSource?: 'project' | 'manual'
}

export interface BlueprintRequest {
  chapterCount: number
  premise?: string
  sellingPoint?: string
  volumeCount?: number
  mainline?: string
  rhythm?: string
  targetAudience?: string
  pov?: string
  referenceWorks?: string[]
  forbidden?: string[]
  notes?: string
  tags?: string[]
  preserveEdits?: boolean
  drafterModel?: string
}

export interface BlueprintReport {
  chapters: number
  entities: number
  volumes: number
  costCents: number
  blueprintPath: string
  logline: string
  /** 本次蓝图生成注入的作者素材份数与总字数。 */
  materials?: number
  materialChars?: number
}

export interface BlueprintWorldRule {
  title: string
  detail: string
}

export interface BlueprintFaction {
  name: string
  goal: string
}

export interface BlueprintCharacter {
  name: string
  role: string
  motivation: string
  locked?: string
}

export interface BlueprintVolume {
  title: string
  chapters: number
  arc: string
}

export interface BlueprintForeshadow {
  code: string
  title: string
  payoffChapter?: number
}

export interface BlueprintDocument {
  schema?: string
  generatedAt?: string
  projectId?: string
  logline: string
  themes: string[]
  worldRules: BlueprintWorldRule[]
  factions: BlueprintFaction[]
  characters: BlueprintCharacter[]
  volumes: BlueprintVolume[]
  foreshadows: BlueprintForeshadow[]
}

export interface BlueprintGateStatus {
  exists: boolean
  pending: boolean
  digest?: string
  acceptedAt?: string
}

/** 蓝图生成进度；必须带 projectId，避免多项目并行时串台。 */
export interface BlueprintProgressEvent {
  projectId: string
  message: string
  at: string
}

export interface MarketPlugin {
  id: string
  name: string
  version: string
  description: string
  author?: string
  kinds: PluginKind[]
  permissions: Record<string, unknown>
  /** bundled=随包官方目录；remote=自定义 JSON 索引；github=GitHub topic 发现。 */
  source: 'bundled' | 'remote' | 'github'
  checksum?: string
  downloadUrl?: string
  localPath?: string
  /** 生态运营元数据；旧索引没有这些字段时保持 undefined。 */
  category?: string
  tags?: string[]
  homepage?: string
  repository?: string
  changelog?: string
  featured?: boolean
  downloads?: number
  publishedAt?: string
  /** 官方验证/人工审核标记；未标记默认按社区插件展示。 */
  verified?: boolean
  license?: string
  engines?: {
    inkcube: string
    node: string
  }
}

export type RunEventKind =
  'system' | 'user' | 'assistant' | 'reasoning' | 'tool' | 'inject' | 'gate' | 'tx' | 'error'

export interface RunEvent {
  seq: number
  runId: string
  traceId: string
  at: string
  kind: RunEventKind
  payload: unknown
}

export interface TraceMessageSnapshot {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  chars: number
  estimatedTokens: number
}

export interface TraceRequestSnapshot {
  messages: TraceMessageSnapshot[]
  model?: string
  temperature?: number
  maxOutputTokens?: number
  stream?: boolean
  thinking?: unknown
  purpose?: string
  contextMeta?: unknown
  requestHash?: string
  inputChars: number
  estimatedTokens: number
}

export interface TraceUsageSnapshot {
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
  reasoningTokens?: number
  cachedTokens?: number
}

export interface TraceResponseSnapshot {
  text: string
  reasoning: string
  finishReason?: string
  responseHash?: string
  usage?: TraceUsageSnapshot
  error?: { message: string; code?: string; details?: unknown }
  outputChars: number
  reasoningChars: number
}

export interface TraceRunDetail {
  run: TraceRunSummary
  request: TraceRequestSnapshot | null
  response: TraceResponseSnapshot | null
  events: RunEvent[]
}

export interface AppInfo {
  name: string
  version: string
  electron: string
  node: string
  platform: string
  /** 当前应用支持的 SQLite schema 版本，由 store 统一提供。 */
  migrationVersion: number
  /** 内置规则包版本；界面与诊断包必须读取运行时值，不得写死。 */
  rulepackVersion: string
  logLevel: string
}

export type UpdateCheckStatus = 'available' | 'not-available' | 'unsupported' | 'error'
export type UpdateCheckSource = 'auto' | 'manual' | 'tray'
export type UpdateInstallMode = 'now' | 'quit'
export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'unsupported'
  | 'downloading'
  | 'downloaded'
  | 'scheduled'
  | 'error'
export type UpdateAssetKind = 'windows' | 'macos' | 'linux' | 'metadata' | 'other'

export interface UpdateReleaseAsset {
  name: string
  sizeBytes: number
  kind: UpdateAssetKind
}

/** 应用更新中心展示的 GitHub Release 元数据（正文为 Markdown 或 GitHub 渲染 HTML）。 */
export interface UpdateReleaseInfo {
  version: string
  tag: string
  name: string
  publishedAt?: string
  /** 固定为官方发布页或官方 tag 页；不接受远端任意 URL。 */
  url: string
  notes: string
  assets: UpdateReleaseAsset[]
  prerelease?: boolean
}

export interface UpdateProgress {
  percent: number
  transferredBytes: number
  totalBytes: number
  bytesPerSecond: number
}

/** 更新中心状态快照：检查、下载、安装进度统一经主进程推送。 */
export interface UpdateState {
  phase: UpdatePhase
  currentVersion: string
  release?: UpdateReleaseInfo
  message?: string
  supportMessage?: string
  canAutoUpdate: boolean
  platform: string
  progress?: UpdateProgress
  checkedAt?: string
  source?: UpdateCheckSource
  busy?: boolean
}

export interface UpdateStateEvent {
  state: UpdateState
  /** 主进程请求打开更新中心（自动发现新版本、托盘检查或下载完成）。 */
  open: boolean
}

export interface UpdateCheckResult {
  status: UpdateCheckStatus
  currentVersion: string
  /** 有新版本时的目标版本。 */
  version?: string
  /** unsupported / error 时给用户的可读原因。 */
  message?: string
  /** 最新 Release 的完整展示元数据（含 Markdown 正文与资产列表）。 */
  release?: UpdateReleaseInfo
  /** 当前环境是否可自动下载安装；false 时由更新中心引导打开发布页。 */
  canAutoUpdate?: boolean
  supportMessage?: string
  checkedAt?: string
  source?: UpdateCheckSource
}

/* ------------------------------------------------------------------ */
/* 导入 / 导出 / 投稿包                                                */
/* ------------------------------------------------------------------ */

export interface ImportedChapter {
  title: string
  content: string
  startLine: number
  chars: number
}

export interface ImportPreviewResult {
  filePath: string
  chapters: ImportedChapter[]
}

export interface ImportCommitInput {
  chapters: ImportedChapter[]
  source?: string
}

export type ExportFormat = 'md' | 'txt' | 'docx' | 'epub' | 'bundle' | 'submission'

export interface ExportRequest {
  format: ExportFormat
  includeToc?: boolean
  submission?: SubmissionRequest
}

export interface ExportResult {
  path: string
  bytes: number
  format: ExportFormat
  submissionReport?: SubmissionReport
}

export interface SubmissionRequest {
  synopsis: string
  tags: string[]
  updatePlan: string
  copyright: string
  aiAssisted: boolean
  notes: string
  hookScore?: number
  hooksVerified?: boolean
  coverCompliant?: boolean
  forbiddenWords?: string[]
  /** 作者显式标记的敏感项（如“未成年”“自伤细节”），命中即 SC-06 不通过。 */
  sensitiveFlags?: string[]
}

export type SubmissionCheckSource = 'machine' | 'hybrid' | 'model'

export interface SubmissionCheck {
  id: `SC-${string}`
  name: string
  source: SubmissionCheckSource
  weight: number
  passed: boolean
  note: string
}

export interface SubmissionReport {
  checks: SubmissionCheck[]
  weightedScore: number
  maxScore: number
  passed: boolean
  machinePassed: boolean
  missing: string[]
}

export interface CostChapterUsage {
  chapterNo: number
  costCents: number
  tokensIn: number
  tokensOut: number
}

export interface DataMaintenanceResult {
  projectId: string
  integrity: string
  foreignKeys: number
  tables: number
  sizeBytes: number
  durationMs: number
}

export interface CostSummary {
  projectCents: number
  todayCents: number
  totalCents: number
  tokensIn: number
  tokensOut: number
  /** 命中前缀缓存的输入 token；用于衡量缓存策略是否生效。 */
  cacheHitTokens?: number
  chapterUsage: CostChapterUsage[]
  budgetCents: number
}

/** 0.1.34 起的默认插件源：GitHub topic 发现 + Release 资产安装。 */
export const DEFAULT_PLUGIN_REGISTRY_SOURCE = 'github-topic:inkcube-plugin'

export type PluginRegistrySource =
  { type: 'github-topic'; topic: string } | { type: 'json'; url: string } | { type: 'off' }

const GITHUB_TOPIC_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/iu

/**
 * 解析插件源设置。
 *
 * 支持四种写法：
 * - `github-topic:inkcube-plugin`（默认）；
 * - `https://github.com/topics/inkcube-plugin`（等价写法）；
 * - `https://…/index.json`（自定义静态索引）；
 * - `off`（只看随包内置目录，不发起在线请求）。
 */
export function parsePluginRegistrySource(value: string): PluginRegistrySource | undefined {
  const text = value.trim()
  if (!text) return undefined
  if (/^off$/iu.test(text)) return { type: 'off' }
  if (/^github-topic:/iu.test(text)) {
    const topic = text
      .slice(text.indexOf(':') + 1)
      .trim()
      .toLowerCase()
    return GITHUB_TOPIC_PATTERN.test(topic) ? { type: 'github-topic', topic } : undefined
  }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return undefined
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  if (url.hostname === 'github.com' || url.hostname === 'www.github.com') {
    if (!url.pathname.startsWith('/topics/')) {
      return { type: 'json', url: text }
    }
    if (!url.search && !url.hash) {
      const match = /^\/topics\/([^/]+)\/?$/u.exec(url.pathname)
      if (match?.[1] && GITHUB_TOPIC_PATTERN.test(match[1])) {
        return { type: 'github-topic', topic: match[1].toLowerCase() }
      }
    }
    return undefined
  }
  return { type: 'json', url: text }
}

/**
 * 把 GitHub 仓库 URL 归一化后比较。
 *
 * 市场条目与插件清单必须指向同一个仓库，避免别的仓库用同名 id 抢占升级。
 */
export function normalizeRepositoryUrl(value: string | undefined): string | undefined {
  if (!value) return undefined
  const text = value.trim()
  if (!text) return undefined
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
    const host = url.hostname.toLowerCase().replace(/^www\./u, '')
    const path = url.pathname.replace(/\/+$/u, '').replace(/\.git$/iu, '')
    if (!path) return undefined
    return `${host}${path}`.toLowerCase()
  } catch {
    return undefined
  }
}

export function sameRepository(left?: string, right?: string): boolean {
  const a = normalizeRepositoryUrl(left)
  const b = normalizeRepositoryUrl(right)
  return Boolean(a && b && a === b)
}

export type ThemeMode = 'dark' | 'light' | 'system'

export interface AppSettings {
  theme: ThemeMode
  fontScale: number
  reducedMotion: boolean
  language: 'zh-CN' | 'en-US'
  autoSave: boolean
  /** 兼容旧字段名；值可为 `github-topic:<topic>`、http(s) JSON 索引或 `off`。 */
  pluginRegistryUrl: string
  /** 启动 15 秒后自动检查更新；手动检查不受影响。 */
  autoCheckUpdates: boolean
  devMode: boolean
  backupRetention: number
  chapterBudgetCents: number
  dayBudgetCents: number
  nightBudgetCents: number
  budgetAction: 'pause' | 'warn'
  backupDirectory: string
  logLevel: 'debug' | 'info' | 'warn' | 'error'
  /** 自动修订轮数（0–5）；总尝试次数 = 轮数 + 1。 */
  autoReviseRounds: number
  /** 无人值守：自动通过 G-B / G-C 人工闸门。默认关闭。 */
  unattendedMode: boolean
}

export interface PluginUiContribution {
  pluginId: string
  slot: UiSlot
  id: string
  title: string
  description?: string
  kind?: string
  /** 仅 theme.tokens 使用：CSS 变量到值的映射。 */
  tokens?: Record<string, string>
  /** 声明式插槽数据；渲染侧只读展示，不执行插件代码。 */
  data?: Record<string, string | number | boolean | null>
}

export interface PluginRegistryEntry {
  id: string
  title: string
  pluginId: string
  /** 被后加载插件覆盖的同名条目所有者（先加载者在前）。 */
  overrides?: string[]
}

export interface PluginRegistryDetails {
  tools: PluginRegistryEntry[]
  agents: PluginRegistryEntry[]
  gates: PluginRegistryEntry[]
  stages: PluginRegistryEntry[]
}

export interface ModelCapability {
  id: string
  context: number
  maxOutput: number
  supportsTools: boolean
  supportsJson: boolean
  supportsThinking: boolean
  /** 支持的 reasoning effort 档位；空数组表示只有开/关，没有强度分级 */
  reasoningEfforts?: LlmReasoningEffort[]
  price: {
    inputPerMTok: number
    outputPerMTok: number
    cacheHitPerMTok: number
  }
}

export interface ModelsConfig {
  schema: 'inkcube/models@1'
  defaults: Record<string, string>
  models: ModelCapability[]
  /** 价格口径；缺省视为旧版美元配置，加载时折算为人民币。 */
  priceCurrency?: 'CNY' | 'USD'
}

export interface ModelCapabilitySnapshot {
  defaults: Record<string, string>
  models: ModelCapability[]
  source: 'config' | 'probe'
  /** 探测所属 Provider；避免切换 Provider 后误用旧目录 */
  provider?: LlmProviderId
  baseUrl?: string
  /** 模型目录地址；目录来源变化后旧价格不能继续用于计费。 */
  modelsUrl?: string
  /** provider + 端点 + 目录 + 认证方式的指纹；用于拒绝跨端点复用旧快照。 */
  authIdentity?: string
  probedAt?: string
  available?: string[]
  /** 价格口径；旧快照没有该字段时视为美元，重新探测后写入 CNY。 */
  priceCurrency?: 'CNY'
}

export interface PluginPermissions {
  fs?: {
    read?: string[]
    write?: string[]
  }
  net?: string[]
  db?: {
    read?: string[]
    write?: string[]
  }
  llm?: {
    budget?: {
      maxCallsPerChapter?: number
    }
  }
  ui?: {
    slots?: UiSlot[]
  }
  secrets?: string[]
}

export interface PluginManifest {
  apiVersion: 'inkcube/v1'
  id: string
  name: string
  version: string
  kind: PluginKind[]
  description?: string
  category?: string
  tags?: string[]
  homepage?: string
  repository?: string
  engines: {
    inkcube: string
    node: string
  }
  entry: {
    host: string
    ui?: string
  }
  author?: {
    name: string
    url?: string
    email?: string
  }
  license?: string
  permissions: PluginPermissions
  config?: {
    schema?: string
    defaults?: Record<string, unknown>
  }
  trust?: {
    signature?: string
    /** ed25519 SPKI DER 的 base64；与 signature 成对出现。 */
    publicKey?: string
    /** 发布者密钥指纹；缺省由 publicKey 计算。 */
    keyId?: string
    checksum?: string
    /** 整个插件包的确定性摘要；入口之外的文件也受约束。 */
    packageChecksum?: string
  }
}

export type PermissionScope = string
export type PluginAuditResult = 'allowed' | 'denied' | 'error'

export interface PluginAuditEntry {
  id: string
  pluginId: string
  scope: PermissionScope
  target: string | null
  result: PluginAuditResult
  at: string
}

export interface PluginRuntimeInfo {
  id: string
  version: string
  status: 'active' | 'disabled' | 'failed'
  kinds: PluginKind[]
  loadedAt?: string
  error?: string
}

export interface PluginSummary {
  id: string
  name: string
  version: string
  kinds: PluginKind[]
  enabled: boolean
  status: 'active' | 'disabled' | 'failed'
  permissions: Record<string, unknown>
  source?: 'builtin' | 'installed' | 'example'
  lastError?: string
  path?: string
  shadowedCopies?: number
  description?: string
  category?: string
  tags?: string[]
  author?: string
  license?: string
  homepage?: string
  repository?: string
  engines?: {
    inkcube: string
    node: string
  }
  trust?: PluginTrustInfo
  /** 仅当安装来源经市场/官方仓库校验后才为 true；清单自报 repository 不产生该标记。 */
  verifiedOfficial?: boolean
}

/* ------------------------------------------------------------------ */
/* 插件工具调用                                                        */
/* ------------------------------------------------------------------ */

/**
 * 渲染进程调用已装载插件工具的请求。
 *
 * 插件贡献点过去只有 UI 元数据是声明式的，工具只能被 Agent 或其它插件调用。
 * 这里把工具调用暴露成受 IPC 校验的只读入口，官方插件可以在自己的视图里
 * 运行确定性分析；参数仍由插件 `validate` 与 IPC schema 双重校验。
 */
export interface PluginToolInvocation {
  name: string
  args?: unknown
  /** 当前项目；只用于工具上下文与项目存在性校验，不自动读取正文。 */
  projectId?: string
  chapterNo?: number
}

export interface PluginToolFailure {
  code: string
  message: string
  hint: string
}

/** 与 SDK `ToolResult` 对齐的 IPC 结果；value 由具体工具定义。 */
export interface PluginToolResponse {
  ok: boolean
  value?: unknown
  render?: string
  error?: PluginToolFailure
  meta?: { truncated?: boolean; total?: number; fetchHint?: string }
}

export interface PluginTrustInfo {
  signature?: string
  checksum?: string
  packageChecksum?: string
  /** 发布者密钥指纹（仅签名插件）。 */
  keyId?: string
  /** 当前 plugin.yaml 的字节摘要。 */
  manifestDigest?: string
  /** 包级 checksum 是否通过；未声明时为 undefined。 */
  packageVerified?: boolean
  /** placeholder 表示本地开发占位校验，未做真实签名验证。 */
  status: 'verified' | 'placeholder' | 'unsigned' | 'invalid'
}

/**
 * 轻量 semver 比较，供主进程与渲染侧共同判断插件是否有更新。
 * 只处理插件版本常见的 `MAJOR.MINOR.PATCH[-prerelease]`，不引入额外运行时依赖。
 */
export function compareVersions(left: string, right: string): number {
  const parse = (value: string): { parts: number[]; prerelease: string } => {
    const withoutBuild = value.trim().replace(/^v/u, '').split('+')[0] ?? ''
    const dash = withoutBuild.indexOf('-')
    const core = dash >= 0 ? withoutBuild.slice(0, dash) : withoutBuild
    const prerelease = dash >= 0 ? withoutBuild.slice(dash + 1) : ''
    const parts = core.split('.').map((part) => {
      const parsed = Number.parseInt(part, 10)
      return Number.isFinite(parsed) ? parsed : 0
    })
    while (parts.length < 3) parts.push(0)
    return { parts: parts.slice(0, 3), prerelease }
  }
  const a = parse(left)
  const b = parse(right)
  for (let index = 0; index < 3; index += 1) {
    const diff = (a.parts[index] ?? 0) - (b.parts[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  if (a.prerelease === b.prerelease) return 0
  // 正式版高于任何预发布版。
  if (!a.prerelease) return 1
  if (!b.prerelease) return -1
  const leftParts = a.prerelease.split('.')
  const rightParts = b.prerelease.split('.')
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const leftPart = leftParts[index]
    const rightPart = rightParts[index]
    if (leftPart === undefined) return -1
    if (rightPart === undefined) return 1
    const leftNumeric = /^\d+$/u.test(leftPart)
    const rightNumeric = /^\d+$/u.test(rightPart)
    if (leftNumeric && rightNumeric) {
      const diff = Number(leftPart) - Number(rightPart)
      if (diff !== 0) return diff > 0 ? 1 : -1
      continue
    }
    // 数字标识符优先级低于字母标识符。
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1
    const diff = leftPart.localeCompare(rightPart, 'en')
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

export interface PluginLifecycleEntry {
  at: string
  action:
    | 'install'
    | 'update'
    | 'enable'
    | 'disable'
    | 'reload'
    | 'load-failed'
    | 'uninstall'
    | 'permission-denied'
    | 'manifest-adopted'
    | 'manifest-changed'
    | 'manifest-key-changed'
    | 'crash'
  pluginId: string
  detail?: string
}

export interface PluginRuntimeSnapshot {
  plugins: PluginRuntimeInfo[]
  contributions: { tools: number; agents: number; gates: number; stages: number; ui: number }
  devMode: boolean
  details?: PluginRegistryDetails
}

export type LlmProviderId = 'deepseek' | 'openai' | 'anthropic' | 'opencode'
export type OpenCodeFamily = 'openai' | 'openai-responses' | 'anthropic'

export interface LlmModels {
  drafter: string
  reviewer: string
}

export interface LlmModelLimit {
  context: number
  maxOutput: number
}

/** 每个角色可覆盖实时目录的上下文/输出上限；null 表示跟随目录或本地模型表。 */
export interface LlmLimitOverrides {
  drafter: LlmModelLimit | null
  reviewer: LlmModelLimit | null
}

export type LlmThinkingMode = 'auto' | 'off' | 'on' | 'adaptive'
export type LlmReasoningEffort =
  'default' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface LlmThinkingSettings {
  mode: LlmThinkingMode
  effort: LlmReasoningEffort
  /** Anthropic 旧模型的 manual thinking 预算；为空则使用 adaptive */
  budgetTokens: number | null
  display: 'summarized' | 'omitted'
}

export type LlmAuthScheme = 'bearer' | 'api-key' | 'x-api-key' | 'none' | 'custom'

/** 认证头可由用户覆盖，兼容 Azure api-key、自定义网关与本地无认证端点。 */
export interface LlmAuthSettings {
  scheme: LlmAuthScheme
  /** 空则使用 provider 默认头名 */
  header?: string
  /** 认证值前缀；空字符串表示不加前缀 */
  prefix?: string
}

/** 请求稳定性策略；超时只覆盖连接与响应头，流式正文仍由用户中止控制。 */
export interface LlmRequestPolicy {
  timeoutMs: number
  catalogTimeoutMs: number
  maxRetries: number
  retryDelayMs: number
}

export interface LlmModelPrice {
  inputPerMTok: number
  outputPerMTok: number
  cacheHitPerMTok: number
}

/** 用户对实时目录/本地模型表的覆盖；用于自定义或本地模型补全能力元数据。 */
export interface LlmModelOverride {
  id: string
  context?: number
  maxOutput?: number
  supportsTools?: boolean
  supportsJson?: boolean
  supportsThinking?: boolean
  reasoningEfforts?: LlmReasoningEffort[]
  price?: LlmModelPrice
}

export interface LlmSettings {
  provider: LlmProviderId
  baseUrl: string
  /** 可选模型目录 URL；留空时按 Base URL 自动推导并回退 */
  modelsUrl?: string
  apiVersion: string
  openaiMode: 'chat' | 'responses'
  opencodeFamily: OpenCodeFamily
  models: LlmModels
  /** OpenAI Chat 的输出上限字段；auto 由 Provider 默认决定 */
  maxTokensField?: 'auto' | 'max_tokens' | 'max_completion_tokens'
  stream: boolean
  thinking: LlmThinkingSettings
  /** 可选的上下文/输出上限覆盖；null 表示使用目录/本地配置 */
  limits?: LlmLimitOverrides
  /** 认证头覆盖；缺省按 provider 默认 */
  auth?: LlmAuthSettings
  /** 额外请求头；不得包含认证/传输类头，值以明文保存在本地 llm.json */
  headers?: Record<string, string>
  /** 超时、重试与退避；缺省使用应用默认 */
  request?: LlmRequestPolicy
  /** 模型能力覆盖；优先于实时目录与本地模型表 */
  modelOverrides?: LlmModelOverride[]
}

export interface LlmStatus extends LlmSettings {
  configured: boolean
  keyTail: string | null
}

export interface LlmSaveRequest extends LlmSettings {
  apiKey?: string
}

export interface LlmTestResult {
  ok: boolean
  models: string[]
  error?: string
  catalogOk?: boolean
  catalogLatencyMs?: number
  completionOk?: boolean
  completionLatencyMs?: number
  completionText?: string
  streamOk?: boolean
  streamLatencyMs?: number
  latencyMs?: number
  model?: string
}

export type InkErrorCode =
  | 'INK_SCHEMA_PARSE_FAILED'
  | 'INK_SCHEMA_VERSION_UNSUPPORTED'
  | 'INK_SCHEMA_FIELD_MISSING'
  | 'INK_SCHEMA_DIGEST_MISMATCH'
  | 'INK_SCHEMA_TOO_NEW'
  | 'INK_STAGE_ILLEGAL_TRANSITION'
  | 'INK_STAGE_REVISE_LIMIT'
  | 'INK_PIPE_ALREADY_RUNNING'
  | 'INK_RUN_CANCELLED'
  | 'INK_GATE_BLOCKED'
  | 'INK_GATE_EXEMPTION_DENIED'
  | 'INK_SCORE_BELOW_THRESHOLD'
  | 'INK_SCORE_REGRESSION'
  | 'INK_PROOF_MISSING'
  | 'INK_PROOF_QUOTE_NOT_FOUND'
  | 'INK_DELTA_ENTITY_UNKNOWN'
  | 'INK_DELTA_LEDGER_INCONSISTENT'
  | 'INK_PATH_NOT_WRITABLE'
  | 'INK_PATH_OUT_OF_SCOPE'
  | 'INK_LOCK_HELD'
  | 'INK_LOCK_TIMEOUT'
  | 'INK_TXN_READBACK_MISMATCH'
  | 'INK_TXN_BACKUP_FAILED'
  | 'INK_TXN_PARTIAL_RECOVERED'
  | 'INK_RULEPACK_INVALID'
  | 'INK_RULEPACK_CONFLICT'
  | 'INK_PLUGIN_INCOMPATIBLE'
  | 'INK_PLUGIN_SIGNATURE_INVALID'
  | 'INK_PLUGIN_CRASHED'
  | 'INK_PLUGIN_REQUIRED_MISSING'
  | 'INK_PERMISSION_DENIED'
  | 'INK_LLM_UNAVAILABLE'
  | 'INK_LLM_AUTH_FAILED'
  | 'INK_LLM_CONTEXT_OVERFLOW'
  | 'INK_LLM_OUTPUT_TRUNCATED'
  | 'INK_COST_BUDGET_EXCEEDED'
  | 'INK_COST_ESTIMATE_UNAVAILABLE'
  | 'INK_IPC_INVALID'
  | 'INK_IPC_FORBIDDEN_CHANNEL'
  | 'INK_PROJECT_EXISTS'
  | 'INK_PROJECT_INVALID_FIELD'
  | 'INK_PROJECT_NOT_FOUND'
  | 'INK_BRIEF_STALE'
  | 'INK_WRITE_FORBIDDEN'

export interface InkErrorMeta {
  domain: string
  retryable: boolean
  hint: string
}

export const INK_ERROR_META: Record<InkErrorCode, InkErrorMeta> = {
  INK_SCHEMA_PARSE_FAILED: { domain: 'SCHEMA', retryable: false, hint: '打开产物修正' },
  INK_SCHEMA_VERSION_UNSUPPORTED: { domain: 'SCHEMA', retryable: false, hint: '升级应用' },
  INK_SCHEMA_FIELD_MISSING: { domain: 'SCHEMA', retryable: false, hint: '重新生成该阶段' },
  INK_SCHEMA_DIGEST_MISMATCH: { domain: 'SCHEMA', retryable: false, hint: '重新生成' },
  INK_SCHEMA_TOO_NEW: { domain: 'SCHEMA', retryable: false, hint: '升级应用' },
  INK_STAGE_ILLEGAL_TRANSITION: { domain: 'STAGE', retryable: false, hint: '查看阶段轨' },
  INK_STAGE_REVISE_LIMIT: { domain: 'STAGE', retryable: false, hint: '人工接管/回滚' },
  INK_PIPE_ALREADY_RUNNING: { domain: 'PIPE', retryable: true, hint: '等待或取消' },
  INK_RUN_CANCELLED: { domain: 'PIPE', retryable: true, hint: '当前阶段已完成，可继续或回滚' },
  INK_GATE_BLOCKED: { domain: 'GATE', retryable: true, hint: '一键"按建议修"' },
  INK_GATE_EXEMPTION_DENIED: { domain: 'GATE', retryable: false, hint: '改正文' },
  INK_SCORE_BELOW_THRESHOLD: { domain: 'SCORE', retryable: true, hint: '定向修订' },
  INK_SCORE_REGRESSION: { domain: 'SCORE', retryable: true, hint: '回滚上轮' },
  INK_PROOF_MISSING: { domain: 'PROOF', retryable: true, hint: '重跑评审' },
  INK_PROOF_QUOTE_NOT_FOUND: { domain: 'PROOF', retryable: true, hint: '重跑评审' },
  INK_DELTA_ENTITY_UNKNOWN: { domain: 'DELTA', retryable: true, hint: '登记或改文' },
  INK_DELTA_LEDGER_INCONSISTENT: { domain: 'DELTA', retryable: false, hint: '对账修复' },
  INK_PATH_NOT_WRITABLE: { domain: 'PATH', retryable: true, hint: '换目录/修权限' },
  INK_PATH_OUT_OF_SCOPE: { domain: 'PATH', retryable: false, hint: '查插件权限' },
  INK_LOCK_HELD: { domain: 'LOCK', retryable: true, hint: '关闭其它实例' },
  INK_LOCK_TIMEOUT: { domain: 'LOCK', retryable: true, hint: '重试' },
  INK_TXN_READBACK_MISMATCH: { domain: 'TXN', retryable: true, hint: '查看 journal' },
  INK_TXN_BACKUP_FAILED: { domain: 'TXN', retryable: true, hint: '检查磁盘' },
  INK_TXN_PARTIAL_RECOVERED: { domain: 'TXN', retryable: false, hint: '人工复核' },
  INK_RULEPACK_INVALID: { domain: 'RULEPACK', retryable: false, hint: '修规则包' },
  INK_RULEPACK_CONFLICT: { domain: 'RULEPACK', retryable: false, hint: '解冲突' },
  INK_PLUGIN_INCOMPATIBLE: { domain: 'PLUGIN', retryable: false, hint: '换版本' },
  INK_PLUGIN_SIGNATURE_INVALID: { domain: 'PLUGIN', retryable: false, hint: '重新下载' },
  INK_PLUGIN_CRASHED: { domain: 'PLUGIN', retryable: true, hint: '重启/禁用' },
  INK_PLUGIN_REQUIRED_MISSING: { domain: 'PLUGIN', retryable: false, hint: '启用 provider' },
  INK_PERMISSION_DENIED: { domain: 'PERMISSION', retryable: false, hint: '授予权限' },
  INK_LLM_UNAVAILABLE: { domain: 'LLM', retryable: true, hint: '换模型/稍后' },
  INK_LLM_AUTH_FAILED: { domain: 'LLM', retryable: false, hint: '重配密钥' },
  INK_LLM_CONTEXT_OVERFLOW: { domain: 'LLM', retryable: true, hint: '调小切片' },
  INK_LLM_OUTPUT_TRUNCATED: { domain: 'LLM', retryable: true, hint: '分段续写' },
  INK_COST_BUDGET_EXCEEDED: { domain: 'COST', retryable: false, hint: '追加预算' },
  INK_COST_ESTIMATE_UNAVAILABLE: { domain: 'COST', retryable: true, hint: '重新探测' },
  INK_IPC_INVALID: { domain: 'IPC', retryable: false, hint: '升级/反馈' },
  INK_IPC_FORBIDDEN_CHANNEL: { domain: 'IPC', retryable: false, hint: '升级应用' },
  INK_PROJECT_EXISTS: { domain: 'PROJECT', retryable: false, hint: '换路径' },
  INK_PROJECT_INVALID_FIELD: { domain: 'PROJECT', retryable: false, hint: '改配置' },
  INK_PROJECT_NOT_FOUND: { domain: 'PROJECT', retryable: false, hint: '重新打开' },
  INK_BRIEF_STALE: { domain: 'BRIEF', retryable: true, hint: '重新领取' },
  INK_WRITE_FORBIDDEN: { domain: 'WRITE', retryable: false, hint: '走官方接口' },
}

export class InkError extends Error {
  readonly code: InkErrorCode
  readonly hint: string
  readonly retryable: boolean
  readonly details?: unknown

  constructor(code: InkErrorCode, message?: string, details?: unknown) {
    super(message ?? code)
    this.name = 'InkError'
    this.code = code
    this.hint = INK_ERROR_META[code].hint
    this.retryable = INK_ERROR_META[code].retryable
    this.details = details
  }
}

export const IPC_CHANNELS = {
  appInfo: 'ink:app:info',
  appCheckUpdate: 'ink:app:check-update',
  appUpdateState: 'ink:app:update-state',
  appUpdateStateChanged: 'ink:app:update-state-changed',
  appUpdateDownload: 'ink:app:update-download',
  appUpdateInstall: 'ink:app:update-install',
  appOpenReleasePage: 'ink:app:open-release-page',
  runtimeSnapshot: 'ink:runtime:snapshot',
  projectList: 'ink:project:list',
  projectCreate: 'ink:project:create',
  projectOpen: 'ink:project:open',
  projectDetail: 'ink:project:detail',
  projectUpdate: 'ink:project:update',
  projectDelete: 'ink:project:delete',
  projectCopy: 'ink:project:copy',
  projectSample: 'ink:project:sample',
  projectRestore: 'ink:project:restore',
  projectConfirmStyle: 'ink:project:confirm-style',
  projectRecovery: 'ink:project:recovery',
  projectAcknowledgeRecovery: 'ink:project:acknowledge-recovery',
  styleProfile: 'ink:style:profile',
  chapterRead: 'ink:chapter:read',
  chapterSaveDraft: 'ink:chapter:save-draft',
  chapterGenerate: 'ink:chapter:generate',
  chapterGenerateProgress: 'ink:chapter:generate-progress',
  chapterGenerationState: 'ink:chapter:generation-state',
  modelActivity: 'ink:model:activity',
  dataChanged: 'ink:data:changed',
  pipelineProgress: 'ink:pipeline:progress',
  chapterRevise: 'ink:chapter:revise',
  chapterReview: 'ink:chapter:review',
  chapterWorldPlan: 'ink:chapter:world-plan',
  chapterSemanticCheck: 'ink:chapter:semantic-check',
  chapterSuggest: 'ink:chapter:suggest',
  chapterApplyRevision: 'ink:chapter:apply-revision',
  chapterHumanPolish: 'ink:chapter:human-polish',
  chapterApplyHumanPolish: 'ink:chapter:apply-human-polish',
  chapterRejectSuggestion: 'ink:chapter:reject-suggestion',
  chapterRevisions: 'ink:chapter:revisions',
  chapterRevisionContent: 'ink:chapter:revision-content',
  chapterRestoreRevision: 'ink:chapter:restore-revision',
  chapterCompare: 'ink:chapter:compare',
  chapterIssues: 'ink:chapter:issues',
  chapterExempt: 'ink:chapter:exempt',
  chapterExemptions: 'ink:chapter:exemptions',
  chapterReviseRounds: 'ink:chapter:revise-rounds',
  chapterRevisionStats: 'ink:chapter:revision-stats',
  chapterSnapshot: 'ink:chapter:snapshot',
  chapterCheck: 'ink:chapter:check',
  chapterSyncLedger: 'ink:chapter:sync-ledger',
  chapterFinalize: 'ink:chapter:finalize',
  qualityList: 'ink:quality:list',
  qualityDetail: 'ink:quality:detail',
  qualityReport: 'ink:quality:report',
  outlineList: 'ink:outline:list',
  outlinePlan: 'ink:outline:plan',
  outlineSavePlan: 'ink:outline:save-plan',
  blueprintGenerate: 'ink:blueprint:generate',
  blueprintProgress: 'ink:blueprint:progress',
  blueprintGate: 'ink:blueprint:gate',
  blueprintConfirm: 'ink:blueprint:confirm',
  blueprintDetail: 'ink:blueprint:detail',
  blueprintSave: 'ink:blueprint:save',
  worldbookEntities: 'ink:worldbook:entities',
  worldbookSave: 'ink:worldbook:save',
  worldbookSaveForeshadow: 'ink:worldbook:save-foreshadow',
  worldbookSaveLedger: 'ink:worldbook:save-ledger',
  worldbookReconcile: 'ink:worldbook:reconcile',
  worldbookInvolved: 'ink:worldbook:involved',
  worldbookForeshadows: 'ink:worldbook:foreshadows',
  worldbookLedger: 'ink:worldbook:ledger',
  traceRuns: 'ink:trace:runs',
  traceEvents: 'ink:trace:events',
  traceDetail: 'ink:trace:detail',
  traceReplay: 'ink:trace:replay',
  traceFork: 'ink:trace:fork',
  traceReport: 'ink:trace:report',
  traceVerify: 'ink:trace:verify',
  fsPickDirectory: 'ink:fs:pick-directory',
  fsPickFile: 'ink:fs:pick-file',
  fsReveal: 'ink:fs:reveal',
  materialsInspect: 'ink:materials:inspect',
  materialsSave: 'ink:materials:save',
  materialsList: 'ink:materials:list',
  materialsDiscard: 'ink:materials:discard',
  importPreview: 'ink:import:preview',
  importCommit: 'ink:import:commit',
  exportProject: 'ink:export:project',
  costSummary: 'ink:cost:summary',
  settingsGet: 'ink:settings:get',
  settingsSave: 'ink:settings:save',
  pipelineStatus: 'ink:pipeline:status',
  pipelineBrief: 'ink:pipeline:brief',
  pipelineSubmit: 'ink:pipeline:submit',
  pipelineArchive: 'ink:pipeline:archive',
  pipelineTransition: 'ink:pipeline:transition',
  pipelineRollback: 'ink:pipeline:rollback',
  runCancel: 'ink:run:cancel',
  runReplay: 'ink:run:replay',
  eventsSubscribe: 'ink:events:subscribe',
  pluginsList: 'ink:plugins:list',
  pluginsToggle: 'ink:plugins:toggle',
  pluginsInstall: 'ink:plugins:install',
  pluginsMarket: 'ink:plugins:market',
  pluginsInstallMarket: 'ink:plugins:install-market',
  pluginsUninstall: 'ink:plugins:uninstall',
  pluginsAudit: 'ink:plugins:audit',
  pluginsRuntime: 'ink:plugins:runtime',
  pluginsContributions: 'ink:plugins:contributions',
  pluginsReload: 'ink:plugins:reload',
  pluginsInvokeTool: 'ink:plugins:invoke-tool',
  nightRunStart: 'ink:nightrun:start',
  nightRunProgress: 'ink:nightrun:progress',
  checkpointStatus: 'ink:checkpoint:status',
  checkpointPass: 'ink:checkpoint:pass',
  checkpointSample: 'ink:checkpoint:sample',
  checkpointSettings: 'ink:checkpoint:settings',
  checkpointSaveSettings: 'ink:checkpoint:save-settings',
  secretsStatus: 'ink:secrets:status',
  secretsSave: 'ink:secrets:save',
  secretsClear: 'ink:secrets:clear',
  llmStatus: 'ink:llm:status',
  llmSave: 'ink:llm:save',
  llmTest: 'ink:llm:test',
  llmCapabilities: 'ink:llm:capabilities',
  llmProbe: 'ink:llm:probe',
  dataBackup: 'ink:data:backup',
  dataMaintain: 'ink:data:maintain',
  dataExportAll: 'ink:data:export-all',
  dataOpenDirectory: 'ink:data:open-directory',
  diagnosticCreate: 'ink:diagnostic:create',
  searchQuery: 'ink:search:query',
} as const
export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

export interface InkBridge {
  app: {
    info(): Promise<AppInfo>
    checkUpdate(): Promise<UpdateCheckResult>
    updateState(): Promise<UpdateState>
    downloadUpdate(): Promise<UpdateState>
    installUpdate(mode: UpdateInstallMode): Promise<UpdateState>
    onUpdateState(listener: (event: UpdateStateEvent) => void): () => void
    openReleasePage(): Promise<void>
  }
  runtime: {
    snapshot(): Promise<RuntimeSnapshot>
  }
  model: {
    onActivity(listener: (activity: ModelActivity) => void): () => void
  }
  sync: {
    onChanged(listener: (event: DataChangedEvent) => void): () => void
  }
  project: {
    list(): Promise<ProjectSummary[]>
    create(input: CreateProjectInput): Promise<{ id: string }>
    open(id: string): Promise<void>
    detail(id: string): Promise<ProjectDetail>
    update(id: string, settings: ProjectSettingsInput): Promise<ProjectDetail>
    delete(input: ProjectDeleteInput): Promise<{ movedTo: string }>
    copy(input: ProjectCopyInput): Promise<ProjectSummary>
    createSample(input?: ProjectSampleInput): Promise<ProjectSummary>
    restore(input: ProjectRestoreInput): Promise<ProjectSummary>
    confirmStyle(
      id: string,
      strict?: boolean,
    ): Promise<{ stylePack: StylePackId; strict: boolean; confirmedAt: string }>
    reconciliation(id: string): Promise<RecoveryStatus>
    acknowledgeRecovery(id: string): Promise<RecoveryStatus>
  }
  style: {
    profile(stylePack: StylePackId): Promise<StyleProfile>
  }
  chapter: {
    read(projectId: string, chapterNo: number): Promise<ChapterSnapshot>
    saveDraft(projectId: string, chapterNo: number, text: string): Promise<ChapterSnapshot>
    generate(
      projectId: string,
      chapterNo: number,
      request: ChapterGenerateRequest,
    ): Promise<ChapterGenerateReport>
    /** 本章最近一次生成的进度/尝试快照；页面切换后仍可恢复自动修订面板。 */
    generation(projectId: string, chapterNo: number): Promise<ChapterGenerationState | null>
    /** 进度事件带项目与章节，页面必须过滤后再写入，避免多项目并行时串台。 */
    onGenerateProgress(listener: (event: ChapterGenerateProgressEvent) => void): () => void
    revise(
      projectId: string,
      chapterNo: number,
      request: ChapterReviseRequest,
    ): Promise<ChapterReviseReport>
    review(
      projectId: string,
      chapterNo: number,
      request: ChapterReviewRequest,
    ): Promise<ChapterReviewReport>
    worldPlan(
      projectId: string,
      chapterNo: number,
      request: ChapterWorldPlanRequest,
    ): Promise<ChapterWorldPlanReport>
    semanticCheck(
      projectId: string,
      chapterNo: number,
      request: ChapterSemanticRequest,
    ): Promise<ChapterSemanticReport>
    suggest(
      projectId: string,
      chapterNo: number,
      request: ChapterReviseRequest,
    ): Promise<ChapterReviseReport>
    applyRevision(projectId: string, chapterNo: number, text: string): Promise<ChapterSnapshot>
    humanPolish(
      projectId: string,
      chapterNo: number,
      request: ChapterHumanPolishRequest,
    ): Promise<ChapterHumanPolishReport>
    applyHumanPolish(
      projectId: string,
      chapterNo: number,
      edits: HumanPolishEdit[],
    ): Promise<ChapterHumanPolishApplyReport>
    rejectSuggestion(projectId: string, chapterNo: number, reason: string): Promise<void>
    revisions(projectId: string, chapterNo: number): Promise<ChapterRevisionSummary[]>
    revisionContent(
      projectId: string,
      chapterNo: number,
      revisionId: string,
    ): Promise<ChapterRevisionDetail>
    restoreRevision(
      projectId: string,
      chapterNo: number,
      input: ChapterRestoreInput,
    ): Promise<ChapterSnapshot>
    compare(projectId: string, chapterNo: number): Promise<ChapterArchiveComparison>
    issues(projectId: string, chapterNo: number): Promise<ChapterIssue[]>
    exemptions(projectId: string, chapterNo: number): Promise<GateExemption[]>
    exempt(projectId: string, input: GateExemptionInput): Promise<GateExemption>
    reviseRounds(projectId: string, chapterNo: number): Promise<number>
    revisionStats(projectId: string, chapterNo: number): Promise<ChapterRevisionStats>
    snapshot(
      projectId: string,
      chapterNo: number,
      revisionId: string,
      name: string,
    ): Promise<ChapterSnapshotFile>
    check(projectId: string, chapterNo: number): Promise<GateReport>
    syncLedger(
      projectId: string,
      chapterNo: number,
      request: ChapterLedgerRequest,
    ): Promise<ChapterLedgerReport>
    finalize(
      projectId: string,
      chapterNo: number,
      request: ChapterFinalizeRequest,
    ): Promise<ChapterFinalizeReport>
  }
  quality: {
    list(projectId: string): Promise<QualityRow[]>
    detail(projectId: string, chapterNo: number): Promise<ReviewDetail | null>
    report(projectId: string): Promise<string>
  }
  outline: {
    list(projectId: string): Promise<OutlineRow[]>
    plan(projectId: string, chapterNo: number): Promise<ChapterPlanInput | null>
    savePlan(projectId: string, chapterNo: number, plan: ChapterPlanInput): Promise<void>
  }
  blueprint: {
    generate(projectId: string, request: BlueprintRequest): Promise<BlueprintReport>
    /** 进度事件带 projectId；页面必须过滤后再写入。 */
    onProgress(listener: (event: BlueprintProgressEvent) => void): () => void
    gate(projectId: string): Promise<BlueprintGateStatus>
    confirm(projectId: string): Promise<BlueprintGateStatus>
    detail(projectId: string): Promise<BlueprintDocument | null>
    save(projectId: string, document: BlueprintDocument): Promise<BlueprintDocument>
  }
  worldbook: {
    entities(projectId: string): Promise<WorldEntity[]>
    save(projectId: string, input: WorldEntityInput): Promise<WorldEntity>
    saveForeshadow(projectId: string, input: ForeshadowUpdateInput): Promise<ForeshadowLedgerRow>
    saveLedger(projectId: string, input: LedgerEntryInput): Promise<WorldLedgerOverview>
    reconcile(projectId: string, chapterNo: number): Promise<LedgerConflict[]>
    involved(projectId: string, chapterNo: number): Promise<WorldEntity[]>
    foreshadows(projectId: string): Promise<ForeshadowLedgerRow[]>
    ledger(projectId: string): Promise<WorldLedgerOverview>
  }
  trace: {
    runs(projectId: string): Promise<TraceRunSummary[]>
    events(projectId: string, runId: string): Promise<RunEvent[]>
    detail(projectId: string, runId: string): Promise<TraceRunDetail>
    replay(projectId: string, runId: string, model?: string): Promise<string>
    fork(projectId: string, runId: string, atSeq: number, model?: string): Promise<string>
    report(projectId: string, runId: string): Promise<string>
    verify(
      projectId: string,
      runId: string,
    ): Promise<{ trace: boolean; sequence: boolean; transaction: boolean; error?: string }>
  }
  fs: {
    pickDirectory(): Promise<string | null>
    pickFile(filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null>
    reveal(path: string): Promise<void>
  }
  materials: {
    /** 解析用户选择的文件；只在内存中保留完整文本，返回 token 供保存。 */
    inspect(files: MaterialFileInput[]): Promise<MaterialCandidate[]>
    save(
      projectId: string,
      files: ProjectMaterialImportInput[],
      replace?: boolean,
    ): Promise<ProjectMaterialImportResult>
    list(projectId: string): Promise<ProjectMaterial[]>
    discard(tokens: string[]): Promise<void>
  }
  import: {
    preview(
      filePath: string,
      chapterRegex?: string,
      includePreamble?: boolean,
    ): Promise<ImportPreviewResult>
    commit(projectId: string, input: ImportCommitInput): Promise<ChapterSnapshot[]>
  }
  export: {
    project(projectId: string, request: ExportRequest): Promise<ExportResult>
  }
  cost: {
    summary(projectId: string): Promise<CostSummary>
  }
  settings: {
    get(): Promise<AppSettings>
    save(settings: AppSettings): Promise<AppSettings>
  }
  pipeline: {
    status(projectId: string, chapterNo: number): Promise<PipelineStatus>
    onProgress(listener: (event: PipelineProgressEvent) => void): () => void
    brief(projectId: string, stage: PipelineStage): Promise<BriefInfo>
    submit(
      projectId: string,
      stage: PipelineStage,
      payload: unknown,
      idemKey: string,
    ): Promise<GateReport>
    archive(projectId: string, chapterNo: number): Promise<ArchiveReceipt>
    transition(
      projectId: string,
      chapterNo: number,
      to: Stage,
      reason?: string,
    ): Promise<{ stage: Stage; updatedAt: string }>
    rollback(
      projectId: string,
      chapterNo: number,
      to: PipelineStage,
      reason: string,
    ): Promise<{ stage: Stage; updatedAt: string }>
  }
  run: {
    cancel(runId: string): Promise<void>
    replay(runId: string, model?: string): Promise<string>
  }
  events: {
    subscribe(projectId: string, since: number): Promise<{ events: RunEvent[] }>
  }
  plugins: {
    list(): Promise<PluginSummary[]>
    toggle(id: string): Promise<void>
    install(): Promise<PluginSummary[]>
    market(refresh?: boolean): Promise<MarketPlugin[]>
    installMarket(id: string): Promise<PluginSummary[]>
    uninstall(id: string): Promise<PluginSummary[]>
    audit(id?: string): Promise<PluginLifecycleEntry[]>
    runtime(): Promise<PluginRuntimeSnapshot>
    contributions(): Promise<PluginUiContribution[]>
    reload(id: string): Promise<PluginSummary[]>
    /** 调用已装载插件注册的工具；用于官方插件的确定性分析视图。 */
    invokeTool(request: PluginToolInvocation): Promise<PluginToolResponse>
  }
  nightRun: {
    start(projectId: string, request: NightRunRequest): Promise<NightRunReport>
    onProgress(listener: (message: string) => void): () => void
  }
  checkpoint: {
    status(projectId: string): Promise<CheckpointStatus>
    pass(projectId: string, note?: string): Promise<CheckpointStatus>
    sample(projectId: string, chapterNo: number): Promise<CheckpointSample>
    settings(projectId: string): Promise<CheckpointSettings>
    saveSettings(projectId: string, settings: CheckpointSettings): Promise<CheckpointSettings>
  }
  secrets: {
    status(): Promise<SecretStatus>
    save(value: string): Promise<SecretStatus>
    clear(): Promise<void>
  }
  llm: {
    status(): Promise<LlmStatus>
    save(request: LlmSaveRequest): Promise<LlmStatus>
    test(request?: LlmSaveRequest): Promise<LlmTestResult>
    capabilities(): Promise<ModelCapabilitySnapshot>
    probe(request?: LlmSaveRequest): Promise<ModelCapabilitySnapshot>
  }
  data: {
    backup(projectId: string): Promise<string>
    maintain(projectId: string): Promise<DataMaintenanceResult>
    exportAll(): Promise<string>
    openDirectory(): Promise<void>
    diagnostic(projectId?: string): Promise<string>
  }
  search: {
    query(projectId: string, query: string, limit?: number): Promise<SearchHit[]>
  }
}
