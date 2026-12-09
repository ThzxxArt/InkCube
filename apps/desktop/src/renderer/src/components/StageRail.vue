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
const stageTitles: Record<string, string> = {
  P0: '立项与项目约束',
  P1: '世界观与风格约束',
  P2: '章卡',
  P3: '初稿',
  P4: '评审与评分',
  P5: '修订',
  P6: '一致性校验',
  P7: '账本同步',
  P8: '摘要与定稿',
  P9: '终检与归档',
}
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
      :title="`${stage} · ${stageTitles[stage] ?? ''} · ${statuses[stage] ?? (index < currentIndex ? 'passed' : 'pending')}`"
      :aria-current="!allDone && index === currentIndex ? 'step' : undefined"
      :aria-label="`${stage} ${stageTitles[stage] ?? ''} ${statuses[stage] ?? (index < currentIndex ? 'passed' : 'pending')}`"
    >
      <span class="stage-dot" />
      <span class="stage-label">{{ stage }}</span>
    </div>
  </div>
</template>
