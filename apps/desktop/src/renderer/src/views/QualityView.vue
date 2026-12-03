<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { NButton, NTag, useMessage } from 'naive-ui'
import { SCORE_DIMENSIONS, computeScore } from '@inkcube/domain'
import ScoreRadar from '@/components/ScoreRadar.vue'
import { useProjectStore } from '@/stores/project'
import { useQualityStore } from '@/stores/quality'

const message = useMessage()
const projectStore = useProjectStore()
const qualityStore = useQualityStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const rows = computed(() => qualityStore.rows)
const fallback: Record<string, number> = {
  'R-W-01': 13,
  'R-W-02': 12,
  'R-W-03': 12,
  'R-W-04': 13,
  'R-W-05': 12,
  'R-W-06': 11,
  'R-W-07': 8,
  'R-W-08': 6,
  'R-W-09': 7,
  'R-W-10': 5,
  'R-W-11': 5,
  'R-W-12': 4,
  'R-W-13': 5,
  'R-W-14': 4,
  'R-W-15': 3,
}
const values = computed(() => qualityStore.detail?.dimensions ?? fallback)
const detail = computed(() => computeScore(qualityStore.detail?.chapterNo ?? 4, values.value))
const radarMax = computed(() =>
  Object.fromEntries(SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max])),
)

function groupTag(group: 'A' | 'B' | 'C'): 'info' | 'warning' | 'default' {
  if (group === 'A') return 'info'
  if (group === 'B') return 'warning'
  return 'default'
}

async function exportReport(): Promise<void> {
  if (!window.ink || !projectId.value) return
  try {
    const markdown = await window.ink.quality.report(projectId.value)
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${projectStore.activeProject?.title ?? 'inkcube'}-审稿报告.md`
    anchor.click()
    URL.revokeObjectURL(url)
    message.success('审稿报告已生成')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

onMounted(() => {
  if (projectId.value) void qualityStore.load(projectId.value)
})
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Quality</p>
        <h1>质量台</h1>
        <p class="ink-muted">15 维 / 150 分；A 组 90、B 组 45、C 组 15，机检 29 分。</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="info"
          >已归档 {{ rows.filter((row) => row.status === 'done').length }} 章</n-tag
        >
        <n-button secondary @click="projectId && qualityStore.load(projectId)">刷新</n-button>
        <n-button secondary @click="exportReport">导出审稿报告</n-button>
      </div>
    </header>

    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-label">章节数</span><strong>{{ rows.length }}</strong
        ><span class="ink-muted">含草稿</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">当前章总分</span><strong>{{ detail.total }}</strong
        ><span class="ink-muted">/ 150</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">A 组</span><strong>{{ detail.groupA }}</strong
        ><span class="ink-muted">/ 90</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">阻断项</span
        ><strong>{{ rows.reduce((sum, row) => sum + row.blockingCount, 0) }}</strong
        ><span class="ink-muted">全章合计</span>
      </div>
    </div>

    <div class="panel-grid">
      <section class="panel">
        <div class="panel-head">
          <h2>15 维雷达</h2>
          <span class="ink-muted">来自 reviews/chNNN.review.yaml</span>
        </div>
        <score-radar :values="values" :max="radarMax" />
      </section>
      <section class="panel">
        <div class="panel-head">
          <h2>章节质量</h2>
          <span class="ink-muted">真实数据来自 SQLite</span>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th>章</th>
              <th>状态</th>
              <th>字数</th>
              <th>总分</th>
              <th>阻断</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.chapterNo">
              <td class="mono">#{{ String(row.chapterNo).padStart(3, '0') }}</td>
              <td>
                <n-tag
                  size="small"
                  :bordered="false"
                  :type="row.status === 'done' ? 'success' : 'warning'"
                  >{{ row.status }}</n-tag
                >
              </td>
              <td class="mono">{{ row.wordCount.toLocaleString() }}</td>
              <td class="mono">{{ row.score ?? '—' }}</td>
              <td class="mono">{{ row.blockingCount }}</td>
            </tr>
            <tr v-if="rows.length === 0">
              <td colspan="5" class="ink-muted">暂无章节数据；打开项目并保存草稿后出现。</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>

    <section class="panel">
      <div class="panel-head">
        <h2>15 维详情</h2>
        <span class="ink-muted"
          >A {{ detail.groupA }} / B {{ detail.groupB }} / C {{ detail.groupC }}</span
        >
      </div>
      <div class="dimension-list">
        <div v-for="dimension in SCORE_DIMENSIONS" :key="dimension.id" class="dimension-row">
          <span class="mono dim-id">{{ dimension.id }}</span>
          <span class="dim-name">{{ dimension.name }}</span>
          <n-tag size="tiny" :bordered="false" :type="groupTag(dimension.group)">{{
            dimension.group
          }}</n-tag>
          <span class="mono dim-score">{{ values[dimension.id] ?? 0 }} / {{ dimension.max }}</span>
          <div class="dim-bar">
            <span :style="{ width: `${((values[dimension.id] ?? 0) / dimension.max) * 100}%` }" />
          </div>
          <span class="ink-muted dim-source">{{ dimension.source }}</span>
        </div>
      </div>
    </section>
  </section>
</template>
