<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NTag } from 'naive-ui'
import type {
  ChapterIssue,
  PluginUiContribution,
  QualityRow,
  WorldEntity,
  WorldLedgerOverview,
} from '@inkcube/contract'
import { collectForeshadowFocus, isActiveForeshadowState } from '@inkcube/domain'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{ view: PluginUiContribution }>()
const router = useRouter()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const loading = ref(false)
const error = ref('')
const rows = ref<Array<QualityRow & { hits: ChapterIssue[] }>>([])
const entities = ref<WorldEntity[]>([])
const ledger = ref<WorldLedgerOverview | null>(null)
const totalChapters = ref(0)

const PAGE_SIZE = 30
const agent = computed(() => String(props.view.data?.agent ?? 'continuity'))
const stage = computed(() => String(props.view.data?.stage ?? 'P6'))
const maxCalls = computed(() => Number(props.view.data?.maxCallsPerChapter ?? 10))

const checked = computed(() => rows.value.length)
const hitRows = computed(() => rows.value.filter((row) => row.hits.length > 0))
const hitCount = computed(() => rows.value.reduce((sum, row) => sum + row.hits.length, 0))
const lockedEntities = computed(() => entities.value.filter((entity) => entity.locked?.trim()))
const activeForeshadows = computed(
  () =>
    (ledger.value?.foreshadows ?? []).filter((item) => isActiveForeshadowState(item.state)).length,
)
const overdueForeshadows = computed(
  () =>
    collectForeshadowFocus(
      ledger.value?.foreshadows ?? [],
      Math.max(1, (projectStore.activeProject?.archivedChapters ?? 0) + 1),
    ).overdue.length,
)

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
    const [nextRows, nextEntities, nextLedger] = await Promise.all([
      Promise.all(
        recent.map(async (row) => {
          const issues = await window.ink.chapter.issues(targetProject, row.chapterNo)
          return {
            ...row,
            hits: issues.filter(
              (issue) =>
                /^R-C-\d{2}$/u.test(issue.code) ||
                /^SEM-\d{2}$/u.test(issue.code) ||
                issue.gate === 'PG-06',
            ),
          }
        }),
      ),
      window.ink.worldbook.entities(targetProject),
      window.ink.worldbook.ledger(targetProject),
    ])
    if (token !== loadToken || projectId.value !== targetProject) return
    totalChapters.value = quality.length
    rows.value = nextRows
    entities.value = nextEntities
    ledger.value = nextLedger
  } catch (cause) {
    if (token === loadToken && projectId.value === targetProject) {
      rows.value = []
      entities.value = []
      ledger.value = null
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
  entities.value = []
  ledger.value = null
  totalChapters.value = 0
  error.value = ''
  loading.value = false
  void load()
})
</script>

<template>
  <div class="compliance-view continuity-view">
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
        <em>R-C / SEM / PG-06</em>
      </article>
      <article class="compliance-stat">
        <span>锁定设定</span>
        <strong>{{ lockedEntities.length }}</strong>
        <em>漂移即触发 R-C-03</em>
      </article>
    </div>

    <section class="panel compliance-explain">
      <div class="panel-head">
        <h2>这个页面做什么</h2>
        <n-button size="small" secondary :loading="loading" @click="load">刷新审计结果</n-button>
      </div>
      <div class="compliance-explain-grid">
        <article>
          <h3>它是什么</h3>
          <p>
            这是内置插件「连续性审计」通过 <code>stage.views</code>
            注册的只读视图。它把 P6 的 R-C-01..12、SEM-01..05 与
            <span class="mono">PG-06</span> 命中集中展示，不替代 P6 判定。
          </p>
        </article>
        <article>
          <h3>什么时候检查</h3>
          <p>
            P6 一致性校验会运行 67 条机检与 5 项语义检查；插件角色
            <span class="mono">{{ agent }}</span> 负责语义审计，阶段
            <span class="mono">{{ stage }}</span>，本章最多 {{ maxCalls }} 次调用。
          </p>
        </article>
        <article>
          <h3>和账本的关系</h3>
          <p>
            当前有 {{ activeForeshadows }} 条活跃伏笔，其中
            {{ overdueForeshadows }} 条已逾期；锁定设定
            {{ lockedEntities.length }} 条。锁定字段漂移必须改正文或走解锁确认。
          </p>
        </article>
        <article>
          <h3>怎么处理</h3>
          <p>
            打开命中章节查看语义失败项与原文引文，修复后重新跑 P6。确认是误报时按项目豁免规则处理；
            锁定字段漂移不可直接豁免。
          </p>
        </article>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>逐章连续性命中</h2>
        <span class="ink-muted">
          最近 {{ checked }} / {{ totalChapters }} 章 · 命中 {{ hitRows.length }} 章
        </span>
      </div>
      <p v-if="error" class="panel-note ink-danger">{{ error }}</p>
      <p v-else-if="loading" class="panel-note">正在读取质量行、章节 issue 与账本…</p>
      <p v-else-if="rows.length === 0" class="panel-note">当前项目还没有可检查的章节。</p>
      <div v-else class="compliance-table-wrap">
        <table class="data-table compliance-table">
          <thead>
            <tr>
              <th>章</th>
              <th>标题</th>
              <th>状态</th>
              <th>评分</th>
              <th>连续性命中</th>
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
        只展示最近 {{ Math.min(PAGE_SIZE, totalChapters) }} 章；全书共 {{ totalChapters }} 章。 逐章
        issue 来自最新门控结果，编辑正文后请重新评审。
      </p>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>锁定设定</h2>
        <span class="ink-muted">{{ lockedEntities.length }} 条不可漂移字段</span>
      </div>
      <p v-if="lockedEntities.length === 0" class="panel-note">
        当前没有锁定字段；可在设定集为关键外貌、年龄、身份与物品编号加锁。
      </p>
      <div v-else class="entity-chip-row">
        <span v-for="entity in lockedEntities" :key="entity.id" class="ink-chip">
          {{ entity.name }} · {{ entity.locked }}
        </span>
      </div>
    </section>
  </div>
</template>
