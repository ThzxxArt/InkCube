<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NButton, NInput, NModal, NTag, useMessage } from 'naive-ui'
import { useRoute, useRouter } from 'vue-router'
import type {
  BlueprintDocument,
  BlueprintGateStatus,
  ChapterGenerateAttempt,
  ChapterGenerateReport,
  ChapterGenerateStopReason,
  ChapterPlanInput,
  CheckpointSample,
  CheckpointStatus,
  CostSummary,
  ForeshadowLedgerRow,
  ModelActivity,
  QualityRow,
  RuntimeOperation,
} from '@inkcube/contract'
import { collectForeshadowFocus, isActiveForeshadowState, resolveWordTarget } from '@inkcube/domain'
import CheckpointSampleModal from '@/components/CheckpointSampleModal.vue'
import GateStrip from '@/components/GateStrip.vue'
import ModelActivityPanel from '@/components/ModelActivity.vue'
import NightRunPanel from '@/components/NightRunPanel.vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import PipelineBoard from '@/components/PipelineBoard.vue'
import PluginSlot from '@/components/PluginSlot.vue'
import { usePluginStore } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'
import { useRuntimeStore } from '@/stores/runtime'
import { useSettingsStore } from '@/stores/settings'
import { useSyncStore } from '@/stores/sync'
import { friendlyError } from '@/utils/errors'
import { isBlueprintProgressFor } from '@/utils/blueprint-progress'
import { formatLocalTime } from '@/utils/time-format'
import {
  chapterRowAction,
  chapterStatusLabel,
  chapterStatusType,
  nextChapterNo,
  type ChapterAction,
} from '@/utils/chapter-status'
import { isChapterProgressFor } from '@/utils/chapter-progress'
import { scoreChartDomain, scoreChartPercent } from '@/utils/score-chart'
import { expandStageStatuses } from '@/utils/stage-progress'

interface CommandTask {
  key: string
  tone: 'info' | 'warn' | 'danger'
  label: string
  title: string
  detail: string
  actionLabel: string
  run: () => void
}

const message = useMessage()
const store = useProjectStore()
const runtimeStore = useRuntimeStore()
const settingsStore = useSettingsStore()
const sync = useSyncStore()
const pluginStore = usePluginStore()
const router = useRouter()
const route = useRoute()
const widgets = computed(() => pluginStore.forSlot('command.widget'))
const nightOpen = ref(false)
const cancellingOperation = ref(false)
const blueprintLoading = ref(false)
const blueprintProgress = ref('')
const blueprintResult = ref('')
const blueprintActivity = ref<ModelActivity | null>(null)
const blueprintStages = computed(() =>
  expandStageStatuses(projectId.value ? sync.progressFor(projectId.value, 1) : null),
)
let unsubscribeActivity: (() => void) | null = null
const projectId = computed(() => store.activeProject?.id ?? '')
const dataReady = ref(false)
const operationBusy = computed(() => (projectId.value ? sync.isBusy(projectId.value) : false))
const activeOperation = computed(() => runtimeStore.operationForProject(projectId.value))
const blueprintRunning = computed(
  () => blueprintLoading.value || activeOperation.value?.kind === 'blueprint',
)
const foreshadows = ref<ForeshadowLedgerRow[]>([])
const qualityRows = ref<QualityRow[]>([])
const blueprintGate = ref<BlueprintGateStatus | null>(null)
const checkpoint = ref<CheckpointStatus | null>(null)
const checkpointSample = ref<CheckpointSample | null>(null)
const checkpointBusy = ref(false)
const showCheckpoint = ref(false)
const costSummary = ref<CostSummary | null>(null)
const targetPlan = ref<ChapterPlanInput | null>(null)
const confirmingBlueprint = ref(false)
const showBlueprint = ref(false)
const blueprintDraft = ref<BlueprintDocument | null>(null)
const blueprintJson = ref('')
const blueprintSaving = ref(false)
const blueprintError = ref('')

// 指挥台可直接续写下一章；生成状态只在当前页面展示，离开后由稿件台/主进程快照接管。
const showGenerate = ref(false)
const generateChapterNo = ref(1)
const generating = ref(false)
const generationChapterNo = ref<number | null>(null)
const generationProgress = ref('')
const generationLog = ref<string[]>([])
const generationAttempts = ref<ChapterGenerateAttempt[]>([])
const generationStopReason = ref<ChapterGenerateStopReason | null>(null)
const generationReport = ref<ChapterGenerateReport | null>(null)
const generationActivity = ref<ModelActivity | null>(null)
let unsubscribeGeneration: (() => void) | null = null
let generationRunToken = 0
let blueprintRunToken = 0
let blueprintConfirmToken = 0
let blueprintOpenToken = 0
let blueprintSaveToken = 0
let checkpointActionToken = 0

const archived = computed(() => store.activeProject?.archivedChapters ?? 0)
const pendingForeshadows = computed(() =>
  foreshadows.value.filter((item) => isActiveForeshadowState(item.state)),
)
const totalChapters = computed(() => Math.max(1, store.activeProject?.totalChapters ?? 1))
const nextChapter = computed(() => nextChapterNo(archived.value, totalChapters.value))
const bookComplete = computed(() => archived.value >= totalChapters.value)
const overdueForeshadows = computed(
  () => collectForeshadowFocus(pendingForeshadows.value, Math.max(1, archived.value + 1)).overdue,
)
const chapterRows = computed(() =>
  [...qualityRows.value].sort((left, right) => left.chapterNo - right.chapterNo),
)
const targetRow = computed(
  () => chapterRows.value.find((row) => row.chapterNo === nextChapter.value) ?? null,
)
const targetTitle = computed(
  () => targetPlan.value?.title || targetRow.value?.title || `第${nextChapter.value}章`,
)
const targetDisplayTitle = computed(() => {
  const title = targetTitle.value.replace(
    new RegExp(`^第\\s*${nextChapter.value}\\s*章\\s*`, 'u'),
    '',
  )
  return title.trim() || '待生成章卡'
})
const targetStatus = computed(() => targetRow.value?.status ?? 'idle')
const targetWords = computed(() => targetRow.value?.wordCount ?? 0)
const targetScore = computed(() => targetRow.value?.score ?? null)
const targetBlocking = computed(() => targetRow.value?.blockingCount ?? 0)
const targetHasDraft = computed(() => targetWords.value > 0 || targetScore.value !== null)
const wordTarget = computed(() =>
  resolveWordTarget(targetPlan.value, {
    wordsMin: store.detail?.wordsMin ?? 2600,
    wordsMax: store.detail?.wordsMax ?? 3400,
  }),
)
const targetMin = computed(() => wordTarget.value.min)
const targetMax = computed(() => wordTarget.value.max)
const minScore = computed(() => store.detail?.minScore ?? 120)
const autoReviseRounds = computed(() => settingsStore.appSettings.autoReviseRounds)
const remainingBudgetYuan = computed(() => {
  if (!costSummary.value) return null
  return Math.max(0, costSummary.value.budgetCents - costSummary.value.projectCents) / 100
})
const recentScores = computed(() =>
  qualityRows.value
    .filter((row) => row.score !== null)
    .slice(-10)
    .map((row) => ({ chapterNo: row.chapterNo, score: row.score ?? 0, words: row.wordCount })),
)
const chartDomain = computed(() =>
  scoreChartDomain(
    recentScores.value.map((item) => item.score),
    minScore.value,
  ),
)
function chartPercent(value: number): number {
  return scoreChartPercent(value, chartDomain.value)
}
const averageRecent = computed(() => {
  if (recentScores.value.length === 0) return null
  return Math.round(
    recentScores.value.reduce((sum, item) => sum + item.score, 0) / recentScores.value.length,
  )
})
const totalWords = computed(() => store.detail?.totalWords ?? 0)
const chaptersDone = computed(() => chapterRows.value.filter((row) => row.status === 'done').length)
const chaptersDrafting = computed(
  () => chapterRows.value.filter((row) => row.status !== 'done' && row.wordCount > 0).length,
)
const runningEvent = computed(() => {
  const running = Object.values(sync.pipelineByChapter)
    .filter((event) => event.projectId === projectId.value && event.status === 'running')
    // 超过 TTL 的 running 事件不能再当成正在运行，否则指挥台会永久停在旧任务。
    .filter((event) => sync.progressFor(event.projectId, event.chapterNo)?.status === 'running')
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
  return running[0] ?? null
})
const latestFailed = computed(() => {
  const failed = Object.values(sync.pipelineByChapter)
    .filter((event) => event.projectId === projectId.value && event.status === 'failed')
    .filter((event) => {
      const row = chapterRows.value.find((item) => item.chapterNo === event.chapterNo)
      return row?.status !== 'done' && row?.status !== 'archived'
    })
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
  return failed[0] ?? null
})
const commandOperation = computed<RuntimeOperation | null>(() => {
  if (activeOperation.value) return activeOperation.value
  const event = runningEvent.value
  if (!event) return null
  const blueprint = event.operation === 'blueprint'
  return {
    key: blueprint
      ? `blueprint:${projectId.value}`
      : event.operation === 'nightrun'
        ? `nightrun:${projectId.value}`
        : `chapter:${projectId.value}:${event.chapterNo}`,
    projectId: projectId.value,
    kind: blueprint ? 'blueprint' : event.operation === 'nightrun' ? 'nightrun' : 'chapter',
    label: blueprint ? '蓝图生成' : event.operation === 'nightrun' ? '夜航' : '章节生成',
    ...(event.chapterNo ? { chapterNo: event.chapterNo } : {}),
    startedAt: event.at,
  }
})
const operationProgress = computed(() => {
  const operation = commandOperation.value
  if (!operation || operation.chapterNo === undefined) return null
  return sync.progressFor(projectId.value, operation.chapterNo)
})
const commandOperationLabel = computed(() => {
  const operation = commandOperation.value
  if (!operation) return ''
  const chapter = operation.chapterNo ? ` · 第 ${operation.chapterNo} 章` : ''
  const progress = operationProgress.value
  return `${operation.label}${chapter}${
    progress?.stage ? ` · ${progress.stage}` : ''
  }${progress?.message ? ` · ${progress.message}` : ' · 后台运行'}`
})
const canFollowOperation = computed(
  () =>
    commandOperation.value?.kind === 'chapter' ||
    (commandOperation.value?.kind === 'stage' && commandOperation.value.chapterNo !== undefined),
)
const blockedReason = computed(() => {
  if (blueprintRunning.value) return ''
  if (blueprintGate.value?.pending) return 'G-B 蓝图待确认：先接受蓝图或保留修改重生成'
  if (checkpoint.value?.pending) {
    return `G-C 待确认：第 ${checkpoint.value.chapterNo ?? '?'} 章归档抽查未通过`
  }
  return ''
})
const hasBlueprint = computed(() => Boolean(blueprintGate.value?.exists))
const blueprintMissing = computed(
  () => blueprintGate.value !== null && blueprintGate.value.exists === false,
)
const heroBusy = computed(
  () => !dataReady.value || generating.value || operationBusy.value || blueprintLoading.value,
)
const targetDescription = computed(() => {
  if (bookComplete.value) return `全书 ${totalChapters.value} 章已归档，可以复核质量或准备投稿。`
  if (blueprintRunning.value) return '正在生成全书蓝图与章卡；完成后会停在 G-B 等待确认。'
  if (blueprintMissing.value) {
    return '这本书还没有蓝图与章卡；先生成蓝图，接受 G-B 后再续写第一章。'
  }
  if (targetBlocking.value > 0) {
    return `本章已有 ${targetBlocking.value} 个门控阻断；打开稿件台处理批注后再继续。`
  }
  if (targetScore.value !== null) {
    return `本章已有 P4 评分 ${targetScore.value}，继续打磨或提交门控。`
  }
  if (targetWords.value > 0) {
    return `本章已有 ${targetWords.value} 字草稿；继续编辑不会覆盖正文。`
  }
  return '本章还没有正文。生成会依次执行 P0–P9；未过门控不会归档。'
})
const heroAction = computed<{
  label: string
  kind: 'open' | 'generate' | 'blocked' | 'quality' | 'blueprint' | 'busy'
}>(() => {
  if (bookComplete.value) return { label: '打开质量台', kind: 'quality' }
  if (blueprintRunning.value) return { label: '蓝图生成中…', kind: 'busy' }
  if (blueprintMissing.value) return { label: '生成蓝图与章卡', kind: 'blueprint' }
  if (blockedReason.value) return { label: '先处理闸门', kind: 'blocked' }
  if (targetHasDraft.value) return { label: `继续写第 ${nextChapter.value} 章`, kind: 'open' }
  return { label: `生成第 ${nextChapter.value} 章`, kind: 'generate' }
})
const generateTargetTitle = computed(() => {
  if (generateChapterNo.value === nextChapter.value) return targetTitle.value
  return chapterRows.value.find((row) => row.chapterNo === generateChapterNo.value)?.title ?? ''
})
const generationStages = computed(() =>
  projectId.value && generationChapterNo.value
    ? expandStageStatuses(sync.progressFor(projectId.value, generationChapterNo.value))
    : {},
)
const generationLastChapter = computed(() => generationReport.value?.chapterNo ?? null)
const generationNextChapter = computed(() =>
  generationLastChapter.value
    ? Math.min(totalChapters.value, generationLastChapter.value + 1)
    : null,
)
const canContinueAfterGeneration = computed(
  () => generationLastChapter.value !== null && generationLastChapter.value < totalChapters.value,
)
const commandTasks = computed<CommandTask[]>(() => {
  const tasks: CommandTask[] = []
  if (!blueprintRunning.value && blueprintGate.value?.pending) {
    tasks.push({
      key: 'blueprint',
      tone: 'warn',
      label: 'G-B',
      title: '蓝图等待确认',
      detail: '接受蓝图或保留修改重生成；未确认时 P1/P2 门控不可提交。',
      actionLabel: '打开蓝图',
      run: () => void openBlueprint(),
    })
  }
  if (checkpoint.value?.pending) {
    tasks.push({
      key: 'checkpoint',
      tone: 'warn',
      label: 'G-C',
      title: `第 ${checkpoint.value.chapterNo ?? '?'} 章归档抽查待确认`,
      detail: '抽查通过前不能继续生成下一章，也不能提交阶段迁移。',
      actionLabel: '抽查详情',
      run: () => void openCheckpointSample(),
    })
  }
  if (latestFailed.value) {
    const event = latestFailed.value
    const title = `第 ${event.chapterNo} 章上次生成失败`
    tasks.push({
      key: 'failed',
      tone: 'danger',
      label: event.stage,
      title,
      detail:
        event.message && event.message.trim() && event.message.trim() !== title
          ? event.message
          : '打开稿件台查看当前阶段产物与批注。',
      actionLabel: '去处理',
      run: () => openChapter(event.chapterNo),
    })
  }
  const blocked = chapterRows.value.find(
    (row) => row.chapterNo !== nextChapter.value && row.status !== 'done' && row.blockingCount > 0,
  )
  if (blocked) {
    tasks.push({
      key: `blocked-${blocked.chapterNo}`,
      tone: 'danger',
      label: `${blocked.blockingCount} 个阻断`,
      title: `第 ${blocked.chapterNo} 章有未清门控`,
      detail: blocked.title || '打开稿件台定位首个阻断项。',
      actionLabel: '查看批注',
      run: () => openChapter(blocked.chapterNo),
    })
  }
  if (overdueForeshadows.value.length) {
    tasks.push({
      key: 'foreshadows',
      tone: 'info',
      label: '伏笔',
      title: `${overdueForeshadows.value.length} 条伏笔已逾期`,
      detail: overdueForeshadows.value
        .slice(0, 3)
        .map((item) => `${item.code} ${item.title}`)
        .join(' · '),
      actionLabel: '去设定集',
      run: () => void router.push(`/p/${projectId.value}/world`),
    })
  }
  return tasks.slice(0, 6)
})

async function cancelOperation(): Promise<void> {
  const operation = commandOperation.value
  if (!operation || cancellingOperation.value) return
  cancellingOperation.value = true
  try {
    await runtimeStore.cancel(operation.key)
    message.info('已请求中止：当前阶段完成后停下；再点一次可强制中止')
    await runtimeStore.refresh(true)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    cancellingOperation.value = false
  }
}

function followOperation(): void {
  const operation = commandOperation.value
  if (!operation?.chapterNo) return
  void router.push(`/p/${projectId.value}/manuscript/${operation.chapterNo}`)
}

function openChapter(chapterNo: number): void {
  if (!projectId.value) return
  void router.push(`/p/${projectId.value}/manuscript/${chapterNo}`)
}

function rowAction(row: QualityRow): ChapterAction {
  return chapterRowAction(row, nextChapter.value)
}

function handleRow(row: QualityRow): void {
  const action = rowAction(row)
  if (action.kind === 'generate') openGenerate(row.chapterNo)
  else if (action.kind === 'open') openChapter(row.chapterNo)
}

function heroClick(): void {
  if (!dataReady.value) {
    message.info('项目数据仍在加载，请稍候')
    return
  }
  if (heroAction.value.kind === 'busy') return
  if (heroAction.value.kind === 'quality') {
    void router.push(`/p/${projectId.value}/quality`)
    return
  }
  if (heroAction.value.kind === 'blueprint') {
    void generateOrRegenerate()
    return
  }
  if (heroAction.value.kind === 'blocked') {
    if (blueprintGate.value?.pending) void openBlueprint()
    else void openCheckpointSample()
    return
  }
  if (heroAction.value.kind === 'generate') {
    openGenerate(nextChapter.value)
    return
  }
  if (!bookComplete.value) openChapter(nextChapter.value)
}

let loadToken = 0
async function loadData(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const token = ++loadToken
  const targetProject = projectId.value
  const targetChapter = nextChapter.value
  const results = await Promise.allSettled([
    window.ink.worldbook.foreshadows(targetProject),
    window.ink.blueprint.gate(targetProject),
    window.ink.quality.list(targetProject),
    window.ink.checkpoint.status(targetProject),
    window.ink.outline.plan(targetProject, targetChapter),
    window.ink.cost.summary(targetProject),
  ])
  // 快速切换项目时，旧项目的慢请求不能覆盖新项目看板。
  if (token !== loadToken || projectId.value !== targetProject) return
  const chapterChanged = nextChapter.value !== targetChapter
  const [nextForeshadows, gate, rows, nextCheckpoint, plan, cost] = results
  if (nextForeshadows.status === 'fulfilled') foreshadows.value = nextForeshadows.value
  if (gate.status === 'fulfilled') blueprintGate.value = gate.value
  if (rows.status === 'fulfilled') qualityRows.value = rows.value
  if (nextCheckpoint.status === 'fulfilled') checkpoint.value = nextCheckpoint.value
  // 章卡请求失败/为空时不能沿用上一章的 wordTarget 与标题。
  // 若请求期间后台归档让目标章前进，则旧章章卡直接丢弃，等下一次刷新。
  targetPlan.value = !chapterChanged && plan.status === 'fulfilled' ? plan.value : null
  if (cost.status === 'fulfilled') costSummary.value = cost.value
  await store.loadDetail(targetProject)
  if (token !== loadToken || projectId.value !== targetProject) return
  dataReady.value = store.detail?.id === targetProject
}

async function acceptBlueprint(): Promise<void> {
  if (!window.ink || !projectId.value || confirmingBlueprint.value || operationBusy.value) return
  const targetProject = projectId.value
  const token = ++blueprintConfirmToken
  confirmingBlueprint.value = true
  try {
    const gate = await window.ink.blueprint.confirm(targetProject)
    if (token !== blueprintConfirmToken || projectId.value !== targetProject) return
    blueprintGate.value = gate
    message.success('G-B 已确认，P1/P2 可以继续')
    await loadData()
  } catch (error) {
    if (token === blueprintConfirmToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === blueprintConfirmToken) confirmingBlueprint.value = false
  }
}

async function cancelBlueprint(): Promise<void> {
  if (!projectId.value || !window.ink) return
  blueprintProgress.value = '正在中止蓝图生成…'
  try {
    await window.ink.run.cancel(`blueprint:${projectId.value}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function generateBlueprint(): Promise<void> {
  await runBlueprintGeneration(false)
}

async function regenerateBlueprint(): Promise<void> {
  await runBlueprintGeneration(true)
}

async function generateOrRegenerate(): Promise<void> {
  if (blueprintGate.value?.exists) await regenerateBlueprint()
  else await generateBlueprint()
}

function plannedBlueprintChapterCount(): number {
  // 卷结构里的 chapters 是全书规划，不等于已生成章卡数；用它重生成会把
  // 10 张卡扩成整本 120 章。优先沿用项目里已有的章卡行数（UI 上限 50）。
  const planned = qualityRows.value.length
  if (planned > 0) return Math.min(50, planned)
  const fromVolumes =
    blueprintDraft.value?.volumes?.reduce(
      (sum, volume) => sum + Math.max(0, Math.round(Number(volume.chapters) || 0)),
      0,
    ) ?? 0
  return Math.max(1, Math.min(50, fromVolumes || 10))
}

async function runBlueprintGeneration(preserveEdits: boolean): Promise<void> {
  if (!window.ink || !projectId.value || blueprintLoading.value || operationBusy.value) return
  if (!dataReady.value) {
    message.warning('项目数据仍在加载，请稍候再生成蓝图')
    return
  }
  const targetProject = projectId.value
  const token = ++blueprintRunToken
  blueprintLoading.value = true
  blueprintActivity.value = null
  blueprintResult.value = ''
  blueprintProgress.value = preserveEdits ? '保留已改条目并重新生成…' : '准备生成蓝图…'
  const unsubscribe = window.ink.blueprint.onProgress((event) => {
    if (token !== blueprintRunToken || !isBlueprintProgressFor(event, targetProject)) return
    if (projectId.value !== targetProject) return
    blueprintProgress.value = event.message
  })
  try {
    const report = await window.ink.blueprint.generate(targetProject, {
      chapterCount: plannedBlueprintChapterCount(),
      preserveEdits,
    })
    if (token !== blueprintRunToken || projectId.value !== targetProject) return
    blueprintResult.value = `${report.volumes} 卷 · ${report.chapters} 张章卡 · ${report.entities} 个实体 · ${report.logline}`
    blueprintProgress.value = '蓝图与章卡已生成'
    message.success('蓝图与章卡已生成，可在章卡表查看')
    await store.refresh()
    if (token !== blueprintRunToken || projectId.value !== targetProject) return
    await loadData()
  } catch (error) {
    if (token !== blueprintRunToken || projectId.value !== targetProject) return
    const messageText = error instanceof Error ? error.message : String(error)
    const aborted =
      (error instanceof DOMException && error.name === 'AbortError') ||
      /abort|中止/u.test(messageText)
    blueprintProgress.value = aborted ? '蓝图生成已中止' : `蓝图生成失败：${messageText}`
    message[aborted ? 'info' : 'error'](aborted ? '蓝图生成已中止' : messageText)
  } finally {
    unsubscribe()
    if (token === blueprintRunToken) blueprintLoading.value = false
  }
}

function editableBlueprint(document: BlueprintDocument): Record<string, unknown> {
  return {
    logline: document.logline,
    themes: document.themes,
    worldRules: document.worldRules,
    factions: document.factions,
    characters: document.characters,
    volumes: document.volumes,
    foreshadows: document.foreshadows,
  }
}

async function openBlueprint(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const targetProject = projectId.value
  const token = ++blueprintOpenToken
  blueprintError.value = ''
  try {
    const detail = await window.ink.blueprint.detail(targetProject)
    if (token !== blueprintOpenToken || projectId.value !== targetProject) return
    blueprintDraft.value = detail
    if (!blueprintDraft.value) {
      message.warning('蓝图尚未生成')
      return
    }
    blueprintJson.value = JSON.stringify(editableBlueprint(blueprintDraft.value), null, 2)
    showBlueprint.value = true
  } catch (error) {
    if (token === blueprintOpenToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }
}

async function saveAndRegenerate(): Promise<void> {
  if (operationBusy.value || !projectId.value) return
  const targetProject = projectId.value
  await saveBlueprint()
  if (projectId.value !== targetProject || blueprintError.value) return
  await regenerateBlueprint()
  if (projectId.value === targetProject) showBlueprint.value = false
}

async function saveBlueprint(): Promise<void> {
  if (!window.ink || !projectId.value || blueprintSaving.value || operationBusy.value) return
  const targetProject = projectId.value
  const token = ++blueprintSaveToken
  blueprintSaving.value = true
  blueprintError.value = ''
  try {
    const parsed = JSON.parse(blueprintJson.value) as BlueprintDocument
    const saved = await window.ink.blueprint.save(targetProject, parsed)
    const gate = await window.ink.blueprint.gate(targetProject)
    if (token !== blueprintSaveToken || projectId.value !== targetProject) return
    blueprintDraft.value = saved
    blueprintGate.value = gate
    blueprintJson.value = JSON.stringify(editableBlueprint(blueprintDraft.value), null, 2)
    message.success('蓝图已保存；G-B digest 已更新，需要重新确认')
  } catch (error) {
    if (token === blueprintSaveToken && projectId.value === targetProject) {
      blueprintError.value = friendlyError(error)
    }
  } finally {
    if (token === blueprintSaveToken) blueprintSaving.value = false
  }
}

function stopReasonLabel(reason: ChapterGenerateStopReason | null): string {
  switch (reason) {
    case 'archived':
      return '已归档'
    case 'score-below-threshold':
      return '停止原因：分数未达标'
    case 'gate-blocked':
      return '停止原因：分数已达标，但仍有门控阻断'
    case 'preflight-blocked':
      return '停止原因：P3/P5 前置门控阻断，尚未进入 P4 评分'
    case 'no-progress':
      return '停止原因：连续两轮同一组阻断，自动修订不再空转'
    case 'max-rounds':
      return '停止原因：已达到自动修订轮数上限'
    default:
      return ''
  }
}

async function openCheckpointSample(): Promise<void> {
  if (!window.ink || !projectId.value || checkpointBusy.value) return
  const targetProject = projectId.value
  const chapterNo = checkpoint.value?.chapterNo
  const token = ++checkpointActionToken
  if (!chapterNo) {
    message.warning('当前没有可抽查的归档章')
    return
  }
  checkpointBusy.value = true
  try {
    const sample = await window.ink.checkpoint.sample(targetProject, chapterNo)
    if (token !== checkpointActionToken || projectId.value !== targetProject) return
    checkpointSample.value = sample
    showCheckpoint.value = true
  } catch (error) {
    if (token === checkpointActionToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === checkpointActionToken) checkpointBusy.value = false
  }
}

async function passCheckpoint(note?: string): Promise<void> {
  if (!window.ink || !projectId.value || checkpointBusy.value || operationBusy.value) return
  const targetProject = projectId.value
  const token = ++checkpointActionToken
  checkpointBusy.value = true
  try {
    const status = await window.ink.checkpoint.pass(targetProject, note?.trim() || undefined)
    if (token !== checkpointActionToken || projectId.value !== targetProject) return
    checkpoint.value = status
    showCheckpoint.value = false
    message.success('G-C 归档抽查已通过')
    await loadData()
  } catch (error) {
    if (token === checkpointActionToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === checkpointActionToken) checkpointBusy.value = false
  }
}

function openGenerate(chapterNo: number): void {
  if (!dataReady.value) {
    message.warning('项目数据仍在加载，请稍候再生成')
    return
  }
  if (blockedReason.value) {
    message.warning(blockedReason.value)
    return
  }
  if (operationBusy.value || generating.value) {
    message.warning('当前项目正在运行，等任务结束后再生成')
    return
  }
  generateChapterNo.value = chapterNo
  showGenerate.value = true
}

async function runGenerate(chapterNo: number): Promise<void> {
  if (!window.ink || !projectId.value || generating.value || operationBusy.value) return
  if (!dataReady.value) {
    message.warning('项目数据仍在加载，请稍候再生成')
    return
  }
  if (blockedReason.value) {
    message.warning(blockedReason.value)
    return
  }
  const targetProject = projectId.value
  const token = ++generationRunToken
  const unsubscribe = window.ink.chapter.onGenerateProgress((event) => {
    if (token !== generationRunToken || !isChapterProgressFor(event, targetProject, chapterNo))
      return
    if (projectId.value !== targetProject) return
    generationProgress.value = event.message
    generationLog.value = [...generationLog.value.slice(-7), event.message]
  })
  unsubscribeGeneration = unsubscribe
  generating.value = true
  generationChapterNo.value = chapterNo
  generationProgress.value = '准备生成…'
  generationLog.value = ['准备生成…']
  generationAttempts.value = []
  generationStopReason.value = null
  generationReport.value = null
  generationActivity.value = null
  try {
    const report = await window.ink.chapter.generate(targetProject, chapterNo, {
      minScore: minScore.value,
      autoRevise: autoReviseRounds.value > 0,
    })
    if (token !== generationRunToken || projectId.value !== targetProject) return
    generationReport.value = report
    generationAttempts.value = report.attempts ?? []
    generationStopReason.value = report.stopReason ?? null
    generationProgress.value = report.archived
      ? `已归档 · ${report.score} 分`
      : report.scoreAvailable === false
        ? `未归档 · 未进入 P4 评分（P3/P5 前置门控阻断）/ ${report.blocking} 个阻断项`
        : `未归档 · ${report.score} 分（${report.scorePassed ? '分数已达标' : '分数未达标'}）/ ${report.blocking} 个阻断项`
    message[report.archived ? 'success' : 'warning'](
      report.archived
        ? `第 ${chapterNo} 章已归档 · ${report.score} 分`
        : `第 ${chapterNo} 章未归档 · ${report.blocking} 个阻断项，打开稿件台继续处理`,
    )
    await store.refresh()
    await loadData()
  } catch (error) {
    if (token !== generationRunToken || projectId.value !== targetProject) return
    const messageText = friendlyError(error)
    const aborted =
      (error instanceof DOMException && error.name === 'AbortError') ||
      /abort|中止|INK_RUN_CANCELLED/u.test(messageText)
    generationProgress.value = aborted ? '已中止：当前阶段产物已保留' : messageText
    message[aborted ? 'info' : 'error'](aborted ? '已中止，当前阶段已完成并落盘' : messageText)
    try {
      const state = await window.ink.chapter.generation(targetProject, chapterNo)
      if (state && projectId.value === targetProject) {
        generationProgress.value = state.progress
        generationLog.value = state.log
        generationAttempts.value = state.attempts
        generationStopReason.value = state.stopReason
      }
    } catch {
      // 失败后回读快照只是补充信息，不能覆盖原始错误。
    }
    await loadData()
  } finally {
    unsubscribe()
    // 只清理自己注册的监听，不能误删另一项目新生成的监听。
    if (unsubscribeGeneration === unsubscribe) unsubscribeGeneration = null
    if (token === generationRunToken && projectId.value === targetProject) {
      generating.value = false
    }
  }
}

function confirmGenerate(): void {
  const chapterNo = generateChapterNo.value
  showGenerate.value = false
  void runGenerate(chapterNo)
}

function dismissGenerationResult(): void {
  generationReport.value = null
  generationAttempts.value = []
  generationStopReason.value = null
  generationLog.value = []
  generationProgress.value = ''
}

async function cancelGeneration(): Promise<void> {
  if (!projectId.value || !window.ink) return
  generationProgress.value = '正在中止生成…'
  await window.ink.run.cancel(
    `chapter:${projectId.value}:${generationChapterNo.value ?? nextChapter.value}`,
  )
}

function resetGenerationState(): void {
  generationRunToken += 1
  unsubscribeGeneration?.()
  unsubscribeGeneration = null
  generating.value = false
  generationChapterNo.value = null
  generationProgress.value = ''
  generationLog.value = []
  generationAttempts.value = []
  generationStopReason.value = null
  generationReport.value = null
  generationActivity.value = null
  showGenerate.value = false
}

onMounted(async () => {
  unsubscribeActivity =
    window.ink?.model?.onActivity((activity) => {
      if (!activity) return
      if (projectId.value && activity.projectId !== projectId.value) return
      if (activity.scope === 'blueprint') {
        blueprintActivity.value = activity
        return
      }
      if (
        activity.scope === 'chapter' &&
        generationChapterNo.value !== null &&
        activity.chapterNo === generationChapterNo.value
      ) {
        generationActivity.value = activity
      }
    }) ?? null
  if (!settingsStore.loaded) await settingsStore.load()
  void loadData()
  if (route.query.nightrun === '1') {
    nightOpen.value = true
    consumeNightrunQuery()
  }
})

function consumeNightrunQuery(): void {
  if (route.query.nightrun !== '1') return
  const query = { ...route.query }
  delete query.nightrun
  void router.replace({ path: route.path, query })
}

onBeforeUnmount(() => {
  blueprintRunToken += 1
  blueprintConfirmToken += 1
  blueprintOpenToken += 1
  blueprintSaveToken += 1
  checkpointActionToken += 1
  generationRunToken += 1
  unsubscribeActivity?.()
  unsubscribeGeneration?.()
})

useDataRefresh(
  ['project', 'quality', 'pipeline', 'outline', 'checkpoint', 'cost'],
  () => {
    if (projectId.value) return loadData()
  },
  180,
  () => projectId.value,
)

watch(projectId, async (next, previous) => {
  if (!next || next === previous) return
  blueprintRunToken += 1
  blueprintConfirmToken += 1
  blueprintOpenToken += 1
  blueprintSaveToken += 1
  checkpointActionToken += 1
  dataReady.value = false
  foreshadows.value = []
  qualityRows.value = []
  blueprintGate.value = null
  checkpoint.value = null
  checkpointSample.value = null
  costSummary.value = null
  targetPlan.value = null
  blueprintResult.value = ''
  blueprintProgress.value = ''
  blueprintActivity.value = null
  blueprintDraft.value = null
  blueprintJson.value = ''
  blueprintError.value = ''
  blueprintLoading.value = false
  blueprintSaving.value = false
  confirmingBlueprint.value = false
  checkpointBusy.value = false
  cancellingOperation.value = false
  showBlueprint.value = false
  showCheckpoint.value = false
  nightOpen.value = false
  resetGenerationState()
  await loadData()
})

watch(
  () => route.query.nightrun,
  (value) => {
    if (value === '1') {
      nightOpen.value = true
      consumeNightrunQuery()
    }
  },
)
</script>

<template>
  <section class="page command-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Command</p>
        <h1>指挥台</h1>
        <p class="ink-muted">
          {{ store.activeProject?.title ?? '未打开项目' }} · 今天写哪一章、卡在哪里、下一步做什么
        </p>
      </div>
      <div class="page-actions">
        <n-button secondary @click="router.push(`/p/${projectId}/trace`)">查看轨迹</n-button>
        <n-button v-if="blueprintGate?.exists" secondary @click="openBlueprint"
          >查看/编辑蓝图</n-button
        >
        <n-button
          v-if="!blueprintMissing"
          secondary
          :loading="blueprintLoading"
          :disabled="operationBusy || !dataReady"
          @click="generateOrRegenerate"
          >{{ blueprintGate?.exists ? '重生成蓝图' : '生成蓝图' }}</n-button
        >
        <n-button
          v-if="blueprintLoading"
          type="warning"
          secondary
          data-allow-busy
          @click="cancelBlueprint"
          >中止蓝图</n-button
        >
        <n-button type="primary" :disabled="!dataReady" @click="nightOpen = true"
          >开始夜航</n-button
        >
      </div>
    </header>

    <section
      v-if="blueprintLoading || blueprintProgress || blueprintResult"
      class="panel command-blueprint-result"
    >
      <div class="panel-head">
        <h2>蓝图进度</h2>
        <span class="ink-muted">{{ blueprintActivity ? 'AI 正在搭建全书结构' : 'G-B 闸门' }}</span>
      </div>
      <ModelActivityPanel
        v-if="blueprintLoading && (blueprintActivity || blueprintProgress)"
        :activity="blueprintActivity"
        title="AI 正在生成蓝图与章卡"
        :fallback="blueprintProgress || '正在连接模型…'"
        :active="blueprintLoading"
        :stages="blueprintStages"
      />
      <p v-else-if="blueprintProgress" class="ink-muted">{{ blueprintProgress }}</p>
      <p v-if="blueprintResult" class="ink-muted">{{ blueprintResult }}</p>
    </section>

    <section v-if="commandOperation" class="panel command-live">
      <div class="command-live-main">
        <span
          class="pipeline-live-dot"
          :class="{ running: operationProgress?.status === 'running' }"
        />
        <div>
          <strong>{{ commandOperationLabel }}</strong>
          <span class="ink-muted">
            {{ formatLocalTime(commandOperation.startedAt) }} 开始 ·
            项目写锁已持有，其他章节仍可查看
          </span>
        </div>
      </div>
      <div class="page-actions">
        <n-button
          v-if="canFollowOperation"
          size="small"
          secondary
          data-allow-busy
          @click="followOperation"
          >跟随到第 {{ commandOperation.chapterNo }} 章</n-button
        >
        <n-button
          size="small"
          type="warning"
          secondary
          data-allow-busy
          :loading="cancellingOperation"
          @click="cancelOperation"
          >中止任务</n-button
        >
      </div>
    </section>

    <section
      v-if="blueprintGate?.pending && !blueprintRunning"
      class="panel checkpoint-banner gb-banner"
    >
      <div>
        <strong>G-B 蓝图确认</strong>
        <span class="ink-muted">蓝图已生成；接受前 P1 世界规则与 P2 章卡门控不可提交。</span>
      </div>
      <div class="page-actions">
        <n-button secondary :disabled="operationBusy" @click="openBlueprint">就地编辑</n-button>
        <n-button
          secondary
          :loading="blueprintLoading"
          :disabled="operationBusy"
          @click="regenerateBlueprint"
          >保留修改重生成</n-button
        >
        <n-button
          type="primary"
          :loading="confirmingBlueprint"
          :disabled="operationBusy"
          @click="acceptBlueprint"
          >接受蓝图</n-button
        >
      </div>
    </section>

    <section v-if="checkpoint?.pending" class="panel checkpoint-banner gc-banner">
      <div>
        <strong>G-C 归档抽查</strong>
        <span class="ink-muted"
          >第 {{ checkpoint.chapterNo ?? '?' }} 章已归档；通过前不能继续生成下一章。</span
        >
      </div>
      <div class="page-actions">
        <n-button size="small" secondary :loading="checkpointBusy" @click="openCheckpointSample"
          >查看抽查</n-button
        >
        <n-button
          size="small"
          type="warning"
          :loading="checkpointBusy"
          :disabled="operationBusy"
          @click="passCheckpoint()"
          >通过 G-C</n-button
        >
      </div>
    </section>

    <section class="panel command-hero" :class="{ complete: bookComplete }">
      <div class="command-hero-main">
        <p class="eyebrow">{{ bookComplete ? 'COMPLETE' : 'NEXT CHAPTER' }}</p>
        <h2 v-if="bookComplete">全书 {{ totalChapters }} 章已归档</h2>
        <h2 v-else>第 {{ nextChapter }} 章 · {{ targetDisplayTitle }}</h2>
        <div class="command-hero-chips">
          <n-tag
            v-if="!bookComplete"
            size="small"
            :bordered="false"
            :type="chapterStatusType(targetStatus)"
            >{{ chapterStatusLabel(targetStatus) }}</n-tag
          >
          <template v-if="!bookComplete">
            <span v-if="targetWords" class="ink-muted">{{ targetWords.toLocaleString() }} 字</span>
            <span v-if="targetScore !== null" class="ink-muted">评分 {{ targetScore }}</span>
            <span v-if="targetBlocking" class="command-hero-danger"
              >{{ targetBlocking }} 个阻断</span
            >
            <span class="ink-muted"
              >目标 {{ targetMin }}–{{ targetMax }} 字 · 门槛 {{ minScore }}</span
            >
            <span class="ink-muted">自动修订 {{ autoReviseRounds }} 轮</span>
          </template>
          <span v-if="remainingBudgetYuan !== null" class="ink-muted"
            >剩余预算 ¥{{ remainingBudgetYuan.toFixed(2) }}</span
          >
        </div>
        <p class="command-hero-desc">{{ targetDescription }}</p>
        <p v-if="blockedReason" class="command-hero-blocked">{{ blockedReason }}</p>
      </div>
      <div class="command-hero-actions">
        <n-button type="primary" :disabled="heroBusy" @click="heroClick">{{
          heroAction.label
        }}</n-button>
        <n-button
          v-if="!bookComplete && hasBlueprint"
          secondary
          :disabled="heroBusy"
          @click="openChapter(nextChapter)"
          >打开稿件台</n-button
        >
        <n-button
          v-if="!bookComplete && hasBlueprint && targetHasDraft"
          secondary
          :disabled="heroBusy"
          @click="openGenerate(nextChapter)"
          >重新生成整章</n-button
        >
        <n-button v-if="bookComplete" secondary @click="router.push(`/p/${projectId}/quality`)"
          >质量台</n-button
        >
        <n-button v-if="bookComplete" secondary @click="router.push(`/p/${projectId}/trace`)"
          >轨迹台</n-button
        >
      </div>
    </section>

    <template v-if="generating">
      <ModelActivityPanel
        :activity="generationActivity"
        :title="`AI 正在续写第 ${generationChapterNo ?? nextChapter} 章`"
        :fallback="generationProgress || '正在连接模型…'"
        :active="generating"
        :stages="generationStages"
      />
      <div class="page-actions command-generation-actions">
        <n-button type="warning" secondary data-allow-busy @click="cancelGeneration"
          >中止生成</n-button
        >
        <span class="ink-muted">{{ generationProgress }}</span>
      </div>
    </template>
    <p v-else-if="generationProgress && !generationReport" class="panel-note generation-progress">
      {{ generationProgress }}
    </p>

    <section
      v-if="generationReport"
      class="panel command-result"
      :class="{ success: generationReport.archived, blocked: !generationReport.archived }"
    >
      <div>
        <p class="eyebrow">刚刚完成</p>
        <h2>
          第 {{ generationReport.chapterNo }} 章{{
            generationReport.archived ? '已归档' : '未归档'
          }}
        </h2>
        <p class="ink-muted">
          {{
            generationReport.scoreAvailable === false
              ? '未进入 P4 评分'
              : `${generationReport.score} 分 / 门槛 ${generationReport.minScore ?? minScore}`
          }}
          · 阻断 {{ generationReport.blocking }} 项 · 成本 ¥{{
            (generationReport.costCents / 100).toFixed(2)
          }}
        </p>
        <p v-if="generationReport.blockingCodes?.length" class="mono ink-muted">
          {{ generationReport.blockingCodes.join(' · ') }}
        </p>
      </div>
      <div class="page-actions">
        <n-button
          v-if="generationReport.archived && canContinueAfterGeneration"
          type="primary"
          @click="openChapter(generationNextChapter ?? generationReport.chapterNo)"
          >继续第 {{ generationNextChapter }} 章</n-button
        >
        <n-button secondary @click="openChapter(generationReport.chapterNo)">打开稿件台</n-button>
        <n-button secondary @click="dismissGenerationResult">收起结果</n-button>
      </div>
    </section>

    <section
      v-if="generationAttempts.length || generationStopReason || generationLog.length"
      class="panel command-attempts"
    >
      <div class="panel-head">
        <h2>自动修订记录</h2>
        <span class="ink-muted">P4 分数与门控阻断分开显示</span>
      </div>
      <div v-if="generationAttempts.length" class="attempt-list">
        <div
          v-for="item in generationAttempts"
          :key="item.attempt"
          class="attempt-row"
          :class="{
            passed: item.archived,
            blocked: !item.archived && item.scorePassed,
            failed: !item.scorePassed,
          }"
        >
          <span class="mono">第 {{ item.attempt }} 轮</span>
          <strong>{{ item.scoreAvailable === false ? '—' : `${item.score} 分` }}</strong>
          <span>{{
            item.scoreAvailable === false
              ? '未进入 P4 评分'
              : item.scorePassed
                ? '分数达标'
                : '分数未达标'
          }}</span>
          <span>{{ item.archived ? '已归档' : `${item.blocking} 项阻断` }}</span>
          <span v-if="item.blockingCodes.length" class="mono ink-muted">{{
            item.blockingCodes.join(' · ')
          }}</span>
        </div>
      </div>
      <p v-if="generationStopReason" class="panel-note">
        {{ stopReasonLabel(generationStopReason) }}
      </p>
      <div v-if="generationLog.length" class="generation-log">
        <p v-for="(line, index) in generationLog" :key="index">{{ line }}</p>
      </div>
    </section>

    <section v-if="commandTasks.length" class="panel command-tasks">
      <div class="panel-head">
        <div>
          <h2>需要处理</h2>
          <span class="ink-muted">闸门、失败任务与逾期伏笔集中在这里</span>
        </div>
        <n-tag size="small" :bordered="false" type="warning">{{ commandTasks.length }}</n-tag>
      </div>
      <div class="command-task-grid">
        <article
          v-for="task in commandTasks"
          :key="task.key"
          class="command-task"
          :class="task.tone"
          role="group"
          tabindex="0"
          @click="task.run()"
          @keydown.enter.prevent="task.run()"
          @keydown.space.prevent="task.run()"
        >
          <span class="command-task-label">{{ task.label }}</span>
          <strong>{{ task.title }}</strong>
          <p>{{ task.detail }}</p>
          <n-button size="tiny" text @click.stop="task.run()">{{ task.actionLabel }}</n-button>
        </article>
      </div>
    </section>

    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-label">已归档章数</span>
        <strong>{{ archived }}</strong>
        <span class="ink-muted">/ {{ totalChapters }} 章</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">总字数</span>
        <strong>{{ (totalWords / 10000).toFixed(1) }} 万</strong>
        <span class="ink-muted">全项目 {{ totalWords.toLocaleString() }} 字</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">平均分</span>
        <strong>{{ store.activeProject?.averageScore ?? '—' }}</strong>
        <span class="ink-muted">门槛 {{ minScore }} / 150</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">未回收伏笔</span>
        <strong>{{ pendingForeshadows.length }}</strong>
        <span class="ink-muted">{{ overdueForeshadows.length }} 条逾期</span>
      </div>
    </div>

    <div class="panel-grid command-main-grid">
      <section class="panel command-chapters">
        <div class="panel-head">
          <div>
            <h2>章节推进</h2>
            <span class="ink-muted"
              >{{ chaptersDone }} 章已归档 · {{ chaptersDrafting }} 章有草稿 · 点行打开稿件台</span
            >
          </div>
          <n-button size="tiny" text @click="router.push(`/p/${projectId}/outline`)"
            >章卡表</n-button
          >
        </div>
        <div class="command-chapter-scroll">
          <table class="data-table command-chapter-table">
            <thead>
              <tr>
                <th>章</th>
                <th>标题</th>
                <th>状态</th>
                <th>字数</th>
                <th>评分</th>
                <th>阻断</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in chapterRows"
                :key="row.chapterNo"
                :class="{ 'is-next': row.chapterNo === nextChapter }"
                @click="openChapter(row.chapterNo)"
              >
                <td class="mono">#{{ String(row.chapterNo).padStart(3, '0') }}</td>
                <td>
                  {{ row.title || `第${row.chapterNo}章` }}
                  <span v-if="row.chapterNo === nextChapter" class="ink-chip">下一章</span>
                </td>
                <td>
                  <n-tag size="small" :bordered="false" :type="chapterStatusType(row.status)">{{
                    chapterStatusLabel(row.status)
                  }}</n-tag>
                </td>
                <td class="mono">{{ row.wordCount.toLocaleString() }}</td>
                <td
                  class="mono"
                  :class="{ 'ink-danger': row.score !== null && row.score < minScore }"
                >
                  {{ row.score ?? '—' }}
                </td>
                <td class="mono" :class="{ 'ink-danger': row.blockingCount > 0 }">
                  {{ row.blockingCount || '—' }}
                </td>
                <td>
                  <n-button
                    size="tiny"
                    text
                    :disabled="rowAction(row).disabled"
                    @click.stop="handleRow(row)"
                    >{{ rowAction(row).label }}</n-button
                  >
                </td>
              </tr>
              <tr v-if="chapterRows.length === 0">
                <td colspan="7" class="ink-muted">
                  还没有章卡；先在指挥台生成蓝图，或到章卡表新建本章。
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>最近 10 章评分</h2>
          <div class="page-actions">
            <span class="ink-muted">均分 {{ averageRecent ?? '—' }}</span>
            <n-button size="tiny" text @click="router.push(`/p/${projectId}/quality`)"
              >质量台</n-button
            >
          </div>
        </div>
        <div
          v-if="recentScores.length"
          class="score-chart"
          role="img"
          aria-label="最近 10 章评分柱状图"
        >
          <div class="score-plot">
            <div
              class="score-threshold"
              :style="{ bottom: `${chartPercent(minScore)}%` }"
              :title="`评分门槛 ${minScore}`"
            >
              <span>门槛 {{ minScore }}</span>
            </div>
            <button
              v-for="item in recentScores"
              :key="item.chapterNo"
              type="button"
              class="score-bar"
              :style="{ height: `${chartPercent(item.score)}%` }"
              :title="`第 ${item.chapterNo} 章：${item.score} 分 · ${item.words} 字`"
              @click="openChapter(item.chapterNo)"
            >
              <span>{{ item.score }}</span>
            </button>
          </div>
          <div class="score-axis">
            <button
              v-for="item in recentScores"
              :key="item.chapterNo"
              type="button"
              @click="openChapter(item.chapterNo)"
            >
              {{ item.chapterNo }}
            </button>
          </div>
        </div>
        <div v-else class="empty-panel">尚无已评分章节；完成 P4 评审后出现柱状图。</div>
      </section>
    </div>

    <section v-if="widgets.length" class="panel plugin-widget-panel">
      <div class="panel-head">
        <h2>插件看板</h2>
        <span class="ink-muted">command.widget · 只读统计</span>
      </div>
      <plugin-slot slot="command.widget" variant="cards" />
    </section>

    <div class="command-section-title">
      <div>
        <h2>高级 · 单章流水线</h2>
        <span class="ink-muted">需要逐阶段提交门控、回退或手工归档时使用</span>
      </div>
    </div>
    <pipeline-board
      :project-id="projectId"
      :archived-chapters="archived"
      :total-chapters="totalChapters"
      :show-checkpoint="false"
    />

    <section class="panel">
      <div class="panel-head">
        <h2>门控灯带</h2>
        <span class="ink-muted">一次展示全部阻塞项</span>
      </div>
      <gate-strip :chapter-no="nextChapter" />
    </section>

    <n-modal
      v-model:show="showGenerate"
      preset="card"
      :title="`生成第 ${generateChapterNo} 章`"
      class="generate-modal"
      :bordered="false"
      :mask-closable="false"
    >
      <div class="generate-summary">
        <div>
          <span>章节</span>
          <strong>第 {{ generateChapterNo }} 章 · {{ generateTargetTitle || '待生成章卡' }}</strong>
        </div>
        <div>
          <span>字数目标</span>
          <strong>{{ targetMin }}–{{ targetMax }} 字</strong>
        </div>
        <div>
          <span>评分门槛</span>
          <strong>{{ minScore }} / 150</strong>
        </div>
        <div>
          <span>自动修订</span>
          <strong>{{ autoReviseRounds }} 轮 · 共 {{ autoReviseRounds + 1 }} 次尝试</strong>
        </div>
        <div v-if="remainingBudgetYuan !== null">
          <span>项目剩余预算</span>
          <strong>¥{{ remainingBudgetYuan.toFixed(2) }}</strong>
        </div>
      </div>
      <p v-if="targetHasDraft" class="generate-warning">
        本章已有
        {{ targetWords.toLocaleString() }} 字草稿。重新生成会覆盖当前草稿；旧版本仍保留在修订历史。
      </p>
      <p class="panel-note">
        生成会依次执行 P0–P9。P3/P4 未通过不会归档，失败时保留当前阶段产物，可回稿件台继续编辑。
      </p>
      <div class="page-actions wrap">
        <n-button @click="showGenerate = false">取消</n-button>
        <n-button type="primary" :loading="generating" @click="confirmGenerate">开始生成</n-button>
      </div>
    </n-modal>

    <checkpoint-sample-modal
      v-model:show="showCheckpoint"
      :sample="checkpointSample"
      :loading="checkpointBusy"
      :disabled="operationBusy"
      @pass="passCheckpoint"
    />

    <n-modal
      v-model:show="showBlueprint"
      preset="card"
      title="G-B 蓝图编辑"
      class="blueprint-modal"
      :bordered="false"
    >
      <p class="ink-muted">
        直接修改 logline、人物、世界规则、卷结构与伏笔；保存后 digest 变化，需要重新接受。JSON
        字段必须完整。
      </p>
      <n-input
        v-model:value="blueprintJson"
        type="textarea"
        :autosize="{ minRows: 18, maxRows: 30 }"
        class="blueprint-editor"
      />
      <p v-if="blueprintError" class="panel-note" style="color: var(--ink-danger)">
        {{ blueprintError }}
      </p>
      <div class="page-actions wrap">
        <n-button @click="showBlueprint = false">取消</n-button>
        <n-button
          secondary
          :loading="blueprintLoading || blueprintSaving"
          :disabled="operationBusy"
          @click="saveAndRegenerate"
          >保存并保留修改重生成</n-button
        >
        <n-button
          type="primary"
          :loading="blueprintSaving"
          :disabled="operationBusy"
          @click="saveBlueprint"
          >保存蓝图</n-button
        >
      </div>
    </n-modal>
    <night-run-panel v-model:show="nightOpen" :project-id="projectId" />
  </section>
</template>
