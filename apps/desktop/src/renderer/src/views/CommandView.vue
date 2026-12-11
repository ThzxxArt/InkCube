<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NButton, NInput, NModal, useMessage } from 'naive-ui'
import { useRoute, useRouter } from 'vue-router'
import type {
  BlueprintDocument,
  BlueprintGateStatus,
  ForeshadowLedgerRow,
  ModelActivity,
  QualityRow,
  RuntimeOperation,
} from '@inkcube/contract'
import GateStrip from '@/components/GateStrip.vue'
import ModelActivityPanel from '@/components/ModelActivity.vue'
import NightRunPanel from '@/components/NightRunPanel.vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import PipelineBoard from '@/components/PipelineBoard.vue'
import PluginSlot from '@/components/PluginSlot.vue'
import { usePluginStore } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'
import { useRuntimeStore } from '@/stores/runtime'
import { useSyncStore } from '@/stores/sync'
import { friendlyError } from '@/utils/errors'
import { scoreChartDomain, scoreChartPercent } from '@/utils/score-chart'
import { expandStageStatuses } from '@/utils/stage-progress'

const message = useMessage()
const store = useProjectStore()
const runtimeStore = useRuntimeStore()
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
const operationBusy = computed(() => (projectId.value ? sync.isBusy(projectId.value) : false))
const foreshadows = ref<ForeshadowLedgerRow[]>([])
const qualityRows = ref<QualityRow[]>([])
const blueprintGate = ref<BlueprintGateStatus | null>(null)
const confirmingBlueprint = ref(false)
const showBlueprint = ref(false)
const blueprintDraft = ref<BlueprintDocument | null>(null)
const blueprintJson = ref('')
const blueprintSaving = ref(false)
const blueprintError = ref('')
const pendingForeshadows = computed(() =>
  foreshadows.value.filter((item) => item.state === 'planted' || item.state === 'advanced'),
)
const archived = computed(() => store.activeProject?.archivedChapters ?? 0)
const nextChapter = computed(() =>
  Math.max(1, Math.min(store.activeProject?.totalChapters ?? 1, archived.value + 1)),
)
const overdueForeshadows = computed(() =>
  pendingForeshadows.value.filter(
    (item) => item.plannedPayoff !== null && item.plannedPayoff < archived.value,
  ),
)
const recentScores = computed(() =>
  qualityRows.value
    .filter((row) => row.score !== null)
    .slice(-10)
    .map((row) => ({ chapterNo: row.chapterNo, score: row.score ?? 0, words: row.wordCount })),
)
const minScore = computed(() => store.detail?.minScore ?? 120)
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
const activeOperation = computed(() => runtimeStore.operationForProject(projectId.value))
const runningEvent = computed(
  () =>
    Object.values(sync.pipelineByChapter)
      .filter((event) => event.projectId === projectId.value && event.status === 'running')
      .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))[0] ?? null,
)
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

let loadToken = 0
async function loadData(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const token = ++loadToken
  const targetProject = projectId.value
  try {
    const [nextForeshadows, gate, rows] = await Promise.all([
      window.ink.worldbook.foreshadows(targetProject),
      window.ink.blueprint.gate(targetProject),
      window.ink.quality.list(targetProject),
    ])
    // 快速切换项目时，旧项目的慢请求不能覆盖新项目看板。
    if (token !== loadToken || projectId.value !== targetProject) return
    foreshadows.value = nextForeshadows
    blueprintGate.value = gate
    qualityRows.value = rows
    await store.loadDetail(targetProject)
  } catch (error) {
    if (token === loadToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }
}

async function acceptBlueprint(): Promise<void> {
  if (!window.ink || !projectId.value || confirmingBlueprint.value || operationBusy.value) return
  confirmingBlueprint.value = true
  try {
    blueprintGate.value = await window.ink.blueprint.confirm(projectId.value)
    message.success('G-B 已确认，P1/P2 可以继续')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    confirmingBlueprint.value = false
  }
}

async function cancelBlueprint(): Promise<void> {
  if (!projectId.value || !window.ink) return
  blueprintProgress.value = '正在中止蓝图生成…'
  await window.ink.run.cancel(`blueprint:${projectId.value}`)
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

async function runBlueprintGeneration(preserveEdits: boolean): Promise<void> {
  if (!window.ink || !projectId.value || blueprintLoading.value || operationBusy.value) return
  blueprintLoading.value = true
  blueprintActivity.value = null
  blueprintProgress.value = preserveEdits ? '保留已改条目并重新生成…' : '准备生成蓝图…'
  const unsubscribe = window.ink.blueprint.onProgress((text) => {
    blueprintProgress.value = text
  })
  try {
    const report = await window.ink.blueprint.generate(projectId.value, {
      chapterCount: blueprintDraft.value?.volumes?.[0]?.chapters ?? 10,
      preserveEdits,
    })
    blueprintResult.value = `${report.volumes} 卷 · ${report.chapters} 张章卡 · ${report.entities} 个实体 · ${report.logline}`
    blueprintProgress.value = '蓝图与章卡已生成'
    message.success('蓝图与章卡已生成，可在章卡表查看')
    await store.refresh()
    await loadData()
  } catch (error) {
    const aborted =
      (error instanceof DOMException && error.name === 'AbortError') ||
      /abort|中止/u.test(error instanceof Error ? error.message : String(error))
    blueprintProgress.value = aborted ? '蓝图生成已中止' : ''
    message[aborted ? 'info' : 'error'](
      aborted ? '蓝图生成已中止' : error instanceof Error ? error.message : String(error),
    )
  } finally {
    unsubscribe()
    blueprintLoading.value = false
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
  blueprintError.value = ''
  blueprintDraft.value = await window.ink.blueprint.detail(projectId.value)
  if (!blueprintDraft.value) {
    message.warning('蓝图尚未生成')
    return
  }
  blueprintJson.value = JSON.stringify(editableBlueprint(blueprintDraft.value), null, 2)
  showBlueprint.value = true
}

async function saveAndRegenerate(): Promise<void> {
  if (operationBusy.value) return
  await saveBlueprint()
  if (blueprintError.value) return
  await regenerateBlueprint()
  showBlueprint.value = false
}

async function saveBlueprint(): Promise<void> {
  if (!window.ink || !projectId.value || blueprintSaving.value || operationBusy.value) return
  blueprintSaving.value = true
  blueprintError.value = ''
  try {
    const parsed = JSON.parse(blueprintJson.value) as BlueprintDocument
    blueprintDraft.value = await window.ink.blueprint.save(projectId.value, parsed)
    blueprintGate.value = await window.ink.blueprint.gate(projectId.value)
    blueprintJson.value = JSON.stringify(editableBlueprint(blueprintDraft.value), null, 2)
    message.success('蓝图已保存；G-B digest 已更新，需要重新确认')
  } catch (error) {
    blueprintError.value = friendlyError(error)
  } finally {
    blueprintSaving.value = false
  }
}

onMounted(() => {
  unsubscribeActivity =
    window.ink?.model?.onActivity((activity) => {
      if (!activity) return
      if (activity.scope !== 'blueprint') return
      if (projectId.value && activity.projectId !== projectId.value) return
      blueprintActivity.value = activity
    }) ?? null
  void loadData()
  if (route.query.nightrun === '1') nightOpen.value = true
})

onBeforeUnmount(() => {
  unsubscribeActivity?.()
})

useDataRefresh(
  ['project', 'quality', 'pipeline', 'outline'],
  () => {
    if (projectId.value) return loadData()
  },
  180,
  () => projectId.value,
)

watch(projectId, async (next, previous) => {
  if (!next || next === previous) return
  foreshadows.value = []
  qualityRows.value = []
  blueprintGate.value = null
  blueprintResult.value = ''
  blueprintProgress.value = ''
  blueprintActivity.value = null
  blueprintDraft.value = null
  blueprintJson.value = ''
  blueprintError.value = ''
  showBlueprint.value = false
  nightOpen.value = false
  await loadData()
})

watch(
  () => route.query.nightrun,
  (value) => {
    if (value === '1') nightOpen.value = true
  },
)
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Command</p>
        <h1>指挥台</h1>
        <p class="ink-muted">{{ store.activeProject?.title ?? '未打开项目' }} · 全书进度与下一步</p>
      </div>
      <div class="page-actions">
        <n-button secondary @click="router.push(`/p/${projectId}/trace`)">查看轨迹</n-button>
        <n-button v-if="blueprintGate?.exists" secondary @click="openBlueprint"
          >查看/编辑蓝图</n-button
        >
        <n-button
          secondary
          :loading="blueprintLoading"
          :disabled="operationBusy"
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
        <n-button type="primary" @click="nightOpen = true">开始夜航</n-button>
      </div>
    </header>

    <section v-if="commandOperation" class="panel command-live">
      <div class="command-live-main">
        <span
          class="pipeline-live-dot"
          :class="{ running: operationProgress?.status === 'running' }"
        />
        <div>
          <strong>{{ commandOperationLabel }}</strong>
          <span class="ink-muted">
            {{ commandOperation.startedAt.slice(11, 19) }} 开始 · 项目写锁已持有，其他章节仍可查看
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

    <section v-if="blueprintGate?.pending" class="panel checkpoint-banner gb-banner">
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

    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-label">已归档章数</span>
        <strong>{{ store.activeProject?.archivedChapters ?? 0 }}</strong>
        <span class="ink-muted">/ {{ store.activeProject?.totalChapters ?? 0 }} 章</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">总字数</span>
        <strong>{{ (totalWords / 10000).toFixed(1) }} 万</strong>
        <span class="ink-muted">全项目 {{ totalWords.toLocaleString() }} 字</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">平均分</span>
        <strong>{{ store.activeProject?.averageScore ?? '—' }}</strong>
        <span class="ink-muted">门槛 {{ store.detail?.minScore ?? 120 }} / 150</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">未回收伏笔</span>
        <strong>{{ pendingForeshadows.length }}</strong>
        <span class="ink-muted">{{ overdueForeshadows.length }} 条逾期</span>
      </div>
    </div>

    <section v-if="widgets.length" class="panel plugin-widget-panel">
      <div class="panel-head">
        <h2>插件看板</h2>
        <span class="ink-muted">command.widget · 只读统计</span>
      </div>
      <plugin-slot slot="command.widget" variant="cards" />
    </section>

    <div class="panel-grid">
      <pipeline-board
        :project-id="projectId"
        :archived-chapters="store.activeProject?.archivedChapters ?? 0"
        :total-chapters="store.activeProject?.totalChapters ?? 120"
      />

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

    <section class="panel">
      <div class="panel-head">
        <h2>门控灯带</h2>
        <span class="ink-muted">一次展示全部阻塞项</span>
      </div>
      <gate-strip :chapter-no="nextChapter" />
    </section>

    <section class="panel next-panel">
      <div>
        <span class="eyebrow">Next</span>
        <h2>下一章从 P0 立项走到 P9 归档</h2>
        <p class="ink-muted">
          上方流水线可逐阶段提交门控、迁移、回退与归档；也可在稿件台直接生成整章。当前下一章为第
          {{ nextChapter }} 章。
        </p>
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
      </div>
      <n-button type="primary" @click="router.push(`/p/${projectId}/manuscript/${nextChapter}`)">
        打开第 {{ nextChapter }} 章稿件台
      </n-button>
    </section>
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
