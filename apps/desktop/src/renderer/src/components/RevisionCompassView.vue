<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NButton, NSelect, NTag, useMessage } from 'naive-ui'
import type {
  ChapterIssue,
  ChapterRevisionSummary,
  OutlineRow,
  PluginToolResponse,
  PluginUiContribution,
} from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

interface RevisionFocus {
  quote: string
  status: 'removed' | 'still-present' | 'introduced' | 'missing'
  message: string
}

interface RevisionHunk {
  before: string[]
  after: string[]
}

interface RevisionImpact {
  beforeChars: number
  afterChars: number
  deltaChars: number
  beforeParagraphs: number
  afterParagraphs: number
  insertedChars: number
  deletedChars: number
  insertedParagraphs: number
  deletedParagraphs: number
  changedParagraphs: number
  equalParagraphs: number
  changedRatio: number
  longestUnchangedRun: number
  focus: RevisionFocus[]
  addressed: number
  stillPresent: number
  warnings: Array<{
    code: string
    severity: 'info' | 'warn' | 'risk'
    title: string
    message: string
  }>
  hunks: RevisionHunk[]
  verdict: 'no-change' | 'targeted' | 'unrelated' | 'broad'
  label: string
  summary: string
}

const props = defineProps<{ view: PluginUiContribution }>()
const message = useMessage()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const tool = computed(() => String(props.view.data?.tool ?? 'revision.impact'))
const maxChars = computed(() => Number(props.view.data?.maxChars ?? 100_000))
const focusLimit = computed(() => Number(props.view.data?.focusLimit ?? 50))

const chapters = ref<OutlineRow[]>([])
const chapterNo = ref(1)
const revisions = ref<ChapterRevisionSummary[]>([])
const revisionId = ref('')
const loadingRevisions = ref(false)
const comparing = ref(false)
const error = ref('')
const result = ref<RevisionImpact | null>(null)
const focusCount = ref(0)
const issueCount = ref(0)
let revisionRequest = 0
let compareRequest = 0

const chapterOptions = computed(() => {
  const rows = chapters.value.length
    ? chapters.value
    : [{ chapterNo: 1, title: '第 1 章', status: 'idle', wordCount: 0, score: null, beats: 0 }]
  return rows.map((row) => ({
    label: `第 ${row.chapterNo} 章 · ${row.title || '未命名'}${
      row.wordCount ? `（${row.wordCount} 字）` : ''
    }`,
    value: row.chapterNo,
  }))
})

const revisionOptions = computed(() =>
  revisions.value.map((revision) => ({
    label: `${revision.kind} · ${revision.actor} · ${formatDate(revision.createdAt)}`,
    value: revision.id,
  })),
)

const selectedRevision = computed(
  () => revisions.value.find((revision) => revision.id === revisionId.value) ?? null,
)

const verdictType = computed(() => {
  if (!result.value) return 'default'
  if (result.value.verdict === 'targeted') return 'success'
  if (result.value.verdict === 'unrelated') return 'error'
  if (result.value.verdict === 'broad') return 'warning'
  return 'default'
})

const deltaLabel = computed(() => {
  const delta = result.value?.deltaChars ?? 0
  return delta > 0 ? `+${delta}` : String(delta)
})

const ratioLabel = computed(() =>
  result.value ? `${Math.round(result.value.changedRatio * 100)}%` : '0%',
)

function formatDate(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

function focusType(status: RevisionFocus['status']): 'success' | 'warning' | 'info' | 'default' {
  if (status === 'removed') return 'success'
  if (status === 'still-present') return 'warning'
  if (status === 'introduced') return 'info'
  return 'default'
}

function focusLabel(status: RevisionFocus['status']): string {
  if (status === 'removed') return '已移除'
  if (status === 'still-present') return '仍存在'
  if (status === 'introduced') return '新增'
  return '未找到'
}

function severityType(value: 'info' | 'warn' | 'risk'): 'info' | 'warning' | 'error' {
  if (value === 'risk') return 'error'
  if (value === 'warn') return 'warning'
  return 'info'
}

async function loadChapters(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const project = projectId.value
  try {
    const rows = await window.ink.outline.list(project)
    if (project !== projectId.value) return
    chapters.value = rows
  } catch {
    if (project !== projectId.value) return
    chapters.value = []
  }
  const archived = projectStore.activeProject?.archivedChapters ?? 0
  const preferred = Math.max(1, archived + 1)
  const nextRow = chapters.value.find((row) => row.chapterNo === preferred)
  const firstWriting =
    chapters.value.find((row) => row.status !== 'done' && row.status !== 'archived')?.chapterNo ?? 1
  chapterNo.value = nextRow?.chapterNo ?? firstWriting ?? preferred
}

async function loadRevisions(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const request = ++revisionRequest
  loadingRevisions.value = true
  error.value = ''
  result.value = null
  revisions.value = []
  revisionId.value = ''
  try {
    const rows = await window.ink.chapter.revisions(projectId.value, chapterNo.value)
    if (request !== revisionRequest) return
    revisions.value = rows
    revisionId.value = rows[0]?.id ?? ''
  } catch (cause) {
    if (request !== revisionRequest) return
    revisions.value = []
    revisionId.value = ''
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (request === revisionRequest) loadingRevisions.value = false
  }
}

async function compare(): Promise<void> {
  if (!projectId.value) {
    error.value = '请先打开一个项目'
    return
  }
  if (!revisionId.value) {
    error.value = '请选择一个修订版本'
    return
  }
  const bridge = window.ink?.plugins
  if (typeof bridge?.invokeTool !== 'function') {
    error.value = '当前版本不支持插件工具调用；请升级应用后重试。'
    return
  }
  const request = ++compareRequest
  const project = projectId.value
  const chapter = chapterNo.value
  const revision = revisionId.value
  comparing.value = true
  error.value = ''
  result.value = null
  try {
    const [current, revisionDetail, issues]: [
      Awaited<ReturnType<typeof window.ink.chapter.read>>,
      Awaited<ReturnType<typeof window.ink.chapter.revisionContent>>,
      ChapterIssue[],
    ] = await Promise.all([
      window.ink.chapter.read(project, chapter),
      window.ink.chapter.revisionContent(project, chapter, revision),
      window.ink.chapter.issues(project, chapter),
    ])
    if (request !== compareRequest || project !== projectId.value) return
    if (!current.text.trim()) throw new Error('当前章还没有正文，无法对比。')
    if (!revisionDetail.content.trim()) throw new Error('所选修订版本没有正文，无法对比。')
    if (current.text.length > maxChars.value || revisionDetail.content.length > maxChars.value) {
      throw new Error(`文本超过 ${maxChars.value} 字符上限；请分章对比。`)
    }
    const focusQuotes = [
      ...new Set(
        issues
          .map((issue) => issue.anchor?.quote?.trim() ?? '')
          .filter((quote) => quote.length >= 2 && quote.length <= 2000),
      ),
    ].slice(0, focusLimit.value)
    issueCount.value = issues.length
    focusCount.value = focusQuotes.length
    const response: PluginToolResponse = await bridge.invokeTool({
      name: tool.value,
      args: {
        before: revisionDetail.content,
        after: current.text,
        focusQuotes,
      },
      projectId: project,
      chapterNo: chapter,
    })
    if (request !== compareRequest || project !== projectId.value) return
    if (!response.ok) throw new Error(response.error?.message ?? '工具返回失败')
    const value = response.value as RevisionImpact | undefined
    if (!value || !Array.isArray(value.focus) || !Array.isArray(value.warnings)) {
      throw new Error('工具返回结构不符合预期')
    }
    result.value = value
    message.success(`修订对比完成：${value.label}`)
  } catch (cause) {
    if (request !== compareRequest || project !== projectId.value) return
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (request === compareRequest) comparing.value = false
  }
}

watch(chapterNo, () => {
  void loadRevisions()
})

watch(revisionId, () => {
  // 切换历史版本后旧报告不再对应当前选择；等作者重新点击对比。
  result.value = null
})

watch(projectId, async () => {
  compareRequest += 1
  comparing.value = false
  result.value = null
  revisions.value = []
  revisionId.value = ''
  error.value = ''
  await loadChapters()
  await loadRevisions()
})

onMounted(async () => {
  await loadChapters()
  await loadRevisions()
})
</script>

<template>
  <div class="compliance-view revision-compass-view">
    <section class="panel">
      <div class="panel-head">
        <h2>对比哪一个修订</h2>
        <span class="ink-muted">只读 · 不调用模型 · 不写回正文</span>
      </div>
      <div class="revision-compass-toolbar">
        <n-select
          v-model:value="chapterNo"
          :options="chapterOptions"
          :disabled="loadingRevisions || comparing"
          placeholder="选择章节"
        />
        <n-select
          v-model:value="revisionId"
          :options="revisionOptions"
          :disabled="loadingRevisions || comparing || revisions.length === 0"
          placeholder="选择修订版本"
        />
        <n-button
          type="primary"
          :loading="comparing"
          :disabled="!revisionId || comparing"
          @click="compare"
        >
          对比当前正文
        </n-button>
      </div>
      <p v-if="loadingRevisions" class="panel-note">正在读取修订列表…</p>
      <p v-else-if="revisions.length === 0" class="panel-note">
        本章还没有历史修订。P3 保存草稿、P5 自动修订或应用建议后，会生成可对比的版本。
      </p>
      <p v-else class="panel-note">
        当前章共 {{ revisions.length }} 个修订版本。对比只读取历史版本与当前正文，
        不会恢复、覆盖或提交任何内容。
      </p>
      <p v-if="selectedRevision" class="panel-note">
        所选版本：{{ selectedRevision.kind }} · {{ selectedRevision.actor }} ·
        {{ formatDate(selectedRevision.createdAt) }}
      </p>
      <p v-if="error" class="panel-note ink-danger">{{ error }}</p>
    </section>

    <template v-if="result">
      <section class="panel">
        <div class="panel-head">
          <h2>{{ result.label }}</h2>
          <n-tag size="small" :type="verdictType" :bordered="false">{{ result.verdict }}</n-tag>
        </div>
        <p class="panel-note">{{ result.summary }}</p>
        <div class="compliance-stats">
          <article class="compliance-stat" :class="{ warn: result.verdict === 'unrelated' }">
            <span>改动段落</span>
            <strong>{{ result.changedParagraphs }}</strong>
            <em>+{{ result.insertedParagraphs }} / -{{ result.deletedParagraphs }}</em>
          </article>
          <article class="compliance-stat">
            <span>字符变化</span>
            <strong class="mono">{{ deltaLabel }}</strong>
            <em>+{{ result.insertedChars }} / -{{ result.deletedChars }}</em>
          </article>
          <article class="compliance-stat">
            <span>改动比例</span>
            <strong>{{ ratioLabel }}</strong>
            <em>{{ result.beforeParagraphs }} → {{ result.afterParagraphs }} 段</em>
          </article>
          <article class="compliance-stat">
            <span>关注引文</span>
            <strong>{{ result.addressed }} / {{ result.focus.length }}</strong>
            <em>已移除 / 共 {{ focusCount }} 条 issue 引文</em>
          </article>
          <article class="compliance-stat">
            <span>连续未改</span>
            <strong>{{ result.longestUnchangedRun }}</strong>
            <em>段</em>
          </article>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>关注引文处理状态</h2>
          <span class="ink-muted"
            >{{ result.focus.length }} 条 · 本章 {{ issueCount }} 条 issue</span
          >
        </div>
        <p v-if="result.focus.length === 0" class="panel-note">
          本章当前没有带正文引文的 issue；可先跑 P4/P6，或只查看改动段落。
        </p>
        <ul v-else class="revision-focus-list">
          <li v-for="item in result.focus" :key="item.quote">
            <div class="revision-focus-head">
              <n-tag size="small" :type="focusType(item.status)" :bordered="false">
                {{ focusLabel(item.status) }}
              </n-tag>
              <span class="ink-muted">{{ item.message }}</span>
            </div>
            <blockquote>{{ item.quote }}</blockquote>
          </li>
        </ul>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>提示与风险</h2>
          <span class="ink-muted">{{ result.warnings.length }} 条</span>
        </div>
        <p v-if="result.warnings.length === 0" class="panel-note">
          没有发现改动范围异常；仍请人工确认修订没有改坏主线与章末钩子。
        </p>
        <ul v-else class="revision-warning-list">
          <li v-for="warning in result.warnings" :key="warning.code">
            <div class="revision-warning-head">
              <n-tag size="small" :type="severityType(warning.severity)" :bordered="false">
                {{ warning.code }}
              </n-tag>
              <strong>{{ warning.title }}</strong>
            </div>
            <p>{{ warning.message }}</p>
          </li>
        </ul>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>改动段落</h2>
          <span class="ink-muted">{{ result.hunks.length }} 个变更块</span>
        </div>
        <p v-if="result.hunks.length === 0" class="panel-note">没有可展示的段落差异。</p>
        <div v-else class="compliance-table-wrap">
          <table class="data-table compliance-table">
            <thead>
              <tr>
                <th>#</th>
                <th>修订前</th>
                <th>当前正文</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(hunk, index) in result.hunks" :key="index">
                <td class="mono">{{ index + 1 }}</td>
                <td>
                  <p
                    v-for="(paragraph, line) in hunk.before"
                    :key="`b-${line}`"
                    class="revision-diff-text"
                  >
                    {{ paragraph || '（删除）' }}
                  </p>
                  <span v-if="hunk.before.length === 0" class="ink-muted">（新增段落）</span>
                </td>
                <td>
                  <p
                    v-for="(paragraph, line) in hunk.after"
                    :key="`a-${line}`"
                    class="revision-diff-text"
                  >
                    {{ paragraph || '（删除）' }}
                  </p>
                  <span v-if="hunk.after.length === 0" class="ink-muted">（已删除）</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="panel-note">最多展示 20 个变更块；完整正文请使用稿件台版本对比。</p>
      </section>
    </template>

    <section class="panel compliance-explain">
      <div class="panel-head">
        <h2>这个页面做什么</h2>
        <span class="ink-muted">deterministic · local only</span>
      </div>
      <div class="compliance-explain-grid">
        <article>
          <h3>它是什么</h3>
          <p>
            内置插件「修订罗盘」通过 <code>revision.impact</code>
            工具对比所选历史版本与当前正文，统计改动段落、字符变化，并检查本章 issue
            的正文引文是否被移除、仍存在或已失效。
          </p>
        </article>
        <article>
          <h3>为什么需要它</h3>
          <p>
            PG-08 能拦截分数倒退和新增 blocker，但作者仍需要知道“这一轮到底改了什么”。
            罗盘把改动范围与 blocker 锚点放在同一张报告里，方便判断是否改在无关段落。
          </p>
        </article>
        <article>
          <h3>不替你做决定</h3>
          <p>
            “已移除”只代表引文不再出现在当前正文，可能是修好，也可能是整段删掉。
            “未命中焦点”是提示而非阻断；最终仍由 P4/P6 门控与作者拍板。
          </p>
        </article>
        <article>
          <h3>隐私边界</h3>
          <p>
            对比只发生在插件沙箱内，输入文本经 IPC 传入，结果只保存在当前页面内存。
            不写项目目录、不写轨迹、不进入模型上下文；关闭页面即丢弃。
          </p>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.revision-compass-view {
  display: grid;
  gap: 12px;
}

.revision-compass-toolbar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) auto;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.revision-focus-list,
.revision-warning-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.revision-focus-list > li,
.revision-warning-list > li {
  padding: 10px 12px;
  border: 1px solid var(--ink-line);
  border-radius: 8px;
  background: var(--ink-bg-1);
}

.revision-focus-head,
.revision-warning-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.revision-focus-list blockquote {
  margin: 8px 0 0;
  padding: 6px 10px;
  border-left: 2px solid var(--ink-line);
  color: var(--ink-text-2);
  font-size: 12px;
}

.revision-warning-list p {
  margin: 6px 0 0;
  color: var(--ink-text-2);
  font-size: 12px;
  line-height: 1.65;
}

.revision-diff-text {
  margin: 0 0 4px;
  color: var(--ink-text-2);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

@media (max-width: 820px) {
  .revision-compass-toolbar {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
