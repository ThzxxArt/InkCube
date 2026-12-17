/**
 * 伏笔到期/逾期口径（规则书 §14.2、FR-WB-06）。
 *
 * `plannedPayoff` 是绝对计划回收章；未设置时按埋设章 + 默认窗口 30 章计算。
 * 只有 planted / advanced 属于未回收活跃状态；paid / abandoned 是终态。
 *
 * 所有调用方（机检 R-P-12、指挥台/侧栏/连续性审计、审稿报告、模型上下文
 * 伏笔焦点、P8 摘要/交接校验）必须共用这里的实现，避免出现“界面显示逾期
 * 但机检没提示”或边界差一章的口径漂移。
 */
export const DEFAULT_FORESHADOW_PAYOFF_WINDOW = 30

export interface ForeshadowSchedule {
  code?: string
  title?: string
  state: string
  plantedChapter: number
  plannedPayoff?: number | null
  paidChapter?: number | null
}

export interface ForeshadowFocusBuckets<T extends ForeshadowSchedule> {
  dueThisChapter: T[]
  overdue: T[]
  recoveredThisChapter: T[]
}

export function isActiveForeshadowState(state: string): boolean {
  return state === 'planted' || state === 'advanced'
}

export function foreshadowDueChapter(
  item: Pick<ForeshadowSchedule, 'plantedChapter' | 'plannedPayoff'>,
): number {
  const planned = item.plannedPayoff
  if (typeof planned === 'number' && Number.isFinite(planned) && planned >= 1) {
    return Math.round(planned)
  }
  const planted =
    typeof item.plantedChapter === 'number' && Number.isFinite(item.plantedChapter)
      ? Math.round(item.plantedChapter)
      : 1
  return Math.max(1, planted) + DEFAULT_FORESHADOW_PAYOFF_WINDOW
}

export function isForeshadowDueOnChapter(item: ForeshadowSchedule, chapterNo: number): boolean {
  return isActiveForeshadowState(item.state) && foreshadowDueChapter(item) === chapterNo
}

export function isForeshadowOverdue(item: ForeshadowSchedule, chapterNo: number): boolean {
  return isActiveForeshadowState(item.state) && foreshadowDueChapter(item) < chapterNo
}

export function collectForeshadowFocus<T extends ForeshadowSchedule>(
  items: readonly T[] | null | undefined,
  chapterNo: number,
): ForeshadowFocusBuckets<T> {
  const normalizedChapter =
    typeof chapterNo === 'number' && Number.isFinite(chapterNo) ? Math.round(chapterNo) : 1
  const dueThisChapter: T[] = []
  const overdue: T[] = []
  const recoveredThisChapter: T[] = []
  for (const item of items ?? []) {
    if (isActiveForeshadowState(item.state)) {
      const due = foreshadowDueChapter(item)
      if (due === normalizedChapter) dueThisChapter.push(item)
      else if (due < normalizedChapter) overdue.push(item)
    } else if (
      item.state === 'paid' &&
      typeof item.paidChapter === 'number' &&
      Math.round(item.paidChapter) === normalizedChapter
    ) {
      recoveredThisChapter.push(item)
    }
  }
  const byDue = (left: T, right: T): number =>
    foreshadowDueChapter(left) - foreshadowDueChapter(right) ||
    String(left.code ?? '').localeCompare(String(right.code ?? ''))
  dueThisChapter.sort(byDue)
  overdue.sort(byDue)
  recoveredThisChapter.sort((left, right) =>
    String(left.code ?? '').localeCompare(String(right.code ?? '')),
  )
  return { dueThisChapter, overdue, recoveredThisChapter }
}

function handoffText(handoff: unknown): string {
  if (typeof handoff === 'string') return handoff
  try {
    return JSON.stringify(handoff ?? {})
  } catch {
    return ''
  }
}

/**
 * P8 摘要卡/交接必须点名的伏笔编号：本章到期/已逾期仍未回收，或本章 P7 已回收。
 * 命中检查同时接受 `summary.伏笔动作` 与 handoff（openThreads/notes）中的 FS 编号。
 */
export function missingForeshadowSummaryCodes(
  summary: Record<string, unknown> | null | undefined,
  handoff: unknown,
  items: readonly ForeshadowSchedule[] | null | undefined,
  chapterNo: number,
): string[] {
  const focus = collectForeshadowFocus(items, chapterNo)
  const action = typeof summary?.['伏笔动作'] === 'string' ? (summary['伏笔动作'] as string) : ''
  const combined = `${action}\n${handoffText(handoff)}`.toUpperCase()
  const codes = [
    ...new Set(
      [...focus.dueThisChapter, ...focus.overdue, ...focus.recoveredThisChapter]
        .map((item) =>
          String(item.code ?? '')
            .trim()
            .toUpperCase(),
        )
        .filter((code) => code.length > 0),
    ),
  ].sort()
  return codes.filter((code) => !combined.includes(code))
}
