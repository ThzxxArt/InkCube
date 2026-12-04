<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NInput, NInputNumber, NTag, useMessage } from 'naive-ui'
import type {
  CheckpointStatus,
  GateReport,
  PipelineStage,
  PipelineStatus,
  Stage,
} from '@inkcube/contract'
import { nextStages, STAGE_INDEX } from '@inkcube/domain'
import StageRail from '@/components/StageRail.vue'
import { useGateStore } from '@/stores/gates'

const props = defineProps<{
  projectId: string
  archivedChapters: number
  totalChapters: number
}>()

const message = useMessage()
const router = useRouter()
const gateStore = useGateStore()
const chapterNo = ref(1)
const status = ref<PipelineStatus | null>(null)
const busy = ref(false)
const reason = ref('')
const note = ref('')
const report = ref<GateReport | null>(null)
const checkpoint = ref<CheckpointStatus | null>(null)

const stage = computed<Stage>(() => (status.value?.stage ?? 'idle') as Stage)
const targets = computed(() => nextStages(stage.value).filter((target) => target !== 'idle'))
const needsReason = computed(
  () =>
    stage.value === 'done' ||
    targets.value.some((target) => STAGE_INDEX[stage.value] - STAGE_INDEX[target] > 1),
)
const canSubmit = computed(() => stage.value !== 'idle' && stage.value !== 'done')

function initialChapter(): number {
  const next = Math.max(1, props.archivedChapters + 1)
  return Math.min(props.totalChapters || next, next)
}

async function load(): Promise<void> {
  if (!window.ink || !props.projectId) return
  try {
    status.value = await window.ink.pipeline.status(props.projectId, chapterNo.value)
    checkpoint.value = await window.ink.checkpoint.status(props.projectId)
    note.value = `第 ${chapterNo.value} 章 · ${status.value.stage}`
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function passCheckpoint(): Promise<void> {
  if (!window.ink || !props.projectId || busy.value) return
  busy.value = true
  try {
    checkpoint.value = await window.ink.checkpoint.pass(props.projectId)
    await load()
    note.value = 'G-C 归档抽查已通过'
    message.success(note.value)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = false
  }
}

async function generateWorldPlan(): Promise<void> {
  if (!window.ink || !props.projectId || busy.value) return
  busy.value = true
  try {
    const result = await window.ink.chapter.worldPlan(props.projectId, chapterNo.value, {})
    gateStore.applyReport(result.report)
    await load()
    note.value = `P1 世界规则 ${result.rules} 条 · ${result.report.pass ? '门控通过' : `阻断 ${result.report.blocking.length} 项`}`
    message[result.report.pass ? 'success' : 'warning'](note.value)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = false
  }
}

async function submitCurrent(): Promise<void> {
  if (!window.ink || !props.projectId || busy.value || !canSubmit.value) return
  busy.value = true
  try {
    const brief = await window.ink.pipeline.brief(props.projectId, stage.value as PipelineStage)
    report.value = await window.ink.pipeline.submit(
      props.projectId,
      stage.value as PipelineStage,
      { chapterNo: chapterNo.value, briefDigest: brief.digest },
      crypto.randomUUID(),
    )
    gateStore.applyReport(report.value)
    const passed = report.value.pass
    const blocking = report.value.blocking.length
    await load()
    note.value = passed ? `${stage.value} 门控通过` : `${stage.value} 阻断 ${blocking} 项`
    message[passed ? 'success' : 'warning'](note.value)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = false
  }
}

async function transitionTo(target: Stage): Promise<void> {
  if (!window.ink || !props.projectId || busy.value) return
  const requiresReason =
    stage.value === 'done' || STAGE_INDEX[stage.value] - STAGE_INDEX[target] > 1
  if (requiresReason && !reason.value.trim()) {
    message.warning('跨阶段回退或重开必须填写原因')
    return
  }
  busy.value = true
  try {
    await window.ink.pipeline.transition(
      props.projectId,
      chapterNo.value,
      target,
      reason.value.trim() || undefined,
    )
    reason.value = ''
    await load()
    note.value = `已迁移到 ${target}`
    message.success(note.value)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = false
  }
}

async function archive(): Promise<void> {
  if (!window.ink || !props.projectId || busy.value) return
  busy.value = true
  try {
    const receipt = await window.ink.pipeline.archive(props.projectId, chapterNo.value)
    await load()
    note.value = `归档 committed · ${receipt.committedAt}`
    message.success('本章已归档')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = false
  }
}

watch(
  () => props.projectId,
  () => {
    chapterNo.value = initialChapter()
    void load()
  },
  { immediate: true },
)
watch(chapterNo, () => {
  report.value = null
  void load()
})
</script>

<template>
  <section class="panel pipeline-board">
    <div class="panel-head">
      <div>
        <h2>单章流水线</h2>
        <span class="ink-muted">P0–P9 人工编排 · 门控通过后再迁移</span>
      </div>
      <n-input-number v-model:value="chapterNo" :min="1" :max="totalChapters" size="small" />
    </div>

    <stage-rail :current="stage" />

    <div v-if="checkpoint?.pending" class="checkpoint-banner">
      <div>
        <strong>G-C 归档抽查</strong>
        <span class="ink-muted"
          >第 {{ checkpoint.chapterNo }} 章已归档；通过前不得继续下一章。</span
        >
      </div>
      <n-button size="small" type="warning" :loading="busy" @click="passCheckpoint"
        >通过 G-C</n-button
      >
    </div>

    <div class="pipeline-meta">
      <n-tag size="small" :bordered="false" type="info">阶段 {{ stage }}</n-tag>
      <n-tag v-if="status?.blockingCount" size="small" :bordered="false" type="error"
        >阻断 {{ status.blockingCount }}</n-tag
      >
      <n-tag v-if="status?.score !== undefined" size="small" :bordered="false" type="success"
        >评分 {{ status.score }}</n-tag
      >
      <span class="ink-muted">{{ status?.updatedAt }}</span>
    </div>

    <div class="pipeline-actions">
      <n-button
        v-if="stage === 'P1'"
        size="small"
        secondary
        :loading="busy"
        :disabled="checkpoint?.pending"
        @click="generateWorldPlan"
        >生成 P1 世界规则</n-button
      >
      <n-button
        v-if="stage === 'idle'"
        type="primary"
        :loading="busy"
        :disabled="checkpoint?.pending"
        @click="transitionTo('P0')"
        >开始 P0</n-button
      >
      <n-button
        v-if="canSubmit"
        type="primary"
        :loading="busy"
        :disabled="checkpoint?.pending"
        @click="submitCurrent"
        >提交 {{ stage }} 门控</n-button
      >
      <n-button
        v-if="stage === 'P9'"
        type="primary"
        :loading="busy"
        :disabled="checkpoint?.pending"
        @click="archive"
        >归档并结束</n-button
      >
      <n-button
        v-for="target in targets.filter((item) => item !== 'done')"
        :key="target"
        size="small"
        secondary
        :loading="busy"
        :disabled="checkpoint?.pending"
        @click="transitionTo(target)"
        >转到 {{ target }}</n-button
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
    <p v-if="note" class="panel-note">{{ note }}</p>
    <p v-if="report" class="panel-note">
      {{ report.pass ? '门控全绿' : `阻断 ${report.blocking.length} 项` }} · 建议
      {{ report.advisory.length }} 项 · rulepack {{ report.rulepackVersion }}
    </p>
  </section>
</template>
