<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    current?: string
    statuses?: Record<string, 'running' | 'passed' | 'failed' | 'cancelled'>
  }>(),
  { current: 'P4', statuses: () => ({}) },
)
const stages = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']
const currentIndex = computed(() => stages.indexOf(props.current))
const allDone = computed(() => props.current === 'done')

function nodeClass(stage: string, index: number): Record<string, boolean> {
  const status = props.statuses[stage]
  return {
    done:
      status === 'passed' || allDone.value || (status === undefined && index < currentIndex.value),
    current: !allDone.value && index === currentIndex.value,
    running: status === 'running',
    failed: status === 'failed',
    cancelled: status === 'cancelled',
  }
}
</script>

<template>
  <div class="stage-rail" role="list" aria-label="流水线阶段 P0 到 P9">
    <div
      v-for="(stage, index) in stages"
      :key="stage"
      class="stage-node"
      :class="nodeClass(stage, index)"
      role="listitem"
      :aria-label="`${stage} ${statuses[stage] ?? (index < currentIndex ? 'passed' : 'pending')}`"
    >
      <span class="stage-dot" />
      <span class="stage-label">{{ stage }}</span>
    </div>
  </div>
</template>
