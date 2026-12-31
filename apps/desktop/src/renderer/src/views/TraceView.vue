<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NButton, NInput, NInputNumber, NSelect, NTag, useMessage } from 'naive-ui'
import { useRouter } from 'vue-router'
import type { RunEvent, TraceRunSummary } from '@inkcube/contract'
import PluginSlot from '@/components/PluginSlot.vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import { useProjectStore } from '@/stores/project'
import { useTraceStore } from '@/stores/trace'
import { formatLocalTime } from '@/utils/time-format'

const message = useMessage()
const router = useRouter()
const projectStore = useProjectStore()
const traceStore = useTraceStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const selected = computed(
  () => traceStore.detail?.run ?? traceStore.runs.find((run) => run.id === traceStore.selectedRun),
)
const selectedEvent = ref<RunEvent | null>(null)
const detailTab = ref<'request' | 'response' | 'context' | 'events' | 'raw'>('request')
const eventFilter = ref<string>('all')
const runQuery = ref('')
const statusFilter = ref<'all' | 'ok' | 'failed' | 'running' | 'aborted'>('all')
const kindFilter = ref<'model' | 'all' | 'engine'>('model')
const agentFilter = ref('all')
const chapterFilter = ref('all')
const replayModel = ref('')
const forkSeq = ref<number | null>(1)
const busy = ref<'replay' | 'fork' | 'diagnostic' | 'verify' | ''>('')
const invariant = ref<{
  trace: boolean
  sequence: boolean
  transaction: boolean
  error?: string
} | null>(null)

const eventOptions = [
  { label: '全部事件', value: 'all' },
  { label: 'system', value: 'system' },
  { label: 'user', value: 'user' },
  { label: 'assistant', value: 'assistant' },
  { label: 'reasoning', value: 'reasoning' },
  { label: 'tool', value: 'tool' },
  { label: 'inject', value: 'inject' },
  { label: 'gate', value: 'gate' },
  { label: 'tx', value: 'tx' },
  { label: 'error', value: 'error' },
]
const statusOptions = [
  { label: '全部状态', value: 'all' },
  { label: '成功', value: 'ok' },
  { label: '失败', value: 'failed' },
  { label: '运行中', value: 'running' },
  { label: '已中止', value: 'aborted' },
]
const kindOptions = [
  { label: '模型调用', value: 'model' },
  { label: '全部 run', value: 'all' },
  { label: '引擎审计', value: 'engine' },
]
const agentOptions = computed(() => [
  { label: '全部 Agent', value: 'all' },
  ...[...new Set(traceStore.runs.map((run) => run.agentId))].sort().map((agentId) => ({
    label: agentId,
    value: agentId,
  })),
])
const chapterOptions = computed(() => [
  { label: '全部章节', value: 'all' },
  ...[
    ...new Set(
      traceStore.runs.map((run) => run.chapterNo).filter((no): no is number => no !== null),
    ),
  ]
    .sort((left, right) => left - right)
    .map((chapterNo) => ({ label: `第 ${chapterNo} 章`, value: String(chapterNo) })),
])
const filteredRuns = computed(() => {
  const keyword = runQuery.value.trim().toLowerCase()
  return traceStore.runs.filter((run) => {
    if (kindFilter.value === 'model' && runKind(run) !== '模型') return false
    if (kindFilter.value === 'engine' && runKind(run) === '模型') return false
    if (statusFilter.value !== 'all' && run.status !== statusFilter.value) return false
    if (agentFilter.value !== 'all' && run.agentId !== agentFilter.value) return false
    if (chapterFilter.value !== 'all' && String(run.chapterNo ?? '') !== chapterFilter.value) {
      return false
    }
    if (!keyword) return true
    return [run.id, run.traceId, run.model, run.agentId, run.stage ?? '']
      .join(' ')
      .toLowerCase()
      .includes(keyword)
  })
})
const traceStats = computed(() => {
  const runs = traceStore.runs.filter((run) => runKind(run) === '模型')
  return {
    total: runs.length,
    ok: runs.filter((run) => run.status === 'ok').length,
    failed: runs.filter((run) => run.status === 'failed').length,
    running: runs.filter((run) => run.status === 'running').length,
    tokensIn: runs.reduce((sum, run) => sum + run.tokensIn, 0),
    tokensOut: runs.reduce((sum, run) => sum + run.tokensOut, 0),
    cacheHit: runs.reduce((sum, run) => sum + run.cacheHitTokens, 0),
    costCents: runs.reduce((sum, run) => sum + run.costCents, 0),
    engine: traceStore.runs.length - runs.length,
  }
})
const hasModelRuns = computed(() => traceStats.value.total > 0)
const request = computed(() => traceStore.detail?.request ?? null)
const response = computed(() => traceStore.detail?.response ?? null)
const filteredEvents = computed(() =>
  traceStore.events.filter(
    (event) => eventFilter.value === 'all' || event.kind === eventFilter.value,
  ),
)
const contextMeta = computed<Record<string, unknown> | null>(() => {
  const meta = request.value?.contextMeta
  return meta && typeof meta === 'object' && !Array.isArray(meta)
    ? (meta as Record<string, unknown>)
    : null
})
const contextBudget = computed(
  () =>
    (contextMeta.value?.budget as { total?: number; used?: number; reservedOut?: number }) ?? {},
)
const contextIncluded = computed<
  Array<{ block: string; kind?: string; tokens: number; source?: string; overBudget?: boolean }>
>(() =>
  Array.isArray(contextMeta.value?.included)
    ? (contextMeta.value.included as Array<{
        block: string
        kind?: string
        tokens: number
        source?: string
        overBudget?: boolean
      }>)
    : [],
)
const contextDropped = computed<
  Array<{ block: string; kind?: string; tokens: number; where?: string; reason?: string }>
>(() =>
  Array.isArray(contextMeta.value?.dropped)
    ? (contextMeta.value.dropped as Array<{
        block: string
        kind?: string
        tokens: number
        where?: string
        reason?: string
      }>)
    : [],
)
const contextTruncated = computed<Array<{ block: string; fieldsDropped?: string[] }>>(() =>
  Array.isArray(contextMeta.value?.truncated)
    ? (contextMeta.value.truncated as Array<{ block: string; fieldsDropped?: string[] }>)
    : [],
)
const budgetPercent = computed(() => {
  const total = contextBudget.value.total ?? 0
  const used = contextBudget.value.used ?? 0
  return total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0
})
const requestJson = computed(() => {
  if (!request.value) return '—'
  return JSON.stringify(request.value, null, 2)
})
const responseJson = computed(() => {
  if (!response.value) return '—'
  return JSON.stringify(response.value, null, 2)
})
const runJson = computed(() => (selected.value ? JSON.stringify(selected.value, null, 2) : '—'))

function eventText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return String(payload)
  const record = payload as Record<string, unknown>
  if (record.kind === 'request') {
    return `${record.model ?? '模型'} · ${record.purpose ?? 'request'} · temp ${
      record.temperature ?? '—'
    } · max ${record.maxOutputTokens ?? '—'}`
  }
  const text = String(
    record.message ??
      record.content ??
      record.reasoning ??
      record.gate ??
      record.txid ??
      record.kind ??
      JSON.stringify(payload),
  )
  return text.length > 160 ? `${text.slice(0, 160)}…` : text
}

function payloadJson(payload: unknown): string {
  return JSON.stringify(payload, null, 2)
}

function statusType(status: string): 'success' | 'error' | 'warning' | 'info' | 'default' {
  if (status === 'ok') return 'success'
  if (status === 'failed') return 'error'
  if (status === 'running') return 'info'
  if (status === 'aborted') return 'warning'
  return 'default'
}

function statusLabel(status: string): string {
  if (status === 'ok') return '成功'
  if (status === 'failed') return '失败'
  if (status === 'running') return '运行中'
  if (status === 'aborted') return '已中止'
  return status
}

function runKind(run: TraceRunSummary): '模型' | '门控' | '归档' | '审计' {
  if (run.model === 'machine') return '门控'
  if (run.model === 'transaction') return '归档'
  if (run.agentId === 'engine') return '审计'
  return '模型'
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—'
  if (ms < 1000) return `${ms} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`
}

function displayDuration(run: TraceRunSummary): string {
  if (run.durationMs !== null) return formatDuration(run.durationMs)
  if (run.status === 'running') return '运行中'
  return '—'
}

function formatCost(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`
}

function formatNumber(value: number): string {
  return value.toLocaleString('zh-CN')
}

function formatTime(value: string): string {
  return formatLocalTime(value)
}

function roleLabel(role: string): string {
  if (role === 'system') return 'System'
  if (role === 'user') return 'User'
  if (role === 'assistant') return 'Assistant'
  return role
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    message.success(`${label}已复制`)
    return
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
      message.success(`${label}已复制`)
    } catch {
      message.error('复制失败，请手动选择文本')
    }
  }
}

function openSource(source?: string): void {
  if (!source || !projectId.value) return
  const chapter = /chapter-(\d+)\.md$/u.exec(source)
  if (chapter?.[1]) {
    void router.push(`/p/${projectId.value}/manuscript/${Number(chapter[1])}`)
    return
  }
  if (source.startsWith('ledger/')) {
    void router.push(`/p/${projectId.value}/world`)
    return
  }
  if (source.startsWith('plans/') || source.startsWith('outline/')) {
    void router.push(`/p/${projectId.value}/outline`)
    return
  }
  if (
    source.startsWith('reviews/') ||
    source.startsWith('checks/') ||
    source.startsWith('summary/') ||
    source.startsWith('handoff/')
  ) {
    const run = selected.value
    void router.push(`/p/${projectId.value}/manuscript/${run?.chapterNo ?? 1}`)
  }
}

async function selectRun(run: TraceRunSummary): Promise<void> {
  if (!projectId.value) return
  selectedEvent.value = null
  detailTab.value = 'request'
  await traceStore.select(projectId.value, run.id)
  if (!traceStore.detail?.request && !traceStore.detail?.response) detailTab.value = 'events'
}

async function refresh(): Promise<void> {
  if (!projectId.value) return
  await traceStore.load(projectId.value)
}

let verifyToken = 0
let replayToken = 0
let forkToken = 0
let diagnosticToken = 0
let reportToken = 0

function currentRunContext(): { projectId: string; runId: string } | null {
  if (!projectId.value || !traceStore.selectedRun) return null
  return { projectId: projectId.value, runId: traceStore.selectedRun }
}

async function replay(): Promise<void> {
  const context = currentRunContext()
  if (!window.ink || !context || busy.value) return
  const token = ++replayToken
  busy.value = 'replay'
  try {
    const next = await traceStore.replay(
      context.projectId,
      context.runId,
      replayModel.value.trim() || undefined,
    )
    if (token !== replayToken || projectId.value !== context.projectId) return
    message.success(`已重放为 run ${next?.slice(0, 8)}`)
    if (traceStore.selectedRun === context.runId) selectedEvent.value = null
  } catch (error) {
    if (token === replayToken && projectId.value === context.projectId) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === replayToken) busy.value = ''
  }
}

async function fork(): Promise<void> {
  const context = currentRunContext()
  if (!window.ink || !context || busy.value) return
  if (!forkSeq.value || forkSeq.value < 1) {
    message.warning('请输入有效的分叉事件序号')
    return
  }
  const seq = forkSeq.value
  const token = ++forkToken
  busy.value = 'fork'
  try {
    const next = await traceStore.fork(
      context.projectId,
      context.runId,
      seq,
      replayModel.value.trim() || undefined,
    )
    if (token !== forkToken || projectId.value !== context.projectId) return
    message.success(`已从 seq ${seq} 分叉为 run ${next?.slice(0, 8)}`)
    if (traceStore.selectedRun === context.runId) selectedEvent.value = null
  } catch (error) {
    if (token === forkToken && projectId.value === context.projectId) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === forkToken) busy.value = ''
  }
}

async function exportReport(): Promise<void> {
  const context = currentRunContext()
  if (!window.ink || !context) return
  const token = ++reportToken
  try {
    const markdown = await window.ink.trace.report(context.projectId, context.runId)
    if (token !== reportToken || projectId.value !== context.projectId) return
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${context.runId}-run-report.md`
    anchor.click()
    URL.revokeObjectURL(url)
    message.success('run 报告已生成')
  } catch (error) {
    if (token === reportToken && projectId.value === context.projectId) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }
}

async function verify(): Promise<void> {
  if (!window.ink || !projectId.value || !traceStore.selectedRun || busy.value) return
  const targetProject = projectId.value
  const targetRun = traceStore.selectedRun
  const token = ++verifyToken
  busy.value = 'verify'
  try {
    const result = await window.ink.trace.verify(targetProject, targetRun)
    if (
      token !== verifyToken ||
      projectId.value !== targetProject ||
      traceStore.selectedRun !== targetRun
    ) {
      return
    }
    invariant.value = result
    const allPass = result.trace && result.sequence && result.transaction
    message[allPass ? 'success' : 'warning'](
      allPass ? 'INV-TRACE / INV-SEQ / INV-TX 通过' : (result.error ?? '不变量校验失败'),
    )
  } catch (error) {
    if (token === verifyToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === verifyToken) busy.value = ''
  }
}

async function exportDiagnostic(): Promise<void> {
  if (!window.ink || !projectId.value || busy.value) return
  const targetProject = projectId.value
  const token = ++diagnosticToken
  busy.value = 'diagnostic'
  try {
    const path = await window.ink.data.diagnostic(targetProject)
    if (token !== diagnosticToken || projectId.value !== targetProject) return
    message.success(`诊断包：${path}`)
  } catch (error) {
    if (token === diagnosticToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === diagnosticToken) busy.value = ''
  }
}

let liveTimer: ReturnType<typeof setInterval> | undefined
let lastSeq = 0
let pollInFlight = false
let pollToken = 0

async function pollEvents(): Promise<void> {
  const activeProject = projectId.value
  if (!window.ink || !activeProject || pollInFlight) return
  pollInFlight = true
  const token = pollToken
  try {
    const result = await window.ink.events.subscribe(activeProject, lastSeq)
    if (token !== pollToken || projectId.value !== activeProject) return
    if (result.events.length === 0) return
    lastSeq = Math.max(lastSeq, ...result.events.map((event) => event.seq))
    // traceStore.load 已在内部保留当前 selectedRun（若仍存在），不能再强制切回轮询开始时的旧 run。
    await traceStore.load(activeProject)
  } catch {
    // 轨迹轮询失败不打断页面；用户仍可手动刷新。
  } finally {
    if (token === pollToken) pollInFlight = false
  }
}

useDataRefresh(
  ['trace'],
  () => {
    if (projectId.value) return traceStore.load(projectId.value)
  },
  180,
  () => projectId.value,
)

onMounted(() => {
  if (projectId.value) {
    void traceStore.load(projectId.value).then(() => {
      lastSeq = Math.max(0, ...traceStore.events.map((event) => event.seq))
      if (!traceStore.detail?.request) detailTab.value = 'events'
      if (!hasModelRuns.value) kindFilter.value = 'all'
    })
    liveTimer = setInterval(() => void pollEvents(), 5000)
  }
})

watch(projectId, async (next, previous) => {
  if (!next || next === previous) return
  verifyToken += 1
  replayToken += 1
  forkToken += 1
  diagnosticToken += 1
  reportToken += 1
  pollToken += 1
  pollInFlight = false
  selectedEvent.value = null
  eventFilter.value = 'all'
  detailTab.value = 'request'
  runQuery.value = ''
  statusFilter.value = 'all'
  kindFilter.value = 'model'
  agentFilter.value = 'all'
  chapterFilter.value = 'all'
  invariant.value = null
  busy.value = ''
  lastSeq = 0
  await traceStore.load(next)
  lastSeq = Math.max(0, ...traceStore.events.map((event) => event.seq))
  if (!traceStore.detail?.request) detailTab.value = 'events'
  if (!hasModelRuns.value) kindFilter.value = 'all'
})

watch(
  () => traceStore.selectedRun,
  () => {
    verifyToken += 1
    if (busy.value === 'verify') busy.value = ''
    selectedEvent.value = null
    // 不变量校验结果绑定具体 run；切 run 后旧结果不能继续显示。
    invariant.value = null
  },
)

watch([statusFilter, kindFilter, agentFilter, chapterFilter], () => {
  const visible = filteredRuns.value
  if (visible.length === 0) return
  if (visible.some((run) => run.id === traceStore.selectedRun)) return
  void selectRun(visible[0]!)
})

onBeforeUnmount(() => {
  verifyToken += 1
  replayToken += 1
  forkToken += 1
  diagnosticToken += 1
  reportToken += 1
  pollToken += 1
  pollInFlight = false
  if (liveTimer) clearInterval(liveTimer)
})
</script>

<template>
  <section class="page trace-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Trace</p>
        <h1>轨迹台</h1>
        <p class="ink-muted">
          模型调用的完整输入、输出、上下文装配、参数、用量与错误都在这里；append-only run_event
          可回放、分叉与校验。
        </p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="info">{{ traceStore.runs.length }} runs</n-tag>
        <n-button secondary :loading="traceStore.loading" @click="refresh">刷新</n-button>
        <n-button secondary :disabled="!traceStore.selectedRun" @click="exportReport"
          >导出 run 报告</n-button
        >
        <n-button secondary :loading="busy === 'diagnostic'" @click="exportDiagnostic"
          >诊断包</n-button
        >
      </div>
    </header>

    <div class="trace-toolbar panel">
      <n-input v-model:value="runQuery" clearable placeholder="搜索 run / 模型 / Agent / 阶段" />
      <n-select v-model:value="statusFilter" :options="statusOptions" />
      <n-select v-model:value="kindFilter" :options="kindOptions" />
      <n-select v-model:value="agentFilter" :options="agentOptions" />
      <n-select v-model:value="chapterFilter" :options="chapterOptions" />
    </div>

    <div class="trace-summary-row">
      <span class="ink-chip">模型调用 {{ traceStats.total }}</span>
      <span class="ink-chip ok">成功 {{ traceStats.ok }}</span>
      <span class="ink-chip danger">失败 {{ traceStats.failed }}</span>
      <span v-if="traceStats.running" class="ink-chip">运行中 {{ traceStats.running }}</span>
      <span v-if="traceStats.engine" class="ink-chip">引擎审计 {{ traceStats.engine }}</span>
      <span>输入 {{ formatNumber(traceStats.tokensIn) }} tok</span>
      <span>输出 {{ formatNumber(traceStats.tokensOut) }} tok</span>
      <span>缓存 {{ formatNumber(traceStats.cacheHit) }} tok</span>
      <span class="trace-total-cost">合计 {{ formatCost(traceStats.costCents) }}</span>
    </div>

    <div class="trace-grid">
      <section class="panel trace-runs-panel">
        <div class="panel-head">
          <h2>Run 列表</h2>
          <span class="ink-muted">{{ filteredRuns.length }} / {{ traceStore.runs.length }}</span>
        </div>
        <div class="trace-run-list">
          <button
            v-for="run in filteredRuns"
            :key="run.id"
            type="button"
            class="trace-run-card"
            :class="{ selected: run.id === traceStore.selectedRun }"
            @click="selectRun(run)"
          >
            <div class="trace-run-head">
              <strong class="mono" :title="run.id">{{ run.id.slice(0, 12) }}</strong>
              <span class="trace-run-kind">{{ runKind(run) }}</span>
              <n-tag size="small" :bordered="false" :type="statusType(run.status)">
                {{ statusLabel(run.status) }}
              </n-tag>
            </div>
            <div class="trace-run-model">
              <strong>{{ run.model }}</strong>
              <span>
                {{ run.agentId }} · {{ run.stage ?? '—' }}
                <template v-if="run.chapterNo"> · 第 {{ run.chapterNo }} 章</template>
              </span>
            </div>
            <div class="trace-run-metrics">
              <span>{{ formatTime(run.startedAt) }}</span>
              <span>{{ displayDuration(run) }}</span>
              <span>↓{{ formatNumber(run.tokensIn) }} ↑{{ formatNumber(run.tokensOut) }}</span>
              <span>{{ formatCost(run.costCents) }}</span>
            </div>
          </button>
          <div v-if="filteredRuns.length === 0" class="empty-panel">
            {{
              traceStore.runs.length
                ? '没有匹配的 run；调整筛选条件。'
                : '暂无 run；生成一章或做一次评审后出现。'
            }}
          </div>
        </div>
      </section>

      <section class="panel trace-detail-panel">
        <template v-if="selected">
          <div class="panel-head">
            <div>
              <h2>模型调用详情</h2>
              <p class="mono ink-muted trace-run-id">{{ selected.id }}</p>
            </div>
            <n-tag size="small" :bordered="false" :type="statusType(selected.status)">
              {{ statusLabel(selected.status) }}
            </n-tag>
          </div>

          <div class="trace-metrics-grid">
            <div class="trace-metric">
              <span>耗时</span><strong>{{ displayDuration(selected) }}</strong>
            </div>
            <div class="trace-metric">
              <span>输入 tokens</span><strong>{{ formatNumber(selected.tokensIn) }}</strong>
            </div>
            <div class="trace-metric">
              <span>输出 tokens</span><strong>{{ formatNumber(selected.tokensOut) }}</strong>
            </div>
            <div class="trace-metric">
              <span>缓存命中</span><strong>{{ formatNumber(selected.cacheHitTokens) }}</strong>
            </div>
            <div class="trace-metric">
              <span>成本</span><strong>{{ formatCost(selected.costCents) }}</strong>
            </div>
            <div class="trace-metric">
              <span>输入 / 输出字符</span>
              <strong
                >{{ formatNumber(request?.inputChars ?? 0) }} /
                {{ formatNumber(response?.outputChars ?? 0) }}</strong
              >
            </div>
          </div>

          <div class="trace-tabs" role="tablist" aria-label="轨迹详情">
            <button
              type="button"
              role="tab"
              :aria-selected="detailTab === 'request'"
              :class="{ active: detailTab === 'request' }"
              @click="detailTab = 'request'"
            >
              请求
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="detailTab === 'response'"
              :class="{ active: detailTab === 'response' }"
              @click="detailTab = 'response'"
            >
              响应
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="detailTab === 'context'"
              :class="{ active: detailTab === 'context' }"
              @click="detailTab = 'context'"
            >
              上下文
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="detailTab === 'events'"
              :class="{ active: detailTab === 'events' }"
              @click="detailTab = 'events'"
            >
              事件流
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="detailTab === 'raw'"
              :class="{ active: detailTab === 'raw' }"
              @click="detailTab = 'raw'"
            >
              原始 JSON
            </button>
          </div>

          <div v-if="traceStore.detailLoading" class="empty-panel">正在读取 run 详情…</div>

          <div v-else class="trace-tab-body">
            <template v-if="detailTab === 'request'">
              <div class="trace-param-grid">
                <div>
                  <span>模型</span
                  ><strong class="mono">{{ request?.model ?? selected.model }}</strong>
                </div>
                <div>
                  <span>用途</span><strong>{{ request?.purpose ?? '—' }}</strong>
                </div>
                <div>
                  <span>Agent / 阶段</span
                  ><strong>{{ selected.agentId }} · {{ selected.stage ?? '—' }}</strong>
                </div>
                <div>
                  <span>temperature</span><strong>{{ request?.temperature ?? '—' }}</strong>
                </div>
                <div>
                  <span>maxOutputTokens</span><strong>{{ request?.maxOutputTokens ?? '—' }}</strong>
                </div>
                <div>
                  <span>stream</span
                  ><strong>{{
                    request?.stream === undefined ? '—' : request.stream ? 'on' : 'off'
                  }}</strong>
                </div>
                <div>
                  <span>上下文估算</span
                  ><strong>~{{ formatNumber(request?.estimatedTokens ?? 0) }} tok</strong>
                </div>
                <div>
                  <span>requestHash</span>
                  <strong class="mono" :title="request?.requestHash">{{
                    request?.requestHash?.slice(0, 16) ?? '—'
                  }}</strong>
                </div>
              </div>
              <div class="trace-section-head">
                <h3>输入消息</h3>
                <n-button size="tiny" secondary @click="copyText(requestJson, '请求 JSON')"
                  >复制请求 JSON</n-button
                >
              </div>
              <div v-if="request?.messages.length" class="trace-message-list">
                <article
                  v-for="(message, index) in request.messages"
                  :key="`${message.role}-${index}`"
                  class="trace-message"
                  :class="message.role"
                >
                  <div class="trace-message-head">
                    <span class="trace-role">{{ roleLabel(message.role) }}</span>
                    <span class="ink-muted"
                      >{{ formatNumber(message.chars) }} 字 · ~{{
                        formatNumber(message.estimatedTokens)
                      }}
                      tok</span
                    >
                  </div>
                  <pre class="trace-message-body">{{ message.content }}</pre>
                </article>
              </div>
              <p v-else class="panel-note">该 run 没有模型请求消息（例如门控或事务审计 run）。</p>
            </template>

            <template v-else-if="detailTab === 'response'">
              <div v-if="response?.error" class="trace-error-box">
                <strong>{{ response.error.code ?? '调用失败' }}</strong>
                <p>{{ response.error.message }}</p>
              </div>
              <div class="trace-section-head">
                <h3>模型输出</h3>
                <n-button size="tiny" secondary @click="copyText(responseJson, '响应 JSON')"
                  >复制响应 JSON</n-button
                >
              </div>
              <pre class="trace-response-view">{{ response?.text || '（没有文本输出）' }}</pre>
              <div v-if="response?.usage" class="trace-usage-grid">
                <div>
                  <span>prompt</span
                  ><strong>{{ formatNumber(response.usage.promptTokens ?? 0) }}</strong>
                </div>
                <div>
                  <span>completion</span
                  ><strong>{{ formatNumber(response.usage.completionTokens ?? 0) }}</strong>
                </div>
                <div>
                  <span>reasoning</span
                  ><strong>{{ formatNumber(response.usage.reasoningTokens ?? 0) }}</strong>
                </div>
                <div>
                  <span>cached</span
                  ><strong>{{ formatNumber(response.usage.cachedTokens ?? 0) }}</strong>
                </div>
              </div>
              <details v-if="response?.reasoning" class="trace-reasoning">
                <summary>推理内容 · {{ formatNumber(response.reasoningChars) }} 字</summary>
                <pre class="payload-view">{{ response.reasoning }}</pre>
              </details>
              <p v-if="response?.finishReason" class="panel-note">
                finishReason：{{ response.finishReason }} · responseHash：{{
                  response.responseHash?.slice(0, 16)
                }}
              </p>
              <p v-if="!response" class="panel-note">
                该 run 没有模型输出（例如门控或事务审计 run）。
              </p>
            </template>

            <template v-else-if="detailTab === 'context'">
              <template v-if="contextMeta">
                <div class="trace-context-budget">
                  <div class="trace-section-head">
                    <h3>上下文装配</h3>
                    <span class="ink-muted"
                      >预算 {{ formatNumber(contextBudget.total ?? 0) }} · 已用
                      {{ formatNumber(contextBudget.used ?? 0) }} · 预留输出
                      {{ formatNumber(contextBudget.reservedOut ?? 0) }}</span
                    >
                  </div>
                  <div class="trace-budget-bar">
                    <i :style="{ width: `${budgetPercent}%` }" />
                  </div>
                </div>
                <div class="trace-context-list">
                  <div
                    v-for="block in contextIncluded"
                    :key="block.block"
                    class="trace-context-row"
                    :class="{ danger: block.overBudget }"
                  >
                    <span class="mono">{{ block.block }}</span>
                    <span>{{ block.kind ?? '—' }}</span>
                    <span>{{ formatNumber(block.tokens) }} tok</span>
                    <button
                      v-if="block.source"
                      type="button"
                      class="trace-link"
                      @click="openSource(block.source)"
                    >
                      回源
                    </button>
                    <span v-if="block.overBudget" class="ink-chip danger">超预算保留</span>
                  </div>
                </div>
                <div class="trace-section-head" style="margin-top: 14px">
                  <h3>被裁剪 / 截断</h3>
                  <span class="ink-muted"
                    >{{ contextDropped.length }} dropped ·
                    {{ contextTruncated.length }} truncated</span
                  >
                </div>
                <div v-if="contextDropped.length" class="trace-context-list">
                  <div
                    v-for="block in contextDropped"
                    :key="`${block.block}-${block.reason}`"
                    class="trace-context-row danger"
                  >
                    <span class="mono">{{ block.block }}</span>
                    <span>{{ block.reason ?? 'over_budget' }}</span>
                    <span>{{ formatNumber(block.tokens) }} tok</span>
                    <button
                      v-if="block.where"
                      type="button"
                      class="trace-link"
                      @click="openSource(block.where)"
                    >
                      {{ block.where }}
                    </button>
                  </div>
                </div>
                <div v-if="contextTruncated.length" class="trace-context-list">
                  <div
                    v-for="block in contextTruncated"
                    :key="`truncated-${block.block}`"
                    class="trace-context-row"
                  >
                    <span class="mono">{{ block.block }}</span>
                    <span>按字段裁剪</span>
                    <span class="ink-muted">{{ (block.fieldsDropped ?? []).join('、') }}</span>
                  </div>
                </div>
                <p v-if="!contextDropped.length && !contextTruncated.length" class="panel-note">
                  本次装配没有丢弃或截断块。
                </p>
              </template>
              <p v-else class="panel-note">
                该 run 没有 context_meta.v2；通常只有非模型 run 会出现。
              </p>
            </template>

            <template v-else-if="detailTab === 'events'">
              <div class="trace-section-head">
                <h3>事件流</h3>
                <div class="trace-event-tools">
                  <n-select v-model:value="eventFilter" :options="eventOptions" size="small" />
                  <span class="ink-muted">{{ filteredEvents.length }} 条</span>
                </div>
              </div>
              <ol class="event-list">
                <li
                  v-for="event in filteredEvents"
                  :key="event.seq"
                  class="event-row"
                  :class="[event.kind, { selected: selectedEvent?.seq === event.seq }]"
                  role="button"
                  tabindex="0"
                  :aria-current="selectedEvent?.seq === event.seq"
                  @click="selectedEvent = event"
                  @keydown.enter.prevent="selectedEvent = event"
                  @keydown.space.prevent="selectedEvent = event"
                >
                  <span class="mono event-at">{{ event.seq }}</span>
                  <span class="mono event-at">{{ formatTime(event.at) }}</span>
                  <span class="event-kind">{{ event.kind }}</span>
                  <span>{{ eventText(event.payload) }}</span>
                </li>
              </ol>
              <p v-if="filteredEvents.length === 0" class="panel-note">没有匹配事件。</p>
              <div v-if="selectedEvent" class="trace-event-payload">
                <div class="trace-section-head">
                  <h3>事件 #{{ selectedEvent.seq }} · {{ selectedEvent.kind }}</h3>
                  <n-button
                    size="tiny"
                    secondary
                    @click="copyText(payloadJson(selectedEvent.payload), '事件 payload')"
                    >复制 payload</n-button
                  >
                </div>
                <pre class="payload-view">{{ payloadJson(selectedEvent.payload) }}</pre>
              </div>
            </template>

            <template v-else>
              <div class="trace-raw-grid">
                <section>
                  <div class="trace-section-head">
                    <h3>请求 JSON</h3>
                    <n-button size="tiny" secondary @click="copyText(requestJson, '请求 JSON')"
                      >复制</n-button
                    >
                  </div>
                  <pre class="payload-view">{{ requestJson }}</pre>
                </section>
                <section>
                  <div class="trace-section-head">
                    <h3>响应 JSON</h3>
                    <n-button size="tiny" secondary @click="copyText(responseJson, '响应 JSON')"
                      >复制</n-button
                    >
                  </div>
                  <pre class="payload-view">{{ responseJson }}</pre>
                </section>
              </div>
              <div class="trace-section-head" style="margin-top: 14px">
                <h3>Run 元数据</h3>
                <n-button size="tiny" secondary @click="copyText(runJson, 'run 元数据')"
                  >复制</n-button
                >
              </div>
              <pre class="payload-view">{{ runJson }}</pre>
            </template>
          </div>
          <plugin-slot slot="trace.detail.section" variant="cards" compact />
        </template>
        <p v-else class="panel-note">从左侧选择一个 run 查看完整模型调用。</p>
      </section>
    </div>

    <div class="panel-grid trace-bottom-grid">
      <section class="panel">
        <div class="panel-head">
          <h2>回放 / 分叉</h2>
          <span class="ink-muted">真实重发模型请求，生成新 runId，不改历史</span>
        </div>
        <div class="nightrun-form">
          <label class="field">
            <span>覆盖模型（可选）</span>
            <n-input v-model:value="replayModel" placeholder="留空则沿用原 run 模型" />
          </label>
          <label class="field">
            <span>分叉事件 seq</span>
            <n-input-number v-model:value="forkSeq" :min="1" />
          </label>
        </div>
        <div class="page-actions wrap">
          <n-button
            type="primary"
            :disabled="!traceStore.selectedRun"
            :loading="busy === 'replay'"
            @click="replay"
            >回放</n-button
          >
          <n-button
            secondary
            :disabled="!traceStore.selectedRun"
            :loading="busy === 'fork'"
            @click="fork"
            >从 seq {{ forkSeq ?? 1 }} 分叉</n-button
          >
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>不变量</h2>
          <n-button size="small" secondary :loading="busy === 'verify'" @click="verify"
            >校验不变量</n-button
          >
        </div>
        <div class="invariant-row">
          <span
            class="ink-chip"
            :class="invariant?.trace === false ? 'danger' : invariant ? 'ok' : ''"
            >INV-TRACE</span
          ><span class="ink-muted">请求可由事件流重建</span>
          <span
            class="ink-chip"
            :class="invariant?.sequence === false ? 'danger' : invariant ? 'ok' : ''"
            >INV-SEQ</span
          ><span class="ink-muted">seq 连续无洞</span>
          <span
            class="ink-chip"
            :class="invariant?.transaction === false ? 'danger' : invariant ? 'ok' : ''"
            >INV-TX</span
          ><span class="ink-muted">committed manifest 与磁盘文件一致</span>
        </div>
        <p v-if="invariant?.error" class="panel-note">{{ invariant.error }}</p>
        <p v-else class="panel-note">
          requestHash 与事件流重建结果一致时 INV-TRACE 通过；门控/事务 run 不适用。
        </p>
      </section>
    </div>
  </section>
</template>
