<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NInput, NInputNumber, NTag, useMessage } from 'naive-ui'
import type {
  CheckpointSample,
  CheckpointStatus,
  GateReport,
  PipelineStage,
  PipelineStatus,
  Stage,
} from '@inkcube/contract'
import { nextStages, STAGE_INDEX } from '@inkcube/domain'
import CheckpointSampleModal from '@/components/CheckpointSampleModal.vue'
import StageRail from '@/components/StageRail.vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import { useGateStore } from '@/stores/gates'
import { useSyncStore } from '@/stores/sync'
import { expandStageStatuses } from '@/utils/stage-progress'
import { formatLocalDateTime } from '@/utils/time-format'

const props = defineProps<{
  projectId: string
  archivedChapters: number
  totalChapters: number
  /** 指挥台已有自己的 G-C 横幅时，避免单章流水线重复渲染同一闸门。 */
  showCheckpoint?: boolean
}>()

const message = useMessage()
const router = useRouter()
const gateStore = useGateStore()
const sync = useSyncStore()
const chapterNo = ref(1)
const status = ref<PipelineStatus | null>(null)
const busy = ref(false)
const reason = ref('')
const note = ref('')
const report = ref<GateReport | null>(null)
const checkpoint = ref<CheckpointStatus | null>(null)
const showSample = ref(false)
const sample = ref<CheckpointSample | null>(null)
const sampleLoading = ref(false)
let loadToken = 0
let sampleToken = 0
let actionToken = 0

interface ActionSnapshot {
  token: number
  projectId: string
  chapterNo: number
  stage: Stage
}

function beginAction(): ActionSnapshot | null {
  if (!window.ink || !props.projectId || busy.value || operationBusy.value) return null
  busy.value = true
  return {
    token: ++actionToken,
    projectId: props.projectId,
    chapterNo: chapterNo.value,
    stage: stage.value,
  }
}

function isCurrentAction(action: ActionSnapshot): boolean {
  return (
    action.token === actionToken &&
    props.projectId === action.projectId &&
    chapterNo.value === action.chapterNo
  )
}

function endAction(action: ActionSnapshot): void {
  if (action.token === actionToken) busy.value = false
}

const stage = computed<Stage>(() => (status.value?.stage ?? 'idle') as Stage)
const liveProgress = computed(() =>
  props.projectId ? sync.progressFor(props.projectId, chapterNo.value) : null,
)
const liveStage = computed(() => liveProgress.value?.stage ?? stage.value)
const operationBusy = computed(() => sync.isBusy(props.projectId))
const projectRunning = computed(
  () =>
    Object.values(sync.pipelineByChapter)
      .filter((event) => event.projectId === props.projectId && event.status === 'running')
      .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))[0] ?? null,
)
const remoteLive = computed(() =>
  projectRunning.value && projectRunning.value.chapterNo !== chapterNo.value
    ? projectRunning.value
    : null,
)
const actionsDisabled = computed(
  () => Boolean(busy.value) || Boolean(checkpoint.value?.pending) || operationBusy.value,
)
const metaLabel = computed(() => `第 ${chapterNo.value} 章 · ${status.value?.stage ?? 'idle'}`)
const liveStatuses = computed(() => expandStageStatuses(liveProgress.value))
const liveStatusLabel = computed(() => {
  const status = liveProgress.value?.status
  const label =
    status === 'running'
      ? '运行中'
      : status === 'failed'
        ? '失败'
        : status === 'cancelled'
          ? '已中止'
          : '已完成'
  const attempt = liveProgress.value?.attempt
  return attempt && attempt > 1 ? `${label} · 第 ${attempt} 次尝试` : label
})
const targets = computed(() => nextStages(stage.value).filter((target) => target !== 'idle'))
// 主线前进（P6/P7/P8/P9）必须通过真正的阶段动作完成（P4 评审 / P6 机检 /
// P7 账本同步 / P8 定稿），不再提供可绕过门控的通用“转到 Px”按钮。
const visibleTargets = computed(() =>
  targets.value.filter((target) => !['P6', 'P7', 'P8', 'P9', 'done'].includes(target)),
)
const needsReason = computed(
  () =>
    stage.value === 'done' ||
    targets.value.some(
      (target) =>
        STAGE_INDEX[target] < STAGE_INDEX[stage.value] &&
        !(stage.value === 'P5' && target === 'P4') &&
        !(stage.value === 'P6' && target === 'P5'),
    ),
)
const canSubmit = computed(() => stage.value !== 'idle' && stage.value !== 'done')

function initialChapter(): number {
  const next = Math.max(1, props.archivedChapters + 1)
  return Math.min(props.totalChapters || next, next)
}

async function load(): Promise<void> {
  if (!window.ink || !props.projectId) return
  const token = ++loadToken
  const targetProject = props.projectId
  const targetChapter = chapterNo.value
  try {
    const [statusResult, checkpointResult] = await Promise.allSettled([
      window.ink.pipeline.status(targetProject, targetChapter),
      window.ink.checkpoint.status(targetProject),
    ])
    // 快速切章/后台刷新时，晚到的旧章节响应不能覆盖当前章节。
    if (
      token !== loadToken ||
      props.projectId !== targetProject ||
      chapterNo.value !== targetChapter
    ) {
      return
    }
    if (statusResult.status === 'fulfilled') status.value = statusResult.value
    if (checkpointResult.status === 'fulfilled') checkpoint.value = checkpointResult.value
    if (statusResult.status === 'rejected' && checkpointResult.status === 'rejected') {
      throw statusResult.reason
    }
  } catch (error) {
    if (token === loadToken && props.projectId === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }
}

async function passCheckpoint(noteText?: string): Promise<void> {
  const action = beginAction()
  if (!action) return
  try {
    const nextCheckpoint = await window.ink!.checkpoint.pass(
      action.projectId,
      noteText?.trim() || undefined,
    )
    if (!isCurrentAction(action)) return
    checkpoint.value = nextCheckpoint
    await load()
    if (!isCurrentAction(action)) return
    showSample.value = false
    note.value = 'G-C 归档抽查已通过'
    message.success(note.value)
  } catch (error) {
    if (isCurrentAction(action)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    endAction(action)
  }
}

async function openCheckpointSample(): Promise<void> {
  if (!window.ink || !props.projectId || !checkpoint.value?.chapterNo || sampleLoading.value) return
  const targetProject = props.projectId
  const targetChapter = checkpoint.value.chapterNo
  const token = ++sampleToken
  sampleLoading.value = true
  try {
    const nextSample = await window.ink.checkpoint.sample(targetProject, targetChapter)
    if (
      token !== sampleToken ||
      props.projectId !== targetProject ||
      checkpoint.value?.chapterNo !== targetChapter
    ) {
      return
    }
    sample.value = nextSample
    showSample.value = true
  } catch (error) {
    if (token === sampleToken && props.projectId === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === sampleToken) sampleLoading.value = false
  }
}

async function generateWorldPlan(): Promise<void> {
  const action = beginAction()
  if (!action) return
  try {
    const result = await window.ink!.chapter.worldPlan(action.projectId, action.chapterNo, {})
    if (!isCurrentAction(action)) return
    gateStore.applyReport(result.report)
    await load()
    if (!isCurrentAction(action)) return
    note.value = `P1 世界规则 ${result.rules} 条 · ${result.report.pass ? '门控通过' : `阻断 ${result.report.blocking.length} 项`}`
    message[result.report.pass ? 'success' : 'warning'](note.value)
  } catch (error) {
    if (isCurrentAction(action)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    endAction(action)
  }
}

async function runStageAction(
  actionType: 'review' | 'check' | 'ledger' | 'finalize',
): Promise<void> {
  const action = beginAction()
  if (!action) return
  try {
    if (actionType === 'review') {
      const result = await window.ink!.chapter.review(action.projectId, action.chapterNo, {})
      if (!isCurrentAction(action)) return
      gateStore.applyReport(result.report)
      note.value = `P4 评审 ${result.total} 分 · ${result.report.pass ? '通过' : `阻断 ${result.report.blocking.length} 项`}`
      message.success(note.value)
    } else if (actionType === 'check') {
      const report = await window.ink!.chapter.check(action.projectId, action.chapterNo)
      if (!isCurrentAction(action)) return
      gateStore.applyReport(report)
      note.value = report.pass ? 'P6 机检通过' : `P6 阻断 ${report.blocking.length} 项`
      message[report.pass ? 'success' : 'warning'](note.value)
    } else if (actionType === 'ledger') {
      const result = await window.ink!.chapter.syncLedger(action.projectId, action.chapterNo, {})
      if (!isCurrentAction(action)) return
      gateStore.applyReport(result.report)
      note.value = result.report.pass
        ? `P7 已同步 ${result.entities + result.items + result.foreshadows} 条账本变化`
        : `P7 阻断 ${result.report.blocking.length} 项`
      message[result.report.pass ? 'success' : 'warning'](note.value)
    } else {
      const archivedChapter = action.chapterNo
      const result = await window.ink!.chapter.finalize(action.projectId, action.chapterNo, {})
      if (!isCurrentAction(action)) return
      gateStore.applyReport(result.report)
      await advanceAfterArchive()
      note.value = `第 ${archivedChapter} 章 P8 定稿并归档 · ${formatLocalDateTime(result.receipt.committedAt)}${
        chapterNo.value !== archivedChapter ? ` · 已切换到第 ${chapterNo.value} 章` : ''
      }`
      message.success(note.value)
      return
    }
    await load()
  } catch (error) {
    if (isCurrentAction(action)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    endAction(action)
  }
}

async function submitCurrent(): Promise<void> {
  if (!canSubmit.value) return
  const action = beginAction()
  if (!action) return
  try {
    const brief = await window.ink!.pipeline.brief(action.projectId, action.stage as PipelineStage)
    if (!isCurrentAction(action)) return
    const nextReport = await window.ink!.pipeline.submit(
      action.projectId,
      action.stage as PipelineStage,
      { chapterNo: action.chapterNo, briefDigest: brief.digest },
      crypto.randomUUID(),
    )
    if (!isCurrentAction(action)) return
    report.value = nextReport
    gateStore.applyReport(nextReport)
    const passed = nextReport.pass
    const blocking = nextReport.blocking.length
    note.value = passed ? `${action.stage} 门控通过` : `${action.stage} 阻断 ${blocking} 项`
    message[passed ? 'success' : 'warning'](note.value)
    await load()
  } catch (error) {
    if (isCurrentAction(action)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    endAction(action)
  }
}

async function transitionTo(target: Stage): Promise<void> {
  const requiresReason =
    stage.value === 'done' ||
    (STAGE_INDEX[target] < STAGE_INDEX[stage.value] &&
      !(stage.value === 'P5' && target === 'P4') &&
      !(stage.value === 'P6' && target === 'P5'))
  if (requiresReason && !reason.value.trim()) {
    message.warning('跨阶段回退或重开必须填写原因')
    return
  }
  const action = beginAction()
  if (!action) return
  const targetReason = reason.value.trim()
  try {
    await window.ink!.pipeline.transition(
      action.projectId,
      action.chapterNo,
      target,
      targetReason || undefined,
    )
    if (!isCurrentAction(action)) return
    reason.value = ''
    await load()
    if (!isCurrentAction(action)) return
    note.value = `已迁移到 ${target}`
    message.success(note.value)
  } catch (error) {
    if (isCurrentAction(action)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    endAction(action)
  }
}

async function archive(): Promise<void> {
  const action = beginAction()
  if (!action) return
  try {
    const receipt = await window.ink!.pipeline.archive(action.projectId, action.chapterNo)
    if (!isCurrentAction(action)) return
    const archivedChapter = action.chapterNo
    await advanceAfterArchive()
    note.value = `第 ${archivedChapter} 章归档 committed · ${formatLocalDateTime(receipt.committedAt)}${
      chapterNo.value !== archivedChapter ? ` · 已切换到第 ${chapterNo.value} 章` : ''
    }`
    message.success('本章已归档')
  } catch (error) {
    if (isCurrentAction(action)) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    endAction(action)
  }
}

/** 归档后自动切到下一章；全书完成时停在当前章并提示。 */
async function advanceAfterArchive(): Promise<void> {
  const next = Math.min(props.totalChapters, chapterNo.value + 1)
  if (next <= chapterNo.value) {
    await load()
    note.value = `目标章数 ${props.totalChapters} 章已全部归档`
    return
  }
  chapterNo.value = next
  await load()
  note.value = `已归档第 ${next - 1} 章，切换到第 ${next} 章`
}

function followRemote(): void {
  if (remoteLive.value) chapterNo.value = remoteLive.value.chapterNo
}

function nextChapter(): void {
  if (chapterNo.value >= props.totalChapters) return
  chapterNo.value += 1
}

watch(
  () => props.projectId,
  () => {
    actionToken += 1
    sampleToken += 1
    loadToken += 1
    busy.value = false
    sampleLoading.value = false
    status.value = null
    checkpoint.value = null
    report.value = null
    note.value = ''
    reason.value = ''
    showSample.value = false
    sample.value = null
    chapterNo.value = initialChapter()
    void load()
  },
  { immediate: true },
)
watch(chapterNo, () => {
  sampleToken += 1
  sampleLoading.value = false
  status.value = null
  report.value = null
  note.value = ''
  reason.value = ''
  showSample.value = false
  sample.value = null
  void load()
})
watch(
  () => props.archivedChapters,
  (next, previous) => {
    // 后台归档让 archived 增长时，只有当前正停在“上一章下一章”的位置才自动跟随，
    // 避免用户手动选看旧章时被强行拉走。
    if (next <= previous) return
    if (chapterNo.value !== previous + 1) return
    chapterNo.value = Math.min(props.totalChapters, next + 1)
  },
)
watch(
  liveProgress,
  (event) => {
    if (event && event.status !== 'running') void load()
  },
  { deep: true },
)

onMounted(() => window.addEventListener('inkcube:submit-stage', submitCurrent))
onBeforeUnmount(() => window.removeEventListener('inkcube:submit-stage', submitCurrent))

useDataRefresh(
  ['checkpoint', 'pipeline', 'project'],
  () => load(),
  180,
  () => props.projectId,
)
</script>

<template>
  <section class="panel pipeline-board">
    <div class="panel-head">
      <div>
        <h2>单章流水线</h2>
        <span class="ink-muted">P0–P9 人工编排 · 门控通过后再迁移</span>
      </div>
      <n-input-number
        v-model:value="chapterNo"
        :min="1"
        :max="totalChapters"
        :disabled="busy || operationBusy"
        size="small"
      />
    </div>

    <stage-rail :current="liveStage" :statuses="liveStatuses" />

    <div v-if="liveProgress" class="pipeline-live" :class="liveProgress.status">
      <span class="pipeline-live-dot" />
      <strong>{{ liveProgress.stage }}</strong>
      <span>{{ liveStatusLabel }}</span>
      <span v-if="liveProgress.message" class="ink-muted">{{ liveProgress.message }}</span>
    </div>

    <div v-if="remoteLive" class="pipeline-remote">
      <span class="pipeline-live-dot running" />
      <span
        >第 {{ remoteLive.chapterNo }} 章正在 {{ remoteLive.stage }} · 当前查看第
        {{ chapterNo }} 章</span
      >
      <n-button size="tiny" secondary @click="followRemote">跟随运行章</n-button>
    </div>

    <div v-if="showCheckpoint !== false && checkpoint?.pending" class="checkpoint-banner">
      <div>
        <strong>G-C 归档抽查</strong>
        <span class="ink-muted"
          >第 {{ checkpoint.chapterNo }} 章已归档；通过前不得继续下一章。</span
        >
      </div>
      <div class="page-actions">
        <n-button size="small" secondary :loading="sampleLoading" @click="openCheckpointSample"
          >抽查详情</n-button
        >
        <n-button size="small" type="warning" :loading="busy" @click="passCheckpoint()"
          >通过 G-C</n-button
        >
      </div>
    </div>

    <div class="pipeline-meta">
      <n-tag size="small" :bordered="false" type="info">阶段 {{ stage }}</n-tag>
      <n-tag v-if="status?.blockingCount" size="small" :bordered="false" type="error"
        >阻断 {{ status.blockingCount }}</n-tag
      >
      <n-tag
        v-if="status?.score !== undefined && status?.score !== null"
        size="small"
        :bordered="false"
        type="success"
        >评分 {{ status.score }}</n-tag
      >
      <span class="ink-muted">{{
        status?.updatedAt ? formatLocalDateTime(status.updatedAt) : ''
      }}</span>
    </div>

    <div class="pipeline-actions" :class="{ 'is-locked': operationBusy }">
      <n-button
        v-if="stage === 'P1'"
        size="small"
        secondary
        :loading="busy"
        :disabled="actionsDisabled"
        @click="generateWorldPlan"
        >生成 P1 世界规则</n-button
      >
      <n-button
        v-if="stage === 'idle'"
        type="primary"
        :loading="busy"
        :disabled="actionsDisabled"
        @click="transitionTo('P0')"
        >开始 P0</n-button
      >
      <n-button
        v-if="stage === 'P3' || stage === 'P4' || stage === 'P5'"
        size="small"
        secondary
        :loading="busy"
        :disabled="actionsDisabled"
        @click="runStageAction('review')"
        >运行 P4 评审</n-button
      >
      <n-button
        v-if="stage === 'P4' || stage === 'P6'"
        size="small"
        secondary
        :loading="busy"
        :disabled="actionsDisabled"
        @click="runStageAction('check')"
        >运行 P6 机检</n-button
      >
      <n-button
        v-if="stage === 'P6' || stage === 'P7'"
        size="small"
        secondary
        :loading="busy"
        :disabled="actionsDisabled"
        @click="runStageAction('ledger')"
        >同步 P7 账本</n-button
      >
      <n-button
        v-if="stage === 'P7' || stage === 'P8'"
        size="small"
        secondary
        :loading="busy"
        :disabled="actionsDisabled"
        @click="runStageAction('finalize')"
        >定稿 P8 并归档</n-button
      >
      <n-button
        v-if="canSubmit"
        type="primary"
        :loading="busy"
        :disabled="actionsDisabled"
        @click="submitCurrent"
        >提交 {{ stage }} 门控</n-button
      >
      <n-button
        v-if="stage === 'P9'"
        type="primary"
        :loading="busy"
        :disabled="actionsDisabled"
        @click="archive"
        >归档并结束</n-button
      >
      <n-button
        v-for="target in visibleTargets"
        :key="target"
        size="small"
        secondary
        :loading="busy"
        :disabled="actionsDisabled"
        @click="transitionTo(target)"
        >转到 {{ target }}</n-button
      >
      <n-button
        v-if="stage === 'done' && chapterNo < totalChapters"
        size="small"
        secondary
        :disabled="actionsDisabled"
        @click="nextChapter"
        >下一章</n-button
      >
      <n-button size="small" text @click="router.push(`/p/${projectId}/manuscript/${chapterNo}`)"
        >打开稿件台</n-button
      >
    </div>

    <n-input
      v-if="needsReason"
      v-model:value="reason"
      size="small"
      placeholder="跨阶段回退 / 已归档重开原因（必填，写入迁移记录）"
    />
    <p v-if="stage === 'P5'" class="panel-note stage-guidance">
      P5 修订后正文已变化：请先运行 P4 评审重新评审，通过后再运行 P6 机检与 P7 账本同步。
    </p>
    <p class="panel-note">{{ note || metaLabel }}</p>
    <p v-if="report" class="panel-note">
      {{ report.pass ? '门控全绿' : `阻断 ${report.blocking.length} 项` }} · 建议
      {{ report.advisory.length }} 项 · rulepack {{ report.rulepackVersion }}
    </p>

    <checkpoint-sample-modal
      v-model:show="showSample"
      :sample="sample"
      :loading="busy"
      :disabled="operationBusy"
      @pass="passCheckpoint"
    />
  </section>
</template>
