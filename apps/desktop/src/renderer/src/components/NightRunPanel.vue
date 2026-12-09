<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  NAlert,
  NButton,
  NInput,
  NInputNumber,
  NModal,
  NSelect,
  NSwitch,
  NTag,
  useMessage,
} from 'naive-ui'
import {
  DEFAULT_NIGHT_RUN_BUDGET_CENTS,
  DEFAULT_NIGHT_RUN_CHAPTERS,
  type ModelActivity,
  type NightRunReport,
} from '@inkcube/contract'
import ModelActivityPanel from '@/components/ModelActivity.vue'
import { useProjectStore } from '@/stores/project'
import { useRuntimeStore } from '@/stores/runtime'
import { useSettingsStore } from '@/stores/settings'
import { useSyncStore } from '@/stores/sync'
import { useUiStore } from '@/stores/ui'
import { expandStageStatuses } from '@/utils/stage-progress'

const props = defineProps<{
  projectId: string
  show: boolean
}>()
const emit = defineEmits<{
  'update:show': [value: boolean]
}>()

const message = useMessage()
const router = useRouter()
const ui = useUiStore()
const projectStore = useProjectStore()
const runtimeStore = useRuntimeStore()
const settingsStore = useSettingsStore()
const sync = useSyncStore()
const visible = computed({
  get: () => props.show,
  set: (value) => emit('update:show', value),
})
const chapters = ref<number | null>(DEFAULT_NIGHT_RUN_CHAPTERS)
const budgetYuan = ref<number | null>(DEFAULT_NIGHT_RUN_BUDGET_CENTS / 100)
const minScore = ref<number | null>(120)
const autoRevise = ref(true)
const onError = ref<'pause' | 'skip'>('pause')
const running = ref(false)
const runProjectId = ref('')
const reportProjectId = ref('')
const progress = ref('')
const activity = ref<ModelActivity | null>(null)
const nightRunTask = computed(
  () => runtimeStore.operations.find((operation) => operation.kind === 'nightrun') ?? null,
)
const nightRunTaskHere = computed(() => nightRunTask.value?.projectId === props.projectId)
const anyNightRun = computed(() => Boolean(nightRunTask.value) || running.value)
const runningHere = computed(
  () => (running.value && runProjectId.value === props.projectId) || nightRunTaskHere.value,
)
const runningProject = computed(() =>
  projectStore.projects.find(
    (project) => project.id === (nightRunTask.value?.projectId ?? ui.nightRunProjectId),
  ),
)
const operationBusy = computed(() => sync.isBusy(props.projectId))
const activityStages = computed(() =>
  expandStageStatuses(
    props.projectId ? sync.progressFor(props.projectId, activity.value?.chapterNo ?? 1) : null,
  ),
)
let unsubscribeActivity: (() => void) | null = null
const report = ref<NightRunReport | null>(null)
const keyConfigured = ref(false)
const keyTail = ref<string | null>(null)
const keyInput = ref('')
const savingKey = ref(false)

const onErrorOptions = [
  { label: '挂起，保留断点', value: 'pause' },
  { label: '跳过，继续下一章', value: 'skip' },
]

async function refreshKey(): Promise<void> {
  if (!window.ink) return
  const status = await window.ink.llm.status()
  keyConfigured.value = status.configured
  keyTail.value = status.keyTail
}

async function saveKey(): Promise<void> {
  if (!window.ink || !keyInput.value.trim()) return
  savingKey.value = true
  try {
    const status = await window.ink.secrets.save(keyInput.value)
    keyConfigured.value = status.configured
    keyTail.value = status.tail
    keyInput.value = ''
    message.success('密钥已写入系统钥匙串')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    savingKey.value = false
  }
}

async function start(): Promise<void> {
  if (!window.ink || !props.projectId || running.value || operationBusy.value) return
  if (anyNightRun.value) {
    message.warning(
      `夜航正在《${runningProject.value?.title ?? '其他项目'}》运行；同一时间只允许一个夜航任务`,
    )
    return
  }
  if (!keyConfigured.value) {
    message.warning('请先在设置中配置模型 API Key')
    return
  }
  running.value = true
  runProjectId.value = props.projectId
  reportProjectId.value = props.projectId
  ui.nightRunRunning = true
  ui.nightRunProjectId = props.projectId
  report.value = null
  activity.value = null
  progress.value = '准备夜航…'
  const unsubscribe = window.ink.nightRun.onProgress((text) => {
    progress.value = text
  })
  try {
    report.value = await window.ink.nightRun.start(props.projectId, {
      chapters: Math.max(1, Math.round(chapters.value ?? DEFAULT_NIGHT_RUN_CHAPTERS)),
      budgetCents: Math.max(
        1,
        Math.round((budgetYuan.value ?? DEFAULT_NIGHT_RUN_BUDGET_CENTS / 100) * 100),
      ),
      minScore: Math.max(90, Math.round(minScore.value ?? 120)),
      autoRevise: autoRevise.value,
      maxReviseRounds: settingsStore.appSettings.autoReviseRounds,
      onError: onError.value,
    })
    progress.value = report.value.error
      ? `夜航异常：${report.value.error}`
      : report.value.paused
        ? '预算或质量触发挂起，保留断点'
        : '夜航完成'
    await projectStore.refresh()
  } catch (error) {
    const aborted =
      (error instanceof DOMException && error.name === 'AbortError') ||
      /abort|中止/u.test(error instanceof Error ? error.message : String(error))
    progress.value = aborted ? '夜航已中止，断点已保留' : ''
    message[aborted ? 'info' : 'error'](
      aborted ? '夜航已中止' : error instanceof Error ? error.message : String(error),
    )
  } finally {
    unsubscribe()
    running.value = false
    ui.nightRunRunning = false
    ui.nightRunProjectId = null
  }
}

async function cancel(): Promise<void> {
  if (!window.ink) return
  const key =
    nightRunTask.value?.key ??
    (runProjectId.value || ui.nightRunProjectId
      ? `nightrun:${runProjectId.value || ui.nightRunProjectId}`
      : '')
  if (!key) return
  progress.value = '正在中止夜航…'
  await window.ink.run.cancel(key)
}

function goRunningProject(): void {
  const id = nightRunTask.value?.projectId ?? ui.nightRunProjectId
  if (!id) return
  projectStore.select(id)
  visible.value = false
  void router.push(`/p/${id}/command`)
}

function statusType(status: 'done' | 'skipped' | 'paused'): 'success' | 'warning' | 'error' {
  if (status === 'done') return 'success'
  return status === 'paused' ? 'error' : 'warning'
}

onMounted(() => {
  unsubscribeActivity =
    window.ink?.model?.onActivity((event) => {
      if (!event) return
      if (event.scope !== 'nightrun') return
      if (props.projectId && event.projectId !== props.projectId) return
      activity.value = event
    }) ?? null
})

onBeforeUnmount(() => {
  unsubscribeActivity?.()
})

watch(
  () => props.show,
  async (value) => {
    if (!value) return
    void refreshKey()
    if (!settingsStore.loaded) await settingsStore.load()
    const configured = settingsStore.appSettings.nightBudgetCents
    budgetYuan.value =
      Number.isFinite(configured) && configured > 0
        ? Math.max(1, Math.round(configured / 100))
        : DEFAULT_NIGHT_RUN_BUDGET_CENTS / 100
    if (projectStore.activeProject) {
      await projectStore.loadDetail()
      minScore.value = projectStore.detail?.minScore ?? 120
    }
  },
)

watch(
  () => props.projectId,
  (next, previous) => {
    if (!next || !previous || next === previous) return
    const runningProjectId = nightRunTask.value?.projectId ?? runProjectId.value
    if (!anyNightRun.value || runningProjectId !== previous) return
    visible.value = false
    const title =
      projectStore.projects.find((project) => project.id === previous)?.title ?? '上一项目'
    message.info(`夜航仍在《${title}》后台继续；可从项目切换器返回查看或中止`)
  },
)
</script>

<template>
  <n-modal
    v-model:show="visible"
    preset="card"
    title="夜航控制台"
    class="nightrun-modal"
    :bordered="false"
  >
    <div class="nightrun-form">
      <label class="field">
        <span>章数上限</span>
        <n-input-number v-model:value="chapters" :min="1" :max="20" />
      </label>
      <label class="field">
        <span>预算上限（元）</span>
        <n-input-number v-model:value="budgetYuan" :min="0.01" :step="1" />
      </label>
      <label class="field">
        <span>质量下限</span>
        <n-input-number v-model:value="minScore" :min="90" :max="140" />
      </label>
      <label class="field">
        <span>异常策略</span>
        <n-select v-model:value="onError" :options="onErrorOptions" />
      </label>
      <div class="switch-row">
        <span
          >自动修订（最多 {{ settingsStore.appSettings.autoReviseRounds }} 轮，总计
          {{ settingsStore.appSettings.autoReviseRounds + 1 }} 次尝试）</span
        >
        <n-switch v-model:value="autoRevise" />
      </div>
      <div class="switch-row">
        <span>预算耗尽立即挂起</span>
        <n-tag size="small" :bordered="false" type="warning">强制</n-tag>
      </div>
    </div>

    <n-alert v-if="!keyConfigured" type="warning" :bordered="false" class="nightrun-alert">
      尚未配置模型 API Key。密钥只写入系统钥匙串，不落项目目录、日志或轨迹。
      <div class="key-row">
        <n-input
          v-model:value="keyInput"
          type="password"
          show-password-on="click"
          placeholder="sk-..."
        />
        <n-button :loading="savingKey" @click="saveKey">保存密钥</n-button>
      </div>
    </n-alert>
    <p v-else class="panel-note">密钥已配置 · 尾号 {{ keyTail }}</p>

    <n-alert
      v-if="anyNightRun && !nightRunTaskHere"
      type="warning"
      :bordered="false"
      class="nightrun-alert"
    >
      夜航正在《{{ runningProject?.title ?? '其他项目' }}》后台运行；同一时间只允许一个夜航任务。
      <div class="page-actions wrap" style="margin-top: 8px">
        <n-button size="small" secondary @click="goRunningProject">回到该项目</n-button>
        <n-button size="small" secondary data-allow-busy @click="cancel">中止后台夜航</n-button>
      </div>
    </n-alert>
    <n-alert
      v-else-if="nightRunTaskHere && !running"
      type="info"
      :bordered="false"
      class="nightrun-alert"
    >
      已从主进程恢复后台夜航状态；进度事件会在下一次刷新后继续。
      <div class="page-actions wrap" style="margin-top: 8px">
        <n-button size="small" secondary data-allow-busy @click="cancel">中止后台夜航</n-button>
      </div>
    </n-alert>

    <ModelActivityPanel
      v-if="runningHere && (activity || progress)"
      :activity="activity"
      title="夜航正在推进"
      :fallback="progress || '正在连接模型…'"
      :active="runningHere"
      :stages="activityStages"
      class="nightrun-activity"
    />

    <div class="page-actions wrap nightrun-actions">
      <n-button
        type="primary"
        :loading="runningHere"
        :disabled="runningHere || operationBusy || (anyNightRun && !runningHere)"
        @click="start"
      >
        {{ runningHere ? '夜航运行中' : '开始夜航' }}
      </n-button>
      <n-button v-if="runningHere" type="warning" secondary data-allow-busy @click="cancel"
        >中止夜航</n-button
      >
      <span v-if="progress && !runningHere && reportProjectId === projectId" class="ink-muted">{{
        progress
      }}</span>
    </div>

    <template v-if="report && reportProjectId === projectId">
      <div class="stat-grid nightrun-stats">
        <div class="stat-card">
          <span class="stat-label">完成</span><strong>{{ report.completed }}</strong>
        </div>
        <div class="stat-card">
          <span class="stat-label">跳过</span><strong>{{ report.skipped }}</strong>
        </div>
        <div class="stat-card">
          <span class="stat-label">花费</span
          ><strong>¥{{ (report.costCents / 100).toFixed(2) }}</strong>
        </div>
        <div class="stat-card">
          <span class="stat-label">状态</span>
          <strong>{{ report.paused ? '已挂起' : '已结束' }}</strong>
        </div>
      </div>
      <table class="data-table">
        <thead>
          <tr>
            <th>章</th>
            <th>状态</th>
            <th>得分</th>
            <th>判定</th>
            <th>字数</th>
            <th>拒绝项</th>
            <th>轮次</th>
            <th>花费</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="record in report.records" :key="record.chapterNo">
            <td class="mono">#{{ String(record.chapterNo).padStart(3, '0') }}</td>
            <td>
              <n-tag size="small" :bordered="false" :type="statusType(record.status)">
                {{ record.status }}
              </n-tag>
            </td>
            <td class="mono">{{ record.score }}</td>
            <td>
              <n-tag
                size="small"
                :bordered="false"
                :type="
                  record.status === 'done'
                    ? 'success'
                    : record.scoreAvailable === false
                      ? 'warning'
                      : record.scorePassed === false
                        ? 'error'
                        : 'warning'
                "
              >
                {{
                  record.status === 'done'
                    ? '已归档'
                    : record.scoreAvailable === false
                      ? '未进入 P4 评分'
                      : record.scorePassed === false
                        ? '分数未达标'
                        : '分数达标/门控阻断'
                }}
              </n-tag>
              <span v-if="record.blockingCodes?.length" class="mono ink-muted">
                {{ record.blockingCodes.join(' · ') }}
              </span>
            </td>
            <td class="mono">{{ record.words }}</td>
            <td class="mono">{{ record.rejected }}</td>
            <td class="mono">{{ record.attempts ?? 1 }}</td>
            <td class="mono">¥{{ (record.costCents / 100).toFixed(2) }}</td>
          </tr>
        </tbody>
      </table>
      <p class="panel-note">未达标章标黄待人工；夜航不跳过门控，门控未过不会归档。</p>
    </template>
  </n-modal>
</template>
