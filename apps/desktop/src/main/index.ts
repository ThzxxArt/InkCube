import { randomUUID } from 'node:crypto'
import { join, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
  type FSWatcher,
} from 'node:fs'
import JSZip from 'jszip'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  session,
  shell,
  Tray,
} from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import electronUpdater from 'electron-updater'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import {
  DEFAULT_PLUGIN_REGISTRY_SOURCE,
  IPC_CHANNELS,
  InkError,
  MATERIAL_LIMITS,
  RULEPACK_VERSION,
  compareVersions,
  parsePluginRegistrySource,
  sameRepository,
  type AppInfo,
  type AppSettings,
  type ArchiveReceipt,
  type BlueprintDocument,
  type BlueprintProgressEvent,
  type BlueprintReport,
  type BlueprintRequest,
  type ChapterArchiveComparison,
  type ChapterGenerateAttempt,
  type ChapterGenerateProgressEvent,
  type ChapterGenerateReport,
  type ChapterGenerationState,
  type ChapterGenerateRequest,
  type ChapterGenerateStopReason,
  type ChapterFinalizeReport,
  type ChapterFinalizeRequest,
  type ChapterIssue,
  type ChapterLedgerReport,
  type ChapterLedgerRequest,
  type ChapterPlanInput,
  type ChapterRestoreInput,
  type ChapterReviewReport,
  type ChapterReviewRequest,
  type ChapterRevisionDetail,
  type ChapterReviseReport,
  type ChapterReviseRequest,
  type ChapterSemanticReport,
  type ChapterSemanticRequest,
  type ChapterSnapshot,
  type ChapterWorldPlanReport,
  type ChapterWorldPlanRequest,
  type CheckpointSettings,
  type ForeshadowUpdateInput,
  type LedgerEntryInput,
  type CostSummary,
  type CreateProjectInput,
  type ExportRequest,
  type ExportResult,
  type GateExemption,
  type GateExemptionInput,
  type GateReport,
  type ImportCommitInput,
  type ImportPreviewResult,
  type LlmSaveRequest,
  type LlmSettings,
  type LlmStatus,
  type LlmTestResult,
  type LlmModelLimit,
  type MaterialCandidate,
  type MaterialFileInput,
  type ProjectMaterialImportInput,
  type ProjectMaterialImportResult,
  type MarketPlugin,
  type ModelCapability,
  type DataChangedEvent,
  type DataScope,
  type ModelActivity,
  type ModelCapabilitySnapshot,
  type ModelsConfig,
  type PipelineProgressEvent,
  type NightRunReport,
  type NightRunRequest,
  type PipelineStage,
  type PipelineStatus,
  type PluginSummary,
  type PluginTrustInfo,
  type PluginUiContribution,
  type PluginLifecycleEntry,
  type PluginManifest,
  type PluginRuntimeInfo,
  type PluginRuntimeSnapshot,
  type PluginToolInvocation,
  type PluginToolResponse,
  type ProjectCopyInput,
  type ProjectDeleteInput,
  type ProjectDetail,
  type ProjectRestoreInput,
  type ProjectSampleInput,
  type ProjectSettingsInput,
  type ProjectSummary,
  type ChapterHumanPolishApplyReport,
  type ChapterHumanPolishReport,
  type ChapterHumanPolishRequest,
  type HumanPolishEdit,
  type RecoveryStatus,
  type RunEvent,
  type RuntimeSnapshot,
  type SecretStatus,
  type Stage,
  type StylePackId,
  type UpdateCheckResult,
  type UpdateCheckSource,
  type UpdateInstallMode,
  type UpdateReleaseInfo,
  type UpdateState,
  type UpdateStateEvent,
  type WorldEntityInput,
} from '@inkcube/contract'
import {
  BlueprintPipeline,
  ChapterStageService,
  NightChapterPipeline,
  NightRunService,
  type NightChapterOutcome,
  WorkspaceService,
  ModelActivityReporter,
  assertMarketManifestMatches,
  assertMarketUpdateRepository,
  computeModelBudget,
  createDiagnosticBundle,
  createProjectBundle,
  createSubmissionPackage,
  assembleContext,
  fetchGitHubTopicMarket,
  fetchMarketIndex,
  parseMarketIndex,
  inspectMaterialFile,
  isRetryableEmptyOutput,
  isUnsafePluginPattern,
  estimateTokens,
  planEmptyOutputRetry,
  cacheRoleForPurpose,
  promptCacheKey,
  purposeUsesJson,
  readProjectExport,
  restoreProjectBundle,
  splitManuscript,
  verifyMarketArtifact,
  type BlueprintModel,
  type ModelDeltaEvent,
  type NightModel,
  type NightModelRequest,
  type PluginGateDefinition,
  type StageModel,
} from '@inkcube/engine'
import { exportDocx, exportEpub, toMarkdown, toPlainText } from '@inkcube/export'
import { mergeModelCatalog, supportsReasoningEffort } from '@inkcube/providers'
import { loadModelsConfig, MemoryKeychain, SecretService } from '@inkcube/kernel'
import {
  createKernel,
  isPathInside,
  loadPluginManifest,
  computeManifestDigest,
  verifyEntryChecksum,
  verifyManifestSignature,
  verifyPackageChecksum,
  type InkKernel,
} from '@inkcube/kernel'
import { SCHEMA_VERSION } from '@inkcube/store'
import { createSafeStorageKeychain } from './secrets'
import {
  RELEASE_API_URL,
  RELEASE_PAGE_URL,
  parseReleasePayload,
  releaseFromUpdateInfo,
  resolveUpdateFeedUrl,
  shouldAutoCheckUpdate,
  updateResult,
  updateSupport,
} from './updater'
import { createAppLogger, type AppLogger, type AppLogLevel } from './app-logger'
import { securityHeaders } from '../../security-policy'
import {
  createLlmProvider,
  loadLlmSettings,
  saveLlmSettings,
  validateLlmSettings,
  writeJsonAtomic,
  llmConfigured,
  llmCredentialIdentity,
  resolveLlmCredentialValue,
  envApiKey,
  applyLlmLimits,
  applyModelOverrides,
  LLM_SECRET_REF,
} from './llm-config'
import { loadAppSettings, saveAppSettings } from './settings'
import { ImportPathAllowlist } from './import-paths'
import { isInternalAppUrl, isRendererFallbackUrl, isSafeExternalUrl } from './navigation'
import { GlobalCostPool, estimateCallCostCents } from './global-cost-pool'
import { assertReplayBudget } from './trace-replay-budget'
import {
  formatPermissionList,
  isTrustedToolOwner,
  newPluginPermissionKeys,
  pluginPermissionKeys,
  OFFICIAL_PLUGIN_REPOSITORY,
} from './plugin-permissions'
import { validateIpcArgs } from './ipc-validation'
import { MaterialDraftCache } from './material-cache'
import { ProjectOperationLocks, allowsDraftSaveWhileActive } from './operation-locks'
import type { ProjectOperationKind, ProjectOperationMeta } from './operation-locks'

const { autoUpdater } = electronUpdater

let workspace: WorkspaceService
const materialDrafts = new MaterialDraftCache()
let secrets: SecretService
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let updaterConfigured = false
let updateCheckPromise: Promise<UpdateCheckResult> | null = null
let updateDownloadPromise: Promise<void> | null = null
let updateState: UpdateState | null = null
let quitCleanupStarted = false
let cleanupPromise: Promise<void> | null = null
const promptedUpdateVersions = new Set<string>()
let nightRunActive = false
const operationLocks = new ProjectOperationLocks()
const disabledPlugins = new Set<string>()
const pluginRuntimeInfo = new Map<string, PluginRuntimeInfo>()
const pluginReloadFailures = new Map<string, number>()
const pluginWatchers: FSWatcher[] = []
let pluginKernel: InkKernel | null = null
let pluginReloadTimer: ReturnType<typeof setTimeout> | null = null
let pluginDevMode = false
let appSettings: AppSettings
let appLogger: AppLogger | null = null
const activeAbortControllers = new Map<string, AbortController>()
const activeOperationControllers = new Map<string, AbortController>()
/** 协作式中止请求：先登记，等当前阶段落盘后在阶段边界停下。 */
const cancelRequests = new Set<string>()
/**
 * 本章最近一次生成快照。页面切换会卸载稿件台，组件内状态会丢；
 * 主进程保留一份，重新挂载时通过 IPC 回读，自动修订面板不再消失。
 */
const chapterGenerationStates = new Map<string, ChapterGenerationState>()
const CHAPTER_GENERATION_STATE_LIMIT = 200
const CHAPTER_GENERATION_LOG_LIMIT = 40

function chapterGenerationKey(projectId: string, chapterNo: number): string {
  return `${projectId}:${chapterNo}`
}

function updateChapterGenerationState(
  projectId: string,
  chapterNo: number,
  patch: Partial<Omit<ChapterGenerationState, 'chapterNo' | 'updatedAt'>>,
): ChapterGenerationState {
  const key = chapterGenerationKey(projectId, chapterNo)
  const previous = chapterGenerationStates.get(key)
  const log = patch.log ?? previous?.log ?? []
  const next: ChapterGenerationState = {
    chapterNo,
    running: patch.running ?? previous?.running ?? false,
    progress: patch.progress ?? previous?.progress ?? '',
    log: log.slice(-CHAPTER_GENERATION_LOG_LIMIT),
    attempts: patch.attempts ?? previous?.attempts ?? [],
    stopReason: patch.stopReason === undefined ? (previous?.stopReason ?? null) : patch.stopReason,
    updatedAt: new Date().toISOString(),
  }
  chapterGenerationStates.delete(key)
  chapterGenerationStates.set(key, next)
  while (chapterGenerationStates.size > CHAPTER_GENERATION_STATE_LIMIT) {
    const oldest = chapterGenerationStates.keys().next().value
    if (oldest === undefined) break
    chapterGenerationStates.delete(oldest)
  }
  return next
}

function appendChapterGenerationLog(
  projectId: string,
  chapterNo: number,
  message: string,
): ChapterGenerationState {
  const previous = chapterGenerationStates.get(chapterGenerationKey(projectId, chapterNo))
  return updateChapterGenerationState(projectId, chapterNo, {
    progress: message,
    log: [...(previous?.log ?? []), message],
  })
}
const LEGACY_SECRET_REF = 'keychain://inkcube/deepseek'
const MAX_PLUGIN_ARCHIVE_BYTES = 50 * 1024 * 1024
const MAX_PLUGIN_EXTRACTED_BYTES = 200 * 1024 * 1024
const automationMode = process.env['INKCUBE_AUTOMATION'] === '1'

/** 整章生成、人工阶段与夜航共用同一章写锁，避免并发写正文/账本。 */
/** 无人值守模式自动通过 G-C；默认关闭，人工确认仍是默认行为。 */
function clearCheckpointForUnattended(root: string): void {
  if (appSettings.unattendedMode && workspace.checkpointStatus(root).pending) {
    workspace.passCheckpoint(root, '无人值守模式：自动通过 G-C 归档抽查')
  }
  requireCheckpointClear(root)
}

function anyOperationBusy(): boolean {
  return nightRunActive || operationLocks.anyBusy()
}

const globalCostPool = new GlobalCostPool()

function globalDayRemainingCents(): number {
  return Math.max(
    0,
    appSettings.dayBudgetCents - workspace.globalTodayCostCents() - globalCostPool.reservedCents,
  )
}

function beginProjectOperation(
  projectId: string,
  kind: ProjectOperationKind,
  meta: ProjectOperationMeta,
): void {
  operationLocks.begin(projectId, kind, meta)
  broadcastDataChanged('ink:runtime:changed', [projectId, meta.chapterNo], null)
  if (updateState && updateState.phase !== 'idle') publishUpdateState({}, false)
}

function endProjectOperation(projectId: string, kind: ProjectOperationKind): void {
  if (!operationLocks.end(projectId, kind)) return
  broadcastDataChanged('ink:runtime:changed', [projectId], null)
  if (updateState && updateState.phase !== 'idle') publishUpdateState({}, false)
}

function runtimeSnapshot(): RuntimeSnapshot {
  return {
    operations: operationLocks.entries().map(({ projectId, operation }) => ({
      key: operation.key,
      projectId,
      kind: operation.kind,
      label: operation.label,
      ...(operation.chapterNo !== undefined ? { chapterNo: operation.chapterNo } : {}),
      startedAt: new Date(operation.startedAt).toISOString(),
    })),
    at: new Date().toISOString(),
  }
}

/** 自动化系统测试用：原生确认框无人可点，统一走可注入的确认函数。 */
async function confirmAction(options: Electron.MessageBoxOptions): Promise<boolean> {
  if (automationMode) return true
  const result = await dialog.showMessageBox(options)
  return result.response === 1
}

interface NightModelHooks {
  /** 每次模型调用开始时触发，用于把“正在做什么”推到界面。 */
  onCallStart?: (purpose: string) => void
  /** 流式增量。thinking 模式下推理内容也会以 reasoning 事件到达。 */
  onDelta?: (event: ModelDeltaEvent) => void
}

function sendToRenderer(channel: string, ...args: unknown[]): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  try {
    mainWindow.webContents.send(channel, ...args)
  } catch (error) {
    // 窗口关闭/重载瞬间发送广播不能反过来中断正在落盘的流水线。
    console.error(`[inkcube] renderer send failed: ${channel}`, error)
  }
}

function sendModelActivity(activity: ModelActivity): void {
  sendToRenderer(IPC_CHANNELS.modelActivity, activity)
}

const MUTATING_CHANNELS = new Set<string>([
  IPC_CHANNELS.projectCreate,
  IPC_CHANNELS.projectUpdate,
  IPC_CHANNELS.projectDelete,
  IPC_CHANNELS.projectCopy,
  IPC_CHANNELS.projectSample,
  IPC_CHANNELS.projectRestore,
  IPC_CHANNELS.projectConfirmStyle,
  IPC_CHANNELS.projectAcknowledgeRecovery,
  IPC_CHANNELS.chapterSaveDraft,
  IPC_CHANNELS.chapterGenerate,
  IPC_CHANNELS.chapterRevise,
  IPC_CHANNELS.chapterReview,
  IPC_CHANNELS.chapterWorldPlan,
  IPC_CHANNELS.chapterSemanticCheck,
  IPC_CHANNELS.chapterSuggest,
  IPC_CHANNELS.chapterApplyRevision,
  IPC_CHANNELS.chapterHumanPolish,
  IPC_CHANNELS.chapterApplyHumanPolish,
  IPC_CHANNELS.chapterRejectSuggestion,
  IPC_CHANNELS.chapterRestoreRevision,
  IPC_CHANNELS.chapterExempt,
  IPC_CHANNELS.chapterSnapshot,
  IPC_CHANNELS.chapterSyncLedger,
  IPC_CHANNELS.chapterFinalize,
  IPC_CHANNELS.outlineSavePlan,
  IPC_CHANNELS.blueprintGenerate,
  IPC_CHANNELS.blueprintConfirm,
  IPC_CHANNELS.blueprintSave,
  IPC_CHANNELS.materialsSave,
  IPC_CHANNELS.worldbookSave,
  IPC_CHANNELS.worldbookSaveForeshadow,
  IPC_CHANNELS.worldbookSaveLedger,
  IPC_CHANNELS.worldbookReconcile,
  IPC_CHANNELS.pipelineSubmit,
  IPC_CHANNELS.pipelineArchive,
  IPC_CHANNELS.pipelineTransition,
  IPC_CHANNELS.pipelineRollback,
  IPC_CHANNELS.checkpointPass,
  IPC_CHANNELS.checkpointSaveSettings,
  IPC_CHANNELS.importCommit,
  IPC_CHANNELS.exportProject,
  IPC_CHANNELS.pluginsToggle,
  IPC_CHANNELS.pluginsReload,
  IPC_CHANNELS.pluginsInstall,
  IPC_CHANNELS.pluginsInstallMarket,
  IPC_CHANNELS.pluginsUninstall,
  IPC_CHANNELS.settingsSave,
  IPC_CHANNELS.llmSave,
  IPC_CHANNELS.secretsSave,
  IPC_CHANNELS.secretsClear,
  IPC_CHANNELS.dataBackup,
  IPC_CHANNELS.dataMaintain,
  IPC_CHANNELS.dataExportAll,
  IPC_CHANNELS.runReplay,
  IPC_CHANNELS.traceReplay,
  IPC_CHANNELS.traceFork,
  IPC_CHANNELS.nightRunStart,
])

/**
 * 写操作按项目隔离：只锁目标项目正在运行的 AI 流程。
 * 项目创建/恢复不锁定；插件与“导出全部”仍需全局无运行任务。
 */
const PROJECT_SCOPED_MUTATIONS = new Set<string>([
  IPC_CHANNELS.projectUpdate,
  IPC_CHANNELS.projectDelete,
  IPC_CHANNELS.projectCopy,
  IPC_CHANNELS.projectConfirmStyle,
  IPC_CHANNELS.projectAcknowledgeRecovery,
  IPC_CHANNELS.chapterSaveDraft,
  IPC_CHANNELS.chapterGenerate,
  IPC_CHANNELS.chapterRevise,
  IPC_CHANNELS.chapterReview,
  IPC_CHANNELS.chapterWorldPlan,
  IPC_CHANNELS.chapterSemanticCheck,
  IPC_CHANNELS.chapterSuggest,
  IPC_CHANNELS.chapterApplyRevision,
  IPC_CHANNELS.chapterHumanPolish,
  IPC_CHANNELS.chapterApplyHumanPolish,
  IPC_CHANNELS.chapterRejectSuggestion,
  IPC_CHANNELS.chapterRestoreRevision,
  IPC_CHANNELS.chapterExempt,
  IPC_CHANNELS.chapterSnapshot,
  IPC_CHANNELS.chapterSyncLedger,
  IPC_CHANNELS.chapterFinalize,
  IPC_CHANNELS.outlineSavePlan,
  IPC_CHANNELS.blueprintGenerate,
  IPC_CHANNELS.blueprintConfirm,
  IPC_CHANNELS.blueprintSave,
  IPC_CHANNELS.materialsSave,
  IPC_CHANNELS.worldbookSave,
  IPC_CHANNELS.worldbookSaveForeshadow,
  IPC_CHANNELS.worldbookSaveLedger,
  IPC_CHANNELS.worldbookReconcile,
  IPC_CHANNELS.pipelineSubmit,
  IPC_CHANNELS.pipelineArchive,
  IPC_CHANNELS.pipelineTransition,
  IPC_CHANNELS.pipelineRollback,
  IPC_CHANNELS.checkpointPass,
  IPC_CHANNELS.checkpointSaveSettings,
  IPC_CHANNELS.importCommit,
  IPC_CHANNELS.exportProject,
  IPC_CHANNELS.dataBackup,
  IPC_CHANNELS.dataMaintain,
  IPC_CHANNELS.runReplay,
  IPC_CHANNELS.traceReplay,
  IPC_CHANNELS.traceFork,
  IPC_CHANNELS.nightRunStart,
])

const GLOBAL_MUTATIONS = new Set<string>([
  IPC_CHANNELS.pluginsToggle,
  IPC_CHANNELS.pluginsReload,
  IPC_CHANNELS.pluginsInstall,
  IPC_CHANNELS.pluginsInstallMarket,
  IPC_CHANNELS.pluginsUninstall,
  IPC_CHANNELS.dataExportAll,
])

function mutationProjectId(channel: string, args: unknown[]): string | undefined {
  if (!PROJECT_SCOPED_MUTATIONS.has(channel)) return undefined
  const first = args[0]
  if (
    channel === IPC_CHANNELS.projectDelete ||
    channel === IPC_CHANNELS.projectCopy ||
    channel === IPC_CHANNELS.projectRestore
  ) {
    if (first && typeof first === 'object') {
      const input = first as { projectId?: unknown }
      return typeof input.projectId === 'string' ? input.projectId : undefined
    }
  }
  if (channel === IPC_CHANNELS.runReplay && typeof first === 'string') {
    return workspace.projectIdForRun(first)
  }
  return typeof first === 'string' ? first : undefined
}

function mutationConflict(channel: string, args: unknown[]): InkError | null {
  if (!MUTATING_CHANNELS.has(channel)) return null
  const projectId = mutationProjectId(channel, args)
  if (projectId) {
    const active = operationLocks.get(projectId)
    if (!active) return null
    if (channel === IPC_CHANNELS.chapterSaveDraft) {
      const chapterNo = typeof args[1] === 'number' ? args[1] : undefined
      if (allowsDraftSaveWhileActive(active, chapterNo)) return null
    }
    return new InkError(
      'INK_PIPE_ALREADY_RUNNING',
      `这本书的${active.label}正在运行；请等待完成或先中止，再执行写操作`,
      { projectId, kind: active.kind },
    )
  }
  if (GLOBAL_MUTATIONS.has(channel) && anyOperationBusy()) {
    return new InkError(
      'INK_PIPE_ALREADY_RUNNING',
      '有项目正在运行 AI 流程；全局写操作已锁定，请等待完成或先中止',
    )
  }
  return null
}

function scopesForChannel(channel: string): DataScope[] {
  if (channel === 'ink:model:cost') return ['cost']
  if (channel.startsWith('ink:runtime:')) return ['runtime', 'pipeline']
  if (channel.startsWith('ink:project:')) return ['project']
  if (channel.startsWith('ink:chapter:')) {
    return ['chapter', 'quality', 'outline', 'worldbook', 'project', 'pipeline', 'cost', 'trace']
  }
  if (channel.startsWith('ink:blueprint:') || channel.startsWith('ink:outline:')) {
    return ['outline', 'project']
  }
  if (channel.startsWith('ink:worldbook:')) return ['worldbook', 'project']
  if (channel.startsWith('ink:pipeline:')) {
    // 阶段推进可能同时改变正文、章卡、质量、账本、成本与轨迹；
    // 只失效 pipeline/quality 会让世界书、大纲与稿件台停留在旧快照。
    return ['pipeline', 'project', 'quality', 'chapter', 'outline', 'worldbook', 'cost', 'trace']
  }
  if (channel.startsWith('ink:checkpoint:')) return ['checkpoint', 'project']
  if (channel.startsWith('ink:materials:')) return ['project', 'outline']
  if (channel.startsWith('ink:import:')) return ['project', 'outline']
  if (channel.startsWith('ink:plugins:')) return ['plugins']
  if (
    channel.startsWith('ink:settings:') ||
    channel.startsWith('ink:llm:') ||
    channel.startsWith('ink:secrets:')
  )
    return ['settings']
  if (channel.startsWith('ink:nightrun:')) {
    return ['pipeline', 'project', 'chapter', 'quality', 'cost']
  }
  if (channel.startsWith('ink:trace:')) return ['trace', 'cost']
  if (channel.startsWith('ink:run:')) return ['trace', 'cost']
  if (channel.startsWith('ink:data:')) return ['project', 'settings']
  return []
}

function eventContext(
  args: unknown[],
  result: unknown,
): { projectId?: string; chapterNo?: number } {
  const first = args[0]
  const second = args[1]
  let projectId: string | undefined
  if (typeof first === 'string') projectId = first
  else if (
    first &&
    typeof first === 'object' &&
    typeof (first as { projectId?: unknown }).projectId === 'string'
  ) {
    projectId = (first as { projectId: string }).projectId
  }
  if (!projectId && result && typeof result === 'object') {
    const record = result as { id?: unknown; projectId?: unknown }
    if (typeof record.id === 'string') projectId = record.id
    else if (typeof record.projectId === 'string') projectId = record.projectId
  }
  let chapterNo: number | undefined
  if (typeof second === 'number') chapterNo = second
  else if (
    second &&
    typeof second === 'object' &&
    typeof (second as { chapterNo?: unknown }).chapterNo === 'number'
  ) {
    chapterNo = (second as { chapterNo: number }).chapterNo
  }
  return {
    ...(projectId ? { projectId } : {}),
    ...(chapterNo !== undefined ? { chapterNo } : {}),
  }
}

function broadcastDataChanged(channel: string, args: unknown[], result: unknown): void {
  const scopes = scopesForChannel(channel)
  if (scopes.length === 0 || !mainWindow || mainWindow.isDestroyed()) return
  const context = eventContext(args, result)
  const event: DataChangedEvent = {
    channel,
    scopes,
    ...context,
    at: new Date().toISOString(),
  }
  sendToRenderer(IPC_CHANNELS.dataChanged, event)
}

function sendPipelineProgress(event: Omit<PipelineProgressEvent, 'at'>): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const payload: PipelineProgressEvent = {
    operation: 'chapter',
    ...event,
    at: new Date().toISOString(),
  }
  sendToRenderer(IPC_CHANNELS.pipelineProgress, payload)
  // 初稿/章卡/评审/语义/账本/摘要/归档都会改变页面数据；只走灯带会让
  // 夜航中的大纲、世界书与质量台一直到整轮结束才刷新。
  const dataStages: string[] = ['P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']
  if (
    event.status === 'failed' ||
    event.status === 'cancelled' ||
    (event.status === 'passed' && dataStages.includes(event.stage))
  ) {
    broadcastDataChanged('ink:pipeline:stage', [event.projectId, event.chapterNo], null)
  }
}

/** 蓝图生成进度必须带 projectId，多个项目并行时渲染层才能过滤。 */
function sendBlueprintProgress(projectId: string, message: string): void {
  const payload: BlueprintProgressEvent = {
    projectId,
    message,
    at: new Date().toISOString(),
  }
  sendToRenderer(IPC_CHANNELS.blueprintProgress, payload)
}

/** 整章生成进度必须带项目/章节，多个项目并行时渲染层才能过滤。 */
function sendChapterGenerateProgress(projectId: string, chapterNo: number, message: string): void {
  const payload: ChapterGenerateProgressEvent = {
    projectId,
    chapterNo,
    message,
    at: new Date().toISOString(),
  }
  sendToRenderer(IPC_CHANNELS.chapterGenerateProgress, payload)
}

async function runWithStage<T>(
  projectId: string,
  chapterNo: number,
  stage: PipelineStage,
  message: string,
  work: (activity: ModelActivityReporter, signal: AbortSignal) => Promise<T>,
  success?: (result: T) => boolean,
): Promise<T> {
  const activity = new ModelActivityReporter('chapter', projectId, chapterNo, sendModelActivity)
  const controller = new AbortController()
  const operationKey = `chapter:${projectId}:${chapterNo}`
  activeOperationControllers.set(operationKey, controller)
  sendPipelineProgress({ projectId, chapterNo, stage, status: 'running', message })
  try {
    const result = await work(activity, controller.signal)
    const passed = success ? success(result) : true
    activity.end(passed ? `${stage} 完成` : `${stage} 门控未通过`)
    sendPipelineProgress({
      projectId,
      chapterNo,
      stage,
      status: passed ? 'passed' : 'failed',
      ...(passed ? {} : { message: '门控未通过' }),
    })
    return result
  } catch (error) {
    activity.fail(error instanceof Error ? error.message : String(error))
    const cancelled = controller.signal.aborted
    sendPipelineProgress({
      projectId,
      chapterNo,
      stage,
      status: cancelled ? 'cancelled' : 'failed',
      message: cancelled ? '已中止' : error instanceof Error ? error.message : String(error),
    })
    throw error
  } finally {
    cancelRequests.delete(operationKey)
    if (activeOperationControllers.get(operationKey) === controller) {
      activeOperationControllers.delete(operationKey)
    }
  }
}

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function llmSettingsPath(): string {
  return join(app.getPath('userData'), 'llm.json')
}

function smokeLog(message: string): void {
  const path = process.env['INKCUBE_SMOKE_LOG']
  if (!path) return
  try {
    appendFileSync(path, `${new Date().toISOString()} ${message}\n`)
  } catch {
    // 冒烟日志失败不影响应用
  }
}

function appLog(level: AppLogLevel, message: string, fields?: Record<string, unknown>): void {
  appLogger?.[level](message, fields)
}

/**
 * 安装态 bundle/restore 冒烟：在打包后的主进程里真实创建项目、导出 .inkproject、
 * 再用 unzipper 流式恢复并读取正文。CI 安装包脚本设置 INKCUBE_SMOKE_BUNDLE=1 触发。
 */
async function runBundleSmoke(): Promise<void> {
  const resultPath = process.env['INKCUBE_SMOKE_BUNDLE_RESULT']
  const root = join(app.getPath('userData'), 'smoke-bundle')
  const source = join(root, 'source')
  const restored = join(root, 'restored')
  const bundle = join(root, 'smoke.inkproject')
  const writeResult = (result: Record<string, unknown>): void => {
    if (!resultPath) return
    mkdirSync(dirname(resultPath), { recursive: true })
    writeFileSync(resultPath, JSON.stringify(result, null, 2), 'utf8')
  }
  try {
    rmSync(root, { recursive: true, force: true })
    mkdirSync(root, { recursive: true })
    workspace.create({
      title: '安装态打包回归',
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'cold-suspense',
      totalChapters: 2,
      wordsMin: 10,
      wordsMax: 2000,
      budgetCents: 100,
      rootPath: source,
    })
    workspace.confirmStyle(source)
    workspace.saveDraft(source, 1, '# 第1章 安装态\n\n打包恢复正文。')
    const manifest = await createProjectBundle(source, bundle)
    const summary = await restoreProjectBundle(bundle, restored)
    workspace.open(restored)
    const chapter = workspace.readChapter(restored, 1)
    const ok =
      summary.title === '安装态打包回归' &&
      chapter.text.includes('打包恢复正文') &&
      Array.isArray(manifest.files) &&
      manifest.files.length > 0 &&
      Boolean(manifest.databaseHash)
    const result = {
      ok,
      title: summary.title,
      chapter: chapter.text.slice(0, 120),
      files: manifest.files?.length ?? 0,
      databaseHash: manifest.databaseHash ?? null,
    }
    writeResult(result)
    smokeLog(`bundle smoke: ${ok ? 'ok' : 'failed'}`)
    app.exit(ok ? 0 : 1)
  } catch (error) {
    const result = { ok: false, error: error instanceof Error ? error.message : String(error) }
    writeResult(result)
    smokeLog(`bundle smoke failed: ${result.error}`)
    app.exit(1)
  }
}

smokeLog('main module loaded')
process.on('uncaughtException', (error) => {
  smokeLog(`uncaught: ${error.stack ?? error}`)
  appLog('error', 'process.uncaughtException', { error })
})
process.on('unhandledRejection', (error) => {
  smokeLog(`unhandled: ${String(error)}`)
  appLog('error', 'process.unhandledRejection', { error })
})

try {
  if (process.env['INKCUBE_USER_DATA']) {
    app.setPath('userData', resolve(process.env['INKCUBE_USER_DATA']))
  }
  if (process.env['INKCUBE_SMOKE_SCREENSHOT']) {
    app.disableHardwareAcceleration()
  }
  smokeLog(`userData ready: ${app.getPath('userData')}`)
} catch (error) {
  smokeLog(`setPath failed: ${String(error)}`)
  throw error
}

function installedPluginsDirectory(): string {
  return join(app.getPath('userData'), 'plugins')
}

function assertNotPluginDirectory(path: string): void {
  const pluginsRoot = resolve(installedPluginsDirectory())
  const target = resolve(path)
  if (target === pluginsRoot || isPathInside(pluginsRoot, target)) {
    throw new InkError('INK_PATH_OUT_OF_SCOPE', '项目路径不能位于插件安装目录内')
  }
}

function disabledPluginsPath(): string {
  return join(app.getPath('userData'), 'plugins.json')
}

function pluginAuditPath(): string {
  return join(app.getPath('userData'), 'plugin-audit.jsonl')
}

function pluginApprovalsPath(): string {
  return join(app.getPath('userData'), 'plugin-approvals.json')
}

function pluginManifestsPath(): string {
  return join(app.getPath('userData'), 'plugin-manifests.json')
}

function appendPluginAudit(
  action: PluginLifecycleEntry['action'],
  pluginId: string,
  detail?: string,
): void {
  try {
    const path = pluginAuditPath()
    // 生命周期日志长期运行会无限增长；超过 1MB 轮转一份，保留最近历史。
    if (existsSync(path) && statSync(path).size > 1_000_000) {
      // Windows 的 rename 不覆盖已存在文件，先清理旧轮转。
      rmSync(`${path}.1`, { force: true })
      renameSync(path, `${path}.1`)
    }
    appendFileSync(
      path,
      `${JSON.stringify({ at: new Date().toISOString(), action, pluginId, detail })}\n`,
      'utf8',
    )
  } catch {
    // 审计写盘失败不影响插件操作
  }
}

function readPluginAudit(pluginId?: string): PluginLifecycleEntry[] {
  try {
    if (!existsSync(pluginAuditPath())) return []
    return readFileSync(pluginAuditPath(), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as PluginLifecycleEntry
        } catch {
          // 单行损坏不丢弃其余审计记录。
          return null
        }
      })
      .filter((entry): entry is PluginLifecycleEntry => entry !== null)
      .filter((entry) => !pluginId || entry.pluginId === pluginId)
      .slice(-200)
      .reverse()
  } catch {
    return []
  }
}

function pluginDevModeEnabled(): boolean {
  return (
    appSettings?.devMode === true ||
    process.env['INKCUBE_UNSAFE_DEV'] === '1' ||
    process.argv.includes('--unsafe-dev')
  )
}

function cleanupPluginInstallStaging(): void {
  const root = installedPluginsDirectory()
  rmSync(join(root, '.staging'), { recursive: true, force: true })
  const backupRoot = join(root, '.backup')
  if (!existsSync(backupRoot)) return
  for (const entry of readdirSync(backupRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const backup = join(backupRoot, entry.name)
    try {
      const parsed = loadPluginManifest(join(backup, 'plugin.yaml'), {
        hostVersion: app.getVersion(),
        nodeVersion: process.versions.node,
      })
      const target = join(root, `${parsed.manifest.id}@${parsed.manifest.version}`)
      if (!existsSync(target)) {
        // 崩溃发生在旧版本已移入 backup、新版本尚未 rename 的窗口：恢复旧版本。
        renameSync(backup, target)
        continue
      }
      rmSync(backup, { recursive: true, force: true })
    } catch {
      // 无法解析的残留目录保留给人工排查。
    }
  }
}

async function initPluginRuntime(): Promise<void> {
  pluginDevMode = pluginDevModeEnabled()
  cleanupPluginInstallStaging()
  smokeLog(`plugin roots: ${pluginDirectories().join(' | ')}`)
  pluginKernel = createKernel({
    projectRoot: app.getPath('userData'),
    pluginRoot: installedPluginsDirectory(),
    hostVersion: app.getVersion(),
    logLevel: appSettings?.logLevel ?? 'warn',
    secrets,
    onPluginStatus: (info) => {
      pluginRuntimeInfo.set(info.id, info)
      appendPluginAudit('crash', info.id, info.error ?? '插件运行时退出')
      broadcastDataChanged('ink:plugins:runtime', [info.id], info)
    },
  })
  const discovered = listPlugins()
  smokeLog(`plugin discovered: ${discovered.map((plugin) => plugin.id).join(',') || 'none'}`)
  await syncPluginRuntime()
  if (pluginDevMode) startPluginWatcher()
}

/** 入口真实路径必须在插件目录内，防止符号链接把第三方代码带到包外。 */
function assertPluginEntryInside(pluginDir: string, entryPath: string): void {
  let base: string
  let entry: string
  try {
    base = realpathSync(pluginDir)
    entry = realpathSync(entryPath)
  } catch {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件入口不存在或无法解析')
  }
  if (!isPathInside(base, entry)) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件入口真实路径越出插件目录')
  }
}

function assertPluginPackageIntegrity(
  manifest: PluginManifest,
  pluginDir: string,
  entryPath: string,
  options: { allowOutsideEntry?: boolean } = {},
): void {
  if (!options.allowOutsideEntry) assertPluginEntryInside(pluginDir, entryPath)
  const signature = verifyManifestSignature(manifest)
  if (signature.status === 'invalid') {
    throw new InkError(
      'INK_PLUGIN_SIGNATURE_INVALID',
      `插件清单签名校验失败：${signature.error ?? '未知原因'}`,
    )
  }
  if (!verifyEntryChecksum(manifest, entryPath)) {
    throw new InkError('INK_PLUGIN_SIGNATURE_INVALID', '插件入口 checksum 校验失败')
  }
  if (manifest.trust?.packageChecksum && !verifyPackageChecksum(manifest, pluginDir)) {
    throw new InkError('INK_PLUGIN_SIGNATURE_INVALID', '插件包 checksum 校验失败')
  }
}

async function loadRuntimePlugin(plugin: PluginSummary): Promise<void> {
  if (!pluginKernel || !plugin.path) return
  try {
    const parsed = loadPluginManifest(join(plugin.path, 'plugin.yaml'), {
      hostVersion: app.getVersion(),
      nodeVersion: process.versions.node,
      baseDir: plugin.path,
      enforceEntryContainment: plugin.source === 'installed',
    })
    assertPluginPackageIntegrity(parsed.manifest, plugin.path, parsed.entryPath, {
      allowOutsideEntry: plugin.source !== 'installed',
    })
    if (plugin.source === 'installed') {
      assertInstalledPluginPermissions(
        parsed.manifest.id,
        (parsed.manifest.permissions ?? {}) as Record<string, unknown>,
      )
      assertInstalledPluginManifest(parsed.manifest, parsed.manifestDigest)
    }
    const info = await pluginKernel.loader.installSandboxed(
      parsed.manifest,
      parsed.entryPath,
      parsed.manifest.config?.defaults,
      { pluginRoot: plugin.path },
    )
    pluginRuntimeInfo.set(plugin.id, info)
    if (info.status === 'failed') {
      appendPluginAudit('load-failed', plugin.id, info.error ?? '运行时装载失败')
    }
  } catch (error) {
    const info: PluginRuntimeInfo = {
      id: plugin.id,
      version: plugin.version,
      status: 'failed',
      kinds: plugin.kinds,
      error: error instanceof Error ? error.message : String(error),
    }
    pluginRuntimeInfo.set(plugin.id, info)
    smokeLog(`plugin runtime failed: ${plugin.id}: ${info.error ?? ''}`)
    appendPluginAudit('load-failed', plugin.id, info.error ?? '运行时装载失败')
  }
}

async function syncPluginRuntime(): Promise<void> {
  if (!pluginKernel) return
  const plugins = listPlugins()
  const desired = plugins.filter(
    (plugin) => plugin.enabled && (plugin.source !== 'example' || pluginDevMode),
  )
  const desiredIds = new Set(desired.map((plugin) => plugin.id))
  for (const info of pluginKernel.loader.list()) {
    if (!desiredIds.has(info.id)) {
      await pluginKernel.loader.unload(info.id)
      pluginRuntimeInfo.delete(info.id)
    }
  }
  for (const plugin of desired) {
    const loaded = pluginKernel.loader.get(plugin.id)
    if (!loaded) {
      await loadRuntimePlugin(plugin)
      continue
    }
    // 升级安装后同 id 的运行时仍是旧版本；必须卸载重载，否则插件台显示新版本、
    // 实际执行的还是旧代码，直到用户重启应用。
    if (loaded.version !== plugin.version) {
      await pluginKernel.loader.unload(plugin.id)
      pluginRuntimeInfo.delete(plugin.id)
      await loadRuntimePlugin(plugin)
    }
  }
}

async function reloadRuntimePlugin(id: string): Promise<void> {
  if (!pluginKernel) return
  await pluginKernel.loader.unload(id)
  pluginRuntimeInfo.delete(id)
  const plugin = listPlugins().find((entry) => entry.id === id && entry.enabled)
  if (!plugin) return
  await loadRuntimePlugin(plugin)
  if (pluginRuntimeInfo.get(id)?.status === 'failed') {
    appendPluginAudit('load-failed', id, pluginRuntimeInfo.get(id)?.error ?? '热重载失败')
    const failures = (pluginReloadFailures.get(id) ?? 0) + 1
    pluginReloadFailures.set(id, failures)
    if (failures >= 3) {
      disabledPlugins.add(id)
      persistDisabledPlugins()
      pluginReloadFailures.delete(id)
      appendPluginAudit('disable', id, '连续 3 次热重载失败，已自动禁用')
      void pluginKernel.loader.unload(id)
      pluginRuntimeInfo.delete(id)
    }
    return
  }
  pluginReloadFailures.delete(id)
}

async function reloadAllRuntimePlugins(): Promise<void> {
  for (const id of [...pluginRuntimeInfo.keys()]) {
    await reloadRuntimePlugin(id)
  }
}

async function manualReloadPlugin(id: string): Promise<PluginSummary[]> {
  const plugin = listPlugins().find((entry) => entry.id === id)
  if (!plugin) throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件不存在：${id}`)
  if (!plugin.enabled) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件已禁用：${id}；请先启用再重载`)
  }
  await reloadRuntimePlugin(id)
  const status = pluginRuntimeInfo.get(id)?.status ?? 'failed'
  appendPluginAudit(
    'reload',
    id,
    status === 'active' ? '运行时已重新装载' : (pluginRuntimeInfo.get(id)?.error ?? '重载失败'),
  )
  return listPlugins()
}

function startPluginWatcher(): void {
  if (pluginWatchers.length > 0) return
  const schedule = (): void => {
    if (pluginReloadTimer) clearTimeout(pluginReloadTimer)
    pluginReloadTimer = setTimeout(() => {
      pluginReloadTimer = null
      void reloadAllRuntimePlugins()
    }, 500)
  }
  for (const root of pluginDirectories()) {
    try {
      pluginWatchers.push(
        watch(root, { recursive: true }, (_event, filename) => {
          if (filename && !/\.(?:js|mjs|cjs|ts|json|ya?ml)$/iu.test(String(filename))) return
          schedule()
        }),
      )
    } catch {
      // 某些平台不支持 recursive watch；开发模式降级为手动重载
    }
  }
}

async function closePluginRuntime(): Promise<void> {
  for (const watcher of pluginWatchers.splice(0)) watcher.close()
  if (pluginReloadTimer) {
    clearTimeout(pluginReloadTimer)
    pluginReloadTimer = null
  }
  const kernel = pluginKernel
  pluginKernel = null
  pluginRuntimeInfo.clear()
  if (!kernel) return
  try {
    await Promise.race([
      kernel.dispose(),
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 8_000)
        timer.unref?.()
      }),
    ])
  } catch {
    // 退出/重启清理失败不能阻塞后续流程。
  }
}

function readPluginJson(path: string): unknown {
  const read = (candidate: string): unknown => {
    if (!existsSync(candidate)) return null
    try {
      return JSON.parse(readFileSync(candidate, 'utf8')) as unknown
    } catch {
      return null
    }
  }
  return read(path) ?? read(`${path}.bak`)
}

function loadPluginApprovals(): Record<string, string[]> {
  const value = readPluginJson(pluginApprovalsPath())
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, list]) => Array.isArray(list))
      .map(([id, list]) => [id, (list as unknown[]).map(String)]),
  )
}

function savePluginApprovals(approvals: Record<string, string[]>): void {
  writeJsonAtomic(pluginApprovalsPath(), approvals)
}

async function authorizePluginPermissions(
  pluginId: string,
  pluginName: string,
  permissions: Record<string, unknown>,
  publisher?: string,
): Promise<void> {
  const requested = pluginPermissionKeys(permissions)
  if (requested.length === 0) return
  const approvals = loadPluginApprovals()
  const existing = approvals[pluginId] ?? []
  const added = newPluginPermissionKeys(existing, requested)
  if (added.length > 0) {
    const allowed = await confirmAction({
      type: 'warning',
      title: '插件权限确认（G-E）',
      message: `插件「${pluginName}」请求 ${added.length} 项新权限`,
      detail: `${publisher ? `发布者：${publisher}\n\n` : ''}${formatPermissionList(added)}\n\n允许后写入授权记录；未来新增权限会再次询问。`,
      buttons: ['拒绝', '允许'],
      defaultId: 1,
      cancelId: 0,
      noLink: true,
    })
    if (!allowed) {
      appendPluginAudit('permission-denied', pluginId, added.join(', '))
      throw new InkError('INK_PERMISSION_DENIED', `用户拒绝插件权限：${added.join(', ')}`)
    }
  }
  approvals[pluginId] = [...new Set([...existing, ...requested])].sort()
  savePluginApprovals(approvals)
}

/**
 * 已安装插件的权限清单必须在启动时仍被 G-E 批准覆盖。
 * 本地修改 plugin.yaml 新增权限时，不能靠“重启即生效”绕过确认。
 */
function assertInstalledPluginPermissions(
  pluginId: string,
  permissions: Record<string, unknown>,
): void {
  const requested = pluginPermissionKeys(permissions)
  if (requested.length === 0) return
  const approved = loadPluginApprovals()[pluginId] ?? []
  const missing = newPluginPermissionKeys(approved, requested)
  if (missing.length === 0) return
  appendPluginAudit('permission-denied', pluginId, missing.join(', '))
  throw new InkError(
    'INK_PERMISSION_DENIED',
    `插件权限清单已变更，请重新安装并确认：${missing.join(', ')}`,
  )
}

interface PluginManifestApproval {
  digest: string
  version: string
  keyId?: string
  approvedAt: string
  /** 由市场/官方仓库校验安装时记录；本地安装不能通过清单自报获得。 */
  verifiedOfficial?: boolean
}

function loadPluginManifests(): Record<string, PluginManifestApproval> {
  const value = readPluginJson(pluginManifestsPath())
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, PluginManifestApproval> = {}
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const record = entry as Partial<PluginManifestApproval>
    if (typeof record.digest !== 'string' || !record.digest.startsWith('sha256:')) continue
    result[id] = {
      digest: record.digest,
      version: typeof record.version === 'string' ? record.version : '',
      ...(typeof record.keyId === 'string' ? { keyId: record.keyId } : {}),
      approvedAt: typeof record.approvedAt === 'string' ? record.approvedAt : '',
      ...(record.verifiedOfficial === true ? { verifiedOfficial: true } : {}),
    }
  }
  return result
}

function savePluginManifests(records: Record<string, PluginManifestApproval>): void {
  writeJsonAtomic(pluginManifestsPath(), records)
}

function recordPluginManifest(
  manifest: PluginManifest,
  digest: string | undefined,
  options: { verifiedOfficial?: boolean } = {},
): void {
  if (!digest) return
  const records = loadPluginManifests()
  const signature = verifyManifestSignature(manifest)
  records[manifest.id] = {
    digest,
    version: manifest.version,
    ...(signature.keyId ? { keyId: signature.keyId } : {}),
    approvedAt: new Date().toISOString(),
    ...(options.verifiedOfficial === true &&
    sameRepository(manifest.repository, OFFICIAL_PLUGIN_REPOSITORY)
      ? { verifiedOfficial: true }
      : {}),
  }
  savePluginManifests(records)
}

/**
 * 启动时复核清单字节摘要与发布者密钥指纹。
 *
 * 旧版本安装的插件可能还没有 manifest 记录：首次升级到 0.1.33 时采用当前
 * 清单并写入审计，之后任何字节级改动都会拒绝启动；新安装会在安装成功时
 * 记录摘要与 keyId。
 */
function assertInstalledPluginManifest(manifest: PluginManifest, digest: string | undefined): void {
  if (!digest) {
    throw new InkError('INK_PLUGIN_SIGNATURE_INVALID', '无法读取插件清单摘要')
  }
  const records = loadPluginManifests()
  const current = records[manifest.id]
  const signature = verifyManifestSignature(manifest)
  if (!current) {
    recordPluginManifest(manifest, digest)
    appendPluginAudit('manifest-adopted', manifest.id, digest)
    return
  }
  if (current.digest !== digest) {
    appendPluginAudit('manifest-changed', manifest.id, `${current.digest} → ${digest}`)
    throw new InkError('INK_PLUGIN_SIGNATURE_INVALID', '插件清单字节摘要已变更，请重新安装并确认')
  }
  if (current.keyId && current.keyId !== signature.keyId) {
    appendPluginAudit(
      'manifest-key-changed',
      manifest.id,
      `${current.keyId} → ${signature.keyId ?? 'unsigned'}`,
    )
    throw new InkError('INK_PLUGIN_SIGNATURE_INVALID', '插件清单签名密钥已变更，请重新安装并确认')
  }
}

function loadDisabledPlugins(): void {
  const value = readPluginJson(disabledPluginsPath())
  if (Array.isArray(value)) {
    for (const id of value) if (typeof id === 'string') disabledPlugins.add(id)
  }
}

function persistDisabledPlugins(): void {
  writeJsonAtomic(disabledPluginsPath(), [...disabledPlugins].sort())
}

function brandIconPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'resources', 'branding', 'icon.png')
    : resolve(__dirname, '../../../..', 'resources', 'branding', 'icon.png')
}

async function openReleasePage(): Promise<void> {
  appLog('info', 'update.release-page', { url: RELEASE_PAGE_URL })
  await shell.openExternal(RELEASE_PAGE_URL)
}

function showMainWindow(): void {
  if (!workspace) return
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

async function createTray(): Promise<void> {
  if (tray) return
  try {
    let image = nativeImage.createFromPath(brandIconPath())
    if (image.isEmpty()) {
      // 安装包升级/资源缺失时不能连托盘菜单一起消失；退回可执行文件图标。
      try {
        image = await app.getFileIcon(process.execPath, { size: 'small' })
      } catch {
        // 某些 Linux 桌面不支持 getFileIcon；下面按空图标处理。
      }
    }
    if (image.isEmpty()) {
      smokeLog('tray skipped: empty icon')
      appLog('warn', 'tray.emptyIcon', { path: brandIconPath() })
      return
    }
    const size = process.platform === 'darwin' ? 18 : process.platform === 'win32' ? 16 : 22
    tray = new Tray(image.resize({ width: size, height: size }))
    tray.setToolTip('InkCube · 墨方')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '显示主窗口', click: () => showMainWindow() },
        { type: 'separator' },
        {
          label: '检查更新…',
          click: () => {
            showMainWindow()
            void checkForUpdates('tray')
          },
        },
        { type: 'separator' },
        {
          label: '退出 InkCube',
          click: () => {
            isQuitting = true
            app.quit()
          },
        },
      ]),
    )
    tray.on('double-click', () => showMainWindow())
    // Windows 单击托盘图标直接回到窗口；Linux 交给桌面环境弹出菜单。
    if (process.platform === 'win32') tray.on('click', () => showMainWindow())
    smokeLog('tray ready')
    appLog('info', 'tray.ready')
  } catch (error) {
    tray = null
    smokeLog(`tray unavailable: ${error instanceof Error ? error.message : String(error)}`)
    appLog('warn', 'tray.unavailable', { error })
  }
}

function updateSnapshot(): UpdateState {
  const currentVersion = app.getVersion()
  const base: UpdateState = updateState ?? {
    phase: 'idle',
    currentVersion,
    canAutoUpdate: false,
    platform: process.platform,
  }
  return {
    ...base,
    currentVersion,
    platform: process.platform,
    busy: anyOperationBusy(),
  }
}

function sendUpdateState(state: UpdateState, open: boolean): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const event: UpdateStateEvent = { state, open }
  mainWindow.webContents.send(IPC_CHANNELS.appUpdateStateChanged, event)
}

/** 更新中心状态单一来源：所有检查/下载/安装变化都写回并推送渲染进程。 */
function publishUpdateState(patch: Partial<UpdateState>, open = false): UpdateState {
  updateState = { ...updateSnapshot(), ...patch }
  const snapshot = updateSnapshot()
  sendUpdateState(snapshot, open)
  return snapshot
}

const MAX_RELEASE_RESPONSE_BYTES = 768 * 1024

async function fetchLatestReleaseInfo(): Promise<UpdateReleaseInfo> {
  const url = resolveUpdateFeedUrl(process.env)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6_000)
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `InkCube/${app.getVersion()}`,
      'X-GitHub-Api-Version': '2022-11-28',
    }
    const token = process.env['INKCUBE_GITHUB_TOKEN']?.trim()
    // 只有官方 API 端点才附带 GitHub Token；自定义 feed 不能带走凭据。
    if (token && url === RELEASE_API_URL) {
      headers['Authorization'] = `Bearer ${token}`
    }
    const response = await fetch(url, { headers, signal: controller.signal })
    if (!response.ok) throw new Error(`更新源返回 HTTP ${response.status}`)
    const declared = Number(response.headers.get('content-length') ?? 0)
    if (Number.isFinite(declared) && declared > MAX_RELEASE_RESPONSE_BYTES) {
      throw new Error('Release 元数据超过大小上限')
    }
    const text = await response.text()
    if (text.length > MAX_RELEASE_RESPONSE_BYTES) throw new Error('Release 元数据超过大小上限')
    let payload: unknown
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error('Release 元数据不是有效 JSON')
    }
    const release = parseReleasePayload(payload)
    if (!release) throw new Error('Release 元数据缺少版本或名称')
    return release
  } catch (error) {
    if (controller.signal.aborted) throw new Error('读取 Release 元数据超时', { cause: error })
    throw error
  } finally {
    clearTimeout(timer)
  }
}

function setUpdateProgress(value: number): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  try {
    mainWindow.setProgressBar(value)
  } catch {
    // 某些 Linux 桌面环境不支持任务栏进度；不影响更新流程。
  }
}

function configureUpdater(): void {
  if (updaterConfigured) return
  updaterConfigured = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.max(0, Math.min(100, progress.percent))
    setUpdateProgress(Math.max(0, Math.min(1, percent / 100)))
    if (updateSnapshot().phase !== 'downloading') return
    publishUpdateState(
      {
        phase: 'downloading',
        progress: {
          percent: Math.round(percent * 10) / 10,
          transferredBytes: Math.max(0, Math.round(progress.transferred ?? 0)),
          totalBytes: Math.max(0, Math.round(progress.total ?? 0)),
          bytesPerSecond: Math.max(0, Math.round(progress.bytesPerSecond ?? 0)),
        },
      },
      false,
    )
  })
  autoUpdater.on('update-downloaded', (info) => {
    setUpdateProgress(-1)
    const current = updateSnapshot()
    const version = typeof info.version === 'string' ? info.version.replace(/^v/iu, '') : ''
    const release = current.release ?? (version ? releaseFromUpdateInfo(info) : null) ?? undefined
    appLog('info', 'update.downloaded', { version: version || current.release?.version || '' })
    const busy = anyOperationBusy()
    const totalBytes = current.progress?.totalBytes ?? 0
    publishUpdateState(
      {
        phase: 'downloaded',
        release,
        message: busy
          ? '更新已下载完成；当前仍有生成/夜航任务在运行，建议退出时安装'
          : '更新已下载完成，可立即重启安装',
        progress: {
          percent: 100,
          transferredBytes: totalBytes,
          totalBytes,
          bytesPerSecond: 0,
        },
      },
      true,
    )
  })
  autoUpdater.on('error', (error) => {
    setUpdateProgress(-1)
    const message = error instanceof Error ? error.message : String(error)
    smokeLog(`updater error: ${message}`)
    appLog('error', 'update.error', { error })
    if (updateSnapshot().phase === 'downloading') {
      publishUpdateState(
        {
          phase: 'error',
          message: `下载更新失败：${message}`,
          progress: undefined,
        },
        true,
      )
    }
  })
}

function startUpdateDownload(): UpdateState {
  const current = updateSnapshot()
  if (
    current.phase === 'downloading' ||
    current.phase === 'downloaded' ||
    current.phase === 'scheduled'
  ) {
    return current
  }
  if (current.phase !== 'available' || !current.canAutoUpdate) {
    throw new InkError(
      'INK_STAGE_ILLEGAL_TRANSITION',
      '当前版本不支持应用内下载；请打开发布页手动下载',
    )
  }
  configureUpdater()
  const initial = publishUpdateState(
    {
      phase: 'downloading',
      message: '正在下载更新安装包…',
      progress: { percent: 0, transferredBytes: 0, totalBytes: 0, bytesPerSecond: 0 },
    },
    true,
  )
  if (updateDownloadPromise) return initial
  updateDownloadPromise = (async () => {
    try {
      await autoUpdater.downloadUpdate()
    } catch (error) {
      setUpdateProgress(-1)
      if (updateSnapshot().phase !== 'error') {
        const message = error instanceof Error ? error.message : String(error)
        smokeLog(`update download failed: ${message}`)
        appLog('error', 'update.download.failed', { error })
        publishUpdateState(
          {
            phase: 'error',
            message: `下载更新失败：${message}`,
            progress: undefined,
          },
          true,
        )
      }
    } finally {
      updateDownloadPromise = null
    }
  })()
  return initial
}

function scheduleUpdateInstall(mode: UpdateInstallMode): UpdateState {
  const current = updateSnapshot()
  if (current.phase !== 'downloaded' && current.phase !== 'scheduled') {
    throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', '更新尚未下载完成，无法安排安装')
  }
  if (mode === 'now') {
    if (anyOperationBusy()) {
      throw new InkError(
        'INK_PIPE_ALREADY_RUNNING',
        '仍有生成/夜航任务在运行；请等待完成或选择退出时安装',
      )
    }
    const state = publishUpdateState({ phase: 'scheduled', message: '正在重启并安装更新…' }, false)
    isQuitting = true
    setImmediate(() => autoUpdater.quitAndInstall())
    return state
  }
  if (current.phase === 'scheduled' && current.message === '将在退出应用时自动安装更新') {
    return current
  }
  return publishUpdateState({ phase: 'scheduled', message: '将在退出应用时自动安装更新' }, false)
}

async function checkForUpdates(source: UpdateCheckSource): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion()
  const currentState = updateSnapshot()
  // 下载/已下载/等待安装期间不允许重新检查覆盖状态机，否则已下载的更新会丢失。
  if (
    currentState.phase === 'downloading' ||
    currentState.phase === 'downloaded' ||
    currentState.phase === 'scheduled'
  ) {
    if (source === 'tray') showMainWindow()
    if (source !== 'auto') sendUpdateState(currentState, true)
    return updateResult(
      currentState.phase === 'downloading' ? 'not-available' : 'available',
      currentVersion,
      {
        ...(currentState.release?.version ? { version: currentState.release.version } : {}),
        message:
          currentState.phase === 'downloading'
            ? '更新正在下载，暂不能重新检查'
            : '更新已下载或等待安装，暂不能重新检查',
        ...(currentState.release ? { release: currentState.release } : {}),
        canAutoUpdate: currentState.canAutoUpdate,
        ...(currentState.supportMessage ? { supportMessage: currentState.supportMessage } : {}),
        ...(currentState.checkedAt ? { checkedAt: currentState.checkedAt } : {}),
        source: currentState.source ?? source,
      },
    )
  }
  if (updateCheckPromise) {
    if (source === 'tray') {
      showMainWindow()
      sendUpdateState(updateSnapshot(), true)
    } else if (source === 'manual') {
      sendUpdateState(updateSnapshot(), true)
    }
    return updateCheckPromise
  }
  const disabled =
    automationMode ||
    process.env['INKCUBE_DISABLE_AUTO_UPDATE'] === '1' ||
    process.env['INKCUBE_SMOKE_SCREENSHOT'] !== undefined ||
    process.env['INKCUBE_SMOKE_BUNDLE'] !== undefined
  const support = updateSupport({
    packaged: app.isPackaged,
    platform: process.platform,
    appImage: process.env['APPIMAGE'],
    disabled,
  })
  const task = (async (): Promise<UpdateCheckResult> => {
    const checkedAt = new Date().toISOString()
    publishUpdateState(
      {
        phase: 'checking',
        message: '正在检查最新版本…',
        source,
        canAutoUpdate: support.supported,
        supportMessage: support.message,
        checkedAt,
        progress: undefined,
      },
      source !== 'auto',
    )
    let latestRelease: UpdateReleaseInfo | undefined
    let releaseError: string | undefined
    const shouldFetchFeed = !disabled && (support.supported || source !== 'auto')
    if (shouldFetchFeed) {
      try {
        latestRelease = await fetchLatestReleaseInfo()
      } catch (error) {
        releaseError = error instanceof Error ? error.message : String(error)
        appLog('warn', 'update.release.failed', { source, message: releaseError })
      }
    }
    if (!support.supported) {
      const supportMessage = support.message ?? '当前环境不支持自动更新'
      if (shouldFetchFeed && releaseError) {
        const message = `无法获取 Release 信息：${releaseError}`
        appLog('warn', 'update.check.failed', { source, message })
        const state = publishUpdateState(
          {
            phase: 'error',
            message,
            supportMessage,
            canAutoUpdate: false,
            release: latestRelease,
            progress: undefined,
            checkedAt,
            source,
          },
          source !== 'auto',
        )
        return updateResult('error', currentVersion, {
          message,
          ...(state.release ? { release: state.release } : {}),
          canAutoUpdate: false,
          supportMessage,
          checkedAt,
          source,
        })
      }
      if (latestRelease) {
        if (compareVersions(latestRelease.version, currentVersion) > 0) {
          const message = `发现新版本 v${latestRelease.version}，可打开发布页手动下载`
          appLog('info', 'update.available', {
            source,
            currentVersion,
            version: latestRelease.version,
            manual: true,
          })
          publishUpdateState(
            {
              phase: 'available',
              message,
              supportMessage,
              canAutoUpdate: false,
              release: latestRelease,
              checkedAt,
              source,
              progress: undefined,
            },
            true,
          )
          return updateResult('available', currentVersion, {
            version: latestRelease.version,
            message,
            release: latestRelease,
            canAutoUpdate: false,
            supportMessage,
            checkedAt,
            source,
          })
        }
        const message =
          source === 'auto'
            ? supportMessage
            : `当前已是最新版本（最新发布 v${latestRelease.version}）`
        publishUpdateState(
          {
            phase: 'not-available',
            message,
            supportMessage,
            canAutoUpdate: false,
            release: latestRelease,
            checkedAt,
            source,
            progress: undefined,
          },
          source !== 'auto',
        )
        return updateResult('not-available', currentVersion, {
          ...(source === 'auto' ? {} : { message }),
          release: latestRelease,
          canAutoUpdate: false,
          supportMessage,
          checkedAt,
          source,
        })
      }
      appLog('info', 'update.unsupported', { source, message: supportMessage })
      publishUpdateState(
        {
          phase: 'unsupported',
          message: supportMessage,
          supportMessage,
          canAutoUpdate: false,
          release: undefined,
          checkedAt,
          source,
          progress: undefined,
        },
        source !== 'auto',
      )
      return updateResult('unsupported', currentVersion, {
        message: supportMessage,
        supportMessage,
        canAutoUpdate: false,
        checkedAt,
        source,
      })
    }
    configureUpdater()
    try {
      const result = await autoUpdater.checkForUpdates()
      const rawVersion = result?.updateInfo?.version
      const latest = rawVersion ? String(rawVersion).trim().replace(/^v/iu, '') : ''
      const infoRelease = releaseFromUpdateInfo(result?.updateInfo) ?? undefined
      let release = latestRelease ?? infoRelease
      if (
        latest &&
        infoRelease &&
        (!latestRelease || compareVersions(latestRelease.version, latest) !== 0)
      ) {
        release = infoRelease
      }
      if (latest && compareVersions(latest, currentVersion) > 0) {
        appLog('info', 'update.available', { source, currentVersion, version: latest })
        const shouldPrompt = source !== 'auto' || !promptedUpdateVersions.has(latest)
        if (shouldPrompt) promptedUpdateVersions.add(latest)
        const message =
          releaseError && !release ? `已发现新版本，但读取发布说明失败：${releaseError}` : undefined
        const state = publishUpdateState(
          {
            phase: 'available',
            message,
            supportMessage: undefined,
            canAutoUpdate: true,
            release,
            checkedAt,
            source,
            progress: undefined,
          },
          shouldPrompt,
        )
        return updateResult('available', currentVersion, {
          version: latest,
          ...(state.message ? { message: state.message } : {}),
          ...(release ? { release } : {}),
          canAutoUpdate: true,
          checkedAt,
          source,
        })
      }
      const message = releaseError
        ? `已是最新版本；读取发布说明失败：${releaseError}`
        : '当前已是最新版本'
      const state = publishUpdateState(
        {
          phase: 'not-available',
          message,
          supportMessage: undefined,
          canAutoUpdate: true,
          release,
          checkedAt,
          source,
          progress: undefined,
        },
        source !== 'auto',
      )
      return updateResult('not-available', currentVersion, {
        message,
        ...(state.release ? { release: state.release } : {}),
        canAutoUpdate: true,
        checkedAt,
        source,
      })
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      const message = `检查更新失败：${raw}`
      smokeLog(`update check failed: ${raw}`)
      appLog('warn', 'update.check.failed', { source, message: raw })
      const state = publishUpdateState(
        {
          phase: 'error',
          message,
          supportMessage: undefined,
          canAutoUpdate: true,
          release: latestRelease,
          checkedAt,
          source,
          progress: undefined,
        },
        source !== 'auto',
      )
      return updateResult('error', currentVersion, {
        message,
        ...(state.release ? { release: state.release } : {}),
        canAutoUpdate: true,
        checkedAt,
        source,
      })
    }
  })()
  updateCheckPromise = task
  try {
    return await task
  } finally {
    if (updateCheckPromise === task) updateCheckPromise = null
  }
}

function installSecurityHeaders(): void {
  const headers = securityHeaders({
    dev: Boolean(process.env['ELECTRON_RENDERER_URL']),
  })
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders: Record<string, string[]> = { ...details.responseHeaders }
    for (const [key, value] of Object.entries(headers)) responseHeaders[key] = [value]
    callback({ responseHeaders })
  })
}

/** 渲染进程加载失败时的兜底页：至少告诉用户日志在哪，而不是纯白屏。 */
function rendererFailureHtml(reason: string): string {
  const logPath = join(app.getPath('userData'), 'logs', 'inkcube.log')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>InkCube · 界面加载失败</title></head><body>
<h1>InkCube 界面加载失败</h1>
<p>${reason.replace(/[<>&]/gu, '')}</p>
<p>请先完全退出 InkCube，再重新打开。</p>
<p>如果仍然白屏，请把下面的日志发给维护者：</p>
<pre>${logPath.replace(/[<>&]/gu, '')}</pre>
<p>也可以在设置中关闭硬件加速后重试；本次启动不会影响已保存的稿件与账本。</p>
</body></html>`
}

function rendererFailurePath(): string {
  return join(app.getPath('userData'), 'renderer-failure.html')
}

function rendererFailureFile(reason: string): string {
  const file = rendererFailurePath()
  // 本地 file:// 页面作为 executeJavaScript 不可用时的第二兜底。
  writeFileSync(file, rendererFailureHtml(reason), 'utf8')
  return file
}

async function prepareRendererCache(): Promise<void> {
  // 版本变化后清掉渲染缓存/GPU cache，避免升级后旧缓存导致白屏。
  const marker = join(app.getPath('userData'), '.renderer-version')
  let previous: string
  try {
    previous = readFileSync(marker, 'utf8').trim()
  } catch {
    previous = ''
  }
  if (previous && previous !== app.getVersion()) {
    try {
      await session.defaultSession.clearCache()
    } catch {
      // 缓存清理失败不应阻止启动。
    }
    for (const directory of ['GPUCache', 'Code Cache']) {
      try {
        rmSync(join(app.getPath('userData'), directory), { recursive: true, force: true })
      } catch {
        // 缓存目录可能正被旧进程占用；下次启动会继续尝试。
      }
    }
    appLog('info', 'renderer.cache.cleared', { from: previous, to: app.getVersion() })
  }
  try {
    writeFileSync(marker, app.getVersion(), 'utf8')
  } catch {
    // 标记写入失败不影响启动。
  }
}

function createWindow(): void {
  const darkBackground =
    appSettings?.theme === 'dark' ||
    (appSettings?.theme === 'system' && nativeTheme.shouldUseDarkColors) ||
    !appSettings
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    title: 'InkCube · 墨方',
    icon: brandIconPath(),
    backgroundColor: darkBackground ? '#0E1013' : '#FBFAF7',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })

  let rendererRetries = 0
  let fallbackShown = false
  const fallbackFileUrl = pathToFileURL(rendererFailurePath()).href
  const isFallbackNavigation = (url: string): boolean => isRendererFallbackUrl(url, fallbackFileUrl)
  const showFallback = (reason: string): void => {
    if (fallbackShown || window.isDestroyed()) return
    fallbackShown = true
    appLog('error', 'renderer.fallback', { reason, url: window.webContents.getURL() })
    smokeLog(`renderer fallback: ${reason}`)
    // 直接写入当前渲染进程：不经过 will-navigate/CSP，失败文件导航不会
    // 把兜底页也拦住。executeJavaScript 不可用时再退回本地 file://。
    const html = rendererFailureHtml(reason)
    void window.webContents
      .executeJavaScript(
        `document.open();document.write(${JSON.stringify(html)});document.close();`,
        true,
      )
      .catch((error) => {
        appLog('warn', 'renderer.fallback.execute.failed', { error })
        try {
          void window.loadFile(rendererFailureFile(reason)).catch((fallbackError) => {
            appLog('error', 'renderer.fallback.failed', { error: fallbackError })
          })
        } catch (fallbackError) {
          appLog('error', 'renderer.fallback.failed', { error: fallbackError })
        }
      })
  }
  const retryRenderer = (reason: string): void => {
    if (fallbackShown || window.isDestroyed()) return
    if (rendererRetries >= 2) {
      showFallback(reason)
      return
    }
    rendererRetries += 1
    appLog('warn', 'renderer.reload', { reason, attempt: rendererRetries })
    setTimeout(() => {
      if (!window.isDestroyed()) void window.webContents.reloadIgnoringCache()
    }, 600)
  }
  const showTimer = setTimeout(() => {
    if (window.isDestroyed() || window.isVisible()) return
    appLog('warn', 'window.readyToShow.timeout', { url: window.webContents.getURL() })
    window.show()
  }, 8000)
  showTimer.unref?.()
  window.once('ready-to-show', () => {
    clearTimeout(showTimer)
    window.show()
  })
  window.on('close', (event) => {
    // 托盘常驻：关闭窗口只隐藏，真正退出走托盘菜单或 app.quit()。
    if (!isQuitting && tray) {
      event.preventDefault()
      window.hide()
    }
  })
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })
  mainWindow = window

  window.webContents.on('did-fail-load', (_event, code, description, validatedURL, isMainFrame) => {
    if (!isMainFrame) return
    appLog('error', 'renderer.load.failed', { code, description, url: validatedURL })
    if (isFallbackNavigation(validatedURL)) return
    retryRenderer(`加载失败 ${code} ${description}`)
  })
  window.webContents.on('render-process-gone', (_event, details) => {
    appLog('error', 'renderer.gone', { reason: details.reason, exitCode: details.exitCode })
    retryRenderer(`渲染进程退出：${details.reason}`)
  })
  window.webContents.on('unresponsive', () => {
    appLog('warn', 'renderer.unresponsive')
  })
  window.webContents.on('did-finish-load', () => {
    const url = window.webContents.getURL()
    if (url.startsWith('data:text/html') || isFallbackNavigation(url)) return
    setTimeout(() => {
      if (window.isDestroyed() || fallbackShown) return
      void window.webContents
        .executeJavaScript('document.querySelector("#app")?.childElementCount ?? 0', true)
        .then((children: unknown) => {
          if (typeof children === 'number' && children === 0) {
            appLog('warn', 'renderer.emptyRoot', { url })
            retryRenderer('界面脚本未挂载，页面为空')
          }
        })
        .catch((error) => {
          appLog('warn', 'renderer.bootCheck.failed', { error })
        })
    }, 4000).unref?.()
  })

  const screenshotPath = process.env['INKCUBE_SMOKE_SCREENSHOT']
  if (screenshotPath) {
    window.webContents.once('did-finish-load', async () => {
      let smokeFailed = false
      try {
        await new Promise((resolve) => setTimeout(resolve, 800))
        const image = await window.webContents.capturePage()
        mkdirSync(dirname(screenshotPath), { recursive: true })
        writeFileSync(screenshotPath, image.toPNG())
        smokeLog(`packaged screenshot written: ${screenshotPath}`)
        if (process.env['INKCUBE_SMOKE_REQUIRE_PLUGINS'] === '1') {
          const statuses = [...pluginRuntimeInfo.values()]
          const failed = statuses.filter((plugin) => plugin.status === 'failed')
          const active = statuses.filter((plugin) => plugin.status === 'active')
          smokeLog(
            `plugin smoke status: active=${active.length} failed=${failed.length}${
              failed.length > 0
                ? ` (${failed.map((plugin) => `${plugin.id}: ${plugin.error ?? ''}`).join(' | ')})`
                : ''
            }`,
          )
          if (failed.length > 0 || active.length === 0) smokeFailed = true
        }
      } catch (error) {
        smokeLog(`packaged screenshot failed: ${String(error)}`)
        smokeFailed = true
      } finally {
        if (smokeFailed) app.exit(1)
        else app.quit()
      }
    })
  }

  const devServerUrl = is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined
  window.webContents.setWindowOpenHandler(({ url }) => {
    // 只把 http(s)/mailto 交给系统浏览器；file:/smb:/自定义协议一律丢弃。
    if (isSafeExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  const blockExternalNavigation = (event: Electron.Event, url: string): void => {
    // 兜底页是本应用写入 userData 的本地文件；只精确放行这一份，不用一次性标志，
    // 避免原页面失败导航的竞态把标志消耗掉，也避免远端 URL 用同名路径绕过拦截。
    if (fallbackShown && isFallbackNavigation(url)) return
    if (isInternalAppUrl(url, window.webContents.getURL(), devServerUrl)) return
    // 不做自动 openExternal：导航可能由恶意页面/拖拽触发，避免无用户手势的外链。
    event.preventDefault()
  }
  window.webContents.on('will-navigate', blockExternalNavigation)
  window.webContents.on('will-redirect', blockExternalNavigation)

  const normalRenderer = join(__dirname, '../renderer/index.html')
  const target =
    devServerUrl ??
    (process.env['INKCUBE_SMOKE_RENDERER_FAIL'] === '1'
      ? join(__dirname, '../renderer/__smoke-missing__.html')
      : normalRenderer)
  appLog('info', 'renderer.load', { target, dev: Boolean(devServerUrl) })
  const load = devServerUrl !== undefined ? window.loadURL(devServerUrl) : window.loadFile(target)
  void load.catch((error) => {
    appLog('error', 'renderer.load.rejected', { target, error })
    retryRenderer(`无法打开界面文件：${error instanceof Error ? error.message : String(error)}`)
  })
}

function rootFor(projectId: string): string {
  return workspace.openByProjectId(projectId)
}

function requireProject(projectId: string): ProjectSummary {
  const summary = workspace.list().find((item) => item.id === projectId)
  if (!summary) throw new Error(`项目不存在：${projectId}`)
  return summary
}

function pluginDirectories(): string[] {
  const devDirectory = process.env['INKCUBE_DEV_PLUGIN_DIR']
  const candidates = [
    // 显式开发目录只允许在开发模式或非打包环境生效；不能靠当前工作目录
    // 把任意 plugins/ 当成 trusted builtin 自动装载。
    ...(devDirectory && (!app.isPackaged || pluginDevMode) ? [resolve(devDirectory)] : []),
    installedPluginsDirectory(),
    ...(app.isPackaged
      ? [join(process.resourcesPath, 'plugins')]
      : [
          join(process.cwd(), 'plugins'),
          join(app.getAppPath(), '../../plugins'),
          join(__dirname, '../../../..', 'plugins'),
        ]),
  ]
  return [
    ...new Set(
      candidates.filter((path) => {
        try {
          readdirSync(path)
          return true
        } catch {
          return false
        }
      }),
    ),
  ]
}

function pluginTrustInfo(
  manifest: PluginManifest,
  pluginDir: string,
  entryPath: string,
): PluginTrustInfo {
  const checksum = manifest.trust?.checksum
  const packageChecksum = manifest.trust?.packageChecksum
  const signature = manifest.trust?.signature
  const signatureCheck = verifyManifestSignature(manifest)
  let manifestDigest: string | undefined
  try {
    manifestDigest = computeManifestDigest(readFileSync(join(pluginDir, 'plugin.yaml')))
  } catch {
    manifestDigest = undefined
  }
  let packageVerified: boolean | undefined
  if (packageChecksum) {
    try {
      packageVerified = verifyPackageChecksum(manifest, pluginDir)
    } catch {
      packageVerified = false
    }
  }
  const base = {
    ...(signature ? { signature } : {}),
    ...(signatureCheck.keyId ? { keyId: signatureCheck.keyId } : {}),
    ...(manifestDigest ? { manifestDigest } : {}),
    ...(checksum ? { checksum } : {}),
    ...(packageChecksum ? { packageChecksum } : {}),
    ...(packageVerified !== undefined ? { packageVerified } : {}),
  }
  if (signatureCheck.status === 'invalid') return { ...base, status: 'invalid' }
  if (signatureCheck.status === 'verified') return { ...base, status: 'verified' }
  if (packageVerified === false) return { ...base, status: 'invalid' }
  if (checksum === 'sha256:dev-placeholder') return { ...base, status: 'placeholder' }
  if (checksum) {
    try {
      return { ...base, status: verifyEntryChecksum(manifest, entryPath) ? 'verified' : 'invalid' }
    } catch {
      return { ...base, status: 'invalid' }
    }
  }
  // 只有包级摘要、没有入口摘要时，包摘要已经覆盖入口文件。
  if (packageVerified === true) return { ...base, status: 'verified' }
  return { ...base, status: 'unsigned' }
}

function listPlugins(): PluginSummary[] {
  const groups = new Map<string, { summary: PluginSummary; paths: string[] }>()
  const installedRoot = installedPluginsDirectory()
  for (const root of pluginDirectories()) {
    for (const dir of readdirSync(root, { withFileTypes: true })) {
      if (!dir.isDirectory() || dir.name === 'shared' || dir.name.startsWith('.')) continue
      const pluginPath = join(root, dir.name)
      try {
        const parsed = loadPluginManifest(join(pluginPath, 'plugin.yaml'), {
          hostVersion: app.getVersion(),
          nodeVersion: process.versions.node,
        })
        const existing = groups.get(parsed.manifest.id)
        if (existing) {
          existing.paths.push(pluginPath)
          // 同一 id 多个版本目录时选最高版本，避免按目录名排序把升级误选成旧版。
          if (compareVersions(parsed.manifest.version, existing.summary.version) > 0) {
            existing.summary = buildPluginSummary(parsed.manifest, pluginPath, root, installedRoot)
          }
          continue
        }
        groups.set(parsed.manifest.id, {
          summary: buildPluginSummary(parsed.manifest, pluginPath, root, installedRoot),
          paths: [pluginPath],
        })
      } catch (error) {
        smokeLog(
          `plugin manifest skipped: ${pluginPath}: ${error instanceof Error ? error.message : String(error)}`,
        )
        // 无效清单由契约检查单独报告，这里不阻塞书架
      }
    }
  }
  return [...groups.values()].map(({ summary, paths }) => ({
    ...summary,
    shadowedCopies: Math.max(0, paths.length - 1),
  }))
}

function buildPluginSummary(
  manifest: PluginManifest,
  pluginPath: string,
  root: string,
  installedRoot: string,
): PluginSummary {
  const resolved = resolve(root)
  const source: PluginSummary['source'] =
    resolved === resolve(installedRoot)
      ? 'installed'
      : resolved.includes(`${sep}examples${sep}`)
        ? 'example'
        : 'builtin'
  // 示例插件在非开发模式下只作为“可安装/可参考”清单展示，不应伪装成 active。
  const enabled = !disabledPlugins.has(manifest.id) && (source !== 'example' || pluginDevMode)
  const runtime = pluginRuntimeInfo.get(manifest.id)
  const manifestApproval = source === 'installed' ? loadPluginManifests()[manifest.id] : undefined
  const verifiedOfficial =
    source === 'installed' &&
    manifestApproval?.verifiedOfficial === true &&
    sameRepository(manifest.repository, OFFICIAL_PLUGIN_REPOSITORY)
  const status = !enabled
    ? 'disabled'
    : runtime?.status === 'failed'
      ? 'failed'
      : runtime?.status === 'disabled'
        ? 'disabled'
        : 'active'
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    kinds: manifest.kind,
    enabled,
    status,
    permissions: manifest.permissions as Record<string, unknown>,
    ...(runtime?.error ? { lastError: runtime.error } : {}),
    source,
    path: pluginPath,
    ...(manifest.description ? { description: manifest.description } : {}),
    ...(manifest.category ? { category: manifest.category } : {}),
    ...(manifest.tags?.length ? { tags: manifest.tags } : {}),
    ...(manifest.author?.name ? { author: manifest.author.name } : {}),
    ...(manifest.license ? { license: manifest.license } : {}),
    ...(manifest.homepage ? { homepage: manifest.homepage } : {}),
    ...(manifest.repository ? { repository: manifest.repository } : {}),
    engines: manifest.engines,
    ...(verifiedOfficial ? { verifiedOfficial: true } : {}),
    trust: pluginTrustInfo(
      manifest,
      pluginPath,
      isAbsolute(manifest.entry.host) ? manifest.entry.host : join(pluginPath, manifest.entry.host),
    ),
  }
}

async function installPlugin(): Promise<PluginSummary[]> {
  const result = await dialog.showOpenDialog({
    title: '安装插件',
    properties: ['openFile', 'openDirectory'],
    filters: [{ name: 'InkCube 插件包', extensions: ['inkpkg', 'zip'] }],
  })
  if (result.canceled || !result.filePaths[0]) return listPlugins()
  const selected = result.filePaths[0]
  let source = selected
  let temporary: string | undefined
  try {
    if (selected.toLowerCase().endsWith('.inkpkg') || selected.toLowerCase().endsWith('.zip')) {
      temporary = join(app.getPath('userData'), '.plugin-install', randomUUID())
      mkdirSync(temporary, { recursive: true })
      await extractPluginArchive(selected, temporary)
      source = temporary
    }
    return await installPluginAt(source)
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true })
  }
}

async function extractPluginArchive(archive: string, destination: string): Promise<void> {
  const archiveSize = statSync(archive).size
  if (archiveSize > MAX_PLUGIN_ARCHIVE_BYTES) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件包超过 50MB 上限')
  }
  const zip = await JSZip.loadAsync(readFileSync(archive))
  let extractedBytes = 0
  let extractedFiles = 0
  for (const [name, entry] of Object.entries(zip.files)) {
    const normalized = name.replaceAll('\\', '/')
    if (entry.dir) continue
    if (
      isAbsolute(normalized) ||
      /^[a-z]:\//iu.test(normalized) ||
      normalized.startsWith('/') ||
      normalized.split('/').includes('..')
    ) {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', `插件包路径越界：${name}`)
    }
    extractedFiles += 1
    if (extractedFiles > 5000) {
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件包文件数超过 5000 上限')
    }
    const declaredSize = (entry as unknown as { _data?: { uncompressedSize?: unknown } })._data
      ?.uncompressedSize
    if (
      typeof declaredSize === 'number' &&
      extractedBytes + declaredSize > MAX_PLUGIN_EXTRACTED_BYTES
    ) {
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件包解压后超过 200MB 上限')
    }
    const target = join(destination, normalized)
    mkdirSync(join(target, '..'), { recursive: true })
    // 边流式解压边累计字节数，压缩炸弹不能在完整分配 buffer 后才检查上限。
    const chunks: Buffer[] = []
    let entryBytes = 0
    const stream = entry.nodeStream()
    try {
      for await (const chunk of stream) {
        const buffer = Buffer.isBuffer(chunk)
          ? chunk
          : typeof chunk === 'string'
            ? Buffer.from(chunk, 'utf8')
            : Buffer.from(chunk as unknown as Uint8Array)
        entryBytes += buffer.byteLength
        extractedBytes += buffer.byteLength
        if (extractedBytes > MAX_PLUGIN_EXTRACTED_BYTES) {
          throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件包解压后超过 200MB 上限')
        }
        chunks.push(buffer)
      }
    } catch (error) {
      ;(stream as unknown as { destroy?: () => void }).destroy?.()
      if (error instanceof InkError) throw error
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件包条目解压失败：${name}`, error)
    }
    writeFileSync(target, Buffer.concat(chunks, entryBytes))
  }
}

function pluginSdkSource(): string | undefined {
  const candidates = [
    join(process.resourcesPath, 'node_modules/@inkcube/sdk'),
    join(__dirname, '../../../..', 'packages/sdk'),
    ...(app.isPackaged ? [] : [join(process.cwd(), 'packages/sdk')]),
  ]
  return candidates.find((path) => existsSync(join(path, 'package.json')))
}

function ensurePluginSdk(target: string): void {
  const source = pluginSdkSource()
  if (!source) return
  const destination = join(target, 'node_modules/@inkcube/sdk')
  rmSync(destination, { recursive: true, force: true })
  mkdirSync(join(target, 'node_modules/@inkcube'), { recursive: true })
  cpSync(source, destination, { recursive: true })
}

/** 只复制发布内容；不把根目录的 .git / node_modules / 符号链接带进用户插件目录。 */
function copyPluginPackage(source: string, destination: string): void {
  const skippedAtRoot = new Set(['node_modules', '.git', '.staging', '.backup'])
  const walk = (from: string, to: string, isRoot: boolean): void => {
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      if (entry.name === '.DS_Store' || entry.name.endsWith('.tmp')) continue
      if (isRoot && skippedAtRoot.has(entry.name)) continue
      const sourcePath = join(from, entry.name)
      const targetPath = join(to, entry.name)
      if (entry.isSymbolicLink()) {
        throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件包不允许符号链接：${entry.name}`)
      }
      if (entry.isDirectory()) {
        mkdirSync(targetPath, { recursive: true })
        walk(sourcePath, targetPath, false)
        continue
      }
      if (entry.isFile()) copyFileSync(sourcePath, targetPath)
    }
  }
  mkdirSync(destination, { recursive: true })
  walk(source, destination, true)
}

let pluginInstallQueue: Promise<unknown> = Promise.resolve()

async function installPluginAt(
  sourceInput: string,
  options: { market?: MarketPlugin } = {},
): Promise<PluginSummary[]> {
  const run = pluginInstallQueue.then(
    () => installPluginAtInner(sourceInput, options),
    () => installPluginAtInner(sourceInput, options),
  )
  pluginInstallQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

async function installPluginAtInner(
  sourceInput: string,
  options: { market?: MarketPlugin } = {},
): Promise<PluginSummary[]> {
  let source = sourceInput
  let manifestPath = join(source, 'plugin.yaml')
  if (!existsSync(manifestPath)) {
    const directory = readdirSync(source, { withFileTypes: true }).find(
      (entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== '__MACOSX',
    )
    if (!directory) throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件包缺少 plugin.yaml')
    source = join(source, directory.name)
    manifestPath = join(source, 'plugin.yaml')
  }
  const parsed = loadPluginManifest(manifestPath, {
    hostVersion: app.getVersion(),
    nodeVersion: process.versions.node,
    baseDir: source,
    enforceEntryContainment: true,
  })
  assertPluginPackageIntegrity(parsed.manifest, source, parsed.entryPath)
  if (options.market) assertMarketManifestMatches(options.market, parsed.manifest)
  const relativeEntry = relative(source, parsed.entryPath)
  const previous = listPlugins().find((plugin) => plugin.id === parsed.manifest.id)
  const targetName = `${parsed.manifest.id}@${parsed.manifest.version}`
  const target = join(installedPluginsDirectory(), targetName)
  const stagingRoot = join(installedPluginsDirectory(), '.staging')
  const staging = join(stagingRoot, randomUUID())
  const backup = join(installedPluginsDirectory(), '.backup', randomUUID())
  const approvalsBefore = loadPluginApprovals()
  let permissionsAuthorized = false
  mkdirSync(installedPluginsDirectory(), { recursive: true })
  mkdirSync(stagingRoot, { recursive: true })
  let backupCreated = false
  try {
    // 先复制到 staging 并再次校验，避免复制到一半失败时把已安装版本删掉。
    copyPluginPackage(source, staging)
    ensurePluginSdk(staging)
    const stagedEntry = join(staging, relativeEntry)
    if (!existsSync(stagedEntry)) {
      throw new InkError('INK_PLUGIN_SIGNATURE_INVALID', '插件复制后入口文件缺失')
    }
    assertPluginPackageIntegrity(parsed.manifest, staging, stagedEntry)
    await authorizePluginPermissions(
      parsed.manifest.id,
      parsed.manifest.name,
      (parsed.manifest.permissions ?? {}) as Record<string, unknown>,
      parsed.manifest.author?.name,
    )
    permissionsAuthorized = true
    if (existsSync(target)) {
      mkdirSync(dirname(backup), { recursive: true })
      renameSync(target, backup)
      backupCreated = true
    }
    renameSync(staging, target)
    if (backupCreated) rmSync(backup, { recursive: true, force: true })
  } catch (error) {
    if (backupCreated && !existsSync(target) && existsSync(backup)) {
      renameSync(backup, target)
    }
    rmSync(staging, { recursive: true, force: true })
    if (permissionsAuthorized) savePluginApprovals(approvalsBefore)
    throw error
  }
  // 先卸载正在运行的旧版本，再清理旧版本目录；Windows 不允许删除被进程占用的
  // 插件文件，先删目录会让升级失败并留下半套状态。
  await pluginKernel?.loader.unload(parsed.manifest.id)
  pluginRuntimeInfo.delete(parsed.manifest.id)
  // 只保留刚安装的版本，避免 id@旧版本 目录残留导致下次启动选错版本。
  for (const entry of readdirSync(installedPluginsDirectory(), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (!entry.name.startsWith(`${parsed.manifest.id}@`) || entry.name === targetName) continue
    rmSync(join(installedPluginsDirectory(), entry.name), { recursive: true, force: true })
  }
  disabledPlugins.delete(parsed.manifest.id)
  persistDisabledPlugins()
  const verifiedOfficial =
    options.market?.verified === true &&
    (options.market.source === 'github' || options.market.source === 'bundled') &&
    sameRepository(options.market.repository, OFFICIAL_PLUGIN_REPOSITORY) &&
    sameRepository(parsed.manifest.repository, OFFICIAL_PLUGIN_REPOSITORY)
  recordPluginManifest(parsed.manifest, parsed.manifestDigest, { verifiedOfficial })
  // 同版本重装也必须重新装载；syncPluginRuntime 只在版本变化时自动重载。
  appendPluginAudit(
    previous ? 'update' : 'install',
    parsed.manifest.id,
    previous
      ? `v${previous.version} → v${parsed.manifest.version}`
      : `v${parsed.manifest.version} → ${target}`,
  )
  await syncPluginRuntime()
  return listPlugins()
}

async function uninstallPlugin(pluginId: string): Promise<PluginSummary[]> {
  const plugin = listPlugins().find((entry) => entry.id === pluginId)
  if (!plugin) throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件不存在：${pluginId}`)
  if (plugin.source !== 'installed') {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', '内置 / 示例插件不可卸载')
  }
  const root = resolve(installedPluginsDirectory())
  if (!existsSync(root)) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `未找到已安装目录：${pluginId}`)
  }
  const directories = readdirSync(root).filter((name) => name.startsWith(`${pluginId}@`))
  if (directories.length === 0) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `未找到已安装目录：${pluginId}`)
  }
  const confirmed = await confirmAction({
    type: 'warning',
    title: '卸载插件',
    message: `确认卸载「${plugin.name}」？`,
    detail: '将删除已安装目录并清除禁用状态；内置与示例插件不受影响。',
    buttons: ['取消', '卸载'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  })
  if (!confirmed) throw new InkError('INK_PERMISSION_DENIED', '用户取消卸载')
  for (const name of directories) {
    const target = resolve(root, name)
    if (!target.startsWith(`${root}${sep}`)) {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', `插件目录越界：${name}`)
    }
    rmSync(target, { recursive: true, force: true })
  }
  await pluginKernel?.loader.unload(pluginId)
  pluginRuntimeInfo.delete(pluginId)
  disabledPlugins.delete(pluginId)
  persistDisabledPlugins()
  const approvals = loadPluginApprovals()
  delete approvals[pluginId]
  savePluginApprovals(approvals)
  const manifests = loadPluginManifests()
  delete manifests[pluginId]
  savePluginManifests(manifests)
  appendPluginAudit('uninstall', pluginId, `删除 ${directories.length} 个版本目录`)
  await syncPluginRuntime()
  return listPlugins()
}

const MARKET_CACHE_MS = 60_000
let marketCache: { key: string; at: number; entries: MarketPlugin[] } | undefined

function bundledMarketEntries(): MarketPlugin[] {
  const candidates = [
    join(process.resourcesPath, 'resources/plugin-registry.json'),
    join(app.getAppPath(), '../../resources/plugin-registry.json'),
    ...(app.isPackaged ? [] : [join(process.cwd(), 'resources/plugin-registry.json')]),
  ]
  for (const path of candidates) {
    if (!existsSync(path)) continue
    try {
      return parseMarketIndex(JSON.parse(readFileSync(path, 'utf8')), 'bundled')
    } catch {
      return []
    }
  }
  return []
}

/**
 * 插件市场入口。
 *
 * 默认走 GitHub topic `inkcube-plugin`：搜索公开仓库 → 读取 latest Release 的
 * `inkplugin.json` → 安装同 Release 的 `<id>-<version>.inkpkg`。GitHub 不可达时
 * 回退随包官方目录；`off` 则完全不发在线请求。
 */
async function marketEntries(force = false): Promise<MarketPlugin[]> {
  const configured =
    process.env['INKCUBE_PLUGIN_REGISTRY'] ??
    appSettings?.pluginRegistryUrl ??
    DEFAULT_PLUGIN_REGISTRY_SOURCE
  const source = parsePluginRegistrySource(configured)
  const key = source ? JSON.stringify(source) : `invalid:${configured}`
  if (
    !force &&
    marketCache &&
    marketCache.key === key &&
    Date.now() - marketCache.at < MARKET_CACHE_MS
  ) {
    return marketCache.entries
  }
  let entries: MarketPlugin[]
  try {
    if (!source || source.type === 'off') {
      entries = bundledMarketEntries()
    } else if (source.type === 'github-topic') {
      const result = await fetchGitHubTopicMarket(source.topic, {
        token: process.env['INKCUBE_GITHUB_TOKEN'],
        userAgent: `InkCube/${app.getVersion()}`,
      })
      for (const warning of result.warnings) appLog('warn', `plugin market: ${warning}`)
      // topic 可能暂时没有插件；保留官方内置目录，避免首次打开市场看到空页。
      entries = result.plugins.length > 0 ? result.plugins : bundledMarketEntries()
    } else {
      entries = await fetchMarketIndex(source.url, { timeoutMs: 5000 })
    }
  } catch (error) {
    // 离线/限额/索引损坏时保持插件台可用；官方内置目录不依赖网络。
    appLog(
      'warn',
      `plugin market fallback: ${error instanceof Error ? error.message : String(error)}`,
    )
    entries = bundledMarketEntries()
  }
  marketCache = { key, at: Date.now(), entries }
  return entries
}

function isSecurePluginDownload(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:') return true
    // 仅本地开发允许 http；公网明文下载插件包不可接受。
    const host = parsed.hostname.toLowerCase()
    return (
      parsed.protocol === 'http:' &&
      (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]')
    )
  } catch {
    return false
  }
}

function bundledPluginPath(entry: MarketPlugin): string | undefined {
  if (!entry.localPath) return undefined
  const bases = [
    process.resourcesPath,
    join(app.getAppPath(), '../..'),
    app.getAppPath(),
    ...(app.isPackaged ? [] : [process.cwd()]),
  ]
  for (const base of bases) {
    const path = resolve(base, entry.localPath)
    const rel = relative(base, path)
    // 市场目录可能来自远端；localPath 不能把安装器带到 base 之外的任意目录。
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue
    if (existsSync(join(path, 'plugin.yaml'))) return path
  }
  return undefined
}

async function installMarketPlugin(id: string): Promise<PluginSummary[]> {
  const entry = (await marketEntries()).find((item) => item.id === id)
  if (!entry) throw new InkError('INK_PLUGIN_INCOMPATIBLE', `市场中不存在插件：${id}`)
  const installed = listPlugins().find((plugin) => plugin.id === id)
  if (installed) assertMarketUpdateRepository(entry, installed.repository)
  const bundled = bundledPluginPath(entry)
  if (bundled) return installPluginAt(bundled, { market: entry })
  if (!entry.downloadUrl) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件 ${id} 缺少下载地址`)
  }
  if (!isSecurePluginDownload(entry.downloadUrl)) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件 ${id} 下载地址必须使用 HTTPS`)
  }
  if (!entry.checksum || !/^sha256:[0-9a-f]{64}$/u.test(entry.checksum)) {
    throw new InkError(
      'INK_PLUGIN_SIGNATURE_INVALID',
      `远端插件 ${id} 缺少有效 SHA256 校验；已拒绝安装未校验包`,
    )
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)
  let buffer: Buffer
  try {
    let downloadUrl = entry.downloadUrl
    let response: Response | undefined
    for (let hop = 0; hop <= 3; hop += 1) {
      if (!isSecurePluginDownload(downloadUrl)) {
        throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件 ${id} 下载地址必须使用 HTTPS`)
      }
      response = await fetch(downloadUrl, { signal: controller.signal, redirect: 'manual' })
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel().catch(() => undefined)
        const location = response.headers.get('location')
        if (!location || hop === 3) {
          throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件下载重定向异常：${id}`)
        }
        downloadUrl = new URL(location, downloadUrl).toString()
        continue
      }
      break
    }
    if (!response) throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件下载失败：${id}`)
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件下载失败：${response.status}`)
    }
    const declared = Number(response.headers.get('content-length') ?? 0)
    if (Number.isFinite(declared) && declared > MAX_PLUGIN_ARCHIVE_BYTES) {
      await response.body?.cancel().catch(() => undefined)
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件包超过 50MB 上限')
    }
    if (!response.body) {
      buffer = Buffer.from(await response.arrayBuffer())
    } else {
      const reader = response.body.getReader()
      const chunks: Buffer[] = []
      let total = 0
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          total += value.byteLength
          if (total > MAX_PLUGIN_ARCHIVE_BYTES) {
            await reader.cancel().catch(() => undefined)
            throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件包超过 50MB 上限')
          }
          chunks.push(Buffer.from(value))
        }
      } finally {
        reader.releaseLock()
      }
      buffer = Buffer.concat(chunks)
    }
  } catch (error) {
    if (error instanceof InkError) throw error
    throw new InkError(
      'INK_PLUGIN_INCOMPATIBLE',
      controller.signal.aborted ? `插件下载超时：${id}` : `插件下载失败：${id}`,
      error,
    )
  } finally {
    clearTimeout(timer)
  }
  if (buffer.byteLength > MAX_PLUGIN_ARCHIVE_BYTES) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', '插件包超过 50MB 上限')
  }
  if (!verifyMarketArtifact(buffer, entry.checksum)) {
    throw new InkError('INK_PLUGIN_SIGNATURE_INVALID', '插件包 checksum 校验失败')
  }
  const temporary = join(app.getPath('userData'), '.plugin-install', randomUUID())
  mkdirSync(temporary, { recursive: true })
  try {
    const archive = join(temporary, 'plugin.inkpkg')
    writeFileSync(archive, buffer)
    const extracted = join(temporary, 'extracted')
    mkdirSync(extracted, { recursive: true })
    await extractPluginArchive(archive, extracted)
    return await installPluginAt(extracted, { market: entry })
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

interface ModelPrice {
  inputPerMTok: number
  outputPerMTok: number
  cacheHitPerMTok: number
}

/** 兜底价按人民币高峰价保守估算；未知模型不应被当成免费。 */
const FALLBACK_PRICE: ModelPrice = {
  inputPerMTok: 2,
  outputPerMTok: 8,
  cacheHitPerMTok: 0.04,
}

interface UsageLike {
  promptTokens?: number
  completionTokens?: number
  cachedTokens?: number
}

function costForUsage(
  usage: UsageLike | undefined,
  price: ModelPrice,
): { tokensIn: number; tokensOut: number; cacheHitTokens: number; costCents: number } {
  const tokensIn = usage?.promptTokens ?? 0
  const tokensOut = usage?.completionTokens ?? 0
  const cacheHitTokens = Math.min(tokensIn, usage?.cachedTokens ?? 0)
  const uncached = Math.max(0, tokensIn - cacheHitTokens)
  const costCents = Math.ceil(
    ((uncached * price.inputPerMTok +
      cacheHitTokens * price.cacheHitPerMTok +
      tokensOut * price.outputPerMTok) /
      1_000_000) *
      100,
  )
  return { tokensIn, tokensOut, cacheHitTokens, costCents }
}

/** 空正文/截断错误也会带 usage；用于让失败调用进入成本账。 */
function usageFromError(error: unknown): UsageLike | undefined {
  if (!(error instanceof InkError)) return undefined
  const details = error.details
  if (!details || typeof details !== 'object') return undefined
  const raw = (details as { usage?: unknown }).usage
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Record<string, unknown>
  const num = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
  const cachedDetails = record['prompt_tokens_details'] as { cached_tokens?: unknown } | undefined
  const promptTokens = num(
    record['promptTokens'] ?? record['prompt_tokens'] ?? record['input_tokens'],
  )
  const completionTokens = num(
    record['completionTokens'] ?? record['completion_tokens'] ?? record['output_tokens'],
  )
  const cachedTokens = num(
    record['cachedTokens'] ??
      record['cached_tokens'] ??
      record['prompt_cache_hit_tokens'] ??
      cachedDetails?.cached_tokens,
  )
  if (!promptTokens && !completionTokens) return undefined
  return { promptTokens, completionTokens, cachedTokens }
}

function loadModelConfig(): ModelsConfig | null {
  // 打包后只信任 userData 与安装资源目录；不能从任意可写 cwd 读入价格/能力配置。
  const candidates = [
    join(app.getPath('userData'), 'config', 'models.yaml'),
    join(process.resourcesPath, 'config/models.example.yaml'),
    ...(app.isPackaged
      ? []
      : [
          join(process.cwd(), 'config/models.example.yaml'),
          join(app.getAppPath(), '../../config/models.example.yaml'),
        ]),
  ]
  for (const path of candidates) {
    if (!existsSync(path)) continue
    try {
      const config = loadModelsConfig(path)
      if (config.priceCurrency === 'CNY') return config
      // 旧版 models.yaml 没有币种字段，价格按美元写入；加载时统一折算成人民币。
      const officialCny: Record<
        string,
        { inputPerMTok: number; outputPerMTok: number; cacheHitPerMTok: number }
      > = {
        'deepseek-flash': { inputPerMTok: 2, outputPerMTok: 8, cacheHitPerMTok: 0.04 },
        'deepseek-v4-pro': { inputPerMTok: 9, outputPerMTok: 27, cacheHitPerMTok: 0.3 },
      }
      return {
        ...config,
        priceCurrency: 'CNY',
        models: config.models.map((model) => ({
          ...model,
          price: officialCny[model.id] ?? {
            inputPerMTok: Math.round(model.price.inputPerMTok * 7.2 * 10_000) / 10_000,
            outputPerMTok: Math.round(model.price.outputPerMTok * 7.2 * 10_000) / 10_000,
            cacheHitPerMTok: Math.round(model.price.cacheHitPerMTok * 7.2 * 10_000) / 10_000,
          },
        })),
      }
    } catch {
      // 配置损坏时继续找下一份，最终回退到通用价格
    }
  }
  return null
}

function modelPrices(): Map<string, ModelPrice> {
  const prices = new Map<string, ModelPrice>()
  // 必须走应用过 modelOverrides 的快照，否则设置页改价与真实计费不一致。
  for (const model of modelCapabilitySnapshot().models) {
    const price = model.price
    if (
      !Number.isFinite(price.inputPerMTok) ||
      !Number.isFinite(price.outputPerMTok) ||
      !Number.isFinite(price.cacheHitPerMTok) ||
      price.inputPerMTok < 0 ||
      price.outputPerMTok < 0 ||
      price.cacheHitPerMTok < 0
    ) {
      continue
    }
    prices.set(model.id, {
      inputPerMTok: price.inputPerMTok,
      outputPerMTok: price.outputPerMTok,
      cacheHitPerMTok: price.cacheHitPerMTok,
    })
  }
  return prices
}

/**
 * 是否发送 effort 以实时能力快照为准；没有探测结果时回退本地配置。
 * 未收录的模型保持向后兼容：允许发送。
 */
function modelSupportsEffort(modelId: string): boolean {
  return supportsReasoningEffort(modelCapabilitySnapshot().models, modelId)
}

function modelSupportsThinking(modelId: string): boolean {
  const capability = modelCapabilitySnapshot().models.find((item) => item.id === modelId)
  // 未收录的模型保持向后兼容：允许按用户设置开启思考。
  return capability ? capability.supportsThinking : true
}

function modelCapabilitiesPath(): string {
  return join(app.getPath('userData'), 'model-capabilities.json')
}

function fallbackCapability(id: string): ModelCapability {
  // 未探测到能力时按“足够跑完整章”的保守大值兜底；模型真实上限仍由探测/配置覆盖。
  return {
    id,
    context: 1_000_000,
    maxOutput: 384_000,
    supportsTools: false,
    supportsJson: false,
    supportsThinking: false,
    price: { inputPerMTok: 2, outputPerMTok: 8, cacheHitPerMTok: 0.04 },
  }
}

function storedCapabilities(): ModelCapabilitySnapshot | null {
  const read = (path: string): ModelCapabilitySnapshot | null => {
    if (!existsSync(path)) return null
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<ModelCapabilitySnapshot>
      if (!Array.isArray(raw.models) || !raw.models.length) return null
      // 旧版本探测快照是美元价；忽略它，避免把美元价格当人民币展示/计费。
      if (raw.priceCurrency !== 'CNY') return null
      const settings = loadLlmSettings(llmSettingsPath())
      if (raw.provider !== undefined && raw.provider !== settings.provider) return null
      if (raw.baseUrl !== undefined && raw.baseUrl !== settings.baseUrl) return null
      if (raw.modelsUrl !== undefined && raw.modelsUrl !== (settings.modelsUrl?.trim() ?? '')) {
        return null
      }
      if (raw.authIdentity !== undefined && raw.authIdentity !== llmCredentialIdentity(settings)) {
        return null
      }
      return {
        defaults: raw.defaults ?? {},
        models: raw.models as ModelCapability[],
        source: 'probe',
        provider: raw.provider,
        baseUrl: raw.baseUrl,
        modelsUrl: raw.modelsUrl,
        authIdentity: raw.authIdentity,
        probedAt: raw.probedAt,
        available: raw.available,
        priceCurrency: 'CNY',
      }
    } catch {
      return null
    }
  }
  // 探测快照也走原子写；主文件损坏时回退上一次健康快照。
  return read(modelCapabilitiesPath()) ?? read(`${modelCapabilitiesPath()}.bak`)
}

function configCapabilities(): ModelCapabilitySnapshot | null {
  const config = loadModelConfig()
  if (!config) return null
  return {
    defaults: config.defaults,
    models: config.models,
    source: 'config',
    priceCurrency: 'CNY',
  }
}

function rawModelCapabilitySnapshot(): ModelCapabilitySnapshot {
  const stored = storedCapabilities()
  if (stored) return stored
  return (
    configCapabilities() ?? {
      defaults: {},
      models: [fallbackCapability('deepseek-flash'), fallbackCapability('deepseek-v4-pro')],
      source: 'config',
      priceCurrency: 'CNY',
    }
  )
}

function limitForModel(modelId: string, role: 'drafter' | 'reviewer'): LlmModelLimit {
  const settings = loadLlmSettings(llmSettingsPath())
  const override = settings.models[role] === modelId ? settings.limits?.[role] : null
  if (override) return override
  if (settings.models[role] === modelId && settings.limits?.[role]) return settings.limits[role]
  // 统一走与设置页/回放一致的 withConfiguredSettings，让 modelOverrides 的
  // context/maxOutput 对章节生成与夜航同样生效。
  const capability = withConfiguredSettings(rawModelCapabilitySnapshot(), settings).models.find(
    (item) => item.id === modelId,
  )
  return capability
    ? { context: capability.context, maxOutput: capability.maxOutput }
    : { context: 1_000_000, maxOutput: 384_000 }
}

function limitForAnyModel(modelId: string): LlmModelLimit {
  return limitForAnyModelWithSettings(modelId, loadLlmSettings(llmSettingsPath()))
}

function stageContextTokens(role: 'drafter' | 'reviewer', modelOverride?: string): number {
  const settings = loadLlmSettings(llmSettingsPath())
  const model = modelOverride?.trim() || settings.models[role]
  return limitForModel(model, role).context
}

function limitForAnyModelWithSettings(modelId: string, settings: LlmSettings): LlmModelLimit {
  if (settings.models.drafter === modelId && settings.limits?.drafter) {
    return settings.limits.drafter
  }
  if (settings.models.reviewer === modelId && settings.limits?.reviewer) {
    return settings.limits.reviewer
  }
  const capability = withConfiguredSettings(rawModelCapabilitySnapshot(), settings).models.find(
    (item) => item.id === modelId,
  )
  return capability
    ? { context: capability.context, maxOutput: capability.maxOutput }
    : { context: 1_000_000, maxOutput: 384_000 }
}

/** 设置页覆盖只作用于当前选中的执笔/评审模型，不改写原始探测快照。 */
function withConfiguredSettings(
  snapshot: ModelCapabilitySnapshot,
  settings: LlmSettings,
): ModelCapabilitySnapshot {
  return applyLlmLimits(applyModelOverrides(snapshot, settings.modelOverrides), settings)
}

function withConfiguredLimits(snapshot: ModelCapabilitySnapshot): ModelCapabilitySnapshot {
  return withConfiguredSettings(snapshot, loadLlmSettings(llmSettingsPath()))
}

function modelCapabilitySnapshot(): ModelCapabilitySnapshot {
  return withConfiguredLimits(rawModelCapabilitySnapshot())
}

function resolveLlmCredential(settings: LlmSettings, explicit?: string): string {
  return resolveLlmCredentialValue(
    settings,
    explicit,
    loadLlmSettings(llmSettingsPath()),
    getApiKey(),
  )
}

function settingsForRequest(request?: LlmSaveRequest): {
  settings: LlmSettings
  apiKey: string
} {
  if (!request) {
    const settings = loadLlmSettings(llmSettingsPath())
    return { settings, apiKey: resolveLlmCredential(settings) }
  }
  const { apiKey, ...rest } = request
  const settings = validateLlmSettings(rest)
  return { settings, apiKey: resolveLlmCredential(settings, apiKey) }
}

async function probeModelCapabilities(request?: LlmSaveRequest): Promise<ModelCapabilitySnapshot> {
  const { settings, apiKey } = settingsForRequest(request)
  const provider = createLlmProvider(settings, apiKey)
  let catalog = provider.listModelCatalog ? await provider.listModelCatalog() : []
  if (!catalog.length) {
    catalog = (await provider.listModels()).map((id) => ({ id }))
  }
  const known = configCapabilities()
  const nonChatTypes = new Set([
    'embedding',
    'embeddings',
    'audio',
    'image',
    'tts',
    'transcription',
    'moderation',
    'rerank',
  ])
  const usable = catalog
    .filter((model) => !model.type || !nonChatTypes.has(model.type.toLowerCase()))
    .slice(0, 500)
  const models = mergeModelCatalog(usable, known?.models ?? [], fallbackCapability)
  const snapshot: ModelCapabilitySnapshot = {
    defaults: known?.defaults ?? {},
    models,
    source: 'probe',
    provider: settings.provider,
    baseUrl: settings.baseUrl,
    modelsUrl: settings.modelsUrl?.trim() ?? '',
    authIdentity: llmCredentialIdentity(settings),
    probedAt: new Date().toISOString(),
    available: models.map((model) => model.id),
    priceCurrency: 'CNY',
  }
  // 目录快照按 provider + baseUrl 绑定；草稿探测也会落盘，保存后无需重新探测。
  writeJsonAtomic(modelCapabilitiesPath(), snapshot)
  return withConfiguredSettings(snapshot, settings)
}

/** 只读取环境变量/钥匙串；是否允许空密钥由 settings.auth.scheme 决定。 */
function getApiKey(): string | undefined {
  const settings = loadLlmSettings(llmSettingsPath())
  const fromEnv = envApiKey(settings.provider)
  if (fromEnv) return fromEnv
  try {
    const value = secrets.getValue(LLM_SECRET_REF).trim()
    if (value) return value
  } catch {
    // 回退旧版 DeepSeek 密钥
  }
  if (settings.provider === 'deepseek') {
    try {
      return secrets.getValue(LEGACY_SECRET_REF)
    } catch {
      return undefined
    }
  }
  return undefined
}

function requireLlmApiKey(): string {
  const settings = loadLlmSettings(llmSettingsPath())
  return resolveLlmCredential(settings)
}

function llmStatus(): LlmStatus {
  const settings = loadLlmSettings(llmSettingsPath())
  const key = getApiKey()
  return {
    ...settings,
    configured: llmConfigured(settings, key),
    keyTail: key ? key.slice(-4) : null,
  }
}

function secretStatus(): SecretStatus {
  const key = getApiKey()
  const settings = loadLlmSettings(llmSettingsPath())
  return {
    configured: llmConfigured(settings, key),
    tail: key ? key.slice(-4) : null,
  }
}

interface ModelTraceContext {
  projectId: string
  chapterNo?: number
  stage?: string
  agentId?: string
  /** 长任务级取消信号；与单次 run 的 AbortController 合并。 */
  signal?: AbortSignal
  budget?: {
    /** 本次操作可用预算（分） */
    limitCents: number
    /** 操作开始前的项目累计花费（分） */
    baselineCents: number
    /** 项目预算上限（分） */
    projectLimitCents: number
    /** pause 硬停；warn 允许 10% 缓冲后仍硬停 */
    action?: 'pause' | 'warn'
  }
}

function stageForPurpose(purpose: string): string {
  if (purpose === 'blueprint' || purpose === 'world') return 'P1'
  if (purpose === 'plan' || purpose === 'plans') return 'P2'
  if (purpose === 'draft') return 'P3'
  if (purpose === 'review') return 'P4'
  if (purpose === 'revise' || purpose === 'polish') return 'P5'
  if (purpose === 'semantic') return 'P6'
  if (purpose === 'ledger') return 'P7'
  if (purpose === 'summary') return 'P8'
  return 'P3'
}

function agentForPurpose(purpose: string, modelRole: NightModelRequest['modelRole']): string {
  if (purpose === 'blueprint' || purpose === 'plan' || purpose === 'plans') return 'outliner'
  if (purpose === 'world') return 'worldsmith'
  if (purpose === 'review') return 'reviewer'
  if (purpose === 'semantic') return 'continuity'
  if (purpose === 'ledger' || purpose === 'summary') return 'showrunner'
  if (purpose === 'revise' || purpose === 'polish') return 'drafter'
  return modelRole === 'reviewer' ? 'reviewer' : 'drafter'
}

function sameBlocking(left?: string[], right?: string[]): boolean {
  const a = [...(left ?? [])].sort()
  const b = [...(right ?? [])].sort()
  return a.length > 0 && a.length === b.length && a.every((code, index) => code === b[index])
}

function combineSignals(...signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
  const active = signals.filter((signal): signal is AbortSignal => Boolean(signal))
  if (active.length <= 1) return active[0]
  const controller = new AbortController()
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort()
      break
    }
    signal.addEventListener('abort', () => controller.abort(), { once: true })
  }
  return controller.signal
}

function createNightModel(
  apiKey: string,
  request: NightRunRequest,
  trace?: ModelTraceContext,
  hooks?: NightModelHooks,
): NightModel {
  const settings = loadLlmSettings(llmSettingsPath())
  const provider = createLlmProvider(settings, apiKey)
  const prices = modelPrices()
  const drafter = request.drafterModel ?? settings.models.drafter
  const reviewer = request.reviewerModel ?? settings.models.reviewer
  return {
    async complete(prompt) {
      const model = prompt.modelRole === 'reviewer' ? reviewer : drafter
      const limit = limitForModel(model, prompt.modelRole)
      const agentId = trace?.agentId ?? agentForPurpose(prompt.purpose, prompt.modelRole)
      const builtinAgent = workspace.agentProfile(agentId)
      const pluginAgent = pluginKernel?.registry.getAgent(agentId)
      // 结构化/字数修复会显式关闭思考；其余调用沿用用户设置。
      const thinking = prompt.thinking ?? settings.thinking
      const budget = computeModelBudget({
        purpose: prompt.purpose,
        ...(prompt.budget ?? {}),
        requestedTokens: prompt.maxTokens,
        modelMaxOutput: limit.maxOutput,
        ...(pluginAgent?.maxOutputTokens !== undefined ||
        builtinAgent?.maxOutputTokens !== undefined
          ? {
              agentMaxOutput: pluginAgent?.maxOutputTokens ?? builtinAgent?.maxOutputTokens,
            }
          : {}),
        thinkingMode: thinking.mode,
        reasoningEffort: thinking.effort,
        supportsThinking: modelSupportsThinking(model),
      })
      const maxTokens = budget.totalTokens
      const temperature =
        pluginAgent?.temperature ?? builtinAgent?.temperature ?? prompt.temperature
      // 每日预算是应用级上限：多项目并行时，每次调用前都按全部项目当日花费
      // + 尚未结算的 in-flight 预占复核，避免两个项目同时通过检查后一起超额。
      const globalTodayCents = workspace.globalTodayCostCents()
      if (globalTodayCents + globalCostPool.reservedCents >= appSettings.dayBudgetCents) {
        throw new InkError(
          'INK_COST_BUDGET_EXCEEDED',
          `今日预算已被全部项目用尽：¥${(globalTodayCents / 100).toFixed(2)} / ¥${(
            appSettings.dayBudgetCents / 100
          ).toFixed(2)}`,
          {
            globalTodayCents,
            reservedCents: globalCostPool.reservedCents,
            dayBudgetCents: appSettings.dayBudgetCents,
          },
        )
      }
      if (trace?.budget) {
        const current = workspace.costSummary(trace.projectId).projectCents
        const operationSpent = Math.max(0, current - trace.budget.baselineCents)
        const operationLimit =
          trace.budget.action === 'warn'
            ? Math.ceil(trace.budget.limitCents * 1.1)
            : trace.budget.limitCents
        // 先保流程走通：只在“已经花超”时阻断，不用 max_tokens 的保守预估值提前拦截。
        // 真实成本在每次调用结束后落库，下一次调用会看到实际余额。
        if (current >= trace.budget.projectLimitCents || operationSpent >= operationLimit) {
          throw new InkError(
            'INK_COST_BUDGET_EXCEEDED',
            `预算已耗尽：项目已用 ${current} 分 / 上限 ${trace.budget.projectLimitCents} 分`,
            { current, projectLimitCents: trace.budget.projectLimitCents, operationSpent },
          )
        }
      }
      const stage = trace?.stage ?? stageForPurpose(prompt.purpose)
      const chapterNo = trace?.chapterNo ?? prompt.chapterNo
      const chapterTokenCap =
        pluginAgent?.budget?.maxTokensPerChapter ?? builtinAgent?.budget?.maxTokensPerChapter
      if (
        trace?.projectId &&
        typeof chapterNo === 'number' &&
        chapterTokenCap &&
        chapterTokenCap > 0
      ) {
        const used = workspace.agentTokensUsed(trace.projectId, chapterNo, agentId)
        if (used >= chapterTokenCap) {
          throw new InkError(
            'INK_COST_BUDGET_EXCEEDED',
            `Agent ${agentId} 本章 token 硬上限已用尽：${used}/${chapterTokenCap}`,
            { agentId, chapterNo, used, cap: chapterTokenCap },
          )
        }
      }
      const run = trace
        ? workspace.traceStart(trace.projectId, {
            projectId: trace.projectId,
            chapterNo,
            agentId,
            stage,
            model,
          })
        : null
      const controller = run ? new AbortController() : null
      if (run && controller) activeAbortControllers.set(run.id, controller)
      const signal = combineSignals(controller?.signal, trace?.signal)
      const messages = [
        { role: 'system' as const, content: prompt.system },
        { role: 'user' as const, content: prompt.prompt },
      ]
      const contextMeta =
        prompt.contextMeta ??
        assembleContext(
          [
            { id: 'system', kind: 'brief', priority: 1, required: true, content: prompt.system },
            { id: 'request', kind: 'extra', priority: 2, required: true, content: prompt.prompt },
          ],
          { totalTokens: limit.context, reservedOut: maxTokens },
        ).meta
      if (run) {
        workspace.traceRequest(trace!.projectId, run.id, {
          messages,
          model,
          temperature,
          maxOutputTokens: maxTokens,
          context_meta: contextMeta,
          stream: settings.stream,
          thinking,
          purpose: prompt.purpose,
        })
      }
      const failedUsage = { tokensIn: 0, tokensOut: 0, cacheHitTokens: 0, costCents: 0 }
      const price = prices.get(model) ?? FALLBACK_PRICE
      let releaseGlobalReservation: (() => void) | undefined
      try {
        hooks?.onCallStart?.(prompt.purpose)
        releaseGlobalReservation = globalCostPool.reserve(
          estimateCallCostCents(budget.totalTokens, price),
        )
        let response: Awaited<ReturnType<typeof provider.complete>> | undefined
        let attemptMaxTokens = maxTokens
        let attemptThinking = thinking
        let attemptStream = settings.stream
        let lastEmptyError: unknown
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          try {
            response = await provider.complete({
              model,
              messages,
              temperature,
              maxTokens: attemptMaxTokens,
              stream: attemptStream,
              thinking: attemptThinking,
              includeEffort: modelSupportsEffort(model),
              ...(trace?.projectId
                ? {
                    cacheKey: promptCacheKey(trace.projectId, cacheRoleForPurpose(prompt.purpose)),
                  }
                : {}),
              jsonMode: purposeUsesJson(prompt.purpose),
              signal,
              // 重试改为非流式；不再挂 onDelta，避免把 stream 又强制打开。
              ...(attempt === 1 && hooks?.onDelta ? { onDelta: hooks.onDelta } : {}),
            })
            if (attempt > 1 && run) {
              workspace.traceAppend(trace!.projectId, run.id, 'inject', {
                kind: 'empty_output_retry_success',
                attempt,
                maxOutputTokens: attemptMaxTokens,
                thinking: attemptThinking,
              })
            }
            break
          } catch (error) {
            lastEmptyError = error
            const failed = usageFromError(error)
            if (failed) {
              const cost = costForUsage(failed, price)
              failedUsage.tokensIn += cost.tokensIn
              failedUsage.tokensOut += cost.tokensOut
              failedUsage.cacheHitTokens += cost.cacheHitTokens
              failedUsage.costCents += cost.costCents
              if (run) {
                // 失败/截断的调用也真实计费；不落账会让预算与账单长期偏低。
                workspace.recordCost(trace!.projectId, {
                  agentId,
                  model,
                  tokensIn: cost.tokensIn,
                  tokensOut: cost.tokensOut,
                  cacheHitTokens: cost.cacheHitTokens,
                  costCents: cost.costCents,
                })
                broadcastDataChanged('ink:model:cost', [trace!.projectId, chapterNo], null)
              }
            }
            if (controller?.signal.aborted === true) throw error
            const retry = planEmptyOutputRetry({
              error,
              attempt,
              maxTokens: attemptMaxTokens,
              maxOutputTokens: limit.maxOutput,
              thinking: attemptThinking,
            })
            if (!retry) {
              if (isRetryableEmptyOutput(error)) {
                throw new InkError(
                  'INK_LLM_OUTPUT_TRUNCATED',
                  '模型连续 3 次未返回正文（思考可能占满输出预算）；已自动提高输出上限重试，仍未恢复，请检查模型输出上限或减少思考长度',
                  error instanceof InkError ? error.details : undefined,
                )
              }
              throw error
            }
            if (run) {
              workspace.traceAppend(trace!.projectId, run.id, 'error', {
                message: error instanceof Error ? error.message : String(error),
                code: error instanceof InkError ? error.code : 'INK_LLM_OUTPUT_TRUNCATED',
                details: error instanceof InkError ? (error.details ?? null) : null,
                retry: {
                  attempt: retry.attempt,
                  maxOutputTokens: retry.maxTokens,
                  thinking: retry.thinking,
                  stream: retry.stream,
                  reason: retry.reason,
                },
              })
            }
            attemptMaxTokens = retry.maxTokens
            attemptThinking = retry.thinking
            attemptStream = retry.stream
          }
        }
        if (!response) {
          throw lastEmptyError instanceof Error
            ? lastEmptyError
            : new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型未返回正文')
        }
        const {
          tokensIn: input,
          tokensOut: output,
          cacheHitTokens: cached,
          costCents,
        } = costForUsage(response.usage, price)
        if (run) {
          workspace.traceAppend(trace!.projectId, run.id, 'assistant', {
            content: response.text,
            ...(response.reasoning ? { reasoning: response.reasoning } : {}),
            ...(response.finishReason ? { finishReason: response.finishReason } : {}),
            usage: {
              promptTokens: input,
              completionTokens: output,
              totalTokens: input + output,
              ...(response.usage?.reasoningTokens !== undefined
                ? { reasoningTokens: response.usage.reasoningTokens }
                : {}),
              ...(response.usage?.cachedTokens !== undefined
                ? { cachedTokens: response.usage.cachedTokens }
                : {}),
            },
          })
          const totalTokensIn = input + failedUsage.tokensIn
          const totalTokensOut = output + failedUsage.tokensOut
          const totalCached = cached + failedUsage.cacheHitTokens
          const totalCostCents = costCents + failedUsage.costCents
          workspace.traceFinish(trace!.projectId, run.id, 'ok', {
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            cacheHitTokens: totalCached,
            costCents: totalCostCents,
          })
          workspace.recordCost(trace!.projectId, {
            agentId,
            model,
            tokensIn: input,
            tokensOut: output,
            cacheHitTokens: cached,
            costCents,
          })
          // 长任务里每完成一次模型调用就刷新成本与轨迹，用户不必等整章结束。
          broadcastDataChanged('ink:model:cost', [trace!.projectId, chapterNo], null)
          broadcastDataChanged('ink:trace:run', [trace!.projectId], null)
          return {
            text: response.text,
            // 失败重试已真实计费并记入 cost_ledger；调用方报告与 run 行必须包含这部分。
            costCents: totalCostCents,
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            ...(response.finishReason !== undefined ? { finishReason: response.finishReason } : {}),
          }
        }
        return {
          text: response.text,
          costCents,
          tokensIn: input,
          tokensOut: output,
          ...(response.finishReason !== undefined ? { finishReason: response.finishReason } : {}),
        }
      } catch (error) {
        if (run) {
          const aborted = controller?.signal.aborted === true
          workspace.traceAppend(trace!.projectId, run.id, 'error', {
            message: error instanceof Error ? error.message : String(error),
            ...(aborted ? { code: 'INK_RUN_CANCELLED' } : {}),
            ...(error instanceof InkError
              ? { code: error.code, details: error.details ?? null }
              : {}),
          })
          workspace.traceFinish(
            trace!.projectId,
            run.id,
            aborted ? 'aborted' : 'failed',
            failedUsage.tokensIn || failedUsage.tokensOut ? failedUsage : undefined,
          )
        }
        throw error
      } finally {
        releaseGlobalReservation?.()
        if (run) activeAbortControllers.delete(run.id)
      }
    },
  }
}

async function runBlueprint(
  projectId: string,
  request: BlueprintRequest,
): Promise<BlueprintReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'blueprint', {
    key: `blueprint:${projectId}`,
    chapterNo: 1,
  })
  const operationKey = `blueprint:${projectId}`
  const operation = new AbortController()
  const activity = new ModelActivityReporter('blueprint', projectId, 1, sendModelActivity)
  let lastStage: PipelineStage = 'P1'
  activeOperationControllers.set(operationKey, operation)
  try {
    const root = rootFor(projectId)
    if (!existsSync(join(root, 'state', 'style-gate.yaml'))) {
      throw new InkError('INK_GATE_BLOCKED', 'G-A 风格包尚未确认，不能生成蓝图')
    }
    const project = requireProject(projectId)
    const settings = workspace.projectSettings(root)
    const meta = workspace.detail(root).meta
    const llmSettings = loadLlmSettings(llmSettingsPath())
    const blueprintModelId = request.drafterModel ?? llmSettings.models.drafter
    const blueprintLimit = limitForAnyModel(blueprintModelId)
    const costSummary = workspace.costSummary(root)
    const dayRemaining = globalDayRemainingCents()
    if (settings.budgetCents - costSummary.projectCents <= 0) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '项目预算已耗尽，请追加预算后继续')
    }
    if (dayRemaining <= 0) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '今日预算已耗尽，请明日继续或提高日上限')
    }
    const budgetLimit = Math.max(
      1,
      Math.min(settings.budgetCents - costSummary.projectCents, dayRemaining),
    )
    const nightModel = createNightModel(
      apiKey,
      {
        chapters: 1,
        budgetCents: 800,
        minScore: settings.minScore,
        autoRevise: false,
        onError: 'pause',
        drafterModel: request.drafterModel,
      },
      {
        projectId,
        chapterNo: 1,
        signal: operation.signal,
        budget: {
          limitCents: budgetLimit,
          baselineCents: costSummary.projectCents,
          projectLimitCents: settings.budgetCents,
          action: appSettings.budgetAction,
        },
      },
      {
        onCallStart: (purpose) => activity.callStart(purpose),
        onDelta: (event) => activity.delta(event),
      },
    )
    const model: BlueprintModel = {
      async complete(prompt) {
        const response = await nightModel.complete({
          purpose: prompt.purpose,
          chapterNo: 1,
          modelRole: 'drafter',
          system: prompt.system,
          prompt: prompt.prompt,
          maxTokens: prompt.maxTokens,
          temperature: prompt.temperature,
          ...(prompt.contextMeta ? { contextMeta: prompt.contextMeta } : {}),
          ...(prompt.budget ? { budget: prompt.budget } : {}),
          ...(prompt.thinking ? { thinking: prompt.thinking } : {}),
        })
        return {
          text: response.text,
          costCents: response.costCents,
          ...(response.finishReason !== undefined ? { finishReason: response.finishReason } : {}),
        }
      },
    }
    const report = await new BlueprintPipeline(workspace).generate(root, project, settings, model, {
      chapterCount: request.chapterCount,
      premise: request.premise ?? meta?.premise,
      sellingPoint: request.sellingPoint ?? meta?.sellingPoint,
      volumeCount: request.volumeCount,
      mainline: request.mainline ?? meta?.mainline,
      rhythm: request.rhythm ?? meta?.rhythm,
      targetAudience: request.targetAudience ?? meta?.targetAudience,
      pov: request.pov ?? meta?.pov,
      referenceWorks: request.referenceWorks ?? meta?.referenceWorks,
      forbidden: request.forbidden ?? meta?.forbidden,
      notes: request.notes ?? meta?.notes,
      tags: request.tags ?? meta?.tags,
      preserveEdits: request.preserveEdits,
      contextTokens: blueprintLimit.context,
      maxOutputTokens: blueprintLimit.maxOutput,
      onProgress: (message) => {
        sendBlueprintProgress(projectId, message)
        activity.stage(message)
        const stage: PipelineStage | null = message.startsWith('P1')
          ? 'P1'
          : message.startsWith('P2')
            ? 'P2'
            : null
        if (stage) {
          lastStage = stage
          sendPipelineProgress({
            operation: 'blueprint',
            projectId,
            chapterNo: 1,
            stage,
            status: 'running',
            message,
          })
        }
      },
    })
    sendPipelineProgress({
      operation: 'blueprint',
      projectId,
      chapterNo: 1,
      stage: 'P2',
      status: 'passed',
      message: `${report.chapters} 张章卡`,
    })
    if (appSettings.unattendedMode) workspace.confirmBlueprint(root)
    activity.end(`蓝图完成：${report.chapters} 张章卡 · ${report.entities} 个实体`)
    return report
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const cancelled = operation.signal.aborted
    activity.fail(message)
    sendPipelineProgress({
      operation: 'blueprint',
      projectId,
      chapterNo: 1,
      stage: lastStage,
      status: cancelled ? 'cancelled' : 'failed',
      message: cancelled ? '已中止' : message,
    })
    throw error
  } finally {
    activeOperationControllers.delete(operationKey)
    endProjectOperation(projectId, 'blueprint')
  }
}

async function generateChapter(
  projectId: string,
  chapterNo: number,
  request: ChapterGenerateRequest,
): Promise<ChapterGenerateReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'chapter', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  const operationKey = `chapter:${projectId}:${chapterNo}`
  const operation = new AbortController()
  const activity = new ModelActivityReporter('chapter', projectId, chapterNo, sendModelActivity)
  let currentAttempt = 1
  let lastStage: PipelineStage = 'P0'
  activeOperationControllers.set(operationKey, operation)
  cancelRequests.delete(operationKey)
  updateChapterGenerationState(projectId, chapterNo, {
    running: true,
    progress: '准备生成…',
    log: ['准备生成…'],
    attempts: [],
    stopReason: null,
  })
  const reportProgress = (message: string): void => {
    sendChapterGenerateProgress(projectId, chapterNo, message)
    activity.stage(message)
    appendChapterGenerationLog(projectId, chapterNo, message)
  }
  try {
    const root = rootFor(projectId)
    clearCheckpointForUnattended(root)
    const project = requireProject(projectId)
    const current = workspace.readChapter(root, chapterNo)
    if (current.status === 'done') {
      throw new InkError('INK_GATE_BLOCKED', '已归档章只读；请先重开（P3）再生成')
    }
    const settings = workspace.projectSettings(root)
    const costSummary = workspace.costSummary(root)
    const remaining = Math.max(0, costSummary.budgetCents - costSummary.projectCents)
    const dayRemaining = globalDayRemainingCents()
    const operationLimit = Math.max(
      0,
      Math.min(remaining, dayRemaining, appSettings.chapterBudgetCents),
    )
    if (remaining <= 0) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '项目预算已耗尽，请追加预算后继续')
    }
    if (operationLimit <= 0) {
      throw new InkError(
        'INK_COST_BUDGET_EXCEEDED',
        dayRemaining <= 0 ? '今日预算已耗尽，请明日继续或提高日上限' : '单章预算已耗尽',
      )
    }
    const cost = workspace.costService(
      root,
      {
        projectCents: remaining,
        chapterCents: operationLimit,
        dayCents: dayRemaining,
      },
      false,
    )
    const reservation = cost.reserve(Math.max(1, Math.ceil(operationLimit / 10)), {
      agentId: 'drafter',
      projectId,
    })
    const model = createNightModel(
      apiKey,
      {
        chapters: 1,
        budgetCents: settings.budgetCents,
        minScore: request.minScore,
        autoRevise: request.autoRevise,
        onError: 'pause',
        drafterModel: request.drafterModel,
        reviewerModel: request.reviewerModel,
      },
      {
        projectId,
        chapterNo,
        signal: operation.signal,
        budget: {
          limitCents: operationLimit,
          baselineCents: costSummary.projectCents,
          projectLimitCents: settings.budgetCents,
          action: appSettings.budgetAction,
        },
      },
      {
        onCallStart: (purpose) => activity.callStart(purpose),
        onDelta: (event) => activity.delta(event),
      },
    )
    const pipeline = new NightChapterPipeline(workspace)
    const plan = workspace.readChapterPlan(root, chapterNo) ?? undefined
    const onStage = (event: {
      stage: PipelineStage
      status: 'running' | 'passed' | 'failed'
      message?: string
    }): void => {
      lastStage = event.stage
      sendPipelineProgress({
        projectId,
        chapterNo,
        stage: event.stage,
        status: event.status,
        ...(event.message ? { message: event.message } : {}),
        attempt: currentAttempt,
      })
      // P4 一落分就刷新稿件台，不必等整轮 P6/P7/P8 跑完。
      if (event.stage === 'P4' && event.status !== 'running') {
        broadcastDataChanged('ink:chapter:review', [projectId, chapterNo], null)
      }
    }
    const minScore = request.minScore
    const maxAttempts = request.autoRevise ? 1 + Math.max(0, appSettings.autoReviseRounds) : 1
    const attempts: ChapterGenerateAttempt[] = []
    const recordAttempt = (attemptNo: number, result: NightChapterOutcome): void => {
      attempts.push({
        attempt: attemptNo,
        score: result.score,
        minScore,
        scorePassed: result.scorePassed,
        scoreAvailable: result.scoreAvailable,
        archived: result.archived,
        gatePass: result.gatePass,
        words: result.words,
        blocking: result.report.blocking.length,
        blockingCodes: result.blockingCodes,
      })
      const codes = result.blockingCodes
      const scoreLabel =
        result.scoreAvailable === false
          ? '未进入 P4 评分'
          : result.scorePassed
            ? '分数达标'
            : '分数未达标'
      const summary = `第 ${attemptNo}/${maxAttempts} 轮：${
        result.scoreAvailable === false ? '—' : `${result.score} 分`
      }（${result.scoreAvailable === false ? scoreLabel : `门槛 ${minScore}，${scoreLabel}`}）· ${
        result.archived
          ? '已归档'
          : `阻断 ${result.report.blocking.length} 项${codes.length ? `（${codes.join('、')}）` : ''}`
      }`
      reportProgress(summary)
      updateChapterGenerationState(projectId, chapterNo, {
        running: true,
        attempts: [...attempts],
        progress: summary,
        log: chapterGenerationStates.get(chapterGenerationKey(projectId, chapterNo))?.log ?? [],
      })
      // 每轮结束即刷新稿件台：P4 分数、阻断原因和章卡不必等整个自动修订结束。
      broadcastDataChanged('ink:chapter:attempt', [projectId, chapterNo], result)
    }
    const llmThinking = loadLlmSettings(llmSettingsPath()).thinking
    let outcome = await pipeline.run(
      root,
      {
        project,
        chapterNo,
        attempt: 1,
        model,
        plan,
        semanticCheck: true,
        syncLedger: true,
        thinking: llmThinking,
        onStage,
        shouldStop: () => cancelRequests.has(operationKey),
        onProgress: reportProgress,
      },
      { ...settings, minScore },
    )
    recordAttempt(1, outcome)
    let costCents = outcome.costCents
    let attempt = 1
    let stopReason: ChapterGenerateStopReason = outcome.archived
      ? 'archived'
      : outcome.scoreAvailable === false
        ? 'preflight-blocked'
        : outcome.scorePassed
          ? 'gate-blocked'
          : 'score-below-threshold'
    // 自动修订轮数由应用设置 0–5 控制；每轮都会带上上一轮评审、机检扣分与
    // P6 语义失败项。分数已达标但同一组阻断连续出现时不再空转。
    while (request.autoRevise && !outcome.archived && attempt < maxAttempts) {
      const previous = outcome
      attempt += 1
      currentAttempt = attempt
      const nextMessage = `第 ${attempt} 次尝试：带着上一轮评审、机检扣分与门控阻断重新生成`
      reportProgress(nextMessage)
      outcome = await pipeline.run(
        root,
        {
          project,
          chapterNo,
          attempt,
          model,
          plan,
          semanticCheck: true,
          syncLedger: true,
          thinking: llmThinking,
          onStage,
          shouldStop: () => cancelRequests.has(operationKey),
          onProgress: reportProgress,
        },
        { ...settings, minScore },
      )
      costCents += outcome.costCents
      recordAttempt(attempt, outcome)
      if (outcome.archived) {
        stopReason = 'archived'
        break
      }
      stopReason =
        outcome.scoreAvailable === false
          ? 'preflight-blocked'
          : outcome.scorePassed
            ? 'gate-blocked'
            : 'score-below-threshold'
      if (
        sameBlocking(previous.blockingCodes, outcome.blockingCodes) &&
        (outcome.scorePassed || outcome.scoreAvailable === false || outcome.score <= previous.score)
      ) {
        stopReason = 'no-progress'
        const label =
          outcome.scoreAvailable === false
            ? 'P3/P5 前置门控'
            : outcome.scorePassed
              ? `分数 ${outcome.score} 已达标`
              : `分数 ${outcome.score} 未提升`
        const message = `${label}且阻断项连续两轮相同（${outcome.blockingCodes.join('、')}）；自动修订已停止，请人工处理`
        reportProgress(message)
        break
      }
      if (attempt >= maxAttempts) {
        stopReason = outcome.scoreAvailable === false ? 'preflight-blocked' : 'max-rounds'
      }
    }
    cost.settle(reservation, costCents, { agentId: 'drafter', projectId })
    if (appSettings.unattendedMode && outcome.archived) {
      workspace.passCheckpoint(root, '无人值守模式：归档后自动抽查')
    }
    activity.end(
      outcome.archived
        ? `第 ${chapterNo} 章已归档 · ${outcome.score} 分 · ${outcome.costCents} 分钱`
        : `第 ${chapterNo} 章未归档 · ${
            outcome.scoreAvailable === false ? '未进入 P4 评分' : `${outcome.score} 分`
          }（${
            outcome.scoreAvailable === false
              ? 'P3/P5 前置门控阻断'
              : outcome.scorePassed
                ? '分数已达标'
                : '分数未达标'
          }）· ${outcome.report.blocking.length} 个阻断项`,
    )
    const finalProgress = outcome.archived
      ? `已归档 · ${outcome.score} 分`
      : outcome.scoreAvailable === false
        ? `未归档 · 未进入 P4 评分（P3/P5 前置门控阻断）/ ${outcome.report.blocking.length} 个阻断项`
        : `未归档 · ${outcome.score} 分（${outcome.scorePassed ? '分数已达标' : '分数未达标'}）/ ${outcome.report.blocking.length} 个阻断项`
    updateChapterGenerationState(projectId, chapterNo, {
      running: false,
      progress: finalProgress,
      attempts: [...attempts],
      stopReason,
    })
    return {
      chapterNo,
      score: outcome.score,
      archived: outcome.archived,
      gatePass: outcome.gatePass,
      costCents,
      blocking: outcome.report.blocking.length,
      status: outcome.archived ? 'done' : 'skipped',
      minScore,
      scorePassed: outcome.scorePassed,
      scoreAvailable: outcome.scoreAvailable,
      blockingCodes: outcome.blockingCodes,
      attempts,
      maxAttempts,
      stopReason,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const cancelled =
      (error instanceof InkError && error.code === 'INK_RUN_CANCELLED') || operation.signal.aborted
    if (cancelled) activity.end(`已中止（${lastStage}）`)
    else activity.fail(message)
    const failureMessage = cancelled ? `已中止（${lastStage}）` : message
    updateChapterGenerationState(projectId, chapterNo, {
      running: false,
      progress: failureMessage,
      log: [
        ...(chapterGenerationStates.get(chapterGenerationKey(projectId, chapterNo))?.log ?? []),
        failureMessage,
      ],
    })
    sendPipelineProgress({
      projectId,
      chapterNo,
      stage: lastStage,
      status: cancelled ? 'cancelled' : 'failed',
      message: cancelled ? '已中止' : message,
      attempt: currentAttempt,
    })
    throw error
  } finally {
    cancelRequests.delete(operationKey)
    activeOperationControllers.delete(operationKey)
    endProjectOperation(projectId, 'chapter')
  }
}

const importPathAllowlist = new ImportPathAllowlist()

function previewImport(
  filePath: string,
  chapterRegex?: string,
  includePreamble = true,
): ImportPreviewResult {
  const resolved = importPathAllowlist.assertAllowed(filePath)
  if (!existsSync(resolved)) {
    throw new InkError('INK_PROJECT_NOT_FOUND', `文件不存在：${resolved}`)
  }
  const size = statSync(resolved).size
  if (size > 20 * 1024 * 1024) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '导入文件超过 20MB，请先拆分')
  }
  let pattern: RegExp | undefined
  if (chapterRegex?.trim()) {
    if (chapterRegex.length > 500 || isUnsafePluginPattern(chapterRegex)) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        '章节标题正则过于复杂或存在嵌套量词回溯风险，请简化后重试',
      )
    }
    try {
      pattern = new RegExp(chapterRegex, 'u')
    } catch (error) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        `章节标题正则无效：${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
  const chapters = splitManuscript(readFileSync(resolved, 'utf8'), {
    headingPattern: pattern,
    includePreamble,
  })
  return { filePath: resolved, chapters }
}

function commitImport(projectId: string, input: ImportCommitInput): ChapterSnapshot[] {
  if (!Array.isArray(input.chapters) || input.chapters.length === 0) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '没有可导入的章节')
  }
  if (input.chapters.length > 2000) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '单次导入最多 2000 章')
  }
  return workspace.importChapters(
    rootFor(projectId),
    input.chapters.map((chapter, index) => ({
      title: String(chapter.title || `第${index + 1}章`),
      content: String(chapter.content ?? ''),
      startLine: Number(chapter.startLine ?? index + 1),
      chars: Number(chapter.chars ?? 0),
    })),
    input.source,
  )
}
function requireCheckpointClear(root: string): void {
  const checkpoint = workspace.checkpointStatus(root)
  if (checkpoint.pending) {
    throw new InkError(
      'INK_GATE_BLOCKED',
      `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
    )
  }
}

async function replayTraceRun(
  projectId: string,
  runId: string,
  atSeq?: number,
  modelOverride?: string,
): Promise<string> {
  const operationKey = `replay:${projectId}`
  beginProjectOperation(projectId, 'stage', {
    key: operationKey,
    label: '轨迹回放',
  })
  const operationController = new AbortController()
  activeOperationControllers.set(operationKey, operationController)
  try {
    return await executeReplayTraceRun(
      projectId,
      runId,
      atSeq,
      modelOverride,
      operationController.signal,
    )
  } finally {
    if (activeOperationControllers.get(operationKey) === operationController) {
      activeOperationControllers.delete(operationKey)
    }
    endProjectOperation(projectId, 'stage')
  }
}

async function executeReplayTraceRun(
  projectId: string,
  runId: string,
  atSeq?: number,
  modelOverride?: string,
  operationSignal?: AbortSignal,
): Promise<string> {
  const apiKey = requireLlmApiKey()
  const root = rootFor(projectId)
  const replay = workspace.traceReplayRequest(root, runId, atSeq)
  if (replay.messages.length === 0) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '该 run 没有可用于回放的请求消息')
  }
  const settings = loadLlmSettings(llmSettingsPath())
  const model = modelOverride?.trim() || replay.model || settings.models.drafter
  const provider = createLlmProvider(settings, apiKey)
  const modelLimit = limitForAnyModel(model)
  const price = modelPrices().get(model) ?? FALLBACK_PRICE
  // 回放/分叉同样是真实模型调用：必须先过项目、单章与全局日预算硬闸，
  // 否则用户可以通过轨迹台绕过预算并让成本账本失真。
  const projectSettings = workspace.projectSettings(root)
  const costSummary = workspace.costSummary(root)
  const replayBudget = assertReplayBudget({
    projectCents: costSummary.projectCents,
    projectLimitCents: projectSettings.budgetCents,
    globalTodayCents: workspace.globalTodayCostCents(),
    reservedCents: globalCostPool.reservedCents,
    dayBudgetCents: appSettings.dayBudgetCents,
    chapterBudgetCents: appSettings.chapterBudgetCents,
    budgetAction: appSettings.budgetAction,
  })
  const estimatedInputTokens = replay.messages.reduce(
    (sum, message) => sum + estimateTokens(message.content),
    0,
  )
  const inputCostCents = Math.ceil(
    ((estimatedInputTokens * Math.max(price.inputPerMTok, 0)) / 1_000_000) * 100,
  )
  if (inputCostCents >= replayBudget.limitCents) {
    throw new InkError(
      'INK_COST_BUDGET_EXCEEDED',
      `回放输入约 ${estimatedInputTokens} tokens，输入成本 ${inputCostCents} 分已超过本次预算上限 ${replayBudget.limitCents} 分`,
      { estimatedInputTokens, inputCostCents, limitCents: replayBudget.limitCents },
    )
  }
  // 先扣除输入成本，再把剩余预算换算成输出 token 上限，避免大 prompt 绕过预算。
  const outputBudgetCents = Math.max(0.0001, replayBudget.limitCents - inputCostCents)
  const affordableTokens = Math.max(
    1,
    Math.floor((outputBudgetCents * 1_000_000) / (100 * Math.max(price.outputPerMTok, 0.01))),
  )
  const maxTokens = Math.min(
    replay.maxOutputTokens ?? modelLimit.maxOutput,
    modelLimit.maxOutput,
    affordableTokens,
  )
  const run = workspace.traceStart(root, {
    projectId,
    chapterNo: replay.run.chapterNo,
    agentId: replay.run.agentId,
    stage: modelOverride ? `${replay.run.stage ?? 'P3'}:fork` : replay.run.stage,
    model,
  })
  workspace.traceRequest(root, run.id, {
    messages: replay.messages,
    model,
    temperature: replay.temperature,
    maxOutputTokens: maxTokens,
    ...(replay.stream !== undefined ? { stream: replay.stream } : {}),
    ...(replay.thinking !== undefined ? { thinking: replay.thinking } : {}),
    ...(replay.purpose ? { purpose: replay.purpose } : {}),
  })
  const controller = new AbortController()
  activeAbortControllers.set(run.id, controller)
  const onOperationAbort = (): void => controller.abort()
  if (operationSignal?.aborted) controller.abort()
  else operationSignal?.addEventListener('abort', onOperationAbort, { once: true })
  let releaseGlobalReservation: (() => void) | undefined
  try {
    const inputChars = replay.messages.reduce((sum, message) => sum + message.content.length, 0)
    const reservedTokens = Math.max(
      1,
      inputChars + (maxTokens ?? Math.min(modelLimit.maxOutput, 4096)),
    )
    releaseGlobalReservation = globalCostPool.reserve(estimateCallCostCents(reservedTokens, price))
    const response = await provider.complete({
      model,
      messages: replay.messages.map((message) => ({
        role: message.role === 'tool' ? 'assistant' : message.role,
        content: message.content,
      })),
      temperature: replay.temperature,
      maxTokens,
      stream: replay.stream,
      ...(replay.thinking !== undefined
        ? { thinking: replay.thinking as LlmSettings['thinking'] }
        : {}),
      includeEffort: modelSupportsEffort(model),
      cacheKey: promptCacheKey(
        projectId,
        replay.purpose ? cacheRoleForPurpose(replay.purpose) : replay.run.agentId,
      ),
      jsonMode: replay.purpose ? purposeUsesJson(replay.purpose) : false,
      signal: controller.signal,
    })
    const input = response.usage?.promptTokens ?? 0
    const output = response.usage?.completionTokens ?? 0
    const cached = Math.min(input, response.usage?.cachedTokens ?? 0)
    const uncached = Math.max(0, input - cached)
    const costCents = Math.ceil(
      ((uncached * price.inputPerMTok +
        cached * price.cacheHitPerMTok +
        output * price.outputPerMTok) /
        1_000_000) *
        100,
    )
    workspace.traceAppend(root, run.id, 'assistant', {
      content: response.text,
      ...(response.reasoning ? { reasoning: response.reasoning } : {}),
      ...(response.finishReason ? { finishReason: response.finishReason } : {}),
      usage: {
        promptTokens: input,
        completionTokens: output,
        totalTokens: input + output,
        ...(response.usage?.reasoningTokens !== undefined
          ? { reasoningTokens: response.usage.reasoningTokens }
          : {}),
        ...(response.usage?.cachedTokens !== undefined
          ? { cachedTokens: response.usage.cachedTokens }
          : {}),
      },
    })
    if (costCents > replayBudget.limitCents) {
      throw new InkError(
        'INK_COST_BUDGET_EXCEEDED',
        `回放实际成本 ${costCents} 分超过本次预算上限 ${replayBudget.limitCents} 分`,
        {
          costCents,
          limitCents: replayBudget.limitCents,
          usage: {
            promptTokens: input,
            completionTokens: output,
            ...(response.usage?.cachedTokens !== undefined
              ? { cachedTokens: response.usage.cachedTokens }
              : {}),
          },
        },
      )
    }
    workspace.traceFinish(root, run.id, 'ok', {
      tokensIn: input,
      tokensOut: output,
      cacheHitTokens: cached,
      costCents,
    })
    workspace.recordCost(root, {
      agentId: replay.run.agentId,
      model,
      tokensIn: input,
      tokensOut: output,
      cacheHitTokens: cached,
      costCents,
    })
    broadcastDataChanged('ink:model:cost', [projectId, replay.run.chapterNo ?? 0], null)
    return run.id
  } catch (error) {
    const aborted = controller.signal.aborted
    const failedUsage = usageFromError(error)
    const failedCost = failedUsage ? costForUsage(failedUsage, price) : undefined
    if (failedCost) {
      workspace.recordCost(root, {
        agentId: replay.run.agentId,
        model,
        tokensIn: failedCost.tokensIn,
        tokensOut: failedCost.tokensOut,
        cacheHitTokens: failedCost.cacheHitTokens,
        costCents: failedCost.costCents,
      })
      broadcastDataChanged('ink:model:cost', [projectId, replay.run.chapterNo ?? 0], null)
    }
    workspace.traceAppend(root, run.id, 'error', {
      message: error instanceof Error ? error.message : String(error),
      ...(aborted ? { code: 'INK_RUN_CANCELLED' } : {}),
    })
    workspace.traceFinish(
      root,
      run.id,
      aborted ? 'aborted' : 'failed',
      failedCost
        ? {
            tokensIn: failedCost.tokensIn,
            tokensOut: failedCost.tokensOut,
            cacheHitTokens: failedCost.cacheHitTokens,
            costCents: failedCost.costCents,
          }
        : undefined,
    )
    throw error
  } finally {
    operationSignal?.removeEventListener('abort', onOperationAbort)
    releaseGlobalReservation?.()
    activeAbortControllers.delete(run.id)
  }
}

async function exportProjectPackage(
  projectId: string,
  request: ExportRequest,
): Promise<ExportResult> {
  const root = rootFor(projectId)
  const data = readProjectExport(root)
  const directory = join(root, 'exports')
  mkdirSync(directory, { recursive: true })
  const slug =
    data.project.title
      .trim()
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 40) || 'inkcube-book'
  if (request.format === 'bundle') {
    const target = join(directory, `${slug}.inkproject`)
    await createProjectBundle(root, target)
    // 导出路径属于应用生成的可信产物，允许后续 restore 直接使用。
    importPathAllowlist.allow(target)
    return { path: target, bytes: statSync(target).size, format: 'bundle' }
  }
  if (request.format === 'submission') {
    const submission = request.submission ?? {
      synopsis: '',
      tags: [data.project.genre, data.project.platform, '长篇'],
      updatePlan: '每周更新 3 章',
      copyright: '作者保留全部版权',
      aiAssisted: true,
      notes: '本书使用 AI 辅助，最终由作者审核。',
    }
    const { buffer, report } = await createSubmissionPackage({
      project: data.project,
      chapters: data.chapters,
      synopsis: submission.synopsis,
      tags: submission.tags,
      updatePlan: submission.updatePlan,
      copyright: submission.copyright,
      aiAssisted: submission.aiAssisted,
      notes: submission.notes,
      wordsMin: data.settings.wordsMin,
      wordsMax: data.settings.wordsMax,
      minScore: data.settings.minScore,
      hookScore: submission.hookScore,
      hooksVerified: submission.hooksVerified,
      coverCompliant: submission.coverCompliant,
      forbiddenWords: submission.forbiddenWords,
      sensitiveFlags: submission.sensitiveFlags,
    })
    const target = join(directory, `${slug}-submission.zip`)
    writeFileSync(target, buffer)
    return {
      path: target,
      bytes: buffer.byteLength,
      format: 'submission',
      submissionReport: report,
    }
  }
  const target = join(directory, `${slug}.${request.format}`)
  switch (request.format) {
    case 'md':
      writeFileSync(
        target,
        toMarkdown(data.project, data.chapters, { includeToc: request.includeToc ?? true }),
        'utf8',
      )
      break
    case 'txt':
      writeFileSync(target, toPlainText(data.chapters), 'utf8')
      break
    case 'docx':
      writeFileSync(
        target,
        await exportDocx(data.project, data.chapters, { includeToc: request.includeToc ?? false }),
      )
      break
    case 'epub':
      writeFileSync(target, await exportEpub(data.project, data.chapters))
      break
    default:
      throw new InkError('INK_PROJECT_INVALID_FIELD', `未知导出格式：${String(request.format)}`)
  }
  return { path: target, bytes: statSync(target).size, format: request.format }
}

function createStageModel(
  apiKey: string,
  modelOverride: string | undefined,
  context: ModelTraceContext,
  activity?: ModelActivityReporter,
  signal?: AbortSignal,
): StageModel {
  const root = workspace.rootFor(context.projectId)
  if (root) {
    const current = workspace.costSummary(root)
    const settings = workspace.projectSettings(root)
    context.budget = {
      limitCents: Math.min(
        Math.max(1, settings.budgetCents - current.projectCents),
        appSettings.chapterBudgetCents,
        Math.max(1, globalDayRemainingCents()),
      ),
      baselineCents: current.projectCents,
      projectLimitCents: settings.budgetCents,
      action: appSettings.budgetAction,
    }
  }
  const traceContext: ModelTraceContext = signal ? { ...context, signal } : context
  const nightModel = createNightModel(
    apiKey,
    {
      chapters: 1,
      budgetCents: 800,
      minScore: 120,
      autoRevise: false,
      onError: 'pause',
      ...(modelOverride ? { drafterModel: modelOverride, reviewerModel: modelOverride } : {}),
    },
    traceContext,
    {
      onCallStart: (purpose) => activity?.callStart(purpose),
      onDelta: (event) => activity?.delta(event),
    },
  )
  return {
    async complete(prompt) {
      const response = await nightModel.complete({
        purpose: prompt.purpose,
        chapterNo: context.chapterNo ?? 1,
        modelRole:
          prompt.purpose === 'review' || prompt.purpose === 'semantic' ? 'reviewer' : 'drafter',
        system: prompt.system,
        prompt: prompt.prompt,
        maxTokens: prompt.maxTokens,
        temperature: prompt.temperature,
        ...(prompt.contextMeta ? { contextMeta: prompt.contextMeta } : {}),
        ...(prompt.budget ? { budget: prompt.budget } : {}),
        ...(prompt.thinking ? { thinking: prompt.thinking } : {}),
      })
      return {
        text: response.text,
        costCents: response.costCents,
        ...(response.finishReason !== undefined ? { finishReason: response.finishReason } : {}),
      }
    },
  }
}

async function reviseChapter(
  projectId: string,
  chapterNo: number,
  request: ChapterReviseRequest,
): Promise<ChapterReviseReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const root = rootFor(projectId)
    const project = requireProject(projectId)
    return await runWithStage(projectId, chapterNo, 'P5', '定向修订', (activity, signal) =>
      new ChapterStageService(workspace, {
        contextTokens: stageContextTokens('drafter', request.drafterModel),
      }).revise(
        root,
        project,
        chapterNo,
        createStageModel(
          apiKey,
          request.drafterModel,
          {
            projectId,
            chapterNo,
            stage: 'P5',
            agentId: 'drafter',
          },
          activity,
          signal,
        ),
      ),
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function suggestChapter(
  projectId: string,
  chapterNo: number,
  request: ChapterReviseRequest,
): Promise<ChapterReviseReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const root = rootFor(projectId)
    const project = requireProject(projectId)
    return await runWithStage(projectId, chapterNo, 'P5', '生成修订建议', (activity, signal) =>
      new ChapterStageService(workspace, {
        contextTokens: stageContextTokens('drafter', request.drafterModel),
      }).suggest(
        root,
        project,
        chapterNo,
        createStageModel(
          apiKey,
          request.drafterModel,
          {
            projectId,
            chapterNo,
            stage: 'P5',
            agentId: 'drafter',
          },
          activity,
          signal,
        ),
      ),
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function humanPolishChapter(
  projectId: string,
  chapterNo: number,
  request: ChapterHumanPolishRequest,
): Promise<ChapterHumanPolishReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const root = rootFor(projectId)
    const project = requireProject(projectId)
    return await runWithStage(projectId, chapterNo, 'P5', '去 AI 味精修', (activity, signal) =>
      new ChapterStageService(workspace, {
        contextTokens: stageContextTokens('drafter', request.drafterModel),
      }).suggestHumanPolish(
        root,
        project,
        chapterNo,
        createStageModel(
          apiKey,
          request.drafterModel,
          {
            projectId,
            chapterNo,
            stage: 'P5',
            agentId: 'drafter',
          },
          activity,
          signal,
        ),
      ),
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function applyHumanPolishChapter(
  projectId: string,
  chapterNo: number,
  edits: HumanPolishEdit[],
): Promise<ChapterHumanPolishApplyReport> {
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const result = await runWithStage(projectId, chapterNo, 'P5', '应用去 AI 味修改', async () =>
      new ChapterStageService(workspace).applyHumanPolish(rootFor(projectId), chapterNo, edits),
    )
    return { applied: result.applied, rejected: result.rejected, text: result.text }
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function reviewChapter(
  projectId: string,
  chapterNo: number,
  request: ChapterReviewRequest,
): Promise<ChapterReviewReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const root = rootFor(projectId)
    clearCheckpointForUnattended(root)
    const project = requireProject(projectId)
    return await runWithStage(
      projectId,
      chapterNo,
      'P4',
      '评审与机检',
      (activity, signal) =>
        new ChapterStageService(workspace, {
          contextTokens: stageContextTokens('reviewer', request.reviewerModel),
        }).review(
          root,
          project,
          chapterNo,
          createStageModel(
            apiKey,
            request.reviewerModel,
            {
              projectId,
              chapterNo,
              stage: 'P4',
              agentId: 'reviewer',
            },
            activity,
            signal,
          ),
        ),
      (result) => result.report.pass,
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function worldPlanChapter(
  projectId: string,
  chapterNo: number,
  request: ChapterWorldPlanRequest,
): Promise<ChapterWorldPlanReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const root = rootFor(projectId)
    clearCheckpointForUnattended(root)
    const project = requireProject(projectId)
    return await runWithStage(
      projectId,
      chapterNo,
      'P1',
      '世界观与规则',
      (activity, signal) =>
        new ChapterStageService(workspace, {
          contextTokens: stageContextTokens('drafter', request.drafterModel),
        }).worldPlan(
          root,
          project,
          chapterNo,
          createStageModel(
            apiKey,
            request.drafterModel,
            {
              projectId,
              chapterNo,
              stage: 'P1',
              agentId: 'worldsmith',
            },
            activity,
            signal,
          ),
        ),
      (result) => result.report.pass,
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function semanticCheckChapter(
  projectId: string,
  chapterNo: number,
  request: ChapterSemanticRequest,
): Promise<ChapterSemanticReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const root = rootFor(projectId)
    clearCheckpointForUnattended(root)
    const project = requireProject(projectId)
    return await runWithStage(
      projectId,
      chapterNo,
      'P6',
      '语义一致性校验',
      (activity, signal) =>
        new ChapterStageService(workspace, {
          contextTokens: stageContextTokens('reviewer', request.reviewerModel),
        }).semanticCheck(
          root,
          project,
          chapterNo,
          createStageModel(
            apiKey,
            request.reviewerModel,
            {
              projectId,
              chapterNo,
              stage: 'P6',
              agentId: 'continuity',
            },
            activity,
            signal,
          ),
        ),
      (result) => result.report.pass,
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function applyChapterRevision(projectId: string, chapterNo: number, text: string) {
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    return await runWithStage(projectId, chapterNo, 'P5', '应用修订', async () =>
      new ChapterStageService(workspace).applyRevision(rootFor(projectId), chapterNo, text),
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function checkChapter(projectId: string, chapterNo: number): Promise<GateReport> {
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    return await runWithStage(
      projectId,
      chapterNo,
      'P6',
      '一致性机检',
      async () => new ChapterStageService(workspace).check(rootFor(projectId), chapterNo),
      (result) => result.pass,
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function syncChapterLedger(
  projectId: string,
  chapterNo: number,
  request: ChapterLedgerRequest,
): Promise<ChapterLedgerReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const root = rootFor(projectId)
    const project = requireProject(projectId)
    return await runWithStage(
      projectId,
      chapterNo,
      'P7',
      '同步八类账本',
      (activity, signal) =>
        new ChapterStageService(workspace, {
          contextTokens: stageContextTokens('drafter', request.drafterModel),
        }).syncLedger(
          root,
          project,
          workspace.projectSettings(root),
          chapterNo,
          createStageModel(
            apiKey,
            request.drafterModel,
            {
              projectId,
              chapterNo,
              stage: 'P7',
              agentId: 'showrunner',
            },
            activity,
            signal,
          ),
        ),
      (result) => result.report.pass,
    )
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function finalizeChapter(
  projectId: string,
  chapterNo: number,
  request: ChapterFinalizeRequest,
): Promise<ChapterFinalizeReport> {
  const apiKey = requireLlmApiKey()
  beginProjectOperation(projectId, 'stage', {
    key: `chapter:${projectId}:${chapterNo}`,
    chapterNo,
  })
  try {
    const root = rootFor(projectId)
    const project = requireProject(projectId)
    const result = await runWithStage(
      projectId,
      chapterNo,
      'P8',
      '摘要卡与定稿',
      (activity, signal) =>
        new ChapterStageService(workspace, {
          contextTokens: stageContextTokens('drafter', request.drafterModel),
        }).finalize(
          root,
          project,
          chapterNo,
          createStageModel(
            apiKey,
            request.drafterModel,
            {
              projectId,
              chapterNo,
              stage: 'P8',
              agentId: 'showrunner',
            },
            activity,
            signal,
          ),
        ),
      (report) => report.report.pass,
    )
    if (appSettings.unattendedMode && result.report.pass) {
      workspace.passCheckpoint(root, '无人值守模式：定稿归档后自动抽查')
    }
    sendPipelineProgress({
      projectId,
      chapterNo,
      stage: 'P9',
      status: result.report.pass ? 'passed' : 'failed',
      message: result.report.pass ? '已归档' : `阻断 ${result.report.blocking.length} 项`,
    })
    return result
  } finally {
    endProjectOperation(projectId, 'stage')
  }
}

async function runNightRun(projectId: string, request: NightRunRequest): Promise<NightRunReport> {
  const apiKey = requireLlmApiKey()
  if (request.chapters < 1) throw new InkError('INK_PROJECT_INVALID_FIELD', '夜航章数必须 ≥ 1')
  if (request.budgetCents <= 0) {
    throw new InkError('INK_COST_BUDGET_EXCEEDED', '夜航预算必须 > 0')
  }
  if (nightRunActive) {
    throw new InkError(
      'INK_PIPE_ALREADY_RUNNING',
      '夜航正在运行；同一时间只允许一个夜航任务，请等待完成或先中止',
    )
  }
  beginProjectOperation(projectId, 'nightrun', {
    key: `nightrun:${projectId}`,
    label: '夜航',
  })
  nightRunActive = true
  const operationKey = `nightrun:${projectId}`
  const operation = new AbortController()
  const activity = new ModelActivityReporter('nightrun', projectId, undefined, sendModelActivity)
  activeOperationControllers.set(operationKey, operation)
  try {
    const root = rootFor(projectId)
    clearCheckpointForUnattended(root)
    const project = requireProject(projectId)
    const projectSettings = workspace.projectSettings(root)
    const costSummary = workspace.costSummary(root)
    const startChapter = workspace.nextChapterNo(root)
    const remainingChapters = Math.max(0, project.totalChapters - startChapter + 1)
    if (remainingChapters === 0) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `目标章数 ${project.totalChapters} 章已全部完成；如需继续请先提高目标章数`,
      )
    }
    const chaptersToRun = Math.min(request.chapters, remainingChapters)
    const remaining = Math.max(0, projectSettings.budgetCents - costSummary.projectCents)
    if (remaining <= 0) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '项目预算已耗尽，请追加预算后继续')
    }
    const dayRemaining = globalDayRemainingCents()
    if (dayRemaining <= 0) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '今日预算已耗尽，请明日继续或提高日上限')
    }
    const nightBudget = Math.min(
      request.budgetCents,
      remaining,
      appSettings.nightBudgetCents,
      Math.max(1, dayRemaining),
    )
    const settings = {
      ...projectSettings,
      minScore: request.minScore,
      budgetCents: projectSettings.budgetCents,
    }
    const cost = workspace.costService(
      root,
      {
        projectCents: remaining,
        // 夜航的 CostService 跨章复用；若把单章预占当硬上限，第 2 章会被
        // 第 1 章已花成本挤爆。这里用整夜预算做上限，单次调用仍受模型预算约束。
        chapterCents: nightBudget,
        dayCents: nightBudget,
        nightCents: nightBudget,
      },
      false,
    )
    const night = new NightRunService(cost)
    const pipeline = new NightChapterPipeline(workspace)
    const llmSettings = loadLlmSettings(llmSettingsPath())
    const drafterModel = request.drafterModel ?? llmSettings.models.drafter
    const drafterLimit = limitForModel(drafterModel, 'drafter')
    const model = createNightModel(
      apiKey,
      request,
      {
        projectId,
        signal: operation.signal,
        budget: {
          limitCents: Math.max(1, Math.min(nightBudget, dayRemaining)),
          baselineCents: costSummary.projectCents,
          projectLimitCents: projectSettings.budgetCents,
          action: appSettings.budgetAction,
        },
      },
      {
        onCallStart: (purpose) => activity.callStart(purpose),
        onDelta: (event) => activity.delta(event),
      },
    )

    const report = await night.run(
      {
        chapters: chaptersToRun,
        startChapter,
        maxChapter: project.totalChapters,
        budgetCents: nightBudget,
        minScore: request.minScore,
        autoRevise: request.autoRevise,
        maxReviseRounds: request.maxReviseRounds ?? appSettings.autoReviseRounds,
        onError: request.onError,
        shouldPause: () => workspace.checkpointStatus(root).pending,
        externalPauseReason: () =>
          workspace.checkpointStatus(root).pending ? 'checkpoint' : undefined,
        isChapterDone: (chapterNo) => workspace.readChapter(root, chapterNo).status === 'done',
        costForChapter: (chapterNo) => workspace.chapterCostCents(root, chapterNo),
      },
      async (chapterNo, attempt) => {
        activity.setChapter(chapterNo)
        const outcome = await pipeline.run(
          root,
          {
            project,
            chapterNo,
            attempt,
            model,
            contextTokens: drafterLimit.context,
            maxOutputTokens: drafterLimit.maxOutput,
            semanticCheck: true,
            syncLedger: true,
            thinking: llmSettings.thinking,
            onStage: (event) => {
              sendPipelineProgress({
                operation: 'nightrun',
                projectId,
                chapterNo,
                stage: event.stage,
                status: event.status,
                ...(event.message ? { message: event.message } : {}),
                attempt,
              })
              if (event.stage === 'P4' && event.status !== 'running') {
                broadcastDataChanged('ink:nightrun:review', [projectId, chapterNo], null)
              }
            },
            onProgress: (message) => {
              sendToRenderer(IPC_CHANNELS.nightRunProgress, message)
              activity.stage(message)
            },
          },
          settings,
        )
        if (appSettings.unattendedMode && outcome.archived) {
          workspace.passCheckpoint(root, '无人值守模式：夜航归档后自动抽查')
        }
        return outcome
      },
    )
    workspace.saveNightRunReport(root, report)
    activity.end(
      `夜航结束：完成 ${report.completed} 章 / 跳过 ${report.skipped} 章 · ¥${(report.costCents / 100).toFixed(2)}`,
    )
    return report
  } catch (error) {
    activity.fail(error instanceof Error ? error.message : String(error))
    throw error
  } finally {
    activeOperationControllers.delete(operationKey)
    nightRunActive = false
    endProjectOperation(projectId, 'nightrun')
  }
}

function registerIpc(): void {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const handle = (
    channel: string,
    listener: (event: IpcMainInvokeEvent, ...args: any[]) => any,
  ): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      validateIpcArgs(channel, args)
      // 只锁定同一本书；A 项目在生成时，B 项目仍可保存、生成与夜航。
      const conflict = mutationConflict(channel, args)
      if (conflict) throw conflict
      try {
        const result = await listener(event, ...args)
        if (MUTATING_CHANNELS.has(channel)) broadcastDataChanged(channel, args, result)
        return result
      } catch (error) {
        // 部分失败的写操作也可能已落盘（例如生成到一半保存了草稿），失败同样要让界面失效刷新。
        if (MUTATING_CHANNELS.has(channel)) broadcastDataChanged(channel, args, null)
        appLog('warn', 'ipc.failed', {
          channel,
          code: error instanceof InkError ? error.code : 'UNKNOWN',
          message: error instanceof Error ? error.message : String(error),
        })
        throw error
      }
    })
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */

  handle(IPC_CHANNELS.appInfo, (): AppInfo => ({
    name: 'InkCube',
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    node: process.versions.node,
    platform: process.platform,
    migrationVersion: SCHEMA_VERSION,
    rulepackVersion: RULEPACK_VERSION,
    logLevel: appSettings.logLevel,
  }))
  handle(IPC_CHANNELS.appCheckUpdate, (): Promise<UpdateCheckResult> => checkForUpdates('manual'))
  handle(IPC_CHANNELS.appUpdateState, (): UpdateState => updateSnapshot())
  handle(IPC_CHANNELS.appUpdateDownload, (): UpdateState => startUpdateDownload())
  handle(IPC_CHANNELS.appUpdateInstall, (_event, mode: UpdateInstallMode): UpdateState =>
    scheduleUpdateInstall(mode),
  )
  handle(IPC_CHANNELS.appOpenReleasePage, () => openReleasePage())
  handle(IPC_CHANNELS.runtimeSnapshot, (): RuntimeSnapshot => runtimeSnapshot())

  handle(IPC_CHANNELS.projectList, (): ProjectSummary[] => {
    const items = workspace.list()
    smokeLog(`project list: ${items.length}`)
    return items
  })
  handle(IPC_CHANNELS.projectCreate, (_event, input: CreateProjectInput) => {
    importPathAllowlist.assertAllowed(input.rootPath)
    assertNotPluginDirectory(input.rootPath)
    const summary = workspace.create(input)
    return { id: summary.id }
  })
  handle(IPC_CHANNELS.projectOpen, (_event, id: string) => {
    workspace.openByProjectId(id)
  })
  handle(IPC_CHANNELS.projectDetail, (_event, id: string): ProjectDetail => {
    return workspace.detail(rootFor(id))
  })
  handle(
    IPC_CHANNELS.projectUpdate,
    (_event, id: string, settings: ProjectSettingsInput): ProjectDetail => {
      return workspace.updateProject(rootFor(id), settings)
    },
  )
  handle(IPC_CHANNELS.projectDelete, (_event, input: ProjectDeleteInput): { movedTo: string } =>
    workspace.deleteProject(input),
  )
  handle(IPC_CHANNELS.projectCopy, (_event, input: ProjectCopyInput): ProjectSummary => {
    importPathAllowlist.assertAllowed(input.rootPath)
    assertNotPluginDirectory(input.rootPath)
    return workspace.copyProject(input)
  })
  handle(
    IPC_CHANNELS.projectSample,
    (_event, input?: ProjectSampleInput): Promise<ProjectSummary> => {
      if (input?.rootPath) {
        importPathAllowlist.assertAllowed(input.rootPath)
        assertNotPluginDirectory(input.rootPath)
      }
      return workspace.createSampleProject(input?.rootPath)
    },
  )
  handle(
    IPC_CHANNELS.projectRestore,
    async (_event, input: ProjectRestoreInput): Promise<ProjectSummary> => {
      const bundlePath = importPathAllowlist.assertAllowed(input.bundlePath)
      const targetPath = importPathAllowlist.assertAllowed(input.targetPath)
      assertNotPluginDirectory(targetPath)
      const summary = await restoreProjectBundle(bundlePath, targetPath)
      workspace.open(summary.rootPath)
      return workspace.list().find((item) => item.id === summary.id) ?? summary
    },
  )
  handle(IPC_CHANNELS.projectConfirmStyle, (_event, id: string, strict?: boolean) =>
    workspace.confirmStyle(rootFor(id), strict === true),
  )
  handle(IPC_CHANNELS.styleProfile, (_event, stylePack: StylePackId) =>
    workspace.styleProfile(stylePack),
  )
  handle(IPC_CHANNELS.projectRecovery, (_event, id: string): RecoveryStatus =>
    workspace.recoveryStatus(rootFor(id)),
  )
  handle(IPC_CHANNELS.projectAcknowledgeRecovery, (_event, id: string): RecoveryStatus =>
    workspace.acknowledgeRecovery(rootFor(id)),
  )

  handle(IPC_CHANNELS.chapterRead, (_event, projectId: string, chapterNo: number) =>
    workspace.readChapter(rootFor(projectId), chapterNo),
  )
  handle(
    IPC_CHANNELS.chapterSaveDraft,
    (_event, projectId: string, chapterNo: number, text: string) =>
      workspace.saveDraft(rootFor(projectId), chapterNo, text),
  )
  handle(
    IPC_CHANNELS.chapterGenerate,
    (_event, projectId: string, chapterNo: number, request: ChapterGenerateRequest) =>
      generateChapter(projectId, chapterNo, request),
  )
  handle(
    IPC_CHANNELS.chapterGenerationState,
    (_event, projectId: string, chapterNo: number) =>
      chapterGenerationStates.get(chapterGenerationKey(projectId, chapterNo)) ?? null,
  )
  handle(
    IPC_CHANNELS.chapterRevise,
    (_event, projectId: string, chapterNo: number, request: ChapterReviseRequest) =>
      reviseChapter(projectId, chapterNo, request),
  )
  handle(
    IPC_CHANNELS.chapterReview,
    (_event, projectId: string, chapterNo: number, request: ChapterReviewRequest) =>
      reviewChapter(projectId, chapterNo, request),
  )
  handle(
    IPC_CHANNELS.chapterWorldPlan,
    (_event, projectId: string, chapterNo: number, request: ChapterWorldPlanRequest) =>
      worldPlanChapter(projectId, chapterNo, request),
  )
  handle(
    IPC_CHANNELS.chapterSemanticCheck,
    (_event, projectId: string, chapterNo: number, request: ChapterSemanticRequest) =>
      semanticCheckChapter(projectId, chapterNo, request),
  )
  handle(
    IPC_CHANNELS.chapterSuggest,
    (_event, projectId: string, chapterNo: number, request: ChapterReviseRequest) =>
      suggestChapter(projectId, chapterNo, request),
  )
  handle(
    IPC_CHANNELS.chapterApplyRevision,
    (_event, projectId: string, chapterNo: number, text: string) =>
      applyChapterRevision(projectId, chapterNo, text),
  )
  handle(
    IPC_CHANNELS.chapterHumanPolish,
    (_event, projectId: string, chapterNo: number, request: ChapterHumanPolishRequest) =>
      humanPolishChapter(projectId, chapterNo, request),
  )
  handle(
    IPC_CHANNELS.chapterApplyHumanPolish,
    (_event, projectId: string, chapterNo: number, edits: HumanPolishEdit[]) =>
      applyHumanPolishChapter(projectId, chapterNo, edits),
  )
  handle(
    IPC_CHANNELS.chapterRejectSuggestion,
    (_event, projectId: string, chapterNo: number, reason: string) =>
      workspace.recordSuggestionRejection(rootFor(projectId), chapterNo, reason),
  )
  handle(IPC_CHANNELS.chapterRevisions, (_event, projectId: string, chapterNo: number) =>
    workspace.revisions(rootFor(projectId), chapterNo),
  )
  handle(
    IPC_CHANNELS.chapterRevisionContent,
    (_event, projectId: string, chapterNo: number, revisionId: string): ChapterRevisionDetail =>
      workspace.revisionContent(rootFor(projectId), chapterNo, revisionId),
  )
  handle(
    IPC_CHANNELS.chapterRestoreRevision,
    (_event, projectId: string, chapterNo: number, input: ChapterRestoreInput) =>
      workspace.restoreRevision(
        rootFor(projectId),
        chapterNo,
        input.revisionId,
        input.reason ?? '',
      ),
  )
  handle(
    IPC_CHANNELS.chapterCompare,
    (_event, projectId: string, chapterNo: number): ChapterArchiveComparison =>
      workspace.compareWithArchive(rootFor(projectId), chapterNo),
  )
  handle(
    IPC_CHANNELS.chapterIssues,
    (_event, projectId: string, chapterNo: number): ChapterIssue[] =>
      workspace.issues(rootFor(projectId), chapterNo),
  )
  handle(
    IPC_CHANNELS.chapterExemptions,
    (_event, projectId: string, chapterNo: number): GateExemption[] =>
      workspace.exemptions(rootFor(projectId), chapterNo),
  )
  handle(
    IPC_CHANNELS.chapterExempt,
    (_event, projectId: string, input: GateExemptionInput): GateExemption =>
      workspace.saveExemption(rootFor(projectId), input),
  )
  handle(IPC_CHANNELS.chapterReviseRounds, (_event, projectId: string, chapterNo: number) =>
    workspace.revisionRounds(rootFor(projectId), chapterNo),
  )
  handle(IPC_CHANNELS.chapterRevisionStats, (_event, projectId: string, chapterNo: number) =>
    workspace.revisionRoundStats(rootFor(projectId), chapterNo),
  )
  handle(
    IPC_CHANNELS.chapterSnapshot,
    (_event, projectId: string, chapterNo: number, revisionId: string, name: string) =>
      workspace.snapshotRevision(rootFor(projectId), chapterNo, revisionId, name),
  )
  handle(IPC_CHANNELS.chapterCheck, (_event, projectId: string, chapterNo: number) =>
    checkChapter(projectId, chapterNo),
  )
  handle(
    IPC_CHANNELS.chapterSyncLedger,
    (_event, projectId: string, chapterNo: number, request: ChapterLedgerRequest) =>
      syncChapterLedger(projectId, chapterNo, request),
  )
  handle(
    IPC_CHANNELS.chapterFinalize,
    (_event, projectId: string, chapterNo: number, request: ChapterFinalizeRequest) =>
      finalizeChapter(projectId, chapterNo, request),
  )
  handle(IPC_CHANNELS.qualityList, (_event, projectId: string) =>
    workspace.quality(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.qualityDetail, (_event, projectId: string, chapterNo: number) =>
    workspace.reviewDetail(rootFor(projectId), chapterNo),
  )
  handle(IPC_CHANNELS.qualityReport, (_event, projectId: string) =>
    workspace.qualityReport(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.outlineList, (_event, projectId: string) =>
    workspace.outline(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.outlinePlan, (_event, projectId: string, chapterNo: number) =>
    workspace.readChapterPlan(rootFor(projectId), chapterNo),
  )
  handle(
    IPC_CHANNELS.outlineSavePlan,
    (_event, projectId: string, chapterNo: number, plan: ChapterPlanInput) =>
      workspace.saveChapterPlan(rootFor(projectId), chapterNo, plan),
  )
  handle(IPC_CHANNELS.worldbookEntities, (_event, projectId: string) =>
    workspace.entities(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.worldbookSave, (_event, projectId: string, input: WorldEntityInput) =>
    workspace.saveEntity(rootFor(projectId), input),
  )
  handle(
    IPC_CHANNELS.worldbookSaveForeshadow,
    (_event, projectId: string, input: ForeshadowUpdateInput) =>
      workspace.saveForeshadow(rootFor(projectId), input),
  )
  handle(IPC_CHANNELS.worldbookSaveLedger, (_event, projectId: string, input: LedgerEntryInput) =>
    workspace.saveLedgerEntry(rootFor(projectId), input),
  )
  handle(IPC_CHANNELS.worldbookReconcile, (_event, projectId: string, chapterNo: number) =>
    workspace.reconcileLedger(rootFor(projectId), chapterNo),
  )
  handle(IPC_CHANNELS.worldbookInvolved, (_event, projectId: string, chapterNo: number) =>
    workspace.involvedEntities(rootFor(projectId), chapterNo),
  )
  handle(IPC_CHANNELS.worldbookForeshadows, (_event, projectId: string) =>
    workspace.foreshadows(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.worldbookLedger, (_event, projectId: string) =>
    workspace.ledgerOverview(rootFor(projectId)),
  )

  handle(IPC_CHANNELS.traceRuns, (_event, projectId: string) => workspace.runs(rootFor(projectId)))
  handle(IPC_CHANNELS.traceEvents, (_event, projectId: string, runId: string) =>
    workspace.events(rootFor(projectId), runId),
  )
  handle(IPC_CHANNELS.traceDetail, (_event, projectId: string, runId: string) =>
    workspace.traceDetail(rootFor(projectId), runId),
  )
  handle(IPC_CHANNELS.traceReplay, (_event, projectId: string, runId: string, model?: string) =>
    replayTraceRun(projectId, runId, undefined, model),
  )
  handle(
    IPC_CHANNELS.traceFork,
    (_event, projectId: string, runId: string, atSeq: number, model?: string) =>
      replayTraceRun(projectId, runId, atSeq, model),
  )
  handle(IPC_CHANNELS.traceReport, (_event, projectId: string, runId: string) =>
    workspace.traceReport(rootFor(projectId), runId),
  )
  handle(IPC_CHANNELS.traceVerify, (_event, projectId: string, runId: string) =>
    workspace.verifyTrace(rootFor(projectId), runId),
  )

  handle(
    IPC_CHANNELS.pipelineStatus,
    (_event, projectId: string, chapterNo: number): PipelineStatus => {
      const status = workspace.pipelineStatus(rootFor(projectId), chapterNo)
      return {
        projectId,
        chapterNo,
        stage: status.stage as PipelineStatus['stage'],
        score: status.score ?? undefined,
        blockingCount: status.blockingCount,
        updatedAt: status.updatedAt,
      }
    },
  )

  handle(IPC_CHANNELS.pipelineBrief, (_event, projectId: string, stage: PipelineStage) =>
    workspace.brief(rootFor(projectId), stage),
  )

  handle(
    IPC_CHANNELS.pipelineSubmit,
    async (
      _event,
      projectId: string,
      stage: string,
      payload: unknown,
      idemKey?: string,
    ): Promise<GateReport> => {
      let operationStarted = false
      try {
        const request = payload as
          { text?: string; chapterNo?: number; briefDigest?: string } | undefined
        if (!request?.briefDigest) {
          throw new InkError('INK_BRIEF_STALE', '提交缺少任务书 digest')
        }
        const chapterNo = request?.chapterNo ?? 1
        beginProjectOperation(projectId, 'stage', {
          key: `chapter:${projectId}:${chapterNo}`,
          chapterNo,
        })
        operationStarted = true
        return await runWithStage(
          projectId,
          chapterNo,
          stage as PipelineStage,
          '提交阶段门控',
          async () =>
            workspace.submitStage(
              rootFor(projectId),
              chapterNo,
              stage as PipelineStage,
              request?.text,
              idemKey,
              request.briefDigest,
            ),
          (result) => result.pass,
        )
      } finally {
        if (operationStarted) endProjectOperation(projectId, 'stage')
      }
    },
  )

  handle(
    IPC_CHANNELS.pipelineArchive,
    async (_event, projectId: string, chapterNo: number): Promise<ArchiveReceipt> => {
      beginProjectOperation(projectId, 'stage', {
        key: `chapter:${projectId}:${chapterNo}`,
        chapterNo,
      })
      try {
        const receipt = await runWithStage(projectId, chapterNo, 'P9', '归档', async () =>
          workspace.archiveChapter(rootFor(projectId), chapterNo),
        )
        if (appSettings.unattendedMode) {
          workspace.passCheckpoint(rootFor(projectId), '无人值守模式：手动归档后自动抽查')
        }
        return receipt
      } finally {
        endProjectOperation(projectId, 'stage')
      }
    },
  )

  handle(
    IPC_CHANNELS.pipelineTransition,
    async (_event, projectId: string, chapterNo: number, to: Stage, reason?: string) => {
      beginProjectOperation(projectId, 'stage', {
        key: `chapter:${projectId}:${chapterNo}`,
        chapterNo,
      })
      try {
        const result = await workspace.transitionStage(rootFor(projectId), chapterNo, to, reason)
        if (to !== 'done' && to !== 'idle') {
          sendPipelineProgress({
            projectId,
            chapterNo,
            stage: to as PipelineStage,
            status: 'passed',
            message: '人工迁移',
          })
        }
        return result
      } finally {
        endProjectOperation(projectId, 'stage')
      }
    },
  )

  handle(
    IPC_CHANNELS.pipelineRollback,
    async (_event, projectId: string, chapterNo: number, to: PipelineStage, reason: string) => {
      beginProjectOperation(projectId, 'stage', {
        key: `chapter:${projectId}:${chapterNo}`,
        chapterNo,
      })
      try {
        const result = await workspace.transitionStage(rootFor(projectId), chapterNo, to, reason)
        sendPipelineProgress({
          projectId,
          chapterNo,
          stage: to,
          status: 'passed',
          message: '回滚',
        })
        return result
      } finally {
        endProjectOperation(projectId, 'stage')
      }
    },
  )
  handle(IPC_CHANNELS.runCancel, (_event, runId: string) => {
    const operationController = activeOperationControllers.get(runId)
    if (operationController && runId.startsWith('chapter:')) {
      const keyMatch = /^chapter:(.+):(\d+)$/u.exec(runId)
      const cancelMessage = '已请求中止：等待当前阶段完成并落盘…再次点击可强制中止'
      if (!cancelRequests.has(runId)) {
        cancelRequests.add(runId)
        if (keyMatch?.[1] && keyMatch[2]) {
          sendChapterGenerateProgress(keyMatch[1], Number(keyMatch[2]), cancelMessage)
        }
        return
      }
      // 第二次点击：用户确认强制中止。
      cancelRequests.delete(runId)
      operationController.abort()
      activeOperationControllers.delete(runId)
      return
    }
    const runController = activeAbortControllers.get(runId)
    runController?.abort()
    operationController?.abort()
    activeAbortControllers.delete(runId)
    activeOperationControllers.delete(runId)
  })
  handle(IPC_CHANNELS.runReplay, async (_event, runId: string, model?: string) => {
    const projectId = workspace.projectIdForRun(runId)
    if (!projectId) throw new InkError('INK_PROJECT_NOT_FOUND', `run 不属于任何项目：${runId}`)
    return replayTraceRun(projectId, runId, undefined, model)
  })
  handle(
    IPC_CHANNELS.eventsSubscribe,
    (_event, projectId: string, since: number): { events: RunEvent[] } => ({
      events: workspace.eventsSince(rootFor(projectId), since),
    }),
  )

  handle(IPC_CHANNELS.pluginsList, (): PluginSummary[] => listPlugins())
  handle(IPC_CHANNELS.pluginsToggle, async (_event, id: string) => {
    if (disabledPlugins.has(id)) disabledPlugins.delete(id)
    else disabledPlugins.add(id)
    persistDisabledPlugins()
    appendPluginAudit(disabledPlugins.has(id) ? 'disable' : 'enable', id)
    await syncPluginRuntime()
  })
  handle(IPC_CHANNELS.pluginsInstall, () => installPlugin())
  handle(IPC_CHANNELS.pluginsMarket, (_event, force?: boolean) => marketEntries(force === true))
  handle(IPC_CHANNELS.pluginsInstallMarket, (_event, id: string) => installMarketPlugin(id))
  handle(IPC_CHANNELS.pluginsUninstall, (_event, id: string) => uninstallPlugin(id))
  handle(IPC_CHANNELS.pluginsAudit, (_event, id?: string) => readPluginAudit(id))
  handle(IPC_CHANNELS.pluginsReload, (_event, id: string) => manualReloadPlugin(id))
  handle(IPC_CHANNELS.pluginsRuntime, (): PluginRuntimeSnapshot => ({
    plugins: [...pluginRuntimeInfo.values()],
    contributions: pluginKernel?.registry.snapshot() ?? {
      tools: 0,
      agents: 0,
      gates: 0,
      stages: 0,
      ui: 0,
    },
    ...(pluginKernel ? { details: pluginKernel.registry.details() } : {}),
    devMode: pluginDevMode,
  }))
  handle(IPC_CHANNELS.pluginsContributions, (): PluginUiContribution[] => {
    if (!pluginKernel) return []
    return pluginKernel.registry.listUiDetailed().map((entry) => ({
      pluginId: entry.pluginId,
      slot: entry.slot,
      id: entry.contribution.id,
      title: entry.contribution.title,
      ...(entry.contribution.description ? { description: entry.contribution.description } : {}),
      ...(entry.contribution.kind ? { kind: entry.contribution.kind } : {}),
      ...(entry.contribution.tokens ? { tokens: entry.contribution.tokens } : {}),
      ...(entry.contribution.data ? { data: entry.contribution.data } : {}),
    }))
  })
  handle(
    IPC_CHANNELS.pluginsInvokeTool,
    async (_event, request: PluginToolInvocation): Promise<PluginToolResponse> => {
      if (!pluginKernel) {
        return {
          ok: false,
          error: {
            code: 'INK_PLUGIN_CRASHED',
            message: '插件运行时尚未启动',
            hint: '重启应用后重试',
          },
        }
      }
      const tool = pluginKernel.registry.getTool(request.name)
      if (!tool) {
        return {
          ok: false,
          error: {
            code: 'INK_TOOL_NOT_FOUND',
            message: `工具不存在或插件未装载：${request.name}`,
            hint: '在插件台确认插件已启用并重载',
          },
        }
      }
      const owner = pluginKernel.registry.getToolOwner(request.name)
      const ownerPlugin = owner ? listPlugins().find((plugin) => plugin.id === owner) : undefined
      // 渲染进程只允许调用随包内置插件或官方仓库插件的工具；官方内置插件
      // 通过市场升级后会以 installed 版本存在，不能因此让视图失效。
      if (!isTrustedToolOwner(ownerPlugin)) {
        return {
          ok: false,
          error: {
            code: 'INK_PERMISSION_DENIED',
            message: `渲染进程不能调用第三方插件工具：${request.name}`,
            hint: '如需跨插件调用，请在插件内使用 ctx.invokeTool',
          },
        }
      }
      let argBytes: number
      try {
        argBytes = Buffer.byteLength(JSON.stringify(request.args ?? null), 'utf8')
      } catch {
        return {
          ok: false,
          error: {
            code: 'INK_IPC_INVALID',
            message: '工具参数无法序列化',
            hint: '只传 JSON 可序列化参数',
          },
        }
      }
      if (argBytes > 5 * 1024 * 1024) {
        return {
          ok: false,
          error: {
            code: 'INK_IPC_INVALID',
            message: '工具参数超过 5MB 上限',
            hint: '分章或缩小输入后重试',
          },
        }
      }
      // projectId 只做存在性校验，不读取正文；工具必须自己处理传入文本。
      if (request.projectId) rootFor(request.projectId)
      if (tool.validate) {
        let valid: boolean
        try {
          valid = tool.validate(request.args)
        } catch {
          valid = false
        }
        if (!valid) {
          return {
            ok: false,
            error: {
              code: 'INK_SCHEMA_FIELD_MISSING',
              message: `工具参数不符合 schema：${request.name}`,
              hint: '修正参数后重试',
            },
          }
        }
      }
      appLog('info', 'plugin.tool.invoke', {
        tool: request.name,
        plugin: owner,
        projectId: request.projectId,
        chapterNo: request.chapterNo,
        argBytes,
      })
      return tool.handler(request.args, {
        projectId: request.projectId ?? 'workspace',
        ...(request.chapterNo !== undefined ? { chapterNo: request.chapterNo } : {}),
        traceId: `plugin-tool:${randomUUID()}`,
      })
    },
  )
  handle(IPC_CHANNELS.blueprintGenerate, (_event, projectId: string, request: BlueprintRequest) =>
    runBlueprint(projectId, request),
  )
  handle(IPC_CHANNELS.blueprintGate, (_event, projectId: string) =>
    workspace.blueprintGate(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.blueprintConfirm, (_event, projectId: string) =>
    workspace.confirmBlueprint(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.blueprintDetail, (_event, projectId: string): BlueprintDocument | null =>
    workspace.blueprintDetail(rootFor(projectId)),
  )
  handle(
    IPC_CHANNELS.blueprintSave,
    (_event, projectId: string, document: BlueprintDocument): BlueprintDocument =>
      workspace.saveBlueprintDocument(rootFor(projectId), document),
  )
  handle(IPC_CHANNELS.nightRunStart, (_event, projectId: string, request: NightRunRequest) =>
    runNightRun(projectId, request),
  )
  handle(IPC_CHANNELS.checkpointStatus, (_event, projectId: string) =>
    workspace.checkpointStatus(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.checkpointPass, (_event, projectId: string, note?: string) =>
    workspace.passCheckpoint(rootFor(projectId), note),
  )
  handle(IPC_CHANNELS.checkpointSample, (_event, projectId: string, chapterNo: number) =>
    workspace.checkpointSample(rootFor(projectId), chapterNo),
  )
  handle(IPC_CHANNELS.checkpointSettings, (_event, projectId: string) =>
    workspace.checkpointSettings(rootFor(projectId)),
  )
  handle(
    IPC_CHANNELS.checkpointSaveSettings,
    (_event, projectId: string, settings: CheckpointSettings) =>
      workspace.saveCheckpointSettings(rootFor(projectId), settings),
  )
  handle(IPC_CHANNELS.secretsStatus, (): SecretStatus => secretStatus())
  handle(IPC_CHANNELS.secretsSave, (_event, value: string): SecretStatus => {
    const trimmed = value.trim()
    if (trimmed.length < 8) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', 'API Key 长度不足')
    }
    // 设置页与夜航面板共用同一把当前 Provider 密钥。
    secrets.set(LLM_SECRET_REF, trimmed)
    const settings = loadLlmSettings(llmSettingsPath())
    if (settings.provider === 'deepseek') {
      // 兼容旧版本仅读取 keychain://inkcube/deepseek 的路径。
      secrets.set(LEGACY_SECRET_REF, trimmed)
    }
    return secretStatus()
  })
  handle(IPC_CHANNELS.secretsClear, () => {
    secrets.delete(LLM_SECRET_REF)
    secrets.delete(LEGACY_SECRET_REF)
  })
  handle(IPC_CHANNELS.llmStatus, (): LlmStatus => llmStatus())
  handle(IPC_CHANNELS.llmSave, (_event, request: LlmSaveRequest): LlmStatus => {
    const { apiKey, ...settings } = request
    const key = apiKey?.trim()
    if (key && key.length < 8) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', 'API Key 长度不足')
    }
    const previous = loadLlmSettings(llmSettingsPath())
    const next = validateLlmSettings(settings as LlmSettings)
    const identityChanged = llmCredentialIdentity(previous) !== llmCredentialIdentity(next)
    const previousKey = secrets.has(LLM_SECRET_REF) ? secrets.getValue(LLM_SECRET_REF) : undefined
    const previousLegacy = secrets.has(LEGACY_SECRET_REF)
      ? secrets.getValue(LEGACY_SECRET_REF)
      : undefined
    const applyRestore = (): void => {
      if (previousKey !== undefined) secrets.set(LLM_SECRET_REF, previousKey)
      else secrets.delete(LLM_SECRET_REF)
      if (previousLegacy !== undefined) secrets.set(LEGACY_SECRET_REF, previousLegacy)
      else secrets.delete(LEGACY_SECRET_REF)
    }
    const restoreSecrets = (): void => {
      let failure: unknown
      try {
        // 写回旧值后旧主文件会成为 .bak；再写一次把 .bak 也滚动回旧值，
        // 避免新 Key 留在备份里，之后主文件损坏时被误用于旧端点。
        applyRestore()
        applyRestore()
      } catch (error) {
        failure = error
        try {
          secrets.delete(LLM_SECRET_REF)
          secrets.delete(LEGACY_SECRET_REF)
        } catch {
          // 尽力清理不确定的密钥，错误在下方显式返回。
        }
      }
      if (failure) {
        throw new InkError(
          'INK_LLM_AUTH_FAILED',
          '保存模型配置失败且 API Key 回滚失败；请重新输入密钥',
          failure,
        )
      }
    }
    // 先更新/清理密钥，再提交 llm.json：钥匙串写入失败时不能让磁盘配置
    // 先指向新端点而旧 Key 仍留在钥匙串里被发往新地址。
    // 每次写入连续持久化两次，让 .bak 也滚动为当前值，避免主文件损坏回退时
    // 把旧 Provider 的密钥发给新端点。
    const publishSecret = (ref: string, value: string): void => {
      secrets.set(ref, value)
      secrets.set(ref, value)
    }
    const purgeSecret = (ref: string): void => {
      if (!secrets.has(ref)) return
      secrets.delete(ref)
      secrets.delete(ref)
    }
    try {
      if (key) {
        publishSecret(LLM_SECRET_REF, key)
        if (next.provider === 'deepseek') publishSecret(LEGACY_SECRET_REF, key)
        else purgeSecret(LEGACY_SECRET_REF)
      } else if (identityChanged) {
        // 端点/目录/认证方式变了却沿用旧 Key，等于把旧凭据发给新地址。
        purgeSecret(LLM_SECRET_REF)
        purgeSecret(LEGACY_SECRET_REF)
      }
      saveLlmSettings(llmSettingsPath(), next)
    } catch (error) {
      restoreSecrets()
      throw error
    }
    return llmStatus()
  })
  handle(IPC_CHANNELS.llmTest, async (_event, request?: LlmSaveRequest): Promise<LlmTestResult> => {
    let settings: LlmSettings
    let apiKey: string
    try {
      ;({ settings, apiKey } = settingsForRequest(request))
    } catch (error) {
      return {
        ok: false,
        models: [],
        error: error instanceof Error ? error.message : String(error),
      }
    }
    const started = Date.now()
    let catalogOk = false
    let catalogLatencyMs: number | undefined
    let models: string[] = []
    let catalogError: string | undefined
    let completionOk = false
    let completionLatencyMs: number | undefined
    let completionText: string | undefined
    let completionError: string | undefined
    let streamOk = false
    let streamLatencyMs: number | undefined
    let streamError: string | undefined
    const model = settings.models.drafter
    const provider = createLlmProvider(settings, apiKey)
    const capabilitySnapshot = withConfiguredSettings(rawModelCapabilitySnapshot(), settings)
    const includeEffort = supportsReasoningEffort(capabilitySnapshot.models, model)

    const catalogStarted = Date.now()
    try {
      models = await provider.listModels()
      catalogOk = true
    } catch (error) {
      catalogError = error instanceof Error ? error.message : String(error)
    } finally {
      catalogLatencyMs = Date.now() - catalogStarted
    }

    const maxTokens = Math.max(
      256,
      Math.min(8192, limitForAnyModelWithSettings(model, settings).maxOutput),
    )
    const base = {
      model,
      messages: [
        {
          role: 'user' as const,
          content: '只回复两个字：可用。不要解释。',
        },
      ],
      maxTokens,
      temperature: 0.2,
      thinking: settings.thinking,
      includeEffort,
    }
    const completionStarted = Date.now()
    try {
      const nonstream = await provider.complete(base)
      completionOk = nonstream.text.trim().length > 0
      completionText = nonstream.text.trim().slice(0, 200)
      if (!completionOk) completionError = '模型未返回可用文本'
    } catch (error) {
      completionError = error instanceof Error ? error.message : String(error)
    } finally {
      completionLatencyMs = Date.now() - completionStarted
    }

    const streamStarted = Date.now()
    try {
      const stream = await provider.complete({
        ...base,
        stream: true,
        onDelta: () => undefined,
      })
      streamOk = stream.text.trim().length > 0
      if (!streamOk) streamError = '流式响应未返回可用文本'
    } catch (error) {
      streamError = error instanceof Error ? error.message : String(error)
    } finally {
      streamLatencyMs = Date.now() - streamStarted
    }

    const ok = completionOk && streamOk
    const errors = [completionError, streamError].filter((value): value is string => Boolean(value))
    return {
      ok,
      models: models.slice(0, 200),
      catalogOk,
      ...(catalogLatencyMs !== undefined ? { catalogLatencyMs } : {}),
      completionOk,
      ...(completionLatencyMs !== undefined ? { completionLatencyMs } : {}),
      ...(completionText ? { completionText } : {}),
      streamOk,
      ...(streamLatencyMs !== undefined ? { streamLatencyMs } : {}),
      latencyMs: Date.now() - started,
      model,
      ...(ok
        ? {}
        : {
            error:
              errors.join('；') ||
              catalogError ||
              '模型未返回可用文本；请检查模型 ID、认证头或接口族',
          }),
      ...(!ok && catalogError && errors.length === 0 ? { error: catalogError } : {}),
    }
  })
  handle(IPC_CHANNELS.llmCapabilities, (): ModelCapabilitySnapshot => modelCapabilitySnapshot())
  handle(IPC_CHANNELS.llmProbe, async (_event, request?: LlmSaveRequest) =>
    probeModelCapabilities(request),
  )
  handle(IPC_CHANNELS.dataBackup, (_event, projectId: string) => {
    if (appSettings.backupDirectory) {
      importPathAllowlist.assertAllowed(appSettings.backupDirectory)
    }
    return workspace.backup(
      rootFor(projectId),
      appSettings.backupDirectory || undefined,
      appSettings.backupRetention,
      projectId.slice(0, 8),
    )
  })
  handle(IPC_CHANNELS.dataMaintain, (_event, projectId: string) =>
    workspace.maintain(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.dataExportAll, async (): Promise<string> => {
    const userData = app.getPath('userData')
    const directory = join(userData, 'exports')
    const temporary = join(userData, '.export-tmp')
    mkdirSync(directory, { recursive: true })
    mkdirSync(temporary, { recursive: true })
    const zip = new JSZip()
    const shelfPath = join(userData, 'shelf.json')
    if (existsSync(shelfPath)) zip.file('shelf.json', readFileSync(shelfPath))
    for (const name of [
      'settings.json',
      'llm.json',
      'model-capabilities.json',
      'plugins.json',
      'plugin-approvals.json',
      'plugin-audit.jsonl',
    ]) {
      const path = join(userData, name)
      if (existsSync(path)) zip.file(name, readFileSync(path))
    }
    for (const project of workspace.list()) {
      const bundlePath = join(temporary, `${project.id}.inkproject`)
      await createProjectBundle(project.rootPath, bundlePath)
      zip.file(`projects/${project.id}.inkproject`, readFileSync(bundlePath))
      rmSync(bundlePath, { force: true })
    }
    zip.file(
      'README.txt',
      [
        'InkCube 全部数据导出',
        '',
        'shelf.json 是书架索引；projects/*.inkproject 可用 inkcube restore 还原。',
        '本包不包含系统钥匙串中的 API Key。',
        '',
      ].join('\n'),
    )
    const target = join(
      directory,
      `inkcube-data-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`,
    )
    writeFileSync(target, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
    return target
  })
  handle(IPC_CHANNELS.dataOpenDirectory, async () => {
    const error = await shell.openPath(app.getPath('userData'))
    if (error) throw new Error(error)
  })
  handle(IPC_CHANNELS.diagnosticCreate, async (_event, projectId?: string): Promise<string> => {
    const directory = join(app.getPath('userData'), 'diagnostics')
    mkdirSync(directory, { recursive: true })
    const projectRoot = projectId ? rootFor(projectId) : undefined
    const buffer = await createDiagnosticBundle({
      app: {
        name: 'InkCube',
        version: app.getVersion(),
        electron: process.versions.electron ?? '',
        node: process.versions.node,
        platform: process.platform,
        rulepackVersion: RULEPACK_VERSION,
        schemaVersion: SCHEMA_VERSION,
      },
      plugins: listPlugins(),
      projectRoot,
      logs: appLogger?.tail(500) ?? [],
      paths: [
        app.getPath('userData'),
        ...workspace.list().map((project) => project.rootPath),
        ...(projectRoot ? [projectRoot] : []),
      ],
    })
    const target = join(
      directory,
      `inkcube-diagnostic-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`,
    )
    writeFileSync(target, buffer)
    return target
  })
  handle(IPC_CHANNELS.searchQuery, (_event, projectId: string, query: string, limit?: number) =>
    workspace.search(rootFor(projectId), query, limit),
  )
  handle(IPC_CHANNELS.fsPickDirectory, async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    })
    const selected = result.canceled ? undefined : result.filePaths[0]
    return selected ? importPathAllowlist.allowTree(selected) : null
  })
  handle(
    IPC_CHANNELS.fsPickFile,
    async (
      _event,
      filters?: Array<{ name: string; extensions: string[] }>,
    ): Promise<string | null> => {
      const result = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: filters ?? [
          { name: '文本 / Markdown', extensions: ['txt', 'md', 'markdown'] },
          { name: '全部文件', extensions: ['*'] },
        ],
      })
      const selected = result.canceled ? undefined : result.filePaths[0]
      return selected ? importPathAllowlist.allow(selected) : null
    },
  )
  handle(IPC_CHANNELS.fsReveal, (_event, path: string) => {
    shell.showItemInFolder(resolve(path))
  })
  handle(
    IPC_CHANNELS.materialsInspect,
    async (_event, files: MaterialFileInput[]): Promise<MaterialCandidate[]> => {
      if (!Array.isArray(files) || files.length === 0) return []
      if (files.length > MATERIAL_LIMITS.maxFiles) {
        throw new InkError(
          'INK_PROJECT_INVALID_FIELD',
          `单次最多选择 ${MATERIAL_LIMITS.maxFiles} 份素材`,
        )
      }
      const batchBytes = files.reduce((sum, file) => sum + file.data.byteLength, 0)
      if (batchBytes > MATERIAL_LIMITS.maxBatchBytes) {
        throw new InkError(
          'INK_PROJECT_INVALID_FIELD',
          `单次素材总大小超过 ${Math.round(MATERIAL_LIMITS.maxBatchBytes / 1024 / 1024)} MB，请分批选择`,
        )
      }
      // 先全部解析成功再写入缓存，避免第 N 个文件失败时前 N-1 个 token
      // 留在缓存里，渲染进程却拿不到 token 无法 discard。
      const drafts = await Promise.all(
        files.map((file) => inspectMaterialFile(file.name, file.data)),
      )
      const candidates: MaterialCandidate[] = []
      try {
        for (const draft of drafts) candidates.push(materialDrafts.put(draft))
      } catch (error) {
        materialDrafts.discard(candidates.map((candidate) => candidate.token))
        throw error
      }
      return candidates
    },
  )
  handle(
    IPC_CHANNELS.materialsSave,
    (
      _event,
      projectId: string,
      files: ProjectMaterialImportInput[],
      replace?: boolean,
    ): ProjectMaterialImportResult => {
      const root = rootFor(projectId)
      const drafts = materialDrafts.getMany(files)
      const result = replace
        ? workspace.replaceMaterials(root, drafts)
        : workspace.saveMaterials(root, drafts)
      appLog('info', 'materials.saved', {
        projectId,
        files: result.files.map((file) => ({
          id: file.id,
          kind: file.kind,
          chars: file.chars,
          digest: file.digest,
        })),
      })
      return result
    },
  )
  handle(IPC_CHANNELS.materialsList, (_event, projectId: string) =>
    workspace.materials(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.materialsDiscard, (_event, tokens: string[]): void => {
    materialDrafts.discard(tokens)
  })
  handle(
    IPC_CHANNELS.importPreview,
    (_event, filePath: string, chapterRegex?: string, includePreamble?: boolean) =>
      previewImport(filePath, chapterRegex, includePreamble ?? true),
  )
  handle(IPC_CHANNELS.importCommit, (_event, projectId: string, input: ImportCommitInput) =>
    commitImport(projectId, input),
  )
  handle(
    IPC_CHANNELS.exportProject,
    (_event, projectId: string, request: ExportRequest): Promise<ExportResult> =>
      exportProjectPackage(projectId, request),
  )
  handle(IPC_CHANNELS.costSummary, (_event, projectId: string): CostSummary =>
    workspace.costSummary(rootFor(projectId)),
  )
  handle(IPC_CHANNELS.settingsGet, (): AppSettings => ({ ...appSettings }))
  handle(IPC_CHANNELS.settingsSave, async (_event, settings: AppSettings): Promise<AppSettings> => {
    const previous = appSettings
    let nextSettings = settings
    if (
      settings.backupDirectory.trim() &&
      settings.backupDirectory.trim() !== previous.backupDirectory
    ) {
      // 备份目录只能来自目录选择器授权，不能由渲染进程任意指定后写盘/轮转。
      nextSettings = {
        ...settings,
        backupDirectory: importPathAllowlist.assertAllowed(settings.backupDirectory),
      }
    }
    const saved = saveAppSettings(settingsPath(), nextSettings)
    appSettings = saved
    if (pluginKernel) pluginKernel.logger.level = saved.logLevel
    if (appLogger) appLogger.level = saved.logLevel
    appLog('info', 'settings.saved', { logLevel: saved.logLevel, devMode: saved.devMode })
    if (previous.devMode !== saved.devMode) {
      await closePluginRuntime()
      await initPluginRuntime().catch((error) => {
        smokeLog(`plugin runtime restart failed: ${String(error)}`)
      })
    }
    return saved
  })
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  smokeLog('another instance is already running')
  app.quit()
} else {
  app.on('second-instance', () => {
    showMainWindow()
  })
}

app
  .whenReady()
  .then(async () => {
    if (!gotSingleInstanceLock) return
    smokeLog('app ready')
    electronApp.setAppUserModelId('app.inkcube.desktop')
    appSettings = loadAppSettings(settingsPath())
    appLogger = createAppLogger({
      directory: join(app.getPath('userData'), 'logs'),
      level: appSettings.logLevel,
    })
    appLog('info', 'app.ready', {
      version: app.getVersion(),
      electron: process.versions.electron ?? '',
      node: process.versions.node,
      platform: process.platform,
    })
    workspace = new WorkspaceService(join(app.getPath('userData'), 'shelf.json'), {
      resourcesDir: app.isPackaged
        ? join(process.resourcesPath, 'resources')
        : resolve(__dirname, '../../../..', 'resources'),
      pluginGates: () =>
        (pluginKernel?.registry.listGates() ?? []).filter((gate): gate is PluginGateDefinition =>
          gate.id.startsWith('XG-'),
        ),
    })
    smokeLog(`workspace shelf: ${join(app.getPath('userData'), 'shelf.json')}`)
    smokeLog('workspace ready')
    const shelfProjects = workspace.list()
    appLog('info', 'workspace.ready', {
      projects: shelfProjects.length,
      roots: shelfProjects.map((project) => ({
        title: project.title,
        rootPath: project.rootPath,
      })),
    })
    smokeLog(`settings loaded: devMode=${appSettings.devMode}`)
    const recovery = workspace.recoverAll()
    const partial = recovery.filter((item) => item.needsHumanReview)
    if (partial.length > 0) {
      smokeLog(`recovery needs review: ${partial.length}`)
      appLog('warn', 'workspace.recovery.needsReview', { count: partial.length })
    }
    if (process.env['INKCUBE_SMOKE_BUNDLE'] === '1') {
      await runBundleSmoke()
      return
    }
    if (appSettings.backupDirectory) {
      // 该路径在 settingsSave 时已验证来自目录选择器并持久化；重启后重新授权同一路径。
      importPathAllowlist.allowTree(appSettings.backupDirectory)
    }
    importPathAllowlist.allowTree(app.getPath('userData'))
    for (const project of workspace.list()) {
      try {
        const backup = workspace.backupIfDue(
          project.rootPath,
          appSettings.backupDirectory || undefined,
          Math.max(7, appSettings.backupRetention),
        )
        if (backup) smokeLog(`daily backup: ${project.id} → ${backup}`)
      } catch (error) {
        smokeLog(`daily backup skipped: ${project.id}: ${String(error)}`)
      }
    }
    importPathAllowlist.allowTree(app.getPath('userData'))
    const keychain = process.env['INKCUBE_DISABLE_SAFE_STORAGE']
      ? null
      : createSafeStorageKeychain()
    secrets = new SecretService(keychain ?? new MemoryKeychain())
    smokeLog('secrets ready')
    loadDisabledPlugins()
    smokeLog('plugins loaded')
    await initPluginRuntime().catch((error) => {
      smokeLog(`plugin runtime failed: ${String(error)}`)
      appLog('error', 'plugins.runtime.failed', { error })
    })
    smokeLog(`plugin runtime ready: ${pluginRuntimeInfo.size} loaded`)
    appLog('info', 'plugins.runtime.ready', { loaded: pluginRuntimeInfo.size })

    app.on('browser-window-created', (_event, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    registerIpc()
    smokeLog('ipc ready')
    installSecurityHeaders()
    await prepareRendererCache()
    // 先创建托盘再创建窗口：即使渲染进程白屏/崩溃，右键菜单仍然可用，
    // 用户还能“显示主窗口 / 退出”，不会留下一个没有托盘入口的僵尸窗口。
    await createTray()
    createWindow()
    smokeLog('window created')
    appLog('info', 'window.created', { tray: Boolean(tray) })
    // 首次启动不抢首屏：等界面稳定后再检查更新；真正是否执行由设置与 updateSupport 决定。
    const updateTimer = setTimeout(() => {
      if (shouldAutoCheckUpdate(appSettings)) void checkForUpdates('auto')
    }, 15_000)
    updateTimer.unref?.()

    app.on('activate', () => {
      showMainWindow()
    })
  })
  .catch(async (error) => {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error)
    smokeLog(`whenReady failed: ${message}`)
    appLog('error', 'app.whenReady.failed', { error })
    // 启动异常不能留下“没有窗口、没有托盘、也没有提示”的黑洞。
    try {
      dialog.showErrorBox(
        'InkCube 启动失败',
        `${message}\n\n请完全退出后重试；日志：${join(app.getPath('userData'), 'logs', 'inkcube.log')}`,
      )
    } catch {
      // 对话框失败时至少保留托盘退出入口。
    }
    try {
      if (!tray) await createTray()
    } catch {
      // 托盘也不可用时只能退出，避免僵尸进程。
      app.quit()
    }
  })

app.on('before-quit', (event) => {
  isQuitting = true
  appLog('info', 'app.beforeQuit')
  if (!quitCleanupStarted) {
    // 异步等待插件运行时 dispose（超时兜底在 closePluginRuntime 内），再真正退出。
    quitCleanupStarted = true
    event.preventDefault()
    void cleanupBeforeExit().finally(() => {
      app.quit()
    })
  }
})

app.on('will-quit', () => {
  void cleanupBeforeExit()
  tray?.destroy()
  tray = null
})

function cleanupBeforeExit(): Promise<void> {
  if (cleanupPromise) return cleanupPromise
  cleanupPromise = (async () => {
    try {
      await closePluginRuntime()
    } catch {
      // 插件清理失败不能阻塞进程退出。
    }
    try {
      workspace?.closeAll()
    } catch {
      // 退出清理失败不能阻塞进程退出。
    }
  })()
  return cleanupPromise
}

app.on('window-all-closed', () => {
  if (process.platform === 'darwin') return
  // 托盘常驻时窗口全部关闭只代表“隐藏”，真正退出由托盘菜单或 app.quit() 触发。
  if (tray && !isQuitting) return
  app.quit()
})
