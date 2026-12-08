<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NButton, NInput, NInputNumber, NSelect, NTag, useMessage } from 'naive-ui'
import { useRouter } from 'vue-router'
import type { RunEvent } from '@inkcube/contract'
import PluginSlot from '@/components/PluginSlot.vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import { useProjectStore } from '@/stores/project'
import { useTraceStore } from '@/stores/trace'

const message = useMessage()
const router = useRouter()
const projectStore = useProjectStore()
const traceStore = useTraceStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const selected = computed(() => traceStore.runs.find((run) => run.id === traceStore.selectedRun))
const selectedEvent = ref<RunEvent | null>(null)
const eventFilter = ref<string>('all')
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
const filteredEvents = computed(() =>
  traceStore.events.filter(
    (event) => eventFilter.value === 'all' || event.kind === eventFilter.value,
  ),
)
const contextMeta = computed(() => {
  const payload = selectedEvent.value?.payload as
    { context_meta?: Record<string, unknown> } | undefined
  const meta = payload?.context_meta
  return meta && typeof meta === 'object' ? meta : null
})
const contextIncluded = computed(
  () =>
    (contextMeta.value?.included as
      Array<{ block: string; tokens: number; overBudget?: boolean }> | undefined) ?? [],
)
const contextDropped = computed(
  () =>
    (contextMeta.value?.dropped as
      Array<{ block: string; tokens: number; where?: string; reason?: string }> | undefined) ?? [],
)

function eventText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return String(payload)
  const record = payload as Record<string, unknown>
  const text = String(record.message ?? record.content ?? record.kind ?? JSON.stringify(payload))
  return text.length > 140 ? `${text.slice(0, 140)}…` : text
}

function payloadJson(payload: unknown): string {
  return JSON.stringify(payload, null, 2)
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
    const selected = traceStore.runs.find((run) => run.id === traceStore.selectedRun)
    void router.push(`/p/${projectId.value}/manuscript/${selected?.chapterNo ?? 1}`)
  }
}

async function selectRun(runId: string): Promise<void> {
  selectedEvent.value = null
  if (projectId.value) await traceStore.select(projectId.value, runId)
}

async function replay(): Promise<void> {
  if (!window.ink || !projectId.value || !traceStore.selectedRun || busy.value) return
  busy.value = 'replay'
  try {
    const next = await traceStore.replay(
      projectId.value,
      traceStore.selectedRun,
      replayModel.value.trim() || undefined,
    )
    message.success(`已重放为 run ${next?.slice(0, 8)}`)
    selectedEvent.value = null
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = ''
  }
}

async function fork(): Promise<void> {
  if (!window.ink || !projectId.value || !traceStore.selectedRun || busy.value) return
  if (!forkSeq.value || forkSeq.value < 1) {
    message.warning('请输入有效的分叉事件序号')
    return
  }
  busy.value = 'fork'
  try {
    const next = await traceStore.fork(
      projectId.value,
      traceStore.selectedRun,
      forkSeq.value,
      replayModel.value.trim() || undefined,
    )
    message.success(`已从 seq ${forkSeq.value} 分叉为 run ${next?.slice(0, 8)}`)
    selectedEvent.value = null
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = ''
  }
}

async function exportReport(): Promise<void> {
  if (!window.ink || !projectId.value || !traceStore.selectedRun) return
  try {
    const markdown = await window.ink.trace.report(projectId.value, traceStore.selectedRun)
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${traceStore.selectedRun}-run-report.md`
    anchor.click()
    URL.revokeObjectURL(url)
    message.success('run 报告已生成')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function verify(): Promise<void> {
  if (!window.ink || !projectId.value || !traceStore.selectedRun || busy.value) return
  busy.value = 'verify'
  try {
    invariant.value = await window.ink.trace.verify(projectId.value, traceStore.selectedRun)
    const allPass = invariant.value.trace && invariant.value.sequence && invariant.value.transaction
    message[allPass ? 'success' : 'warning'](
      allPass ? 'INV-TRACE / INV-SEQ / INV-TX 通过' : (invariant.value.error ?? '不变量校验失败'),
    )
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = ''
  }
}

async function exportDiagnostic(): Promise<void> {
  if (!window.ink || !projectId.value || busy.value) return
  busy.value = 'diagnostic'
  try {
    const path = await window.ink.data.diagnostic(projectId.value)
    message.success(`诊断包：${path}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = ''
  }
}

let liveTimer: ReturnType<typeof setInterval> | undefined
let lastSeq = 0

async function pollEvents(): Promise<void> {
  const activeProject = projectId.value
  if (!window.ink || !activeProject) return
  try {
    const result = await window.ink.events.subscribe(activeProject, lastSeq)
    if (projectId.value !== activeProject) return
    if (result.events.length === 0) return
    lastSeq = Math.max(lastSeq, ...result.events.map((event) => event.seq))
    const selected = traceStore.selectedRun
    await traceStore.load(activeProject)
    if (projectId.value !== activeProject) return
    if (selected && traceStore.runs.some((run) => run.id === selected)) {
      await traceStore.select(activeProject, selected)
    }
  } catch {
    // 轨迹轮询失败不打断页面；用户仍可手动刷新。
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
    })
    liveTimer = setInterval(() => void pollEvents(), 5000)
  }
})

watch(projectId, async (next, previous) => {
  if (!next || next === previous) return
  selectedEvent.value = null
  eventFilter.value = 'all'
  invariant.value = null
  busy.value = ''
  lastSeq = 0
  await traceStore.load(next)
  lastSeq = Math.max(0, ...traceStore.events.map((event) => event.seq))
})

onBeforeUnmount(() => {
  if (liveTimer) clearInterval(liveTimer)
})
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Trace</p>
        <h1>轨迹台</h1>
        <p class="ink-muted">
          append-only run_event；每次模型调用都落 system / user / assistant / error，可回放与分叉。
        </p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="info">{{ traceStore.runs.length }} runs</n-tag>
        <n-button secondary @click="projectId && traceStore.load(projectId)">刷新</n-button>
        <n-button secondary :disabled="!traceStore.selectedRun" @click="exportReport"
          >导出 run 报告</n-button
        >
        <n-button secondary :loading="busy === 'diagnostic'" @click="exportDiagnostic"
          >诊断包</n-button
        >
      </div>
    </header>

    <div class="trace-grid">
      <section class="panel">
        <div class="panel-head"><h2>Run 列表</h2></div>
        <div
          v-for="run in traceStore.runs"
          :key="run.id"
          class="run-row"
          :class="{ selected: run.id === traceStore.selectedRun }"
          @click="selectRun(run.id)"
        >
          <div>
            <strong class="mono">{{ run.id.slice(0, 12) }}</strong>
            <p class="ink-muted">{{ run.agentId }} · {{ run.stage ?? '—' }} · {{ run.model }}</p>
          </div>
          <div class="run-meta">
            <span>{{ run.startedAt.slice(11, 19) }}</span>
            <span
              class="health-dot"
              :class="run.status === 'ok' ? 'ok' : run.status === 'failed' ? 'danger' : 'warn'"
            />
          </div>
        </div>
        <div v-if="traceStore.runs.length === 0" class="empty-panel">
          暂无 run；生成一章或做一次评审后出现。
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>事件流</h2>
          <div class="page-actions">
            <n-select v-model:value="eventFilter" :options="eventOptions" size="small" />
            <n-tag v-if="selected" size="small" :bordered="false">{{
              selected.id.slice(0, 8)
            }}</n-tag>
          </div>
        </div>
        <ol class="event-list">
          <li
            v-for="event in filteredEvents"
            :key="event.seq"
            class="event-row"
            :class="[event.kind, { selected: selectedEvent?.seq === event.seq }]"
            @click="selectedEvent = event"
          >
            <span class="mono event-at">{{ event.seq }}</span>
            <span class="mono event-at">{{ event.at.slice(11, 19) }}</span>
            <span class="event-kind">{{ event.kind }}</span>
            <span>{{ eventText(event.payload) }}</span>
          </li>
        </ol>
        <div v-if="filteredEvents.length === 0" class="empty-panel">选择 run 查看事件。</div>
      </section>
    </div>

    <div class="panel-grid">
      <section class="panel">
        <div class="panel-head">
          <h2>事件详情</h2>
          <span class="ink-muted">完整请求 / 响应 payload</span>
        </div>
        <pre v-if="selectedEvent" class="payload-view">{{
          payloadJson(selectedEvent.payload)
        }}</pre>
        <p v-else class="panel-note">点击上方任意事件查看完整 payload。</p>
        <div v-if="contextMeta" class="context-meta">
          <div class="panel-head">
            <h2>上下文装配（context_meta.v2）</h2>
            <span class="ink-muted">
              预算 {{ (contextMeta.budget as { total?: number })?.total ?? '—' }} · 已用
              {{ (contextMeta.budget as { used?: number })?.used ?? '—' }}
            </span>
          </div>
          <div class="entity-chip-row">
            <span
              v-for="block in contextIncluded"
              :key="block.block"
              class="ink-chip"
              :class="{ danger: block.overBudget }"
            >
              {{ block.block }} · {{ block.tokens }} tok
              <template v-if="block.overBudget"> · 超预算保留</template>
            </span>
          </div>
          <div v-if="contextDropped.length" class="context-dropped">
            <strong>被裁剪的块（可回源文件查看）</strong>
            <p v-for="block in contextDropped" :key="`${block.block}-${block.reason}`">
              <button
                v-if="block.where"
                type="button"
                class="ink-chip danger"
                :title="`回源 ${block.where}`"
                @click="openSource(block.where)"
              >
                {{ block.block }}
              </button>
              <span v-else class="ink-chip danger">{{ block.block }}</span>
              {{ block.reason ?? 'over_budget' }} · {{ block.tokens }} tok
              <span v-if="block.where" class="mono ink-muted">{{ block.where }}</span>
            </p>
          </div>
          <p v-else class="panel-note">本次装配没有丢弃块。</p>
        </div>
        <plugin-slot slot="trace.detail.section" variant="cards" compact />
      </section>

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
        <div class="page-actions wrap" style="margin-top: 12px">
          <n-button size="small" secondary :loading="busy === 'verify'" @click="verify"
            >校验不变量</n-button
          >
        </div>
        <div class="invariant-row" style="margin-top: 12px">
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
      </section>
    </div>
  </section>
</template>
