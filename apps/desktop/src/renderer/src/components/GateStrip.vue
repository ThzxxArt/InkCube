<script setup lang="ts">
const gates = Array.from({ length: 15 }, (_, index) => `PG-${String(index + 1).padStart(2, '0')}`)

function statusFor(index: number): 'pass' | 'warn' | 'fail' {
  if (index === 6) return 'fail'
  if (index === 13) return 'warn'
  return 'pass'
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
