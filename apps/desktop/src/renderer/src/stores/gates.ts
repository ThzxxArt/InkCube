import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { GateReport } from '@inkcube/contract'

const gateIds = Array.from({ length: 15 }, (_, index) => `PG-${String(index + 1).padStart(2, '0')}`)
export type GateStatus = 'pass' | 'warn' | 'fail'

export const useGateStore = defineStore('gates', () => {
  const statuses = ref<Record<string, GateStatus>>(
    Object.fromEntries(gateIds.map((id) => [id, 'pass'])),
  )
  const report = ref<GateReport | null>(null)

  function applyReport(next: GateReport): void {
    report.value = next
    const reset: Record<string, GateStatus> = Object.fromEntries(gateIds.map((id) => [id, 'pass']))
    for (const finding of next.advisory) {
      if (finding.gate in reset) reset[finding.gate] = 'warn'
    }
    for (const finding of next.blocking) {
      if (finding.gate in reset) reset[finding.gate] = 'fail'
    }
    statuses.value = reset
  }

  return { statuses, report, applyReport, gateIds }
})
