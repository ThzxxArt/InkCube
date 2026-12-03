<script setup lang="ts">
import { useGateStore } from '@/stores/gates'

const gateStore = useGateStore()
const gates = gateStore.gateIds

function statusFor(index: number): 'pass' | 'warn' | 'fail' {
  return gateStore.statuses[gates[index] ?? ''] ?? 'pass'
}
</script>

<template>
  <div class="gate-strip" role="list" aria-label="15 条核心门控实时状态">
    <span
      v-for="(gate, index) in gates"
      :key="gate"
      class="gate-pill"
      :class="statusFor(index)"
      role="listitem"
      :title="`${gate} ${statusFor(index)}`"
    >
      {{ gate }}
    </span>
  </div>
</template>
