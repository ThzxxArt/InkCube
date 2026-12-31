<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { NButton, NCheckbox, NInput, NModal, NSelect, NTag, useMessage } from 'naive-ui'
import type {
  BlueprintGateStatus,
  ChapterArchiveComparison,
  ChapterGenerateAttempt,
  ChapterGenerateReport,
  ChapterGenerateStopReason,
  ChapterIssue,
  ChapterPlanInput,
  ChapterRevisionDetail,
  ChapterRevisionStats,
  ChapterRevisionSummary,
  CheckpointStatus,
  HumanPolishAuditSummary,
  HumanPolishEdit,
  HumanPolishRejected,
  ModelActivity as ModelActivityEvent,
  ReviewDetail,
  WorldEntity,
} from '@inkcube/contract'
import {
  applyParagraphHunks,
  countChars,
  diffParagraphs,
  diffText,
  GROUP_MAX,
  inspectWordCount,
  MACHINE_MAX,
  resolveAnchor,
  resolveWordTarget,
  type ParagraphDiffHunk,
} from '@inkcube/domain'
import ManuscriptEditor from '@/components/ManuscriptEditor.vue'
import ModelActivity from '@/components/ModelActivity.vue'
import PluginSlot from '@/components/PluginSlot.vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import { useChapterStore } from '@/stores/chapter'
import { useGateStore } from '@/stores/gates'
import { contributionAppliesToStyle, usePluginStore } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'
import { useRuntimeStore } from '@/stores/runtime'
import { useSettingsStore } from '@/stores/settings'
import { useSyncStore } from '@/stores/sync'
import { useUiStore } from '@/stores/ui'
import { entityKindClass } from '@/utils/entity-kind'
import { friendlyError } from '@/utils/errors'
import { isChapterProgressFor } from '@/utils/chapter-progress'
import { formatLocalDateTime, formatLocalShortDateTime } from '@/utils/time-format'

const message = useMessage()
const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const projectStore = useProjectStore()
const runtimeStore = useRuntimeStore()
const chapterStore = useChapterStore()
const gateStore = useGateStore()
const pluginStore = usePluginStore()
const settingsStore = useSettingsStore()
const sync = useSyncStore()
const routeProjectId = computed(() => {
  const raw = route.params.projectId
  return typeof raw === 'string' ? raw : ''
})
const projectId = computed(() => routeProjectId.value || projectStore.activeProject?.id || '')
const chapterNo = computed(() => {
  const raw = Array.isArray(route.params.chapterNo)
    ? route.params.chapterNo[0]
    : route.params.chapterNo
  const value = Number(raw ?? 1)
  return Number.isInteger(value) && value >= 1 && value <= 100_000 ? value : 1
})

interface ChapterContext {
  projectId: string
  chapterNo: number
}

function chapterContext(): ChapterContext {
  return { projectId: projectId.value, chapterNo: chapterNo.value }
}

let disposed = false

function isContextCurrent(context: ChapterContext): boolean {
  return (
    !disposed &&
    Boolean(context.projectId) &&
    projectId.value === context.projectId &&
    chapterNo.value === context.chapterNo
  )
}

let stageToken = 0
const text = ref('')
const plan = ref<ChapterPlanInput | null>(null)
const chapterRows = ref<Array<{ chapterNo: number; title: string; status: string }>>([])
const chapterOptions = computed(() => {
  const map = new Map<number, { label: string; value: number }>()
  for (const row of chapterRows.value) {
    map.set(row.chapterNo, {
      label: `第${row.chapterNo}章 ${row.title}${row.status === 'done' ? ' · 已归档' : ''}`,
      value: row.chapterNo,
    })
  }
  if (!map.has(chapterNo.value)) {
    map.set(chapterNo.value, {
      label: `第${chapterNo.value}章 当前章${
        chapterStore.current?.status === 'done' ? ' · 已归档' : ''
      }`,
      value: chapterNo.value,
    })
  }
  const next = Math.max(1, (projectStore.activeProject?.archivedChapters ?? 0) + 1)
  if (next <= (projectStore.activeProject?.totalChapters ?? next) && !map.has(next)) {
    map.set(next, { label: `第${next}章 下一章`, value: next })
  }
  return [...map.values()].sort((left, right) => left.value - right.value)
})
const issues = ref<ChapterIssue[]>([])
const reviewDetail = ref<ReviewDetail | null>(null)
const comparison = ref<ChapterArchiveComparison | null>(null)
const involved = ref<WorldEntity[]>([])
const revisions = ref<ChapterRevisionSummary[]>([])
const selectedRevision = ref<string | null>(null)
const revisionDetail = ref<ChapterRevisionDetail | null>(null)
const showRevision = ref(false)
const revisionBusy = ref(false)
const chars = computed(() => countChars(text.value))
const status = computed(() => chapterStore.current?.status ?? 'idle')
const pipelineStage = ref('')
const isDone = computed(() => status.value === 'done')
const currentStage = computed(() => pipelineStage.value || status.value)
const needsReReview = computed(() => currentStage.value === 'P5')
const canEnterP6 = computed(() => ['P4', 'P6'].includes(currentStage.value))
const canSyncP7 = computed(() => ['P6', 'P7'].includes(currentStage.value))
const canFinalizeP8 = computed(() => ['P7', 'P8'].includes(currentStage.value))
const stageGuidance = computed(() => {
  switch (currentStage.value) {
    case 'P3':
      return '请先运行 P4 评审，再进入 P6 一致性校验与 P7 账本同步'
    case 'P5':
      return 'P5 修订后正文已变化：请先重新评审 P4，再运行 P6 一致性校验与 P7 账本同步'
    case 'P6':
      return 'P6 通过后请同步 P7 账本，再定稿 P8'
    case 'P7':
      return 'P7 已通过：可定稿 P8 并归档'
    default:
      return ''
  }
})
const title = computed(
  () => plan.value?.title || chapterStore.current?.title || `第${chapterNo.value}章`,
)
// 章卡目标只有 manual 才是本章合同；自动卡/旧卡跟随项目设置，
// 避免模型把 2200–3200 缩成 2600–3000 后覆盖设置页。
const wordTarget = computed(() =>
  resolveWordTarget(plan.value, projectStore.detail ?? { wordsMin: 2600, wordsMax: 3400 }),
)
const targetMin = computed(() => wordTarget.value.min)
const targetMax = computed(() => wordTarget.value.max)
const ready = ref(false)
const showDiff = ref(false)
const generating = ref(false)
const generationProgress = ref('')
const generationLog = ref<string[]>([])
const generationAttempts = ref<ChapterGenerateAttempt[]>([])
const generationStopReason = ref<ChapterGenerateStopReason | null>(null)
const generationReport = ref<ChapterGenerateReport | null>(null)
const checkpoint = ref<CheckpointStatus | null>(null)
const blueprintGate = ref<BlueprintGateStatus | null>(null)
const modelActivity = ref<ModelActivityEvent | null>(null)
const PIPELINE_STAGES = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'] as const
const currentStageProgress = computed(() => sync.progressFor(projectId.value, chapterNo.value))
const runningPipeline = computed(() => {
  const running = Object.values(sync.pipelineByChapter)
    .filter((event) => event.projectId === projectId.value && event.status === 'running')
    // 超过 TTL 的 running 事件不能继续显示为“远程生成中”。
    .filter((event) => sync.progressFor(event.projectId, event.chapterNo)?.status === 'running')
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
  return running[0] ?? null
})
let unsubscribeActivity: (() => void) | undefined
let generationPoll: ReturnType<typeof setInterval> | undefined
let generationStateToken = 0
const generationStateRunning = ref(false)
const submitting = ref(false)
let submitToken = 0
const stageBusy = ref<
  'review' | 'revise' | 'polish' | 'check' | 'semantic' | 'ledger' | 'finalize' | ''
>('')
const stageMessage = ref('')
const stageRunning = computed(
  () => Boolean(stageBusy.value) && currentStageProgress.value?.status === 'running',
)
const pipelineRunning = computed(() => currentStageProgress.value?.status === 'running')
// 同一本书的后台任务会持有项目级写锁；单章生成/阶段只锁本章，
// 编辑其他章节仍可安全保存草稿；夜航/蓝图会跨章写入，编辑器一律只读。
const projectOperationBusy = computed(() => {
  if (!projectId.value) return false
  const operation = runtimeStore.operationForProject(projectId.value)
  if (!operation) return sync.isBusy(projectId.value)
  if (operation.kind === 'nightrun' || operation.kind === 'blueprint') return true
  return operation.chapterNo === undefined || operation.chapterNo === chapterNo.value
})
const operationBusy = computed(
  () =>
    generating.value ||
    Boolean(stageBusy.value) ||
    pipelineRunning.value ||
    projectOperationBusy.value,
)
function canRunStage(): boolean {
  return Boolean(
    window.ink &&
    projectId.value &&
    ready.value &&
    !disposed &&
    !isDone.value &&
    !operationBusy.value,
  )
}
const totalChapters = computed(() =>
  Math.max(1, projectStore.activeProject?.totalChapters ?? chapterNo.value),
)
const hasNextChapter = computed(() => chapterNo.value < totalChapters.value)
const generationNextChapter = computed(() =>
  Math.min(totalChapters.value, (generationReport.value?.chapterNo ?? chapterNo.value) + 1),
)
const canContinueAfterGeneration = computed(
  () =>
    generationReport.value?.archived === true &&
    generationNextChapter.value > (generationReport.value?.chapterNo ?? chapterNo.value),
)
const hasText = computed(() => chars.value > 0)
const minScore = computed(() => projectStore.detail?.minScore ?? 120)
const autoReviseRounds = computed(() => settingsStore.appSettings.autoReviseRounds)
const generationBlockedReason = computed(() => {
  if (blueprintGate.value?.pending) return 'G-B 蓝图待确认：请先在指挥台接受蓝图'
  if (checkpoint.value?.pending) {
    return `G-C 待确认：第 ${checkpoint.value.chapterNo ?? '?'} 章归档抽查未通过`
  }
  return ''
})
const generationHint = computed(
  () =>
    `目标 ${targetMin.value}–${targetMax.value} 字 · 门槛 ${minScore.value} · 自动修订 ${autoReviseRounds.value} 轮`,
)
const remotePipeline = computed(() => {
  const event = runningPipeline.value
  if (!event || event.chapterNo === chapterNo.value) return null
  return event
})
const activityStages = computed<Record<string, 'running' | 'passed' | 'failed' | 'cancelled'>>(
  () => {
    const progress = currentStageProgress.value
    if (!progress) return {}
    const statuses: Record<string, 'running' | 'passed' | 'failed' | 'cancelled'> = {}
    if (progress.stage === 'done') {
      for (const stage of PIPELINE_STAGES) statuses[stage] = 'passed'
      return statuses
    }
    const index = PIPELINE_STAGES.indexOf(progress.stage as (typeof PIPELINE_STAGES)[number])
    for (let cursor = 0; cursor < index; cursor += 1) statuses[PIPELINE_STAGES[cursor]!] = 'passed'
    statuses[progress.stage] = progress.status
    return statuses
  },
)
const suggestionHunks = ref<ParagraphDiffHunk[]>([])
const suggestionAccepted = ref<boolean[]>([])
const showSuggestion = ref(false)
const suggestionApplying = ref(false)
const showPolish = ref(false)
const polishEdits = ref<HumanPolishEdit[]>([])
const polishAccepted = ref<boolean[]>([])
const polishRejected = ref<HumanPolishRejected[]>([])
const polishBefore = ref<HumanPolishAuditSummary | null>(null)
const polishAfter = ref<HumanPolishAuditSummary | null>(null)
const polishApplying = ref(false)
const showReject = ref(false)
const rejectReason = ref('')
const rejecting = ref(false)
const showSnapshot = ref(false)
const snapshotName = ref('')
const snapshotBusy = ref(false)
const showReopen = ref(false)
const reopenReason = ref('')
const reopening = ref(false)
const showExempt = ref(false)
const exemptTarget = ref<ChapterIssue | null>(null)
const exemptReason = ref('')
const exempting = ref(false)
const revisionStats = ref<ChapterRevisionStats>({ manual: 0, auto: 0, total: 0 })
const saveState = ref<'saved' | 'saving' | 'error'>('saved')
const saveError = ref('')
const editorRef = ref<{ scrollToQuote(quote: string): boolean } | null>(null)
const editorProviders = computed(() => pluginStore.forSlot('editor.provider'))
const manuscriptPluginEntries = computed(() =>
  pluginStore
    .forSlot('manuscript.right.tab')
    .filter((entry) => contributionAppliesToStyle(entry, projectStore.activeProject?.stylePack)),
)
const plainEditor = ref(false)
const revisionOptions = computed(() =>
  revisions.value.map((revision) => ({
    label: `${revision.kind} · ${revision.actor} · ${formatLocalShortDateTime(revision.createdAt)}`,
    value: revision.id,
  })),
)
const acceptedChanges = computed(
  () =>
    suggestionHunks.value.filter((hunk, index) => hunk.changed && suggestionAccepted.value[index])
      .length,
)
const changedHunks = computed(() =>
  suggestionHunks.value.map((hunk, index) => ({ hunk, index })).filter((item) => item.hunk.changed),
)
const selectedPolishEdits = computed(() =>
  polishEdits.value.filter((_, index) => polishAccepted.value[index]),
)
const suggestionText = computed(() =>
  suggestionHunks.value.length
    ? applyParagraphHunks(suggestionHunks.value, suggestionAccepted.value)
    : '',
)
const suggestionWordState = computed(() => {
  if (!suggestionText.value) return null
  return inspectWordCount(suggestionText.value, wordTarget.value)
})
const diffOps = computed(() => diffText(chapterStore.current?.text ?? '', text.value))
const beats = computed(() => plan.value?.beats ?? [])
const hook = computed(() => plan.value?.hook ?? '')
// 人工阶段启动前会先落盘；任务一旦运行，项目写锁会让编辑器只读。
// 编辑器只读由 operationBusy 统一控制。
const canEdit = computed(
  () =>
    ready.value &&
    loadedProjectId === projectId.value &&
    loadedChapterNo === chapterNo.value &&
    !isDone.value &&
    !generating.value &&
    !pipelineRunning.value &&
    !projectOperationBusy.value,
)
const dirty = computed(() => text.value !== (chapterStore.current?.text ?? ''))
const targetInspection = computed(() => inspectWordCount(chars.value, wordTarget.value))
const targetProgress = computed(() => {
  const max = Math.max(1, targetInspection.value.allowedMax)
  return Math.min(100, Math.round((chars.value / max) * 100))
})
const targetMinPercent = computed(() =>
  Math.min(
    100,
    Math.round((targetInspection.value.min / Math.max(1, targetInspection.value.allowedMax)) * 100),
  ),
)
const targetState = computed(() => {
  if (chars.value === 0) return 'idle'
  return targetInspection.value.gateState === 'ok'
    ? targetInspection.value.state === 'ok'
      ? 'ok'
      : 'tolerance'
    : targetInspection.value.gateState
})
const targetMessage = computed(() => {
  const inspection = targetInspection.value
  if (inspection.chars < inspection.min) {
    return `低于目标 ${inspection.distance} 字${inspection.gateState === 'ok' ? '（门控容差内）' : ' · 会被 PG-03 阻断'}`
  }
  if (inspection.chars > inspection.max) {
    return `超出目标 ${inspection.distance} 字${inspection.gateState === 'ok' ? '（门控容差内）' : ' · 会被 PG-03 阻断'}`
  }
  return '在目标区间内'
})
const reviewTagType = computed(() => {
  if (!reviewDetail.value) return 'default'
  if (reviewDetail.value.stale) return 'warning'
  return reviewDetail.value.pass ? 'success' : 'error'
})
const reviewStateLabel = computed(() => {
  const review = reviewDetail.value
  if (!review) return '尚无 P4 评审'
  if (review.stale) return '正文已改，评分失效'
  return review.pass ? '分数达标' : '分数未达标'
})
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
const focusMode = ref(false)
let drawerBeforeFocus: boolean | null = null
const activeOperation = computed(() => runtimeStore.operationForProject(projectId.value))
const operationNotice = computed(() => {
  const operation = activeOperation.value
  if (!operation) {
    if (generating.value) return '流程运行中：AI 正在生成本章；正文暂时只读。'
    if (pipelineRunning.value) {
      const progress = currentStageProgress.value
      return `流程运行中：第 ${chapterNo.value} 章 ${progress?.stage ?? ''}${
        progress?.message ? ` · ${progress.message}` : ''
      }；正文暂时只读。`
    }
    if (stageBusy.value) return `流程运行中：${stageMessage.value || '阶段任务'}；正文暂时只读。`
    return ''
  }
  if (operation.kind === 'nightrun') return '夜航正在后台运行；本书正文暂时只读。'
  if (operation.kind === 'blueprint') return '蓝图正在生成；本书正文暂时只读。'
  if (operation.chapterNo === chapterNo.value) {
    return `流程运行中：第 ${operation.chapterNo} 章正在${operation.label}；本章正文暂时只读。`
  }
  if (operation.chapterNo) {
    return `第 ${operation.chapterNo} 章正在${operation.label}；本章仍可编辑与保存。`
  }
  return `${operation.label}正在运行；本书正文暂时只读。`
})
const remoteNotice = computed(() => {
  const event = remotePipeline.value
  if (event) {
    return `第 ${event.chapterNo} 章正在生成 · ${event.stage}${event.message ? ` · ${event.message}` : ''}`
  }
  return operationNotice.value
})
const remoteFollowChapter = computed(() => {
  if (remotePipeline.value) return remotePipeline.value.chapterNo
  const operation = activeOperation.value
  return operation?.chapterNo && operation.chapterNo !== chapterNo.value
    ? operation.chapterNo
    : null
})
const previousChapter = computed(() => Math.max(1, chapterNo.value - 1))
const nextChapter = computed(() =>
  Math.min(projectStore.activeProject?.totalChapters ?? chapterNo.value, chapterNo.value + 1),
)
let autosave: ReturnType<typeof setTimeout> | undefined
let autosaveDeadline: ReturnType<typeof setTimeout> | undefined
let firstDirtyAt = 0
/** 保存响应返回时若编辑器已有新输入，阻止 current watcher 回滚文本。 */
let suppressCurrentSync = false
/** 当前编辑器内容对应的项目/章节与最近一次服务端基线，用于安全判断脏稿与切换保存目标。 */
let loadedProjectId = ''
let loadedChapterNo = 0
let loadedBaseText = ''
let chapterLoadToken = 0
let refreshReadToken = 0

let ancillaryToken = 0
async function refreshAncillary(): Promise<void> {
  if (!window.ink || !projectId.value || disposed) return
  const token = ++ancillaryToken
  const targetProject = projectId.value
  const targetChapter = chapterNo.value
  const results = await Promise.allSettled([
    // outline.plan 是只读通道，不能被项目写锁挡住；否则流水线运行期间
    // 章卡会被“保留旧值”，首次进入时就是空白且之后可能再也补不回来。
    window.ink.outline.plan(targetProject, targetChapter),
    window.ink.chapter.issues(targetProject, targetChapter),
    window.ink.chapter.compare(targetProject, targetChapter),
    window.ink.worldbook.involved(targetProject, targetChapter),
    window.ink.chapter.revisionStats(targetProject, targetChapter),
    window.ink.outline.list(targetProject),
    window.ink.quality.detail(targetProject, targetChapter),
    window.ink.checkpoint.status(targetProject),
    window.ink.blueprint.gate(targetProject),
    window.ink.pipeline.status(targetProject, targetChapter),
  ])
  if (
    disposed ||
    token !== ancillaryToken ||
    projectId.value !== targetProject ||
    chapterNo.value !== targetChapter
  ) {
    return
  }
  // 单项读取失败时保留旧值，不能因为 compare/统计失败把章卡和评分一起清空。
  const [
    nextPlan,
    nextIssues,
    nextComparison,
    nextInvolved,
    nextStats,
    nextOutline,
    nextReview,
    nextCheckpoint,
    nextBlueprint,
    nextPipeline,
  ] = results
  if (nextPlan?.status === 'fulfilled' && nextPlan.value) plan.value = nextPlan.value
  if (nextIssues?.status === 'fulfilled') issues.value = nextIssues.value
  if (nextComparison?.status === 'fulfilled') comparison.value = nextComparison.value
  if (nextInvolved?.status === 'fulfilled') involved.value = nextInvolved.value
  if (nextStats?.status === 'fulfilled') revisionStats.value = nextStats.value
  if (nextOutline?.status === 'fulfilled') {
    chapterRows.value = (nextOutline.value ?? []).map((row) => ({
      chapterNo: row.chapterNo,
      title: row.title,
      status: row.status,
    }))
  }
  if (nextReview?.status === 'fulfilled') reviewDetail.value = nextReview.value
  if (nextCheckpoint?.status === 'fulfilled') checkpoint.value = nextCheckpoint.value
  if (nextBlueprint?.status === 'fulfilled') blueprintGate.value = nextBlueprint.value
  pipelineStage.value =
    nextPipeline?.status === 'fulfilled' ? (nextPipeline.value?.stage ?? '') : ''
  try {
    await loadRevisions()
  } catch {
    // 版本列表失败不影响章卡/评分/批注的可用性。
  }
}

async function goChapter(target: number): Promise<void> {
  if (!projectId.value || target === chapterNo.value) return
  const targetProject = projectId.value
  const fromChapter = chapterNo.value
  if (dirty.value && canEdit.value) {
    const saved = await save()
    if (!saved) {
      message.error('保存失败，已取消章节切换；请重试或先复制正文')
      return
    }
  }
  if (projectId.value !== targetProject || chapterNo.value !== fromChapter) return
  void router.push(`/p/${targetProject}/manuscript/${target}`)
}

async function saveChapter(saveChapterNo: number): Promise<void> {
  if (!projectId.value || !canEdit.value) return
  if (!Number.isInteger(saveChapterNo) || saveChapterNo < 1) return
  const targetProject = projectId.value
  const targetChapter = saveChapterNo
  if (!ready.value || loadedProjectId !== targetProject || loadedChapterNo !== targetChapter) {
    return
  }
  if (autosave) clearTimeout(autosave)
  if (autosaveDeadline) clearTimeout(autosaveDeadline)
  autosave = undefined
  autosaveDeadline = undefined
  firstDirtyAt = 0
  saveState.value = 'saving'
  saveError.value = ''
  const submitted = text.value
  const saved = await chapterStore.save(targetProject, targetChapter, submitted)
  // 保存期间切项目/切章：旧响应只能留在旧章，不能污染新章状态，也不能写回新章 store。
  if (projectId.value !== targetProject || chapterNo.value !== targetChapter) return
  if (saved) {
    // 服务端快照必须写回 current 以刷新 dirty/hash；但若保存期间用户继续输入，
    // 先挂起 current watcher，避免把编辑器回滚到较旧的快照。
    suppressCurrentSync = true
    chapterStore.current = saved
    loadedProjectId = targetProject
    loadedChapterNo = targetChapter
    loadedBaseText = saved.text
    await nextTick()
    suppressCurrentSync = false
    if (projectId.value !== targetProject || chapterNo.value !== targetChapter) return
    saveState.value = 'saved'
    try {
      await loadRevisions(targetChapter)
      if (projectId.value !== targetProject || chapterNo.value !== targetChapter) return
      if (window.ink) {
        const nextComparison = await window.ink.chapter.compare(targetProject, targetChapter)
        if (projectId.value === targetProject && chapterNo.value === targetChapter) {
          comparison.value = nextComparison
        }
      }
    } catch {
      // 草稿已经落盘；版本列表/diff 读取失败不应该把保存误报为失败。
    }
  } else {
    saveState.value = 'error'
    saveError.value = chapterStore.error ?? '保存失败'
  }
}

async function save(): Promise<boolean> {
  await saveChapter(chapterNo.value)
  return saveState.value !== 'error'
}

async function saveWithFeedback(): Promise<void> {
  if (isDone.value) {
    message.info('已归档章只读；请先重开')
    return
  }
  if (!canEdit.value) {
    message.warning('当前章节正在运行或只读；请等待完成后再保存')
    return
  }
  const saved = await save()
  if (saved) message.success('草稿已保存')
  else message.error(saveError.value || '保存失败')
}

function toggleFocusMode(): void {
  focusMode.value = !focusMode.value
  if (focusMode.value) {
    drawerBeforeFocus = ui.drawerOpen
    ui.drawerOpen = false
  } else if (drawerBeforeFocus !== null) {
    ui.drawerOpen = drawerBeforeFocus
    drawerBeforeFocus = null
  }
}

async function saveIfDirty(): Promise<boolean> {
  if (!projectId.value || !canEdit.value) return true
  const current = chapterStore.current?.text ?? ''
  if (text.value !== current) await save()
  if (saveState.value === 'error') {
    message.error(saveError.value || '保存失败，已取消当前操作')
    return false
  }
  return true
}

function flushAutosave(): void {
  if (!projectId.value || !canEdit.value) return
  if (autosave) clearTimeout(autosave)
  if (autosaveDeadline) clearTimeout(autosaveDeadline)
  autosave = undefined
  autosaveDeadline = undefined
  firstDirtyAt = 0
  void save()
}

async function submit(): Promise<void> {
  if (!canRunStage() || submitting.value) return
  if (!hasText.value) {
    message.warning('正文为空：先生成或粘贴正文，再提交 P4 门控')
    return
  }
  const context = chapterContext()
  const token = ++submitToken
  submitting.value = true
  try {
    if (!(await saveIfDirty())) return
    if (!isContextCurrent(context) || token !== submitToken) return
    const submittedText = text.value
    const brief = await window.ink.pipeline.brief(context.projectId, 'P4')
    if (!isContextCurrent(context) || token !== submitToken) return
    const report = await window.ink.pipeline.submit(
      context.projectId,
      'P4',
      { text: submittedText, chapterNo: context.chapterNo, briefDigest: brief.digest },
      crypto.randomUUID(),
    )
    if (!isContextCurrent(context) || token !== submitToken) return
    gateStore.applyReport(report)
    message[report.pass ? 'success' : 'warning'](
      report.pass ? 'P4 门控通过' : `P4 阻断 ${report.blocking.length} 项`,
    )
    await chapterStore.load(context.projectId, context.chapterNo)
    if (token === submitToken) await refreshAncillary()
  } catch (error) {
    if (isContextCurrent(context) && token === submitToken) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === submitToken) submitting.value = false
  }
}

async function review(): Promise<void> {
  if (!canRunStage()) return
  if (!hasText.value) {
    message.warning('正文为空：先生成或粘贴正文，再运行 P4 评审')
    return
  }
  const context = chapterContext()
  const token = ++stageToken
  stageBusy.value = 'review'
  stageMessage.value = 'P4 评审中…'
  try {
    if (!(await saveIfDirty())) return
    if (!isContextCurrent(context)) return
    const result = await window.ink.chapter.review(context.projectId, context.chapterNo, {})
    if (token !== stageToken || !isContextCurrent(context)) return
    gateStore.applyReport(result.report)
    stageMessage.value = `P4 评审 ${result.total} 分 · ${result.issues} 条 issue · ${result.report.pass ? '门控通过' : `阻断 ${result.report.blocking.length} 项`}`
    message[result.report.pass ? 'success' : 'warning'](stageMessage.value)
    await chapterStore.load(context.projectId, context.chapterNo)
    await refreshAncillary()
  } catch (error) {
    if (token === stageToken && isContextCurrent(context)) {
      stageMessage.value = ''
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === stageToken) stageBusy.value = ''
  }
}

async function revise(): Promise<void> {
  if (!canRunStage()) return
  if (!hasText.value) {
    message.warning('正文为空：先生成或粘贴正文，再运行 P5 修订')
    return
  }
  const context = chapterContext()
  const token = ++stageToken
  stageBusy.value = 'revise'
  stageMessage.value = 'P5 生成修订建议中…'
  try {
    if (!(await saveIfDirty())) return
    if (!isContextCurrent(context)) return
    const original = text.value
    const result = await window.ink.chapter.suggest(context.projectId, context.chapterNo, {})
    if (token !== stageToken || !isContextCurrent(context)) return
    suggestionHunks.value = diffParagraphs(original, result.text)
    suggestionAccepted.value = suggestionHunks.value.map(() => true)
    showSuggestion.value = true
    stageMessage.value = `P5 建议已生成 · 处理 ${result.issues} 条 issue · 待逐段确认`
  } catch (error) {
    if (token === stageToken && isContextCurrent(context)) {
      stageMessage.value = ''
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === stageToken) stageBusy.value = ''
  }
}

async function humanPolish(): Promise<void> {
  if (!canRunStage()) return
  if (!hasText.value) {
    message.warning('正文为空：先生成或粘贴正文，再运行去 AI 味精修')
    return
  }
  const context = chapterContext()
  const token = ++stageToken
  stageBusy.value = 'polish'
  stageMessage.value = 'P5 生成去 AI 味修改对中…'
  try {
    if (!(await saveIfDirty())) return
    if (!isContextCurrent(context)) return
    const result = await window.ink.chapter.humanPolish(context.projectId, context.chapterNo, {})
    if (token !== stageToken || !isContextCurrent(context)) return
    polishBefore.value = result.before
    polishAfter.value = result.after
    polishEdits.value = result.edits
    polishAccepted.value = result.edits.map(() => true)
    polishRejected.value = result.rejected
    if (result.edits.length === 0) {
      stageMessage.value = result.rejected.length
        ? `去 AI 味精修未找到可安全定位的修改对（忽略 ${result.rejected.length} 条）`
        : '去 AI 味精修未发现需要定点修改的问题'
      message[result.rejected.length ? 'warning' : 'info'](stageMessage.value)
      return
    }
    showPolish.value = true
    stageMessage.value = `去 AI 味精修生成 ${result.edits.length} 处建议 · 待逐条确认`
  } catch (error) {
    if (token === stageToken && isContextCurrent(context)) {
      stageMessage.value = ''
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === stageToken) stageBusy.value = ''
  }
}

async function acceptPolish(): Promise<void> {
  if (!canRunStage() || polishApplying.value) return
  const selected = selectedPolishEdits.value
  if (selected.length === 0) {
    message.warning('至少接受一处修改，或取消关闭')
    return
  }
  polishApplying.value = true
  const context = chapterContext()
  try {
    const result = await window.ink.chapter.applyHumanPolish(
      context.projectId,
      context.chapterNo,
      selected,
    )
    if (!isContextCurrent(context)) return
    text.value = result.text
    await chapterStore.load(context.projectId, context.chapterNo)
    await refreshAncillary()
    showPolish.value = false
    stageMessage.value = `去 AI 味精修已应用 ${result.applied} 处修改 · 请先重新评审 P4，再进入 P6 / P7`
    message.success('去 AI 味修改已写入草稿；请先重新评审 P4')
    if (result.rejected.length > 0) {
      message.warning(`另有 ${result.rejected.length} 条修改因原文变化被忽略`)
    }
  } catch (error) {
    if (isContextCurrent(context)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (isContextCurrent(context)) polishApplying.value = false
  }
}

async function loadRevisions(revisionChapterNo = chapterNo.value): Promise<void> {
  if (!window.ink || !projectId.value) return
  const context = chapterContext()
  const rows = await window.ink.chapter.revisions(context.projectId, revisionChapterNo)
  if (!isContextCurrent(context) || revisionChapterNo !== chapterNo.value) return
  revisions.value = rows
  if (!revisions.value.some((revision) => revision.id === selectedRevision.value)) {
    selectedRevision.value = revisions.value[0]?.id ?? null
  }
}

async function openRevision(): Promise<void> {
  if (!window.ink || !projectId.value || !selectedRevision.value) return
  const context = chapterContext()
  const revisionId = selectedRevision.value
  revisionBusy.value = true
  try {
    const detail = await window.ink.chapter.revisionContent(
      context.projectId,
      context.chapterNo,
      revisionId,
    )
    if (!isContextCurrent(context) || selectedRevision.value !== revisionId) return
    revisionDetail.value = detail
    showRevision.value = true
  } catch (error) {
    if (isContextCurrent(context)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (isContextCurrent(context)) revisionBusy.value = false
  }
}

function applyRevisionToEditor(): void {
  if (!revisionDetail.value) return
  if (isDone.value) {
    message.warning('已归档章只读；请先重开')
    return
  }
  text.value = revisionDetail.value.content
  showRevision.value = false
  stageMessage.value = '历史版本已载入编辑器；保存后写入新 revision'
}

async function restoreRevision(): Promise<void> {
  if (!window.ink || !projectId.value || !selectedRevision.value) return
  const context = chapterContext()
  const revisionId = selectedRevision.value
  try {
    const snapshot = await window.ink.chapter.restoreRevision(
      context.projectId,
      context.chapterNo,
      {
        revisionId,
        reason: '稿件台从历史版本恢复',
      },
    )
    if (!isContextCurrent(context) || selectedRevision.value !== revisionId) return
    text.value = snapshot.text
    await chapterStore.load(context.projectId, context.chapterNo)
    await refreshAncillary()
    showRevision.value = false
    message.success('已恢复历史版本并记录 rollback revision')
  } catch (error) {
    if (isContextCurrent(context)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }
}

function locateIssue(issue: ChapterIssue): void {
  const anchor = issue.anchor
  if (!anchor) {
    message.warning('该条问题没有可定位的正文锚点')
    return
  }
  const resolved = resolveAnchor(text.value, anchor)
  const scrolled = editorRef.value?.scrollToQuote(anchor.quote) ?? false
  if (resolved.valid && scrolled) return
  if (!resolved.valid && scrolled) {
    message.warning('原锚点已失效，已在正文中按引文重新定位')
    return
  }
  if (resolved.valid) {
    message.info(
      plainEditor.value
        ? '锚点在正文中有效；纯文本编辑器无法自动滚动，请手动查找引文'
        : '锚点在正文中有效，但编辑器未能自动滚动；请手动查找引文',
    )
    return
  }
  message.warning('锚点失效：正文中已找不到引文，请人工核对')
}

function focusIssues(): void {
  const panel =
    document.querySelector<HTMLElement>('.manuscript-right') ??
    document.querySelector<HTMLElement>('.stage-toolbar')
  panel?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function anchorState(issue: ChapterIssue): '有效' | '失效' | '无锚点' {
  if (!issue.anchor) return '无锚点'
  return resolveAnchor(text.value, issue.anchor).valid ? '有效' : '失效'
}

function openExempt(issue: ChapterIssue): void {
  exemptTarget.value = issue
  exemptReason.value = ''
  showExempt.value = true
}

async function confirmExempt(): Promise<void> {
  if (
    !window.ink ||
    !projectId.value ||
    !exemptTarget.value ||
    exempting.value ||
    operationBusy.value
  )
    return
  if (exemptReason.value.trim().length < 10) {
    message.warning('豁免理由至少 10 个字')
    return
  }
  exempting.value = true
  const context = chapterContext()
  const target = exemptTarget.value
  try {
    await window.ink.chapter.exempt(context.projectId, {
      chapterNo: context.chapterNo,
      code: target.code,
      reason: exemptReason.value.trim(),
    })
    if (!isContextCurrent(context)) return
    showExempt.value = false
    await refreshAncillary()
    message.success('已记录单条豁免；下次提交时生效并计入审计')
  } catch (error) {
    if (isContextCurrent(context)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (isContextCurrent(context)) exempting.value = false
  }
}

function openSnapshot(): void {
  if (!selectedRevision.value) {
    message.warning('当前章节还没有可快照的版本')
    return
  }
  snapshotName.value = `第${chapterNo.value}章快照`
  showSnapshot.value = true
}

async function saveSnapshot(): Promise<void> {
  if (
    !window.ink ||
    !projectId.value ||
    !selectedRevision.value ||
    snapshotBusy.value ||
    operationBusy.value
  )
    return
  snapshotBusy.value = true
  const context = chapterContext()
  const revisionId = selectedRevision.value
  try {
    const file = await window.ink.chapter.snapshot(
      context.projectId,
      context.chapterNo,
      revisionId,
      snapshotName.value,
    )
    if (!isContextCurrent(context)) return
    showSnapshot.value = false
    message.success(`快照已保存：${file.name}`)
  } catch (error) {
    if (isContextCurrent(context)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (isContextCurrent(context)) snapshotBusy.value = false
  }
}

async function acceptSuggestion(): Promise<void> {
  if (!canRunStage() || suggestionApplying.value) return
  if (acceptedChanges.value === 0) {
    message.warning('至少接受一个修改段落，或全部拒绝')
    return
  }
  suggestionApplying.value = true
  const context = chapterContext()
  try {
    const textValue = applyParagraphHunks(suggestionHunks.value, suggestionAccepted.value)
    const snapshot = await window.ink.chapter.applyRevision(
      context.projectId,
      context.chapterNo,
      textValue,
    )
    if (!isContextCurrent(context)) return
    text.value = snapshot.text
    await chapterStore.load(context.projectId, context.chapterNo)
    await refreshAncillary()
    showSuggestion.value = false
    stageMessage.value = `P5 已接受 ${acceptedChanges.value} 段修订 · 请先重新评审 P4，再进入 P6 / P7`
    message.success('修订建议已写入草稿；请先重新评审 P4')
  } catch (error) {
    if (isContextCurrent(context)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (isContextCurrent(context)) suggestionApplying.value = false
  }
}

function rejectSuggestion(): void {
  rejectReason.value = ''
  showReject.value = true
}

async function confirmReject(): Promise<void> {
  if (!window.ink || !projectId.value || rejecting.value || operationBusy.value) return
  if (rejectReason.value.trim().length < 5) {
    message.warning('拒绝理由至少 5 个字')
    return
  }
  rejecting.value = true
  const context = chapterContext()
  try {
    await window.ink.chapter.rejectSuggestion(
      context.projectId,
      context.chapterNo,
      rejectReason.value.trim(),
    )
    if (!isContextCurrent(context)) return
    showReject.value = false
    showSuggestion.value = false
    stageMessage.value = 'P5 修订建议已全部拒绝，正文未改动'
    message.info('已保留原文并记录拒绝理由')
    await refreshAncillary()
  } catch (error) {
    if (isContextCurrent(context)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (isContextCurrent(context)) rejecting.value = false
  }
}

async function check(): Promise<void> {
  if (!canRunStage()) return
  if (!hasText.value) {
    message.warning('正文为空：先生成或粘贴正文，再运行 P6 一致性校验')
    return
  }
  const context = chapterContext()
  const token = ++stageToken
  stageBusy.value = 'check'
  stageMessage.value = 'P6 一致性校验中…'
  try {
    if (!(await saveIfDirty())) return
    if (!isContextCurrent(context)) return
    const report = await window.ink.chapter.check(context.projectId, context.chapterNo)
    if (token !== stageToken || !isContextCurrent(context)) return
    gateStore.applyReport(report)
    stageMessage.value = report.pass ? 'P6 通过' : `P6 阻断 ${report.blocking.length} 项`
    message[report.pass ? 'success' : 'warning'](stageMessage.value)
    await chapterStore.load(context.projectId, context.chapterNo)
    await refreshAncillary()
  } catch (error) {
    if (token === stageToken && isContextCurrent(context)) {
      stageMessage.value = ''
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === stageToken) stageBusy.value = ''
  }
}

async function semanticCheck(): Promise<void> {
  if (!canRunStage()) return
  if (!hasText.value) {
    message.warning('正文为空：先生成或粘贴正文，再运行 P6 语义校验')
    return
  }
  const context = chapterContext()
  const token = ++stageToken
  stageBusy.value = 'semantic'
  stageMessage.value = 'P6 语义校验中…'
  try {
    if (!(await saveIfDirty())) return
    if (!isContextCurrent(context)) return
    const result = await window.ink.chapter.semanticCheck(context.projectId, context.chapterNo, {})
    if (token !== stageToken || !isContextCurrent(context)) return
    gateStore.applyReport(result.report)
    stageMessage.value =
      result.issues === 0
        ? 'P6 语义 5 项通过'
        : `P6 语义 ${result.issues} 项失败 · ${result.report.pass ? '已修复阻断' : `阻断 ${result.report.blocking.length} 项`}`
    message[result.issues === 0 ? 'success' : 'warning'](stageMessage.value)
    await chapterStore.load(context.projectId, context.chapterNo)
    await refreshAncillary()
  } catch (error) {
    if (token === stageToken && isContextCurrent(context)) {
      stageMessage.value = ''
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === stageToken) stageBusy.value = ''
  }
}

async function syncLedger(): Promise<void> {
  if (!canRunStage()) return
  if (!hasText.value) {
    message.warning('正文为空：先生成或粘贴正文，再同步 P7 账本')
    return
  }
  const context = chapterContext()
  const token = ++stageToken
  stageBusy.value = 'ledger'
  stageMessage.value = 'P7 账本同步中…'
  try {
    if (!(await saveIfDirty())) return
    if (!isContextCurrent(context)) return
    const result = await window.ink.chapter.syncLedger(context.projectId, context.chapterNo, {})
    if (token !== stageToken || !isContextCurrent(context)) return
    gateStore.applyReport(result.report)
    stageMessage.value = result.report.pass
      ? `P7 同步：实体 ${result.entities} / 物品 ${result.items} / 伏笔 ${result.foreshadows} / 时间线 ${result.timeline} / 势力 ${result.factions} / 能力 ${result.powers} / 称谓 ${result.addresses}`
      : `P7 阻断 ${result.report.blocking.length} 项，请先修复连续性冲突`
    message[result.report.pass ? 'success' : 'warning'](stageMessage.value)
    await chapterStore.load(context.projectId, context.chapterNo)
    await refreshAncillary()
  } catch (error) {
    if (token === stageToken && isContextCurrent(context)) {
      stageMessage.value = ''
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === stageToken) stageBusy.value = ''
  }
}

async function finalize(): Promise<void> {
  if (!canRunStage()) return
  if (!hasText.value) {
    message.warning('正文为空：先生成或粘贴正文，再定稿 P8')
    return
  }
  const context = chapterContext()
  const token = ++stageToken
  stageBusy.value = 'finalize'
  stageMessage.value = 'P8 摘要与定稿中…'
  try {
    if (!(await saveIfDirty())) return
    if (!isContextCurrent(context)) return
    const result = await window.ink.chapter.finalize(context.projectId, context.chapterNo, {})
    if (token !== stageToken || !isContextCurrent(context)) return
    gateStore.applyReport(result.report)
    await chapterStore.load(context.projectId, context.chapterNo)
    if (!isContextCurrent(context)) return
    if (chapterStore.current?.text) text.value = chapterStore.current.text
    await refreshAncillary()
    await projectStore.load()
    if (!isContextCurrent(context)) return
    stageMessage.value = `P8 定稿完成 · 归档于 ${formatLocalDateTime(result.receipt.committedAt)}`
    message.success('本章已定稿归档')
  } catch (error) {
    if (token === stageToken && isContextCurrent(context)) {
      stageMessage.value = ''
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === stageToken) stageBusy.value = ''
  }
}

/**
 * 自动修订记录由主进程保留，页面切换后回读。
 * 之前记录只存在组件内，去轨迹台再回来就只剩空面板标题。
 */
async function loadGenerationState(): Promise<void> {
  const targetProject = projectId.value
  const targetChapter = chapterNo.value
  if (!targetProject || !window.ink?.chapter.generation || disposed) return
  const token = ++generationStateToken
  try {
    const state = await window.ink.chapter.generation(targetProject, targetChapter)
    // 快速切章/轮询乱序时，旧响应不能覆盖当前章状态。
    if (
      token !== generationStateToken ||
      disposed ||
      projectId.value !== targetProject ||
      chapterNo.value !== targetChapter
    ) {
      return
    }
    if (!state) {
      generationStateRunning.value = false
      return
    }
    generationStateRunning.value = state.running
    generationProgress.value = state.progress
    generationLog.value = state.log
    generationAttempts.value = state.attempts
    generationStopReason.value = state.stopReason
    if (state.running) generationProgress.value ||= '流程运行中…'
  } catch {
    // 读取失败不阻塞稿件台；下一次轮询或重新生成会恢复。
    if (token === generationStateToken) generationStateRunning.value = false
  }
}

function syncGenerationPolling(): void {
  if (generationPoll) {
    clearInterval(generationPoll)
    generationPoll = undefined
  }
  if (disposed) return
  if (!pipelineRunning.value && !generating.value && !generationStateRunning.value) return
  generationPoll = setInterval(() => void loadGenerationState(), 2000)
}

async function generate(): Promise<void> {
  if (!projectId.value || !window.ink || operationBusy.value || isDone.value || !ready.value) return
  if (generationBlockedReason.value) {
    message.warning(generationBlockedReason.value)
    return
  }
  const context = chapterContext()
  if (!(await saveIfDirty())) return
  if (!isContextCurrent(context)) return
  const runProjectId = context.projectId
  const runChapterNo = context.chapterNo
  const isCurrentRun = (): boolean =>
    projectId.value === runProjectId && chapterNo.value === runChapterNo
  generating.value = true
  generationStateRunning.value = true
  generationProgress.value = '准备生成…'
  generationLog.value = []
  generationAttempts.value = []
  generationStopReason.value = null
  generationReport.value = null
  modelActivity.value = null
  const unsubscribe = window.ink.chapter.onGenerateProgress((event) => {
    // 进度事件带 projectId/chapterNo；多项目并行时不能把别的书写进本章。
    if (!isCurrentRun() || !isChapterProgressFor(event, runProjectId, runChapterNo)) return
    generationProgress.value = event.message
    generationLog.value = [...generationLog.value.slice(-7), event.message]
  })
  try {
    const report = await window.ink.chapter.generate(runProjectId, runChapterNo, {
      minScore: minScore.value,
      autoRevise: autoReviseRounds.value > 0,
    })
    // 生成期间可能已切章：旧章结果由主进程快照保存，不能覆盖当前章正文。
    if (!isCurrentRun()) return
    await chapterStore.load(runProjectId, runChapterNo)
    if (!isCurrentRun()) return
    if (chapterStore.current?.text) text.value = chapterStore.current.text
    await refreshAncillary()
    await projectStore.load()
    if (!isCurrentRun()) return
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
        ? '本章生成并归档'
        : report.scoreAvailable === false
          ? `P3/P5 前置门控阻断 ${report.blocking} 项，尚未进入 P4 评分；请查看批注`
          : report.scorePassed
            ? `分数 ${report.score} 已达标，但仍有 ${report.blocking} 个门控阻断；请查看批注`
            : `分数 ${report.score} 未达标；请查看 P4 评分与批注`,
    )
  } catch (error) {
    // 旧章失败消息不能弹到已经切过去的新章；主进程快照会在回到旧章时恢复。
    if (!isCurrentRun()) return
    const messageText = friendlyError(error)
    const aborted =
      (error instanceof DOMException && error.name === 'AbortError') ||
      /abort|中止|INK_RUN_CANCELLED/u.test(messageText)
    generationProgress.value = aborted ? '已中止：当前阶段产物已保留' : messageText
    message[aborted ? 'info' : 'error'](aborted ? '已中止，当前阶段已完成并落盘' : messageText)
    // 流水线可能在 P3/P5 已经落盘新正文；失败后也要回读，不能只显示旧稿。
    try {
      await loadGenerationState()
      await chapterStore.load(runProjectId, runChapterNo)
      if (isCurrentRun() && chapterStore.current?.text) text.value = chapterStore.current.text
      await refreshAncillary()
    } catch {
      // 回读失败不覆盖原始错误。
    }
  } finally {
    unsubscribe()
    if (projectId.value === runProjectId) generating.value = false
  }
}

async function cancelGeneration(): Promise<void> {
  if (!projectId.value || !window.ink) return
  generationProgress.value = '正在中止生成…'
  await window.ink.run.cancel(`chapter:${projectId.value}:${chapterNo.value}`)
}

async function confirmReopen(): Promise<void> {
  if (!window.ink || !projectId.value || reopening.value || operationBusy.value) return
  if (reopenReason.value.trim().length < 5) {
    message.warning('重开原因至少 5 个字')
    return
  }
  reopening.value = true
  const context = chapterContext()
  try {
    await window.ink.pipeline.transition(
      context.projectId,
      context.chapterNo,
      'P3',
      reopenReason.value.trim(),
    )
    if (!isContextCurrent(context)) return
    showReopen.value = false
    await chapterStore.load(context.projectId, context.chapterNo)
    if (chapterStore.current?.text) text.value = chapterStore.current.text
    await refreshAncillary()
    await projectStore.load()
    message.success('已重开为 P3，可继续修订')
  } catch (error) {
    if (isContextCurrent(context)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (isContextCurrent(context)) reopening.value = false
  }
}

function focusGateQuery(): void {
  const gate = typeof route.query.issue === 'string' ? route.query.issue : ''
  if (!gate) return
  const target = issues.value.find((issue) => issue.gate === gate || issue.code === gate)
  if (target) locateIssue(target)
}

/** review=1 只是“进入后立即评审一次”的一次性触发器，消费后从 URL 移除，避免刷新重复调用。 */
function consumeReviewQuery(): void {
  if (route.query.review !== '1') return
  const query = { ...route.query }
  delete query.review
  void router.replace({ query })
}

function onShortcut(event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented) return
  if (event.isComposing || event.keyCode === 229) return
  if (document.querySelector('[role="dialog"], .n-modal, .n-drawer')) return
  const target = event.target instanceof HTMLElement ? event.target : null
  const editable = Boolean(
    target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
  )
  if (event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (ready.value && !isDone.value && canEdit.value) void saveWithFeedback()
    return
  }
  if (editable) return
  if (event.key === 'Enter') {
    event.preventDefault()
    if (canRunStage()) void submit()
    return
  }
  if (event.shiftKey && event.key.toLowerCase() === 'r') {
    event.preventDefault()
    if (canRunStage()) void review()
  }
}

// 下一章开写时，如果当前章已经归档且没有未保存修改，稿件台自动跟随生成章。
watch(runningPipeline, (event) => {
  if (!event || event.status !== 'running') return
  if (route.name !== 'manuscript' || !ready.value || disposed) return
  if (event.chapterNo !== chapterNo.value + 1) return
  const archived =
    isDone.value || (projectStore.activeProject?.archivedChapters ?? 0) >= chapterNo.value
  if (!archived) return
  if (text.value !== (chapterStore.current?.text ?? '')) return
  void router.push(`/p/${projectId.value}/manuscript/${event.chapterNo}`)
})

useDataRefresh(
  ['chapter', 'pipeline', 'checkpoint'],
  async () => {
    const targetProject = projectId.value
    const targetChapter = chapterNo.value
    if (!targetProject || !window.ink || !ready.value || disposed) return
    const last = sync.lastByProject[targetProject] ?? sync.last
    if (last?.chapterNo !== undefined && last.chapterNo !== targetChapter) return
    const readToken = ++refreshReadToken
    // 保存草稿事件不重读正文（避免打断输入），但必须刷新批注/评分：
    // 正文一变，旧评分就 stale，旧门控结果也已在引擎侧清空。
    if (last?.channel !== 'ink:chapter:save-draft') {
      const key = `${targetProject}:${targetChapter}`
      const textAtStart = text.value
      const baseline =
        chapterStore.currentKey === key ? (chapterStore.current?.text ?? '') : loadedBaseText
      const dirtyBefore = textAtStart !== baseline
      const next = await window.ink.chapter.read(targetProject, targetChapter)
      if (
        readToken !== refreshReadToken ||
        !ready.value ||
        projectId.value !== targetProject ||
        chapterNo.value !== targetChapter ||
        chapterStore.currentKey !== key
      ) {
        return
      }
      suppressCurrentSync = true
      chapterStore.current = next
      loadedProjectId = targetProject
      loadedChapterNo = targetChapter
      loadedBaseText = next.text
      await nextTick()
      suppressCurrentSync = false
      if (
        readToken !== refreshReadToken ||
        projectId.value !== targetProject ||
        chapterNo.value !== targetChapter
      ) {
        return
      }
      // 读取期间用户继续输入时不能回滚编辑器；只有读取前无脏稿且期间无输入才采用服务端快照。
      if (!dirtyBefore && text.value === textAtStart) text.value = next.text
    } else if (chapterStore.currentKey === `${targetProject}:${targetChapter}`) {
      loadedProjectId = targetProject
      loadedChapterNo = targetChapter
      loadedBaseText = chapterStore.current?.text ?? loadedBaseText
    }
    if (readToken !== refreshReadToken) return
    await refreshAncillary()
  },
  180,
  () => projectId.value,
)

onMounted(async () => {
  disposed = false
  window.addEventListener('keydown', onShortcut)
  unsubscribeActivity = window.ink?.model?.onActivity((activity) => {
    if (!activity || disposed) return
    if (activity.scope !== 'chapter') return
    if (projectId.value && activity.projectId !== projectId.value) return
    if (activity.chapterNo !== undefined && activity.chapterNo !== chapterNo.value) return
    modelActivity.value = activity
  })
  if (!projectId.value) return
  const token = ++chapterLoadToken
  const initialProject = projectId.value
  const initialChapter = chapterNo.value
  const isInitialCurrent = (): boolean =>
    !disposed &&
    token === chapterLoadToken &&
    projectId.value === initialProject &&
    chapterNo.value === initialChapter
  if (!settingsStore.loaded) await settingsStore.load()
  if (!isInitialCurrent()) return
  await projectStore.loadDetail(initialProject)
  if (!isInitialCurrent()) return
  await chapterStore.load(initialProject, initialChapter)
  if (!isInitialCurrent()) return
  loadedProjectId = initialProject
  loadedChapterNo = initialChapter
  loadedBaseText = chapterStore.current?.text ?? ''
  if (chapterStore.current?.text) text.value = chapterStore.current.text
  await refreshAncillary()
  if (!isInitialCurrent()) return
  await loadGenerationState()
  if (!isInitialCurrent()) return
  ready.value = true
  await nextTick()
  syncGenerationPolling()
  focusGateQuery()
  if (route.query.review === '1' && !isDone.value) {
    void review()
    consumeReviewQuery()
  }
})

watch([pipelineRunning, generating, generationStateRunning], ([running], [previousRunning]) => {
  // 流程刚结束时再回读一次，避免最后一次轮询停在终态之前。
  if (!running && previousRunning) void loadGenerationState()
  syncGenerationPolling()
})

watch(
  () => chapterStore.current,
  (chapter) => {
    if (suppressCurrentSync || !ready.value) return
    if (chapter?.text && chapter.text !== text.value) text.value = chapter.text
  },
)

watch(text, (next, previous) => {
  if (generating.value || next === previous) return
  // 生成结果/错误只代表当时那一版正文；作者继续编辑后不能继续展示旧结论。
  if (generationReport.value) generationReport.value = null
  generationProgress.value = ''
})

watch(
  [projectId, () => route.params.chapterNo],
  async ([nextProject, _nextChapterRaw], [previousProject, previousChapterRaw]) => {
    if (route.name !== 'manuscript' || !nextProject || disposed) return
    const nextChapter = chapterNo.value
    const previousChapter = Number(previousChapterRaw ?? 1)
    if (nextProject === previousProject && nextChapter === previousChapter) return
    const token = ++chapterLoadToken
    submitToken += 1
    stageToken += 1
    ancillaryToken += 1
    refreshReadToken += 1
    submitting.value = false
    const isCurrent = (): boolean =>
      !disposed &&
      token === chapterLoadToken &&
      projectId.value === nextProject &&
      chapterNo.value === nextChapter
    // 先把编辑器里属于旧项目/旧章的未保存输入写回旧位置，再刷新新项目。
    // 保存目标取编辑器实际加载的上下文，而不是已经变化的路由参数，避免把 A 书稿写进 B 书。
    const outgoingProject = loadedProjectId
    const outgoingChapter = loadedChapterNo
    const previousText = text.value
    const wasEditable = ready.value && canEdit.value
    ready.value = false
    if (autosave) clearTimeout(autosave)
    if (autosaveDeadline) clearTimeout(autosaveDeadline)
    autosave = undefined
    autosaveDeadline = undefined
    firstDirtyAt = 0
    if (wasEditable && outgoingProject && outgoingChapter && previousText !== loadedBaseText) {
      try {
        await window.ink?.chapter.saveDraft(outgoingProject, outgoingChapter, previousText)
      } catch {
        // 旧项目可能已被删除或正在运行写流程；切项目不能因此中断。
      }
    }
    if (!isCurrent()) return

    generating.value = false
    generationStateToken += 1
    generationStateRunning.value = false
    stageBusy.value = ''
    stageMessage.value = ''
    revisionBusy.value = false
    snapshotBusy.value = false
    suggestionApplying.value = false
    polishApplying.value = false
    showPolish.value = false
    polishEdits.value = []
    polishAccepted.value = []
    polishRejected.value = []
    polishBefore.value = null
    polishAfter.value = null
    exempting.value = false
    rejecting.value = false
    reopening.value = false
    plan.value = null
    pipelineStage.value = ''
    chapterRows.value = []
    issues.value = []
    reviewDetail.value = null
    comparison.value = null
    involved.value = []
    revisions.value = []
    selectedRevision.value = null
    revisionDetail.value = null
    showRevision.value = false
    showSuggestion.value = false
    showSnapshot.value = false
    showReopen.value = false
    showExempt.value = false
    showReject.value = false
    exemptTarget.value = null
    suggestionHunks.value = []
    suggestionAccepted.value = []
    modelActivity.value = null
    generationProgress.value = ''
    generationLog.value = []
    generationAttempts.value = []
    generationStopReason.value = null
    generationReport.value = null
    checkpoint.value = null
    blueprintGate.value = null
    revisionStats.value = { manual: 0, auto: 0, total: 0 }
    saveState.value = 'saved'
    saveError.value = ''
    text.value = ''
    loadedProjectId = ''
    loadedChapterNo = 0
    loadedBaseText = ''

    await projectStore.loadDetail(nextProject)
    if (!isCurrent()) return
    await chapterStore.load(nextProject, nextChapter)
    if (!isCurrent()) return
    if (chapterStore.currentKey !== `${nextProject}:${nextChapter}`) return
    loadedProjectId = nextProject
    loadedChapterNo = nextChapter
    loadedBaseText = chapterStore.current?.text ?? ''
    text.value = chapterStore.current?.text ?? ''
    await refreshAncillary()
    if (!isCurrent()) return
    await loadGenerationState()
    if (!isCurrent()) return
    ready.value = true
    await nextTick()
    syncGenerationPolling()
    focusGateQuery()
  },
)

watch(
  () => route.query.issue,
  async () => {
    if (!ready.value) return
    await nextTick()
    focusGateQuery()
  },
)

watch(
  () => route.query.review,
  (value) => {
    if (value === '1' && ready.value && !isDone.value) {
      void review()
      consumeReviewQuery()
    }
  },
)

watch(text, () => {
  if (!projectId.value || !ready.value || isDone.value) return
  if (!settingsStore.appSettings.autoSave) return
  const now = Date.now()
  if (!firstDirtyAt) {
    firstDirtyAt = now
    autosaveDeadline = setTimeout(flushAutosave, 2000)
  }
  if (autosave) clearTimeout(autosave)
  autosave = setTimeout(flushAutosave, 800)
})

async function saveBeforeChapterChange(): Promise<boolean> {
  if (!ready.value || !loadedProjectId || !loadedChapterNo) return true
  if (!canEdit.value) {
    if (text.value !== loadedBaseText) {
      message.warning('正文还有未保存修改，且当前项目正在运行；请等待完成或先复制正文')
      return false
    }
    return true
  }
  if (text.value === loadedBaseText) return true
  const saved = await save()
  if (!saved) {
    message.error('保存失败，已阻止离开当前章；请重试或先复制正文')
    return false
  }
  return true
}

onBeforeRouteUpdate(async (to) => {
  const nextProject = String(to.params.projectId ?? projectId.value)
  const nextChapter = Number(to.params.chapterNo ?? chapterNo.value)
  if (nextProject === projectId.value && nextChapter === chapterNo.value) return true
  return saveBeforeChapterChange()
})

onBeforeRouteLeave(async () => saveBeforeChapterChange())

onBeforeUnmount(() => {
  disposed = true
  chapterLoadToken += 1
  refreshReadToken += 1
  ancillaryToken += 1
  stageToken += 1
  submitToken += 1
  generationStateToken += 1
  window.removeEventListener('keydown', onShortcut)
  unsubscribeActivity?.()
  if (generationPoll) {
    clearInterval(generationPoll)
    generationPoll = undefined
  }
  // 离开页面前把尚未落盘的输入立即保存到编辑器实际加载的章节，避免 800ms 防抖窗口丢稿。
  if (ready.value && canEdit.value && loadedProjectId && loadedChapterNo) {
    if (text.value !== loadedBaseText) {
      void window.ink?.chapter
        .saveDraft(loadedProjectId, loadedChapterNo, text.value)
        .catch(() => undefined)
    }
  }
  if (autosave) clearTimeout(autosave)
  if (autosaveDeadline) clearTimeout(autosaveDeadline)
})
</script>

<template>
  <section class="page manuscript-page" :class="{ 'manuscript-focus': focusMode }">
    <header class="page-header manuscript-header">
      <div>
        <p class="eyebrow">Manuscript · 第 {{ chapterNo }} 章</p>
        <h1>{{ title }}</h1>
        <p class="ink-muted">
          状态 {{ status }} · 与上次归档对比
          {{
            comparison?.hasArchivedVersion ? `${comparison.changedCharacters} 字符` : '无归档版本'
          }}
          · 人工修订 {{ revisionStats.manual }} 轮 · 自动修订 {{ revisionStats.auto }} 轮
        </p>
      </div>
      <div class="page-actions manuscript-nav">
        <n-button
          size="small"
          secondary
          :disabled="chapterNo <= 1"
          @click="goChapter(previousChapter)"
          >上一章</n-button
        >
        <n-select
          :value="chapterNo"
          :options="chapterOptions"
          size="small"
          filterable
          class="chapter-select"
          placeholder="选择章节"
          @update:value="goChapter"
        />
        <n-button size="small" secondary :disabled="!hasNextChapter" @click="goChapter(nextChapter)"
          >下一章</n-button
        >
        <n-tag :bordered="false" :type="targetState === 'ok' ? 'success' : 'warning'"
          >{{ chars }} 字 / {{ targetMin }}–{{ targetMax }}</n-tag
        >
        <n-tag
          class="manuscript-save-tag"
          :bordered="false"
          :type="isDone ? 'default' : dirty ? 'warning' : 'success'"
          >{{
            isDone ? '已归档' : saveState === 'saving' ? '保存中' : dirty ? '未保存' : '已保存'
          }}</n-tag
        >
      </div>
    </header>

    <section class="panel manuscript-commandbar">
      <div class="manuscript-command-primary">
        <template v-if="!isDone">
          <n-button
            type="primary"
            :disabled="operationBusy || !ready"
            :loading="generating"
            :title="generationHint"
            @click="generate"
            >生成这一章</n-button
          >
          <n-button
            secondary
            :disabled="operationBusy || !hasText || !ready"
            :loading="submitting"
            :title="
              !ready ? '章节仍在加载' : hasText ? '提交本章 P4 门控' : '正文为空，先生成或粘贴正文'
            "
            @click="submit"
            >提交 P4 门控</n-button
          >
          <n-button secondary :loading="saveState === 'saving'" :disabled="!canEdit" @click="save"
            >保存草稿</n-button
          >
          <n-button
            v-if="generating || pipelineRunning"
            type="warning"
            secondary
            data-allow-busy
            @click="cancelGeneration"
            >{{ pipelineRunning && !generating ? '中止当前流程' : '中止生成' }}</n-button
          >
          <span class="generate-hint" :title="generationHint">{{ generationHint }}</span>
        </template>
        <template v-else>
          <n-button type="warning" secondary @click="showReopen = true">重开（P3）</n-button>
          <span class="ink-muted">已归档章只读；如需修改请先重开并填写原因。</span>
        </template>
      </div>
      <div class="manuscript-command-secondary">
        <n-select
          v-model:value="selectedRevision"
          :options="revisionOptions"
          size="small"
          class="revision-select"
          placeholder="版本"
        />
        <n-button secondary :loading="revisionBusy" @click="openRevision">查看版本</n-button>
        <n-button secondary :disabled="operationBusy" @click="openSnapshot">另存快照</n-button>
        <n-button secondary @click="toggleFocusMode">{{
          focusMode ? '退出专注' : '专注写作'
        }}</n-button>
        <n-button secondary @click="showDiff = !showDiff">{{
          showDiff ? '隐藏 diff' : '查看 diff'
        }}</n-button>
      </div>
    </section>

    <div class="word-target" :class="`is-${targetState}`">
      <div class="word-target-meta">
        <strong>{{ chars }} 字</strong>
        <span>目标 {{ targetMin }}–{{ targetMax }} 字</span>
        <span class="ink-muted"
          >门控允许 {{ targetInspection.allowedMin }}–{{ targetInspection.allowedMax }} 字（±{{
            targetInspection.tolerance
          }}）</span
        >
        <span class="word-target-state">{{ targetMessage }}</span>
      </div>
      <div class="word-target-bar">
        <i :style="{ width: `${targetProgress}%` }" />
        <b :style="{ left: `${targetMinPercent}%` }" />
      </div>
    </div>

    <div
      v-if="!isDone && generationBlockedReason"
      class="remote-stage-banner manuscript-block-banner"
    >
      <span class="remote-stage-dot idle" />
      <span>{{ generationBlockedReason }}；处理前生成会被引擎拒绝。</span>
      <n-button size="tiny" secondary @click="router.push(`/p/${projectId}/command`)"
        >去指挥台</n-button
      >
    </div>

    <section v-if="isDone && !generationReport" class="panel chapter-complete">
      <div>
        <p class="eyebrow">Archived</p>
        <strong>第 {{ chapterNo }} 章已归档</strong>
        <span class="ink-muted"
          >{{ chars }} 字 · {{ reviewDetail ? `${reviewDetail.total} 分` : '只读' }} ·
          当前为只读状态</span
        >
      </div>
      <div class="page-actions">
        <n-button v-if="hasNextChapter" type="primary" @click="goChapter(nextChapter)"
          >继续写第 {{ nextChapter }} 章</n-button
        >
        <n-button secondary @click="router.push(`/p/${projectId}/command`)">回到指挥台</n-button>
      </div>
    </section>

    <div v-if="remoteNotice" class="remote-stage-banner">
      <span class="remote-stage-dot" :class="{ idle: !remotePipeline }" />
      <span>{{ remoteNotice }}</span>
      <n-button
        v-if="remoteFollowChapter && remoteFollowChapter !== chapterNo"
        size="tiny"
        secondary
        @click="goChapter(remoteFollowChapter)"
        >跟随第 {{ remoteFollowChapter }} 章</n-button
      >
    </div>
    <ModelActivity
      v-if="generating || modelActivity || stageRunning || pipelineRunning"
      :activity="modelActivity"
      :title="
        stageRunning && !generating
          ? `AI 正在执行 ${currentStageProgress?.stage ?? ''} 阶段`
          : `AI 正在写第 ${chapterNo} 章`
      "
      :fallback="
        stageMessage || currentStageProgress?.message || generationProgress || '阶段运行中…'
      "
      :active="generating || stageRunning || pipelineRunning"
      :stages="activityStages"
    />
    <p v-else-if="generationProgress && !generationReport" class="panel-note generation-progress">
      {{ generationProgress }}
    </p>
    <section
      v-if="generationReport"
      class="panel generation-result"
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
          v-if="canContinueAfterGeneration"
          type="primary"
          @click="goChapter(generationNextChapter)"
          >继续第 {{ generationNextChapter }} 章</n-button
        >
        <n-button v-if="!generationReport.archived" type="warning" secondary @click="focusIssues"
          >定位批注</n-button
        >
        <n-button secondary @click="router.push(`/p/${projectId}/command`)">回指挥台</n-button>
      </div>
    </section>
    <section
      v-if="generationAttempts.length || generationStopReason || generationLog.length"
      class="panel generation-attempts"
    >
      <div class="panel-head">
        <h2>自动修订记录</h2>
        <span class="ink-muted">P4 分数与门控阻断分开显示，不再猜是分数还是流程卡住</span>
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
    <div class="stage-toolbar panel">
      <n-button
        size="small"
        :type="needsReReview ? 'primary' : 'default'"
        :disabled="isDone || operationBusy || !hasText || !ready"
        :loading="stageBusy === 'review'"
        @click="review"
        >评审 P4</n-button
      >
      <n-button
        size="small"
        :disabled="isDone || operationBusy || !hasText || !ready"
        :loading="stageBusy === 'revise'"
        @click="revise"
        >修订 P5</n-button
      >
      <n-button
        size="small"
        :disabled="isDone || operationBusy || !hasText || !ready"
        :loading="stageBusy === 'polish'"
        @click="humanPolish"
        >去 AI 味</n-button
      >
      <n-button
        size="small"
        :disabled="isDone || operationBusy || !hasText || !canEnterP6 || !ready"
        :loading="stageBusy === 'check'"
        :title="!canEnterP6 ? '请先完成 P4 评审' : ''"
        @click="check"
        >一致性 P6</n-button
      >
      <n-button
        size="small"
        :disabled="isDone || operationBusy || !hasText || !canEnterP6 || !ready"
        :loading="stageBusy === 'semantic'"
        :title="!canEnterP6 ? '请先完成 P4 评审' : ''"
        @click="semanticCheck"
        >语义 P6</n-button
      >
      <n-button
        size="small"
        :disabled="isDone || operationBusy || !hasText || !canSyncP7 || !ready"
        :loading="stageBusy === 'ledger'"
        :title="!canSyncP7 ? '请先完成 P6 一致性校验' : ''"
        @click="syncLedger"
        >同步账本 P7</n-button
      >
      <n-button
        size="small"
        :disabled="isDone || operationBusy || !hasText || !canFinalizeP8 || !ready"
        :loading="stageBusy === 'finalize'"
        :title="!canFinalizeP8 ? '请先完成 P7 账本同步' : ''"
        @click="finalize"
        >定稿 P8</n-button
      >
      <span v-if="stageGuidance && !isDone" class="stage-guidance">{{ stageGuidance }}</span>
      <n-button v-if="changedHunks.length" size="small" @click="showSuggestion = true"
        >查看修订建议</n-button
      >
      <n-checkbox
        v-if="editorProviders.length"
        v-model:checked="plainEditor"
        size="small"
        :disabled="isDone || operationBusy"
        >插件编辑器（纯文本）</n-checkbox
      >
      <span v-if="stageMessage" class="ink-muted">{{ stageMessage }}</span>
    </div>

    <div class="manuscript-grid">
      <aside class="panel manuscript-left">
        <div class="panel-head">
          <h2>本章章卡</h2>
          <span class="ink-muted">{{ beats.length }} 节拍</span>
        </div>
        <template v-if="beats.length">
          <div v-for="(beat, index) in beats" :key="index" class="beat-card">
            <div class="beat-id">B{{ index + 1 }}</div>
            <div>
              <strong>{{ beat.goal }}</strong>
              <p class="ink-muted">{{ beat.obstacle }} → {{ beat.turn }}</p>
            </div>
          </div>
        </template>
        <p v-else class="panel-note">本章还没有章卡；请到章卡表创建 5–8 个节拍后再生成正文。</p>
        <div v-if="hook" class="panel-note">章末钩子：{{ hook }}</div>
      </aside>

      <div class="panel manuscript-center">
        <n-input
          v-if="plainEditor && editorProviders.length"
          v-model:value="text"
          type="textarea"
          class="plain-editor"
          :readonly="isDone || operationBusy"
          :autosize="{ minRows: 24, maxRows: 48 }"
          @blur="flushAutosave"
        />
        <ManuscriptEditor
          v-else
          ref="editorRef"
          v-model="text"
          :readonly="isDone || operationBusy"
          @blur="flushAutosave"
        />
        <div class="editor-footer">
          <span>引擎口径 {{ chars }} 字 · {{ targetMessage }}</span>
          <span :class="{ 'ink-danger': saveState === 'error' }" class="ink-muted">
            {{
              isDone
                ? '已归档 · 只读'
                : saveState === 'saving'
                  ? '保存中…'
                  : saveState === 'error'
                    ? `保存失败：${saveError}`
                    : dirty
                      ? settingsStore.appSettings.autoSave
                        ? '未保存 · 自动保存中'
                        : '未保存'
                      : '已保存'
            }}
            · Ctrl+S
          </span>
        </div>
      </div>

      <aside class="panel manuscript-right">
        <div class="panel-head">
          <h2>本章涉及实体</h2>
          <n-tag size="small" :bordered="false" type="info">{{ involved.length }}</n-tag>
        </div>
        <div v-if="involved.length" class="entity-chip-row involved-row">
          <span
            v-for="entity in involved"
            :key="entity.id"
            class="ink-chip"
            :class="entityKindClass(entity.kind)"
            :title="entity.summary"
          >
            {{ entity.name }} · {{ entity.kind }}
          </span>
        </div>
        <p v-else class="panel-note">账本中尚未匹配到本章实体；可在设定集补录。</p>

        <div class="review-score-card" :class="{ stale: reviewDetail?.stale }">
          <div class="review-score-head">
            <span class="ink-muted">P4 评分</span>
            <n-tag size="small" :bordered="false" :type="reviewTagType">
              {{ reviewStateLabel }}
            </n-tag>
          </div>
          <template v-if="reviewDetail">
            <div class="review-score-value">
              <strong>{{ reviewDetail.total }}</strong>
              <span class="ink-muted"
                >/ 门槛 {{ reviewDetail.minScore ?? projectStore.detail?.minScore ?? 120 }}</span
              >
            </div>
            <div class="review-score-meta">
              <span>A 组 {{ reviewDetail.groupA }}/{{ GROUP_MAX.A }}</span>
              <span>模型自评 {{ reviewDetail.modelTotal ?? '—' }}</span>
              <span>机检 {{ reviewDetail.machineTotal }}/{{ MACHINE_MAX }}</span>
              <span>问题 {{ reviewDetail.issueCount ?? 0 }} 条</span>
            </div>
            <p v-if="reviewDetail.reviewedAt" class="panel-note">
              评审于 {{ formatLocalDateTime(reviewDetail.reviewedAt) }}
            </p>
            <p
              v-if="
                !reviewDetail.stale &&
                reviewDetail.revision &&
                reviewDetail.revision.previousScore !== null
              "
              class="review-score-hint"
              :class="{
                danger:
                  (reviewDetail.revision.scoreDelta ?? 0) < 0 ||
                  reviewDetail.revision.newBlockerCodes.length > 0 ||
                  reviewDetail.revision.touchedIssueAnchors === false,
              }"
            >
              修订前 {{ reviewDetail.revision.previousScore }} 分 → 当前
              {{ reviewDetail.total }} 分<template v-if="reviewDetail.revision.scoreDelta !== null"
                >（{{ reviewDetail.revision.scoreDelta >= 0 ? '+' : ''
                }}{{ reviewDetail.revision.scoreDelta }}）</template
              ><template v-if="reviewDetail.revision.newBlockerCodes.length">
                · 新增 blocker {{ reviewDetail.revision.newBlockerCodes.join('、') }}</template
              ><template v-if="reviewDetail.revision.touchedIssueAnchors === false">
                · 未触及原问题段落</template
              >
            </p>
            <p v-if="reviewDetail.stale" class="review-score-hint">
              当前正文与评分快照不一致；以下分数只代表上一版正文，请重新评审 P4。
            </p>
            <ul
              v-if="!reviewDetail.pass && reviewDetail.blockingReasons?.length"
              class="review-score-reasons"
            >
              <li v-for="reason in reviewDetail.blockingReasons" :key="reason">{{ reason }}</li>
            </ul>
            <p v-else-if="reviewDetail.pass" class="review-score-hint ok">
              分数达到门槛；继续 P6 前请确认正文未再改动。
            </p>
          </template>
          <p v-else class="panel-note">
            还没有 P4 评审记录。点击“评审 P4”后，这里会显示总分、门槛、A 组、模型自评与机检分。
          </p>
        </div>

        <div class="panel-head">
          <h2>批注 / 问题</h2>
          <n-tag
            size="small"
            :bordered="false"
            :type="
              issues.some((item) => item.severity === 'blocking' && !item.exempted)
                ? 'error'
                : 'warning'
            "
          >
            {{ issues.filter((item) => item.severity === 'blocking' && !item.exempted).length }}
            阻断
          </n-tag>
        </div>
        <div
          v-for="issue in issues"
          :key="`${issue.code}-${issue.message}`"
          class="issue-card"
          :class="issue.severity"
        >
          <div class="issue-code">
            {{ issue.code }}
            <span v-if="issue.gate" class="ink-muted">· {{ issue.gate }}</span>
          </div>
          <p>{{ issue.message }}</p>
          <div class="entity-chip-row">
            <span class="ink-chip" :class="anchorState(issue) === '有效' ? 'ok' : 'danger'">
              锚点{{ anchorState(issue) }}
            </span>
            <span v-if="issue.exempted" class="ink-chip warn">已豁免</span>
            <n-button size="tiny" text @click="locateIssue(issue)">定位 / 重新定位</n-button>
            <n-button
              v-if="issue.exempt && !issue.exempted"
              size="tiny"
              text
              type="warning"
              @click="openExempt(issue)"
              >申请豁免</n-button
            >
          </div>
          <p v-if="issue.exempted" class="panel-note">豁免理由：{{ issue.exemptionReason }}</p>
        </div>
        <p v-if="issues.length === 0" class="panel-note">
          暂无门控问题；提交 P4/P6 后这里会显示全部阻塞与建议项。
        </p>
        <div class="panel-note">正文改动后锚点失配会显示“锚点失效”，不静默移动。</div>
        <div v-if="manuscriptPluginEntries.length" class="manuscript-plugin-tabs">
          <div class="panel-head">
            <h2>插件面板</h2>
            <span class="ink-muted">由插件提供，点击打开审计视图或说明</span>
          </div>
          <plugin-slot slot="manuscript.right.tab" variant="cards" compact open="view" />
        </div>
        <div v-if="showDiff" class="diff-box">
          <div class="panel-head"><h2>与已保存版本的 diff</h2></div>
          <p class="diff-content">
            <span
              v-for="(operation, index) in diffOps"
              :key="index"
              :class="`diff-${operation.type}`"
              >{{ operation.value }}</span
            >
          </p>
        </div>
      </aside>
    </div>

    <n-modal
      v-model:show="showSnapshot"
      preset="card"
      title="另存修订快照"
      class="snapshot-modal"
      :bordered="false"
    >
      <label class="field">
        <span>快照名称</span>
        <n-input v-model:value="snapshotName" placeholder="例如：第三轮精修前" />
      </label>
      <p class="panel-note">快照写入 `snapshots/`，不参与门控，也不会覆盖当前草稿。</p>
      <div class="page-actions wrap">
        <n-button @click="showSnapshot = false">取消</n-button>
        <n-button
          type="primary"
          :loading="snapshotBusy"
          :disabled="operationBusy"
          @click="saveSnapshot"
          >保存快照</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showPolish"
      preset="card"
      title="去 AI 味 · 逐条确认"
      class="suggestion-modal polish-modal"
      :bordered="false"
      :mask-closable="false"
    >
      <p class="ink-muted">
        AI 只给出逐字可定位的最小修改对；勾选你要接受的条目，未修改段落保持原样。
      </p>
      <div v-if="polishBefore && polishAfter" class="polish-audit">
        <span
          >修改前：套话 {{ polishBefore.aiCliche }} · 翻译腔 {{ polishBefore.translationese }} ·
          空泛大词 {{ polishBefore.abstractDensity }}/千字 · 弱化副词
          {{ polishBefore.weakModifierDensity }}/千字 · 上帝视角 {{ polishBefore.omniscient }} ·
          三连排比 {{ polishBefore.parallel }}</span
        >
        <span
          >句法：短句占比 {{ (polishBefore.shortSentenceRatio * 100).toFixed(1) }}% · 连续短句
          {{ polishBefore.shortSentenceRun }} · 单句成段
          {{ (polishBefore.singleSentenceParagraphRatio * 100).toFixed(1) }}% · 段长CV
          {{ polishBefore.paragraphLengthCv }}</span
        >
        <span
          >修改后：套话 {{ polishAfter.aiCliche }} · 翻译腔 {{ polishAfter.translationese }} ·
          空泛大词 {{ polishAfter.abstractDensity }}/千字 · 弱化副词
          {{ polishAfter.weakModifierDensity }}/千字 · 上帝视角 {{ polishAfter.omniscient }} ·
          三连排比 {{ polishAfter.parallel }}</span
        >
        <span
          >句法：短句占比 {{ (polishAfter.shortSentenceRatio * 100).toFixed(1) }}% · 连续短句
          {{ polishAfter.shortSentenceRun }} · 单句成段
          {{ (polishAfter.singleSentenceParagraphRatio * 100).toFixed(1) }}% · 段长CV
          {{ polishAfter.paragraphLengthCv }}</span
        >
      </div>
      <p v-if="polishRejected.length" class="panel-note">
        已忽略 {{ polishRejected.length }} 条无法安全定位到当前正文的修改：
        {{ polishRejected.map((item) => item.reason).join('；') }}
      </p>
      <div class="suggestion-list">
        <article v-for="(edit, index) in polishEdits" :key="edit.id" class="suggestion-hunk">
          <div class="polish-head">
            <n-checkbox
              :checked="polishAccepted[index]"
              @update:checked="(value: boolean) => (polishAccepted[index] = value)"
              >采用第 {{ index + 1 }} 处</n-checkbox
            >
            <n-tag size="small" type="info">{{ edit.category }}</n-tag>
          </div>
          <p class="panel-note">{{ edit.reason }}</p>
          <div class="suggestion-diff">
            <p class="diff-delete">{{ edit.before }}</p>
            <p class="diff-insert">{{ edit.after }}</p>
          </div>
        </article>
      </div>
      <div class="page-actions wrap">
        <n-button :disabled="operationBusy" @click="showPolish = false">取消</n-button>
        <n-button
          type="primary"
          :loading="polishApplying"
          :disabled="selectedPolishEdits.length === 0 || operationBusy"
          @click="acceptPolish"
          >应用所选（{{ selectedPolishEdits.length }} 处）</n-button
        >
      </div>
    </n-modal>
    <n-modal
      v-model:show="showSuggestion"
      preset="card"
      title="P5 修订建议 · 逐段接受"
      class="suggestion-modal"
      :bordered="false"
      :mask-closable="false"
    >
      <p class="ink-muted">
        共 {{ changedHunks.length }} 段修改。取消勾选即保留该段原文；未修改段落不会写入建议列表。
      </p>
      <p
        v-if="suggestionWordState"
        class="panel-note"
        :class="{ 'ink-danger': suggestionWordState.gateState !== 'ok' }"
      >
        接受后 {{ suggestionWordState.chars }} 字；目标 {{ suggestionWordState.min }}–{{
          suggestionWordState.max
        }}，门控允许 {{ suggestionWordState.allowedMin }}–{{ suggestionWordState.allowedMax }}。
        <template v-if="suggestionWordState.gateState !== 'ok'">
          当前建议会被 PG-03 阻断，建议先调整字数或只接受部分段落。
        </template>
      </p>
      <div class="suggestion-list">
        <article v-for="{ hunk, index } in changedHunks" :key="index" class="suggestion-hunk">
          <n-checkbox
            :checked="suggestionAccepted[index]"
            @update:checked="(value: boolean) => (suggestionAccepted[index] = value)"
            >采用本段</n-checkbox
          >
          <div class="suggestion-diff">
            <p v-for="(paragraph, i) in hunk.before" :key="`b-${i}`" class="diff-delete">
              {{ paragraph }}
            </p>
            <p v-for="(paragraph, i) in hunk.after" :key="`a-${i}`" class="diff-insert">
              {{ paragraph }}
            </p>
          </div>
        </article>
      </div>
      <div class="page-actions wrap">
        <n-button :disabled="operationBusy" @click="rejectSuggestion">全部拒绝</n-button>
        <n-button
          type="primary"
          :loading="suggestionApplying"
          :disabled="acceptedChanges === 0 || operationBusy"
          @click="acceptSuggestion"
          >接受所选（{{ acceptedChanges }} 段）</n-button
        >
      </div>
    </n-modal>
    <n-modal
      v-model:show="showRevision"
      preset="card"
      title="历史版本"
      class="revision-modal"
      :bordered="false"
    >
      <template v-if="revisionDetail">
        <p class="ink-muted">
          {{ revisionDetail.kind }} · {{ revisionDetail.actor }} ·
          {{ formatLocalDateTime(revisionDetail.createdAt) }} · hash
          {{ revisionDetail.contentHash.slice(0, 12) }}
        </p>
        <pre class="revision-content">{{ revisionDetail.content }}</pre>
      </template>
      <div class="page-actions wrap">
        <n-button @click="showRevision = false">关闭</n-button>
        <n-button v-if="!isDone" secondary @click="applyRevisionToEditor"
          >载入编辑器（不保存）</n-button
        >
        <n-button type="warning" :disabled="isDone || operationBusy" @click="restoreRevision"
          >恢复为当前草稿</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showReopen"
      preset="card"
      title="重开已归档章（G-D）"
      class="snapshot-modal"
      :bordered="false"
    >
      <p class="ink-muted">
        重开会回到 P3，并保留归档记录与历史 revision；后续章摘要与账本可能失效，请人工复核。
      </p>
      <label class="field">
        <span>重开原因（必填，写入 journal）</span>
        <n-input v-model:value="reopenReason" type="textarea" :rows="3" />
      </label>
      <div class="page-actions wrap">
        <n-button @click="showReopen = false">取消</n-button>
        <n-button
          type="warning"
          :loading="reopening"
          :disabled="operationBusy"
          @click="confirmReopen"
          >确认重开</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showReject"
      preset="card"
      title="拒绝 P5 修订建议"
      class="snapshot-modal"
      :bordered="false"
    >
      <p class="ink-muted">拒绝会保留原文，并把理由写入 revision 审计记录。</p>
      <label class="field">
        <span>拒绝理由（至少 5 个字）</span>
        <n-input v-model:value="rejectReason" type="textarea" :rows="3" />
      </label>
      <div class="page-actions wrap">
        <n-button @click="showReject = false">取消</n-button>
        <n-button type="error" :loading="rejecting" :disabled="operationBusy" @click="confirmReject"
          >确认拒绝</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showExempt"
      preset="card"
      title="单条门控豁免"
      class="snapshot-modal"
      :bordered="false"
    >
      <p class="ink-muted">
        仅对规则包声明可豁免的码生效；豁免会写入 state/exemptions.yaml 并计入审计。PG-07
        分数门槛不可豁免。
      </p>
      <p class="panel-note">
        <strong>{{ exemptTarget?.code }}</strong> · {{ exemptTarget?.message }}
      </p>
      <label class="field">
        <span>豁免理由（至少 10 个字）</span>
        <n-input v-model:value="exemptReason" type="textarea" :rows="3" />
      </label>
      <div class="page-actions wrap">
        <n-button @click="showExempt = false">取消</n-button>
        <n-button
          type="warning"
          :loading="exempting"
          :disabled="operationBusy"
          @click="confirmExempt"
          >记录豁免</n-button
        >
      </div>
    </n-modal>
  </section>
</template>
