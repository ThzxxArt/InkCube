<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{ current?: string }>(), { current: 'P4' })
const stages = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']
const currentIndex = computed(() => stages.indexOf(props.current))
const allDone = computed(() => props.current === 'done')
</script>

<template>
  <div class="stage-rail" role="list" aria-label="流水线阶段 P0 到 P9">
    <div
      v-for="(stage, index) in stages"
      :key="stage"
      class="stage-node"
      :class="{
        done: allDone || index < currentIndex,
        current: !allDone && index === currentIndex,
      }"
      role="listitem"
    >
      <span class="stage-dot" />
      <span class="stage-label">{{ stage }}</span>
    </div>
  </div>
</template>
