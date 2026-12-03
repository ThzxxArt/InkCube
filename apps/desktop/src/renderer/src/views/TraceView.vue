<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { NButton, NTag, useMessage } from 'naive-ui'
import { useProjectStore } from '@/stores/project'
import { useTraceStore } from '@/stores/trace'

const message = useMessage()
const projectStore = useProjectStore()
const traceStore = useTraceStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const selected = computed(() => traceStore.runs.find((run) => run.id === traceStore.selectedRun))

function eventText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return String(payload)
  const record = payload as Record<string, unknown>
  return String(record.message ?? record.content ?? record.kind ?? JSON.stringify(payload))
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

onMounted(() => {
  if (projectId.value) void traceStore.load(projectId.value)
})
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Trace</p>
        <h1>轨迹台</h1>
        <p class="ink-muted">append-only run_event；可回放、可分叉，模型到底看到了什么可查。</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="info">{{ traceStore.runs.length }} runs</n-tag>
        <n-button secondary @click="projectId && traceStore.load(projectId)">刷新</n-button>
        <n-button secondary :disabled="!traceStore.selectedRun" @click="exportReport"
          >导出 run 报告</n-button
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
          @click="projectId && traceStore.select(projectId, run.id)"
        >
          <div>
            <strong class="mono">{{ run.id.slice(0, 8) }}</strong>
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
          暂无 run；完成一次流水线调用后出现。
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>事件流</h2>
          <n-tag v-if="selected" size="small" :bordered="false">{{
            selected.id.slice(0, 8)
          }}</n-tag>
        </div>
        <ol class="event-list">
          <li
            v-for="event in traceStore.events"
            :key="event.seq"
            class="event-row"
            :class="event.kind"
          >
            <span class="mono event-at">{{ event.at.slice(11, 19) }}</span>
            <span class="event-kind">{{ event.kind }}</span>
            <span>{{ eventText(event.payload) }}</span>
          </li>
        </ol>
        <div v-if="traceStore.events.length === 0" class="empty-panel">选择 run 查看事件。</div>
      </section>
    </div>

    <section class="panel">
      <div class="panel-head">
        <h2>操作</h2>
        <span class="ink-muted">回放 / 分叉会生成新 runId，不改历史</span>
      </div>
      <div class="page-actions">
        <n-button
          secondary
          :disabled="!traceStore.selectedRun"
          @click="
            projectId &&
            traceStore.selectedRun &&
            traceStore.replay(projectId, traceStore.selectedRun)
          "
        >
          回放
        </n-button>
        <n-button
          secondary
          :disabled="!traceStore.selectedRun"
          @click="
            projectId &&
            traceStore.selectedRun &&
            traceStore.fork(projectId, traceStore.selectedRun, 1)
          "
        >
          从第 1 事件分叉
        </n-button>
      </div>
      <div class="invariant-row" style="margin-top: 12px">
        <span class="ink-chip ok">INV-TRACE</span
        ><span class="ink-muted">rebuild(request) == request</span>
        <span class="ink-chip ok">INV-SEQ</span><span class="ink-muted">seq 连续无洞</span>
        <span class="ink-chip ok">INV-TX</span
        ><span class="ink-muted">committed manifest 与磁盘一致</span>
      </div>
    </section>
  </section>
</template>
