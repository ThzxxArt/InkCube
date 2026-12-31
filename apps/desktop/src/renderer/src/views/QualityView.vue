<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  NButton,
  NCheckbox,
  NInput,
  NInputNumber,
  NModal,
  NSelect,
  NTag,
  useMessage,
} from 'naive-ui'
import type { SubmissionReport } from '@inkcube/contract'
import { SCORE_DIMENSIONS, computeScore } from '@inkcube/domain'
import ScoreRadar from '@/components/ScoreRadar.vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import { usePluginStore, contributionAppliesToStyle } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'
import { useQualityStore } from '@/stores/quality'

const message = useMessage()
const router = useRouter()
const projectStore = useProjectStore()
const qualityStore = useQualityStore()
const pluginStore = usePluginStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const qualityColumns = computed(() =>
  pluginStore
    .forSlot('quality.column')
    .filter((entry) => contributionAppliesToStyle(entry, projectStore.activeProject?.stylePack)),
)
const rows = computed(() => qualityStore.rows)
const minScore = computed(() => projectStore.detail?.minScore ?? 120)
const sortBy = ref<'chapter' | 'score' | 'words' | 'blocking' | 'cost' | 'rounds'>('chapter')
const sortDirection = ref<'asc' | 'desc'>('asc')
const statusFilter = ref<'all' | 'done' | 'draft' | 'below'>('all')

const values = computed(() => qualityStore.detail?.dimensions ?? {})
const detail = computed(() => computeScore(qualityStore.selectedChapter ?? 0, values.value))
const radarMax = computed(() =>
  Object.fromEntries(SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max])),
)
const filteredRows = computed(() => {
  const filtered = rows.value.filter((row) => {
    if (statusFilter.value === 'all') return true
    if (statusFilter.value === 'done') return row.status === 'done'
    if (statusFilter.value === 'draft') return row.status !== 'done'
    return row.score !== null && row.score < minScore.value
  })
  return filtered.sort((left, right) => {
    let result = 0
    if (sortBy.value === 'score') result = (left.score ?? -1) - (right.score ?? -1)
    else if (sortBy.value === 'words') result = left.wordCount - right.wordCount
    else if (sortBy.value === 'blocking') result = left.blockingCount - right.blockingCount
    else if (sortBy.value === 'cost') result = (left.costCents ?? 0) - (right.costCents ?? 0)
    else if (sortBy.value === 'rounds') {
      const leftRounds = (left.manualRounds ?? 0) + (left.autoRounds ?? 0)
      const rightRounds = (right.manualRounds ?? 0) + (right.autoRounds ?? 0)
      result = leftRounds - rightRounds
    } else result = left.chapterNo - right.chapterNo
    return sortDirection.value === 'asc' ? result : -result
  })
})
const trendRows = computed(() => rows.value.filter((row) => row.score !== null).slice(-20))
const trendChart = computed(() => {
  const data = trendRows.value
  if (data.length === 0) return null
  const width = 640
  const height = 220
  const pad = { left: 46, right: 18, top: 18, bottom: 36 }
  const scores = data.map((row) => row.score ?? 0)
  // 不再用 0–150 的整幅坐标，否则 110–125 分会全部挤在顶部。
  const domainMin = Math.max(0, Math.floor((Math.min(...scores, minScore.value) - 8) / 10) * 10)
  const domainMax = Math.min(150, Math.ceil((Math.max(...scores, minScore.value) + 8) / 10) * 10)
  const span = Math.max(10, domainMax - domainMin)
  const innerWidth = width - pad.left - pad.right
  const innerHeight = height - pad.top - pad.bottom
  const xAt = (index: number): number =>
    pad.left + (data.length === 1 ? innerWidth / 2 : (index / (data.length - 1)) * innerWidth)
  const yAt = (score: number): number => pad.top + (1 - (score - domainMin) / span) * innerHeight
  const dots = data.map((row, index) => ({
    chapterNo: row.chapterNo,
    score: row.score ?? 0,
    x: xAt(index),
    y: yAt(row.score ?? 0),
  }))
  const points = dots.map((dot) => `${dot.x.toFixed(1)},${dot.y.toFixed(1)}`).join(' ')
  const yTicks = Array.from({ length: 4 }, (_, index) => {
    const value = Math.round(domainMin + (span * index) / 3)
    return { value, y: yAt(value) }
  })
  const step = Math.max(1, Math.ceil(data.length / 5))
  const xTicks = dots.filter(
    (dot, index) => index === 0 || index === dots.length - 1 || index % step === 0,
  )
  return {
    width,
    height,
    pad,
    points,
    dots,
    yTicks,
    xTicks,
    thresholdY: yAt(minScore.value),
    domainMin,
    domainMax,
  }
})
const average = computed(() => {
  const scored = rows.value.filter((row) => row.score !== null)
  if (scored.length === 0) return null
  return Math.round(scored.reduce((sum, row) => sum + (row.score ?? 0), 0) / scored.length)
})
const totalCostCents = computed(() =>
  rows.value.reduce((sum, row) => sum + (row.costCents ?? 0), 0),
)
const totalRounds = computed(() =>
  rows.value.reduce((sum, row) => sum + (row.manualRounds ?? 0) + (row.autoRounds ?? 0), 0),
)
function formatCents(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`
}
const anomalies = computed(() =>
  rows.value.filter(
    (row) =>
      row.modelScore !== null &&
      row.modelScore !== undefined &&
      row.score !== null &&
      Math.abs(row.modelScore - row.score) > 10,
  ),
)
const highScoreBlocked = computed(() =>
  rows.value.filter(
    (row) => row.score !== null && row.score >= minScore.value && row.blockingCount > 0,
  ),
)
const blockingIssues = computed(() =>
  qualityStore.issues.filter((issue) => issue.severity === 'blocking' && !issue.exempted),
)
const advisoryIssues = computed(() =>
  qualityStore.issues.filter((issue) => issue.severity !== 'blocking' || issue.exempted),
)

function groupTag(group: 'A' | 'B' | 'C'): 'info' | 'warning' | 'default' {
  if (group === 'A') return 'info'
  if (group === 'B') return 'warning'
  return 'default'
}

function toggleSort(field: typeof sortBy.value): void {
  if (sortBy.value === field) {
    sortDirection.value = sortDirection.value === 'asc' ? 'desc' : 'asc'
    return
  }
  sortBy.value = field
  sortDirection.value = field === 'chapter' ? 'asc' : 'desc'
}

async function selectChapter(chapterNo: number): Promise<void> {
  if (!projectId.value) return
  await qualityStore.select(projectId.value, chapterNo)
}

async function exportReport(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const targetProject = projectId.value
  const title = projectStore.activeProject?.title ?? 'inkcube'
  try {
    const markdown = await window.ink.quality.report(targetProject)
    if (projectId.value !== targetProject) return
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${title}-审稿报告.md`
    anchor.click()
    URL.revokeObjectURL(url)
    message.success('审稿报告已生成')
  } catch (error) {
    if (projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }
}

/* ---------------------------- 投稿包 ---------------------------- */
const showSubmission = ref(false)
const submissionBusy = ref(false)
const submissionPath = ref('')
const submissionReport = ref<SubmissionReport | null>(null)
const submission = reactive({
  synopsis: '',
  tags: '',
  updatePlan: '每周更新 3 章',
  copyright: '作者保留全部版权',
  notes: '本书使用 AI 辅助，最终由作者审核。',
  aiAssisted: true,
  hooksVerified: false,
  coverCompliant: false,
  hookScore: 0,
})

function defaultSubmissionTags(): string {
  const genre = projectStore.activeProject?.genre
  const tags = [
    ...new Set(
      [...(projectStore.detail?.meta?.tags ?? []), genre ?? '']
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ]
  if (tags.length < 3) {
    for (const fallback of ['长篇', '连载']) {
      if (tags.length >= 3) break
      if (!tags.includes(fallback)) tags.push(fallback)
    }
  }
  return tags.slice(0, 5).join(',')
}

function defaultSubmissionSynopsis(): string {
  const meta = projectStore.detail?.meta
  if (!meta) return ''
  return [meta.premise, meta.sellingPoint, meta.mainline]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join('。')
}

function openSubmission(): void {
  submission.synopsis = submission.synopsis || defaultSubmissionSynopsis()
  submission.tags = submission.tags.trim() || defaultSubmissionTags()
  submissionPath.value = ''
  submissionReport.value = null
  showSubmission.value = true
}

async function revealSubmission(): Promise<void> {
  if (submissionPath.value) await window.ink?.fs.reveal(submissionPath.value)
}

let submissionToken = 0

function resetSubmissionForm(): void {
  Object.assign(submission, {
    synopsis: '',
    tags: defaultSubmissionTags(),
    updatePlan: '每周更新 3 章',
    copyright: '作者保留全部版权',
    notes: '本书使用 AI 辅助，最终由作者审核。',
    aiAssisted: true,
    hooksVerified: false,
    coverCompliant: false,
    hookScore: 0,
  })
}

async function createSubmission(): Promise<void> {
  if (!window.ink || !projectId.value || submissionBusy.value) return
  const targetProject = projectId.value
  const token = ++submissionToken
  const payload = {
    synopsis: submission.synopsis,
    tags: submission.tags
      .split(/[,，、]/u)
      .map((tag) => tag.trim())
      .filter(Boolean),
    updatePlan: submission.updatePlan,
    copyright: submission.copyright,
    aiAssisted: submission.aiAssisted,
    notes: submission.notes,
    hookScore: submission.hookScore,
    hooksVerified: submission.hooksVerified,
    coverCompliant: submission.coverCompliant,
  }
  submissionBusy.value = true
  try {
    const result = await window.ink.export.project(targetProject, {
      format: 'submission',
      submission: payload,
    })
    if (token !== submissionToken || projectId.value !== targetProject) return
    submissionPath.value = result.path
    submissionReport.value = result.submissionReport ?? null
    message[submissionReport.value?.passed ? 'success' : 'warning'](
      submissionReport.value?.passed ? '投稿包已生成并通过自查' : '投稿包已生成，仍有自查项待修复',
    )
  } catch (error) {
    if (token === submissionToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === submissionToken) submissionBusy.value = false
  }
}

onMounted(() => {
  resetSubmissionForm()
  if (projectId.value) void qualityStore.load(projectId.value)
})

function reloadQuality(): void {
  if (projectId.value) void qualityStore.load(projectId.value)
}

watch(projectId, async (next, previous) => {
  if (!next || next === previous) return
  submissionToken += 1
  submissionBusy.value = false
  showSubmission.value = false
  submissionPath.value = ''
  submissionReport.value = null
  resetSubmissionForm()
  statusFilter.value = 'all'
  sortBy.value = 'chapter'
  sortDirection.value = 'asc'
  await qualityStore.load(next)
})

useDataRefresh(
  ['quality', 'chapter'],
  () => {
    if (projectId.value) return qualityStore.load(projectId.value)
  },
  180,
  () => projectId.value,
)
</script>

<template>
  <section class="page quality-page">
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
        <n-tag :bordered="false">成本 {{ formatCents(totalCostCents) }}</n-tag>
        <n-tag :bordered="false">修订 {{ totalRounds }} 轮</n-tag>
        <n-button secondary :loading="qualityStore.loading" @click="reloadQuality">刷新</n-button>
        <n-button
          secondary
          :disabled="!qualityStore.selectedChapter"
          @click="
            qualityStore.selectedChapter &&
            router.push(`/p/${projectId}/manuscript/${qualityStore.selectedChapter}`)
          "
          >查看选中章正文</n-button
        >
        <n-button secondary @click="exportReport">导出审稿报告</n-button>
        <n-button type="primary" @click="openSubmission">生成投稿包</n-button>
      </div>
    </header>

    <p v-if="qualityStore.error" class="panel-note settings-load-error" role="alert">
      质量台加载失败：{{ qualityStore.error }}
      <n-button size="tiny" :loading="qualityStore.loading" @click="reloadQuality">重试</n-button>
    </p>

    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-label">章节数</span><strong>{{ rows.length }}</strong
        ><span class="ink-muted">含草稿</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">全书均分</span><strong>{{ average ?? '—' }}</strong
        ><span class="ink-muted">门槛 {{ minScore }}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">当前章总分</span
        ><strong>{{ qualityStore.detail ? detail.total : '—' }}</strong
        ><span class="ink-muted">/ 150</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">阻断项</span
        ><strong>{{ rows.reduce((sum, row) => sum + row.blockingCount, 0) }}</strong
        ><span class="ink-muted">全章合计</span>
      </div>
    </div>

    <div class="panel quality-toolbar">
      <n-select
        v-model:value="statusFilter"
        :options="[
          { label: '全部章节', value: 'all' },
          { label: '已归档', value: 'done' },
          { label: '草稿', value: 'draft' },
          { label: '低于门槛', value: 'below' },
        ]"
      />
      <span class="ink-muted">点击行查看 15 维详情与 issue</span>
    </div>

    <div class="panel-grid">
      <section class="panel">
        <div class="panel-head">
          <h2>15 维雷达</h2>
          <span class="ink-muted">
            {{ qualityStore.selectedChapter ? `第 ${qualityStore.selectedChapter} 章` : '未选章' }}
          </span>
        </div>
        <score-radar v-if="qualityStore.detail" :values="values" :max="radarMax" />
        <div v-else-if="qualityStore.loading" class="empty-panel">正在加载质量数据…</div>
        <div v-else-if="qualityStore.error" class="empty-panel">质量数据加载失败，请重试。</div>
        <div v-else class="empty-panel">该章还没有 review.yaml；完成 P4 评审后出现。</div>
      </section>
    </div>

    <section class="panel">
      <div class="panel-head">
        <h2>评分趋势</h2>
        <span class="ink-muted">最近 {{ trendRows.length }} 个已评分章</span>
      </div>
      <svg
        v-if="trendChart"
        class="trend-chart"
        :viewBox="`0 0 ${trendChart.width} ${trendChart.height}`"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        :aria-label="`最近 ${trendRows.length} 章评分趋势，纵轴 ${trendChart.domainMin} 到 ${trendChart.domainMax} 分，虚线为门槛 ${minScore} 分`"
      >
        <g class="trend-grid">
          <line
            v-for="tick in trendChart.yTicks"
            :key="`grid-${tick.value}`"
            :x1="trendChart.pad.left"
            :x2="trendChart.width - trendChart.pad.right"
            :y1="tick.y"
            :y2="tick.y"
            class="trend-grid-line"
          />
          <text
            v-for="tick in trendChart.yTicks"
            :key="`ylabel-${tick.value}`"
            :x="trendChart.pad.left - 8"
            :y="tick.y + 3"
            text-anchor="end"
            class="trend-axis-text"
          >
            {{ tick.value }}
          </text>
        </g>
        <line
          :x1="trendChart.pad.left"
          :x2="trendChart.width - trendChart.pad.right"
          :y1="trendChart.thresholdY"
          :y2="trendChart.thresholdY"
          class="trend-threshold"
        />
        <text
          :x="trendChart.width - trendChart.pad.right"
          :y="trendChart.thresholdY - 5"
          text-anchor="end"
          class="trend-threshold-label"
        >
          门槛 {{ minScore }}
        </text>
        <polyline :points="trendChart.points" class="trend-line" />
        <circle
          v-for="dot in trendChart.dots"
          :key="`dot-${dot.chapterNo}`"
          :cx="dot.x"
          :cy="dot.y"
          r="3"
          class="trend-dot"
        >
          <title>第 {{ dot.chapterNo }} 章 · {{ dot.score }} 分</title>
        </circle>
        <text
          v-for="tick in trendChart.xTicks"
          :key="`xlabel-${tick.chapterNo}`"
          :x="tick.x"
          :y="trendChart.height - 10"
          text-anchor="middle"
          class="trend-axis-text"
        >
          第{{ tick.chapterNo }}章
        </text>
      </svg>
      <div v-if="trendChart" class="trend-legend">
        <span><i class="trend-legend-dot" />章节得分</span>
        <span><i class="trend-legend-threshold" />门槛 {{ minScore }} 分</span>
        <span class="ink-muted">悬停数据点查看章节与分数</span>
      </div>
      <p v-if="trendChart" class="trend-caption">
        横轴为章节，纵轴为评分（{{ trendChart.domainMin }}–{{ trendChart.domainMax }} 分）；虚线是
        {{ minScore }} 分门槛，不是 0 分基线。
      </p>
      <div v-else class="empty-panel">暂无评分趋势。</div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>章节质量</h2>
        <span class="ink-muted">真实数据来自 SQLite / review.yaml</span>
      </div>
      <table class="data-table">
        <thead>
          <tr>
            <th
              :aria-sort="
                sortBy === 'chapter'
                  ? sortDirection === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              "
            >
              <button type="button" class="sort-button" @click="toggleSort('chapter')">
                章{{ sortBy === 'chapter' ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : '' }}
              </button>
            </th>
            <th>标题</th>
            <th>状态</th>
            <th
              :aria-sort="
                sortBy === 'words' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'
              "
            >
              <button type="button" class="sort-button" @click="toggleSort('words')">
                字数{{ sortBy === 'words' ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : '' }}
              </button>
            </th>
            <th
              :aria-sort="
                sortBy === 'score' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'
              "
            >
              <button type="button" class="sort-button" @click="toggleSort('score')">
                总分{{ sortBy === 'score' ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : '' }}
              </button>
            </th>
            <th>A / B / C</th>
            <th>自评 / 机检</th>
            <th
              :aria-sort="
                sortBy === 'blocking'
                  ? sortDirection === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              "
            >
              <button type="button" class="sort-button" @click="toggleSort('blocking')">
                阻断{{ sortBy === 'blocking' ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : '' }}
              </button>
            </th>
            <th
              :aria-sort="
                sortBy === 'rounds'
                  ? sortDirection === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              "
            >
              <button type="button" class="sort-button" @click="toggleSort('rounds')">
                修订(人/自){{ sortBy === 'rounds' ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : '' }}
              </button>
            </th>
            <th
              :aria-sort="
                sortBy === 'cost' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'
              "
            >
              <button type="button" class="sort-button" @click="toggleSort('cost')">
                成本{{ sortBy === 'cost' ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : '' }}
              </button>
            </th>
            <th v-for="column in qualityColumns" :key="`${column.pluginId}:${column.id}`">
              {{ column.title }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in filteredRows"
            :key="row.chapterNo"
            :class="{ selected: qualityStore.selectedChapter === row.chapterNo }"
            :aria-selected="qualityStore.selectedChapter === row.chapterNo"
            tabindex="0"
            @click="selectChapter(row.chapterNo)"
            @keydown.enter.prevent="selectChapter(row.chapterNo)"
            @keydown.space.prevent="selectChapter(row.chapterNo)"
          >
            <td class="mono">#{{ String(row.chapterNo).padStart(3, '0') }}</td>
            <td>{{ row.title }}</td>
            <td>
              <n-tag
                size="small"
                :bordered="false"
                :type="row.status === 'done' ? 'success' : 'warning'"
                >{{ row.status }}</n-tag
              >
            </td>
            <td class="mono">{{ row.wordCount.toLocaleString() }}</td>
            <td class="mono" :class="{ 'ink-danger': row.score !== null && row.score < minScore }">
              {{ row.score ?? '—' }}
            </td>
            <td class="mono">
              {{
                row.groupA !== null && row.groupA !== undefined
                  ? `${row.groupA} / ${row.groupB} / ${row.groupC}`
                  : '—'
              }}
            </td>
            <td class="mono">{{ row.modelScore ?? '—' }} / {{ row.machineTotal ?? '—' }}</td>
            <td class="mono">{{ row.blockingCount }}</td>
            <td class="mono">{{ row.manualRounds ?? 0 }} / {{ row.autoRounds ?? 0 }}</td>
            <td class="mono" :title="`${row.costCents ?? 0} 分`">
              {{ formatCents(row.costCents ?? 0) }}
            </td>
            <td v-for="column in qualityColumns" :key="`${column.pluginId}:${column.id}`">
              <span class="ink-chip" :title="column.description">{{ column.title }}</span>
            </td>
          </tr>
          <tr v-if="filteredRows.length === 0">
            <td :colspan="10 + qualityColumns.length" class="ink-muted">
              {{
                qualityStore.loading
                  ? '正在加载章节质量数据…'
                  : qualityStore.error
                    ? '加载失败，请点击上方“重试”。'
                    : '没有符合筛选条件的章节。'
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <div class="panel-grid">
      <section class="panel">
        <div class="panel-head">
          <h2>当前章 issue</h2>
          <span class="ink-muted"
            >阻断 {{ blockingIssues.length }} · 建议 {{ advisoryIssues.length }}</span
          >
        </div>
        <div v-if="qualityStore.issues.length" class="issue-stack">
          <article
            v-for="issue in qualityStore.issues"
            :key="`${issue.code}-${issue.message}`"
            class="issue-card"
            :class="issue.severity"
          >
            <div class="issue-code">
              {{ issue.code }}
              <span v-if="issue.gate" class="ink-muted">· {{ issue.gate }}</span>
              <span v-if="issue.exempted" class="ink-chip warn">已豁免</span>
            </div>
            <p>{{ issue.message }}</p>
            <p v-if="issue.anchor" class="ink-muted">“{{ issue.anchor.quote }}”</p>
            <n-button
              size="tiny"
              text
              @click="
                router.push({
                  path: `/p/${projectId}/manuscript/${qualityStore.selectedChapter}`,
                  query: { issue: issue.code },
                })
              "
              >到稿件台定位</n-button
            >
          </article>
        </div>
        <p v-else class="panel-note">当前章没有未解决 issue。</p>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>异常章</h2>
          <span class="ink-muted">自评与机检背离 &gt; 10 分，或分数过线仍有阻断</span>
        </div>
        <div v-if="anomalies.length || highScoreBlocked.length" class="issue-stack">
          <article
            v-for="row in anomalies"
            :key="`anomaly-${row.chapterNo}`"
            class="issue-card advisory"
            role="button"
            tabindex="0"
            @click="selectChapter(row.chapterNo)"
            @keydown.enter.prevent="selectChapter(row.chapterNo)"
            @keydown.space.prevent="selectChapter(row.chapterNo)"
          >
            <div class="issue-code">#{{ row.chapterNo }} · 自评 {{ row.modelScore }}</div>
            <p>最终分 {{ row.score }}，自评与机检背离超过 10 分，需人工复核。</p>
          </article>
          <article
            v-for="row in highScoreBlocked"
            :key="`blocked-${row.chapterNo}`"
            class="issue-card advisory"
            role="button"
            tabindex="0"
            @click="selectChapter(row.chapterNo)"
            @keydown.enter.prevent="selectChapter(row.chapterNo)"
            @keydown.space.prevent="selectChapter(row.chapterNo)"
          >
            <div class="issue-code">#{{ row.chapterNo }} · {{ row.score }} 分</div>
            <p>评分过线，但门控仍有 {{ row.blockingCount }} 个阻断项。</p>
          </article>
        </div>
        <p v-else class="panel-note">没有发现自评/机检背离或“分数过线但阻断未清零”的异常章。</p>

        <div class="panel-head" style="margin-top: 20px">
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
            <span class="mono dim-score"
              >{{ values[dimension.id] ?? 0 }} / {{ dimension.max }}</span
            >
            <div class="dim-bar">
              <span
                :style="{
                  width: `${((values[dimension.id] ?? 0) / dimension.max) * 100}%`,
                }"
              />
            </div>
            <span class="ink-muted dim-source">{{ dimension.source }}</span>
          </div>
        </div>
      </section>
    </div>

    <n-modal
      v-model:show="showSubmission"
      preset="card"
      title="平台投稿包"
      class="submission-modal"
      :bordered="false"
    >
      <div class="nightrun-form">
        <label class="field">
          <span>简介 / 导语（150–300 字）</span>
          <n-input
            v-model:value="submission.synopsis"
            type="textarea"
            :rows="5"
            placeholder="请输入 150–300 字作品简介与导语"
          />
        </label>
        <label class="field">
          <span>标签（3–5 个，逗号分隔）</span>
          <n-input v-model:value="submission.tags" />
        </label>
        <label class="field">
          <span>更新节奏</span>
          <n-input v-model:value="submission.updatePlan" />
        </label>
        <label class="field">
          <span>版权声明</span>
          <n-input v-model:value="submission.copyright" />
        </label>
        <label class="field">
          <span>备注 / AI 说明</span>
          <n-input v-model:value="submission.notes" type="textarea" :rows="3" />
        </label>
        <div class="switch-row">
          <span>AI 参与</span>
          <n-checkbox v-model:checked="submission.aiAssisted">本书使用 AI 辅助</n-checkbox>
        </div>
        <div class="switch-row">
          <span>第 1 章开篇钩子分</span>
          <n-input-number v-model:value="submission.hookScore" :min="0" :max="15" />
        </div>
        <div class="switch-row">
          <span>已抽检章末钩子</span>
          <n-checkbox v-model:checked="submission.hooksVerified">SC-11 抽检完成</n-checkbox>
        </div>
        <div class="switch-row">
          <span>封面素材已确认</span>
          <n-checkbox v-model:checked="submission.coverCompliant">SC-12 封面符合</n-checkbox>
        </div>
      </div>
      <template v-if="submissionReport">
        <div class="submit-summary">
          <strong>{{ submissionReport.weightedScore }}/{{ submissionReport.maxScore }}</strong>
          <n-tag :bordered="false" :type="submissionReport.passed ? 'success' : 'error'">
            {{ submissionReport.passed ? '可投稿' : '待修复' }}
          </n-tag>
          <span class="ink-muted">{{ submissionPath }}</span>
        </div>
        <div class="submission-report">
          <table class="data-table">
            <thead>
              <tr>
                <th>编号</th>
                <th>自查项</th>
                <th>来源</th>
                <th>结果</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="check in submissionReport.checks" :key="check.id">
                <td class="mono">{{ check.id }}</td>
                <td>{{ check.name }}</td>
                <td>{{ check.source }}</td>
                <td>{{ check.passed ? '√' : '×' }}</td>
                <td class="ink-muted">{{ check.note }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <div class="page-actions wrap">
        <n-button @click="showSubmission = false">关闭</n-button>
        <n-button v-if="submissionPath" secondary @click="revealSubmission"
          >打开所在文件夹</n-button
        >
        <n-button type="primary" :loading="submissionBusy" @click="createSubmission"
          >生成投稿包</n-button
        >
      </div>
    </n-modal>
  </section>
</template>

<style scoped>
.sort-button {
  all: unset;
  cursor: pointer;
}
.sort-button:focus-visible {
  outline: 2px solid var(--n-primary-color, #c8a15a);
  outline-offset: 2px;
  border-radius: 3px;
}
</style>
