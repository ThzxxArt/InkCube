<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NTag } from 'naive-ui'
import type { ChapterIssue, PluginUiContribution, QualityRow } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{ view: PluginUiContribution }>()
const router = useRouter()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const loading = ref(false)
const error = ref('')
const rows = ref<Array<QualityRow & { hits: ChapterIssue[] }>>([])
const totalChapters = ref(0)

const PAGE_SIZE = 30
const stylePack = computed(() => String(props.view.data?.stylePack ?? 'cold-suspense'))
const tolerance = computed(() => Number(props.view.data?.tolerance ?? 2.0))

function metric(key: string, fallback: number): number {
  const value = Number(props.view.data?.[key] ?? fallback)
  return Number.isFinite(value) ? value : fallback
}

const targets = computed(() => [
  {
    label: '平均句长',
    target: `${metric('sentenceMin', 18)}–${metric('sentenceMax', 26)} 字`,
  },
  {
    label: '对话占比',
    target: `${Math.round(metric('dialogueMin', 0.18) * 100)}%–${Math.round(
      metric('dialogueMax', 0.28) * 100,
    )}%`,
  },
  {
    label: '成语密度',
    target: `${metric('idiomMin', 2)}–${metric('idiomMax', 6)} / 千字`,
  },
  {
    label: '修辞密度',
    target: `${metric('rhetoricMin', 3)}–${metric('rhetoricMax', 7)} / 千字`,
  },
  {
    label: '短句连用率',
    target: `${Math.round(metric('shortRunMin', 0.25) * 100)}%–${Math.round(
      metric('shortRunMax', 0.4) * 100,
    )}%`,
  },
  {
    label: '段长中位',
    target: `${metric('paragraphMin', 60)}–${metric('paragraphMax', 110)} 字`,
  },
])

const checked = computed(() => rows.value.length)
const hitRows = computed(() => rows.value.filter((row) => row.hits.length > 0))
const hitCount = computed(() => rows.value.reduce((sum, row) => sum + row.hits.length, 0))

async function load(): Promise<void> {
  if (!window.ink || !projectId.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    const quality = await window.ink.quality.list(projectId.value)
    totalChapters.value = quality.length
    const recent = quality.slice(-PAGE_SIZE)
    rows.value = await Promise.all(
      recent.map(async (row) => {
        const issues = await window.ink.chapter.issues(projectId.value, row.chapterNo)
        return {
          ...row,
          hits: issues.filter((issue) => /^R-S-\d{2}$/u.test(issue.code) || issue.gate === 'PG-14'),
        }
      }),
    )
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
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
        <span>偏离章节</span>
        <strong>{{ hitRows.length }}</strong>
        <em>{{ hitRows.length ? '建议复核文风' : '最近贴合风格包' }}</em>
      </article>
      <article class="compliance-stat" :class="{ warn: hitCount > 0 }">
        <span>偏离条数</span>
        <strong>{{ hitCount }}</strong>
        <em>R-S-01..08</em>
      </article>
      <article class="compliance-stat">
        <span>容差</span>
        <strong class="mono">z ≤ {{ tolerance }}</strong>
        <em>{{ stylePack }}</em>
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
            这是内置插件「冷硬悬疑风格包」通过 <code>stage.views</code>
            注册的只读视图。它把 R-S-01..08 的逐章偏差与风格包目标区间放在一起， 不替代 PG-14 判定。
          </p>
        </article>
        <article>
          <h3>什么时候检查</h3>
          <p>
            P3 初稿会按风格包计算句长、对话、成语、修辞、短句、段长等指标； R-S 默认
            advisory，只有项目启用严格模式时才可能升为 blocking。
          </p>
        </article>
        <article>
          <h3>目标区间</h3>
          <p>
            当前风格包 <span class="mono">{{ stylePack }}</span>，容差
            <span class="mono">z ≤ {{ tolerance }}</span
            >。 目标值来自插件声明，与核心风格包 YAML 保持一致。
          </p>
        </article>
        <article>
          <h3>怎么处理</h3>
          <p>
            打开命中章节，对照下方目标区间调整句长、对话占比或段落呼吸；修改后重新评审。
            风格偏差是建议项，不应为凑指标牺牲情节。
          </p>
        </article>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>风格包目标</h2>
        <span class="ink-muted">冷硬悬疑 · 8 项指标中的 6 项数值目标</span>
      </div>
      <div class="style-target-grid">
        <article v-for="item in targets" :key="item.label" class="style-target">
          <span>{{ item.label }}</span>
          <strong>{{ item.target }}</strong>
        </article>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>逐章风格偏差</h2>
        <span class="ink-muted">
          最近 {{ checked }} / {{ totalChapters }} 章 · 偏离 {{ hitRows.length }} 章
        </span>
      </div>
      <p v-if="error" class="panel-note ink-danger">{{ error }}</p>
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
                    {{ hit.code }}
                  </n-tag>
                  <span class="ink-muted">{{ row.hits[0]?.message }}</span>
                </div>
                <span v-else class="ink-muted">—</span>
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
        只展示最近 {{ Math.min(PAGE_SIZE, totalChapters) }} 章；逐章 issue 来自最新门控结果。
      </p>
    </section>
  </div>
</template>
