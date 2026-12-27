<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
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

const PAGE_SIZE = 60
const gateId = computed(() => String(props.view.data?.gate ?? 'XG-webnovel-platform'))
const appliesTo = computed(() => String(props.view.data?.appliesTo ?? 'P3 / P5'))
const severity = computed(() => String(props.view.data?.severity ?? 'advisory'))
const platforms = computed(() =>
  String(props.view.data?.platforms ?? projectStore.activeProject?.platform ?? '—'),
)
const configSource = computed(() => String(props.view.data?.configSource ?? 'builtin'))

const checked = computed(() => rows.value.length)
const hitRows = computed(() => rows.value.filter((row) => row.hits.length > 0))
const hitCount = computed(() => rows.value.reduce((sum, row) => sum + row.hits.length, 0))
const codeCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const row of rows.value) {
    for (const hit of row.hits) counts.set(hit.code, (counts.get(hit.code) ?? 0) + 1)
  }
  return [...counts.entries()].sort(([left], [right]) => left.localeCompare(right))
})

let loadToken = 0
async function load(): Promise<void> {
  const targetProject = projectId.value
  if (!window.ink || !targetProject) return
  const token = ++loadToken
  loading.value = true
  error.value = ''
  try {
    const quality = await window.ink.quality.list(targetProject)
    const recent = quality.slice(-PAGE_SIZE)
    const nextRows = await Promise.all(
      recent.map(async (row) => {
        const issues = await window.ink.chapter.issues(targetProject, row.chapterNo)
        return {
          ...row,
          hits: issues.filter(
            (issue) =>
              /^R-X-\d{2}$/u.test(issue.code) ||
              issue.gate === gateId.value ||
              issue.message.includes('平台禁词'),
          ),
        }
      }),
    )
    if (token !== loadToken || projectId.value !== targetProject) return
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

watch(projectId, (next, previous) => {
  if (!next || next === previous) return
  loadToken += 1
  rows.value = []
  totalChapters.value = 0
  error.value = ''
  loading.value = false
  void load()
})
</script>

<template>
  <div class="compliance-view">
    <div class="compliance-stats">
      <article class="compliance-stat">
        <span>已检查</span>
        <strong
          >{{ checked }}<small> / {{ totalChapters }} 章</small></strong
        >
        <em>最近 {{ Math.min(PAGE_SIZE, totalChapters) }} 章</em>
      </article>
      <article class="compliance-stat" :class="{ warn: hitRows.length > 0 }">
        <span>命中章节</span>
        <strong>{{ hitRows.length }}</strong>
        <em>{{ hitRows.length ? '需要人工确认' : '最近检查干净' }}</em>
      </article>
      <article class="compliance-stat" :class="{ warn: hitCount > 0 }">
        <span>命中条数</span>
        <strong>{{ hitCount }}</strong>
        <em>R-X-01..09</em>
      </article>
      <article class="compliance-stat">
        <span>门控</span>
        <strong class="mono">{{ gateId }}</strong>
        <em>{{ appliesTo }} · {{ severity }}</em>
      </article>
      <article class="compliance-stat">
        <span>平台范围</span>
        <strong class="mono">{{ platforms }}</strong>
        <em
          >{{ configSource === 'manifest' ? '清单配置' : '内置默认' }} ·
          {{ codeCounts.length }} 类命中</em
        >
      </article>
    </div>

    <section class="panel compliance-explain">
      <div class="panel-head">
        <h2>这个页面做什么</h2>
        <n-button size="small" secondary :loading="loading" @click="load">刷新检查结果</n-button>
      </div>
      <div class="compliance-explain-grid">
        <article>
          <h3>它是什么</h3>
          <p>
            这是官方插件「网文门控包」通过
            <code>stage.views</code>
            注册的只读视图，不是独立的质量门控。它把
            <span class="mono">{{ gateId }}</span>
            的逐章结果集中展示出来。
          </p>
        </article>
        <article>
          <h3>什么时候检查</h3>
          <p>
            在 P3 初稿与 P5 修订后，插件按
            <span class="mono">R-X-01..09</span>
            检查平台禁词与合规风险，并以
            <strong>{{ severity }}</strong>
            级别写入质量结果；不会单独阻断归档。
          </p>
        </article>
        <article>
          <h3>和投稿包的区别</h3>
          <p>
            这里是早期提示，方便你在写作阶段处理；质量台「平台合规」列展示同一结果。最终导出投稿包时，SC-07
            会按目标平台词表再次提示 R-X-01，供投稿前复核；R-X-06 未成年人保护仍会阻断。
          </p>
        </article>
        <article>
          <h3>怎么处理</h3>
          <p>
            打开命中章节修改对应段落，再重新评审；确认是误报时按项目豁免规则处理。
            插件被禁用时，本页会显示“视图已下线”，不会继续产生新的检查结果。
          </p>
        </article>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>逐章结果</h2>
        <span class="ink-muted">
          最近 {{ checked }} / {{ totalChapters }} 章 · 命中 {{ hitRows.length }} 章
        </span>
      </div>
      <div v-if="codeCounts.length" class="entity-chip-row compliance-codes">
        <span v-for="[code, count] in codeCounts" :key="code" class="ink-chip">
          {{ code }} · {{ count }}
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
              <th>平台合规命中</th>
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
        只展示最近 {{ Math.min(PAGE_SIZE, totalChapters) }} 章；全书共 {{ totalChapters }} 章。逐章
        issue 来自最新门控结果，编辑正文后请重新评审。
      </p>
    </section>
  </div>
</template>
