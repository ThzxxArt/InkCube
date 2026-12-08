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
} from '@inkcube/contract'
import GateStrip from '@/components/GateStrip.vue'
import ModelActivityPanel from '@/components/ModelActivity.vue'
import NightRunPanel from '@/components/NightRunPanel.vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import PipelineBoard from '@/components/PipelineBoard.vue'
import PluginSlot from '@/components/PluginSlot.vue'
import { usePluginStore } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'
import { useSyncStore } from '@/stores/sync'
import { expandStageStatuses } from '@/utils/stage-progress'

const message = useMessage()
const store = useProjectStore()
const sync = useSyncStore()
const pluginStore = usePluginStore()
const router = useRouter()
const route = useRoute()
const widgets = computed(() => pluginStore.forSlot('command.widget'))
const nightOpen = ref(false)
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
const maxScore = computed(() => Math.max(150, ...recentScores.value.map((item) => item.score)))
const averageRecent = computed(() => {
  if (recentScores.value.length === 0) return null
  return Math.round(
    recentScores.value.reduce((sum, item) => sum + item.score, 0) / recentScores.value.length,
  )
})
const totalWords = computed(() => store.detail?.totalWords ?? 0)

async function loadData(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const [nextForeshadows, gate, rows] = await Promise.all([
    window.ink.worldbook.foreshadows(projectId.value),
    window.ink.blueprint.gate(projectId.value),
    window.ink.quality.list(projectId.value),
  ])
  foreshadows.value = nextForeshadows
  blueprintGate.value = gate
  qualityRows.value = rows
  await store.loadDetail()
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
  await saveBlueprint()
  if (blueprintError.value) return
  await regenerateBlueprint()
  showBlueprint.value = false
}

async function saveBlueprint(): Promise<void> {
  if (!window.ink || !projectId.value || blueprintSaving.value) return
  blueprintSaving.value = true
  blueprintError.value = ''
  try {
    const parsed = JSON.parse(blueprintJson.value) as BlueprintDocument
    blueprintDraft.value = await window.ink.blueprint.save(projectId.value, parsed)
    blueprintGate.value = await window.ink.blueprint.gate(projectId.value)
    blueprintJson.value = JSON.stringify(editableBlueprint(blueprintDraft.value), null, 2)
    message.success('蓝图已保存；G-B digest 已更新，需要重新确认')
  } catch (error) {
    blueprintError.value = error instanceof Error ? error.message : String(error)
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
        <n-button secondary :loading="blueprintLoading" @click="generateBlueprint"
          >生成蓝图</n-button
        >
        <n-button v-if="blueprintLoading" type="warning" secondary @click="cancelBlueprint"
          >中止蓝图</n-button
        >
        <n-button type="primary" @click="nightOpen = true">开始夜航</n-button>
      </div>
    </header>

    <section v-if="blueprintGate?.pending" class="panel checkpoint-banner gb-banner">
      <div>
        <strong>G-B 蓝图确认</strong>
        <span class="ink-muted">蓝图已生成；接受前 P1 世界规则与 P2 章卡门控不可提交。</span>
      </div>
      <div class="page-actions">
        <n-button secondary @click="openBlueprint">就地编辑</n-button>
        <n-button secondary :loading="blueprintLoading" @click="regenerateBlueprint"
          >保留修改重生成</n-button
        >
        <n-button type="primary" :loading="confirmingBlueprint" @click="acceptBlueprint"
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
          <span class="ink-muted">均分 {{ averageRecent ?? '—' }}</span>
        </div>
        <div
          v-if="recentScores.length"
          class="bar-chart"
          role="img"
          aria-label="最近 10 章评分柱状图"
        >
          <div
            v-for="item in recentScores"
            :key="item.chapterNo"
            class="bar"
            :style="{ height: `${(item.score / maxScore) * 100}%` }"
            :title="`第 ${item.chapterNo} 章：${item.score}`"
          />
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
          @click="saveAndRegenerate"
          >保存并保留修改重生成</n-button
        >
        <n-button type="primary" :loading="blueprintSaving" @click="saveBlueprint"
          >保存蓝图</n-button
        >
      </div>
    </n-modal>
    <night-run-panel v-model:show="nightOpen" :project-id="projectId" />
  </section>
</template>
