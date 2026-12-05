<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useGateStore } from '@/stores/gates'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{ chapterNo?: number }>()
const gateStore = useGateStore()
const projectStore = useProjectStore()
const router = useRouter()
const gates = gateStore.gateIds

function statusFor(index: number): 'pass' | 'warn' | 'fail' {
  return gateStore.statuses[gates[index] ?? ''] ?? 'pass'
}

function openGate(gate: string): void {
  const projectId = projectStore.activeProject?.id
  if (!projectId || statusFor(gates.indexOf(gate)) === 'pass') return
  const chapter =
    props.chapterNo ?? Math.max(1, (projectStore.activeProject?.archivedChapters ?? 0) + 1)
  void router.push({
    path: `/p/${projectId}/manuscript/${chapter}`,
    query: { issue: gate },
  })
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
      @click="openGate(gate)"
    >
      {{ gate }}
    </span>
  </div>
</template>
