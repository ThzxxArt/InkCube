<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ModelActivity } from '@inkcube/contract'

const props = withDefaults(
  defineProps<{
    activity: ModelActivity | null
    title?: string
    fallback?: string
    active?: boolean
    stages?: Record<string, 'running' | 'passed' | 'failed' | 'cancelled'>
  }>(),
  {
    title: 'AI 正在工作',
    fallback: '正在连接模型…',
    active: false,
    stages: () => ({}),
  },
)

const STAGE_LIST = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']

const now = ref(Date.now())
const receivedAt = ref(Date.now())
let timer: number | undefined

function stopClock(): void {
  if (timer !== undefined) {
    window.clearInterval(timer)
    timer = undefined
  }
}

function syncClock(): void {
  if (running.value) {
    if (timer === undefined) {
      timer = window.setInterval(() => {
        now.value = Date.now()
      }, 250)
    }
  } else {
    stopClock()
    now.value = Date.now()
  }
}

watch(
  () => props.activity,
  () => {
    receivedAt.value = Date.now()
  },
  { deep: true },
)

const running = computed(() => props.activity?.active === true || props.active)

onMounted(syncClock)

watch(running, () => {
  receivedAt.value = Date.now()
  syncClock()
})

onBeforeUnmount(stopClock)

const stage = computed(() => props.activity?.stage || props.fallback)
const textChars = computed(() => props.activity?.textChars ?? 0)
const reasoningChars = computed(() => props.activity?.reasoningChars ?? 0)
const tail = computed(() => (props.activity?.textTail ?? '').slice(-260))

const elapsedMs = computed(() => {
  const base = props.activity?.elapsedMs ?? 0
  if (!running.value) return base
  // 服务端暂时没有增量时，本地时钟继续走，界面不会“冻住”。
  return Math.max(base, base + (now.value - receivedAt.value))
})

const elapsed = computed(() => {
  const total = Math.max(0, Math.floor(elapsedMs.value / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
})

const state = computed(() => {
  if (props.activity?.kind === 'error') return 'error'
  if (props.activity && !props.activity.active && props.activity.kind === 'done') return 'done'
  return running.value ? 'running' : 'idle'
})
</script>

<template>
  <section class="model-activity" :class="`is-${state}`">
    <header class="model-activity-head">
      <span class="model-activity-pulse" aria-hidden="true"><i /></span>
      <strong class="model-activity-title">{{ title }}</strong>
      <span class="model-activity-stage">{{ stage }}</span>
      <span class="model-activity-clock" aria-hidden="true">{{ elapsed }}</span>
    </header>
    <div class="model-activity-rail" aria-hidden="true"><i /></div>
    <div v-if="Object.keys(stages).length" class="model-activity-stages">
      <span
        v-for="stage in STAGE_LIST"
        :key="stage"
        class="model-activity-stage-node"
        :class="stages[stage]"
        >{{ stage }}</span
      >
    </div>
    <div class="model-activity-meta" aria-live="polite" aria-atomic="true">
      <span
        >正文 <b>{{ textChars.toLocaleString() }}</b> 字</span
      >
      <span
        >思考 <b>{{ reasoningChars.toLocaleString() }}</b> 字</span
      >
      <span v-if="running && textChars === 0" class="model-activity-wait"
        >模型正在思考，正文即将流入…</span
      >
      <span v-else-if="!running" class="model-activity-wait">本轮调用已结束</span>
    </div>
    <pre v-if="tail" class="model-activity-preview">{{ tail }}<i
        v-if="running"
        class="model-activity-caret"
      >▍</i></pre>
  </section>
</template>

<style scoped>
.model-activity {
  position: relative;
  display: grid;
  gap: 8px;
  padding: 12px 14px 10px;
  border: 1px solid var(--ink-line);
  border-radius: 10px;
  background:
    radial-gradient(
      120% 140% at 0% 0%,
      color-mix(in srgb, var(--ink-ok) 10%, transparent),
      transparent 58%
    ),
    color-mix(in srgb, var(--ink-bg-2) 72%, transparent);
  overflow: hidden;
}

.model-activity-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.model-activity-pulse {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 10px;
  height: 10px;
  flex: none;
}

.model-activity-pulse i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ink-ok);
  opacity: 0.7;
}

.is-running .model-activity-pulse i {
  animation: model-activity-breathe 1.8s ease-in-out infinite;
}

.is-done .model-activity-pulse i {
  background: var(--ink-ok);
}

.is-error .model-activity-pulse i {
  background: var(--ink-danger);
}

.model-activity-title {
  font-size: 13px;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.model-activity-stage {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink-text-2);
  font-size: 12px;
}

.model-activity-clock {
  margin-left: auto;
  flex: none;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--ink-text-2);
}

.model-activity-rail {
  position: relative;
  height: 2px;
  border-radius: 999px;
  background: var(--ink-line);
  overflow: hidden;
}

.model-activity-rail i {
  position: absolute;
  inset: 0 auto 0 0;
  width: 38%;
  border-radius: inherit;
  background: linear-gradient(90deg, transparent, var(--ink-ok), transparent);
  opacity: 0;
}

.is-running .model-activity-rail i {
  opacity: 1;
  animation: model-activity-sweep 1.9s linear infinite;
}

.model-activity-stages {
  display: flex;
  gap: 4px;
  align-items: center;
}

.model-activity-stage-node {
  flex: 1;
  padding-top: 2px;
  border-top: 2px solid var(--ink-line);
  color: var(--ink-text-3);
  font-family: var(--ink-font-mono);
  font-size: 10px;
  text-align: center;
  transition:
    color 0.2s ease,
    border-color 0.2s ease;
}

.model-activity-stage-node.passed {
  border-color: color-mix(in srgb, var(--ink-ok) 70%, transparent);
  color: var(--ink-ok);
}

.model-activity-stage-node.running {
  border-color: var(--ink-ok);
  color: var(--ink-ok);
  animation: model-activity-fade 1.4s ease-in-out infinite;
}

.model-activity-stage-node.failed {
  border-color: var(--ink-danger);
  color: var(--ink-danger);
}

.model-activity-stage-node.cancelled {
  border-color: var(--ink-warn);
  color: var(--ink-warn);
}

.model-activity-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: 12px;
  color: var(--ink-text-2);
}

.model-activity-meta b {
  color: var(--ink-text-1);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.model-activity-wait {
  opacity: 0.82;
}

.is-running .model-activity-wait {
  animation: model-activity-fade 1.6s ease-in-out infinite;
}

.model-activity-preview {
  margin: 0;
  padding: 8px 10px;
  max-height: 76px;
  overflow: hidden;
  border-radius: 7px;
  background: color-mix(in srgb, var(--ink-bg-2) 82%, transparent);
  color: var(--ink-text-1);
  font-family: var(--ink-font-serif);
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  mask-image: linear-gradient(180deg, transparent, #000 18%, #000);
}

.model-activity-caret {
  color: var(--ink-ok);
  font-style: normal;
  animation: model-activity-blink 1s steps(2, start) infinite;
}

@keyframes model-activity-breathe {
  0% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--ink-ok) 55%, transparent);
    opacity: 0.6;
    transform: scale(0.85);
  }
  55% {
    box-shadow: 0 0 0 7px color-mix(in srgb, var(--ink-ok) 0%, transparent);
    opacity: 1;
    transform: scale(1.12);
  }
  100% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--ink-ok) 0%, transparent);
    opacity: 0.6;
    transform: scale(0.85);
  }
}

@keyframes model-activity-sweep {
  0% {
    transform: translateX(-110%);
  }
  100% {
    transform: translateX(280%);
  }
}

@keyframes model-activity-fade {
  0%,
  100% {
    opacity: 0.5;
  }
  50% {
    opacity: 1;
  }
}

@keyframes model-activity-blink {
  0% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .is-running .model-activity-pulse i,
  .is-running .model-activity-rail i,
  .is-running .model-activity-wait,
  .model-activity-caret {
    animation: none;
  }
}
</style>
