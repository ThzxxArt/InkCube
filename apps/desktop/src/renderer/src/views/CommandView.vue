<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NButton, useMessage } from 'naive-ui'
import { useRouter } from 'vue-router'
import type { BlueprintGateStatus, ForeshadowLedgerRow, QualityRow } from '@inkcube/contract'
import GateStrip from '@/components/GateStrip.vue'
import NightRunPanel from '@/components/NightRunPanel.vue'
import PipelineBoard from '@/components/PipelineBoard.vue'
import { useProjectStore } from '@/stores/project'

const message = useMessage()
const store = useProjectStore()
const router = useRouter()
const nightOpen = ref(false)
const blueprintLoading = ref(false)
const blueprintProgress = ref('')
const blueprintResult = ref('')
const projectId = computed(() => store.activeProject?.id ?? '')
const foreshadows = ref<ForeshadowLedgerRow[]>([])
const qualityRows = ref<QualityRow[]>([])
const blueprintGate = ref<BlueprintGateStatus | null>(null)
const confirmingBlueprint = ref(false)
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
  if (!window.ink || !projectId.value || confirmingBlueprint.value) return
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

async function generateBlueprint(): Promise<void> {
  if (!window.ink || !projectId.value || blueprintLoading.value) return
  blueprintLoading.value = true
  blueprintProgress.value = '准备生成蓝图…'
  const unsubscribe = window.ink.blueprint.onProgress((text) => {
    blueprintProgress.value = text
  })
  try {
    const report = await window.ink.blueprint.generate(projectId.value, {
      chapterCount: 10,
    })
    blueprintResult.value = `${report.volumes} 卷 · ${report.chapters} 张章卡 · ${report.entities} 个实体 · ${report.logline}`
    blueprintProgress.value = '蓝图与章卡已生成'
    message.success('蓝图与章卡已生成，可在章卡表查看')
    await store.load()
    await loadData()
  } catch (error) {
    blueprintProgress.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    unsubscribe()
    blueprintLoading.value = false
  }
}

onMounted(() => {
  void loadData()
})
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
        <n-button secondary :loading="blueprintLoading" @click="generateBlueprint"
          >生成蓝图</n-button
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
        <n-button secondary :loading="blueprintLoading" @click="generateBlueprint"
          >重新生成</n-button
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
      <gate-strip />
    </section>

    <section class="panel next-panel">
      <div>
        <span class="eyebrow">Next</span>
        <h2>下一章从 P0 立项走到 P9 归档</h2>
        <p class="ink-muted">
          上方流水线可逐阶段提交门控、迁移、回退与归档；也可在稿件台直接生成整章。当前下一章为第
          {{ nextChapter }} 章。
        </p>
        <p v-if="blueprintProgress" class="ink-muted">{{ blueprintProgress }}</p>
        <p v-if="blueprintResult" class="ink-muted">{{ blueprintResult }}</p>
      </div>
      <n-button type="primary" @click="router.push(`/p/${projectId}/manuscript/${nextChapter}`)">
        打开第 {{ nextChapter }} 章稿件台
      </n-button>
    </section>
    <night-run-panel v-model:show="nightOpen" :project-id="projectId" />
  </section>
</template>
