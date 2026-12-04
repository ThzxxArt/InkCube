import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { ChapterIssue, GateReport } from '@inkcube/contract'

const gateIds = Array.from({ length: 15 }, (_, index) => `PG-${String(index + 1).padStart(2, '0')}`)
export type GateStatus = 'pass' | 'warn' | 'fail'

function emptyStatuses(): Record<string, GateStatus> {
  return Object.fromEntries(gateIds.map((id) => [id, 'pass']))
}

export const useGateStore = defineStore('gates', () => {
  const statuses = ref<Record<string, GateStatus>>(emptyStatuses())
  const report = ref<GateReport | null>(null)

  function applyReport(next: GateReport): void {
    report.value = next
    const reset = emptyStatuses()
    for (const finding of next.advisory) {
      if (finding.gate in reset) reset[finding.gate] = 'warn'
    }
    for (const finding of next.blocking) {
      if (finding.gate in reset) reset[finding.gate] = 'fail'
    }
    statuses.value = reset
  }

  function applyIssues(next: readonly ChapterIssue[]): void {
    const reset = emptyStatuses()
    for (const issue of next) {
      if (!issue.gate || !(issue.gate in reset) || issue.exempted) continue
      if (issue.severity === 'blocking') reset[issue.gate] = 'fail'
      else if (issue.severity === 'advisory' && reset[issue.gate] === 'pass') {
        reset[issue.gate] = 'warn'
      }
    }
    statuses.value = reset
  }

  return { statuses, report, applyReport, applyIssues, gateIds }
})
