<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NTag } from 'naive-ui'
import type {
  ChapterIssue,
  PluginUiContribution,
  QualityRow,
  StylePackId,
  StyleProfile,
} from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{ view: PluginUiContribution }>()
const router = useRouter()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const stylePack = computed(() => String(props.view.data?.stylePack ?? 'cold-suspense'))
const activeStylePack = computed(() => projectStore.activeProject?.stylePack ?? '')
const mismatch = computed(
  () => Boolean(activeStylePack.value) && activeStylePack.value !== stylePack.value,
)
const loading = ref(false)
const error = ref('')
const profile = ref<StyleProfile | null>(null)
const rows = ref<Array<QualityRow & { hits: ChapterIssue[] }>>([])
const totalChapters = ref(0)

const PAGE_SIZE = 30
const tolerance = computed(() => {
  const fromView = Number(props.view.data?.tolerance)
  if (Number.isFinite(fromView) && fromView > 0) return fromView
  return profile.value?.tolerance ?? 2.0
})

const labels: Record<string, string> = {
  avgSentenceLen: '平均句长',
  dialogueRatio: '对话占比',
  idiomPerK: '成语密度',
  rhetoricPerK: '修辞密度',
  shortSentenceRun: '短句连用率',
  paragraphMedian: '段长中位',
}

const metricLabels: Record<string, string> = {
  'R-S-01': '句法节奏',
  'R-S-02': '对话',
  'R-S-03': '成语/四字格',
  'R-S-04': '修辞',
  'R-S-05': '感官',
  'R-S-06': '语域',
  'R-S-07': '短句率',
  'R-S-08': '段落呼吸',
}

function metricLabel(code: string): string {
  return metricLabels[code] ?? code
}

function verdictLabel(verdict: string | undefined): string {
  if (verdict === 'aligned') return 'P4：贴合'
  if (verdict === 'deviates') return 'P4：偏离'
  return 'P4：未结论'
}

function formatMetric(key: string, min: number, max: number): string {
  if (key === 'dialogueRatio' || key === 'shortSentenceRun') {
    return `${Math.round(min * 100)}%–${Math.round(max * 100)}%`
  }
  if (key === 'idiomPerK' || key === 'rhetoricPerK') {
    return `${min}–${max} / 千字`
  }
  return `${min}–${max} 字`
}

const targets = computed(() => {
  const metrics = profile.value?.metrics ?? {}
  return Object.entries(metrics)
    .filter(([key]) => key in labels)
    .map(([key, range]) => ({
      label: labels[key] ?? key,
      target: formatMetric(key, range.min, range.max),
    }))
})

const checked = computed(() => rows.value.length)
const hitRows = computed(() => rows.value.filter((row) => row.hits.length > 0))
const hitCount = computed(() => rows.value.reduce((sum, row) => sum + row.hits.length, 0))

let loadToken = 0
async function loadProfile(targetStyle: string): Promise<void> {
  if (!window.ink || profile.value?.id === targetStyle) return
  profile.value = await window.ink.style.profile(targetStyle as StylePackId)
}

async function load(): Promise<void> {
  const targetProject = projectId.value
  const targetStyle = stylePack.value
  if (!window.ink || !targetProject) return
  const token = ++loadToken
  loading.value = true
  error.value = ''
  try {
    await loadProfile(targetStyle)
    if (
      token !== loadToken ||
      projectId.value !== targetProject ||
      stylePack.value !== targetStyle
    ) {
      return
    }
    if (mismatch.value) {
      rows.value = []
      totalChapters.value = 0
      return
    }
    const quality = await window.ink.quality.list(targetProject)
    const recent = quality.slice(-PAGE_SIZE)
    const nextRows = await Promise.all(
      recent.map(async (row) => {
        const issues = await window.ink.chapter.issues(targetProject, row.chapterNo)
        return {
          ...row,
          hits: issues.filter((issue) => /^R-S-\d{2}$/u.test(issue.code) || issue.gate === 'PG-14'),
        }
      }),
    )
    if (
      token !== loadToken ||
      projectId.value !== targetProject ||
      stylePack.value !== targetStyle
    ) {
      return
    }
    totalChapters.value = quality.length
    rows.value = nextRows
  } catch (cause) {
    if (token === loadToken && projectId.value === targetProject) {
      rows.value = []
      totalChapters.value = 0
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  } finally {
    if (token === loadToken) loading.value = false
  }
}

function openChapter(chapterNo: number): void {
  if (!projectId.value) return
  void router.push(`/p/${projectId.value}/manuscript/${chapterNo}`)
}

function statusType(status: string): 'success' | 'warning' | 'default' {
  if (status === 'done') return 'success'
  if (status === 'P4' || status === 'P5' || status === 'P6') return 'warning'
  return 'default'
}

onMounted(() => {
  void load()
})

watch([stylePack, projectId], () => {
  loadToken += 1
  if (profile.value && profile.value.id !== stylePack.value) profile.value = null
  rows.value = []
  totalChapters.value = 0
  error.value = ''
  loading.value = false
  void load()
})
</script>

<template>
  <div class="compliance-view style-profile-view">
    <div class="compliance-stats">
      <article class="compliance-stat">
        <span>已检查</span>
        <strong
          >{{ checked }}<small> / {{ totalChapters }} 章</small></strong
        >
        <em>最近 {{ Math.min(PAGE_SIZE, totalChapters) }} 章</em>
      </article>
      <article class="compliance-stat" :class="{ warn: hitRows.length > 0 }">
        <span>P4 报告偏离</span>
        <strong>{{ hitRows.length }}</strong>
        <em>{{ hitRows.length ? '按评审原因与定位复核' : '最近未报告偏离' }}</em>
      </article>
      <article class="compliance-stat" :class="{ warn: hitCount > 0 }">
        <span>风格问题</span>
        <strong>{{ hitCount }}</strong>
        <em>P4 风格评审 R-S-01..08</em>
      </article>
      <article class="compliance-stat">
        <span>风格包</span>
        <strong class="mono">{{ profile?.name ?? stylePack }}</strong>
        <em>定性说明 + 参考指标</em>
      </article>
    </div>

    <section class="panel compliance-explain">
      <div class="panel-head">
        <h2>这个页面做什么</h2>
        <n-button size="small" secondary :loading="loading" @click="load">刷新风格结果</n-button>
      </div>
      <div class="compliance-explain-grid">
        <article>
          <h3>它是什么</h3>
          <p>
            这是风格包插件通过 <code>stage.views</code> 注册的只读视图。风格包来自
            <code>resources/styles/{{ stylePack }}.yaml</code>，包含叙述声音、句法、对话、意象、
            节奏与禁忌等定性说明；目标区间只是 P4 评审的参考数据。
          </p>
        </article>
        <article>
          <h3>什么时候检查</h3>
          <p>
            风格是否偏离由 P4 评审模型判断，不再按数字区间机检。P3/P5 不再因风格指标阻断；
            严格模式下，P4 的风格偏离结论由 PG-14 升级为 blocking，但仍会先完成评分。
          </p>
        </article>
        <article>
          <h3>参考指标</h3>
          <p>
            当前风格包 <span class="mono">{{ stylePack }}</span>，容差
            <span class="mono">z ≤ {{ tolerance }}</span
            >。指标只用来辅助评审，不单独构成偏离结论；模型必须引用正文说明原因和位置。
          </p>
        </article>
        <article>
          <h3>怎么处理</h3>
          <p>
            打开命中章节，先读 P4 给出的中文原因与引文，再决定是否调整语感；不要为凑指标
            删改剧情、人物动机或章卡节拍。修改后重新跑 P4 评审。
          </p>
        </article>
      </div>
    </section>

    <p v-if="mismatch" class="panel-note ink-danger">
      当前项目风格是 {{ activeStylePack }}，本页属于 {{ stylePack }}；请打开与项目匹配的风格页。
    </p>

    <section class="panel">
      <div class="panel-head">
        <h2>风格包目标</h2>
        <span class="ink-muted">{{ profile?.name ?? stylePack }} · 运行时 YAML 画像</span>
      </div>
      <div v-if="targets.length" class="style-target-grid">
        <article v-for="item in targets" :key="item.label" class="style-target">
          <span>{{ item.label }}</span>
          <strong>{{ item.target }}</strong>
        </article>
      </div>
      <p v-else class="panel-note">{{ error || '正在加载风格包目标…' }}</p>
    </section>

    <details class="panel style-formula-panel">
      <summary>评审口径与参考指标（R-S-01..08）</summary>
      <div class="compliance-explain-grid">
        <article>
          <h3>R-S-01 平均句长</h3>
          <p>
            正文字符数 ÷ 句数；按 <code>。！？!?</code> 切分，排除标题行。偏低合并短句，偏高拆长句。
          </p>
        </article>
        <article>
          <h3>R-S-02 对话占比</h3>
          <p>引号内字符数 ÷ 总字符数；支持 <code>“”</code>、<code>""</code>、<code>「」</code>。</p>
        </article>
        <article>
          <h3>R-S-03 成语/四字格密度</h3>
          <p>
            高频成语词表命中 + AABB / ABAC / ABCB / ABCC / AABC 四字结构，按每千字归一化；
            不再统计字面词“成语/四字”。这是近似统计，严格模式不据此 blocking。
          </p>
        </article>
        <article>
          <h3>R-S-04 修辞密度</h3>
          <p>
            <code>仿佛 / 如同 / 宛如 / 犹如 / 好似 / 恰似 / 似的 / 像</code>
            的出现次数 ÷ 千字。
          </p>
        </article>
        <article>
          <h3>R-S-07 短句率</h3>
          <p>长度 ≤ 8 字的句子数 ÷ 总句数。</p>
        </article>
        <article>
          <h3>R-S-08 段长中位</h3>
          <p>非标题、非转场段落的字符数中位数；偶数段取中间两段平均值。</p>
        </article>
        <article>
          <h3>严格模式</h3>
          <p>
            R-S 由 P4 评审模型判断，不再机检打分。普通模式下风格问题只作 advisory；严格模式下 P4
            已确认且带正文引文的 R-S 问题升为 blocking，并阻止归档。P4
            仍会先完成评分，风格阻断不跳过评审。
          </p>
        </article>
      </div>
    </details>

    <section class="panel">
      <div class="panel-head">
        <h2>逐章风格偏差</h2>
        <span class="ink-muted">
          最近 {{ checked }} / {{ totalChapters }} 章 · 偏离 {{ hitRows.length }} 章
        </span>
      </div>
      <p v-if="error" class="panel-note ink-danger">{{ error }}</p>
      <p v-else-if="mismatch" class="panel-note">当前项目未使用该风格包，逐章结果不可用。</p>
      <p v-else-if="loading" class="panel-note">正在读取质量行与章节 issue…</p>
      <p v-else-if="rows.length === 0" class="panel-note">当前项目还没有可检查的章节。</p>
      <div v-else class="compliance-table-wrap">
        <table class="data-table compliance-table">
          <thead>
            <tr>
              <th>章</th>
              <th>标题</th>
              <th>状态</th>
              <th>评分</th>
              <th>风格偏差</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.chapterNo" :class="{ 'has-hit': row.hits.length }">
              <td class="mono">#{{ String(row.chapterNo).padStart(3, '0') }}</td>
              <td>{{ row.title }}</td>
              <td>
                <n-tag size="small" :bordered="false" :type="statusType(row.status)">
                  {{ row.status }}
                </n-tag>
              </td>
              <td class="mono">{{ row.score ?? '—' }}</td>
              <td>
                <div v-if="row.hits.length" class="compliance-hit-list">
                  <n-tag
                    v-for="hit in row.hits"
                    :key="`${hit.code}:${hit.message}`"
                    size="small"
                    type="warning"
                    :title="hit.message"
                  >
                    {{ hit.code }} {{ metricLabel(hit.code) }}
                  </n-tag>
                  <span class="ink-muted">{{ row.hits[0]?.message }}</span>
                  <span v-if="row.hits[0]?.anchor" class="ink-muted">
                    定位：第 {{ row.hits[0]?.anchor?.paragraph }} 段 · 「{{
                      row.hits[0]?.anchor?.quote
                    }}」
                  </span>
                </div>
                <div v-else-if="row.styleVerdict" class="compliance-hit-list">
                  <n-tag
                    size="small"
                    :type="row.styleVerdict === 'aligned' ? 'success' : 'warning'"
                  >
                    {{ verdictLabel(row.styleVerdict) }}
                  </n-tag>
                  <span class="ink-muted">{{ row.styleSummary }}</span>
                </div>
                <span v-else class="ink-muted">旧评审未记录风格结论</span>
              </td>
              <td>
                <n-button size="tiny" secondary @click="openChapter(row.chapterNo)"
                  >打开稿件台</n-button
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="panel-note">
        只展示最近 {{ Math.min(PAGE_SIZE, totalChapters) }} 章；逐章风格问题来自 P4 评审，
        指标值可在稿件台与轨迹台查看。
      </p>
    </section>
  </div>
</template>
