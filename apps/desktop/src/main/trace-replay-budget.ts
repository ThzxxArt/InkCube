import { InkError } from '@inkcube/contract'

export interface ReplayBudgetSnapshot {
  projectCents: number
  projectLimitCents: number
  globalTodayCents: number
  reservedCents: number
  dayBudgetCents: number
  chapterBudgetCents: number
  budgetAction: 'pause' | 'warn'
}

export interface ReplayBudgetResult {
  projectRemainingCents: number
  dayRemainingCents: number
  /** 本次回放允许的预算上限；warn 模式允许超过 10%。 */
  limitCents: number
}

/**
 * 轨迹回放/分叉与章节生成共用同一套预算硬闸：
 * 项目余额、单章上限、全局日预算（含 in-flight 预占）任一耗尽都必须拒绝。
 */
export function assertReplayBudget(snapshot: ReplayBudgetSnapshot): ReplayBudgetResult {
  const projectRemainingCents = snapshot.projectLimitCents - snapshot.projectCents
  if (projectRemainingCents <= 0) {
    throw new InkError('INK_COST_BUDGET_EXCEEDED', '项目预算已耗尽，请追加预算后继续', {
      projectCents: snapshot.projectCents,
      projectLimitCents: snapshot.projectLimitCents,
    })
  }
  const dayRemainingCents =
    snapshot.dayBudgetCents - snapshot.globalTodayCents - snapshot.reservedCents
  if (dayRemainingCents <= 0) {
    throw new InkError(
      'INK_COST_BUDGET_EXCEEDED',
      `今日预算已被全部项目用尽：¥${(snapshot.globalTodayCents / 100).toFixed(2)} / ¥${(
        snapshot.dayBudgetCents / 100
      ).toFixed(2)}`,
      {
        globalTodayCents: snapshot.globalTodayCents,
        reservedCents: snapshot.reservedCents,
        dayBudgetCents: snapshot.dayBudgetCents,
      },
    )
  }
  const baseLimit = Math.min(projectRemainingCents, dayRemainingCents, snapshot.chapterBudgetCents)
  if (baseLimit <= 0) {
    throw new InkError('INK_COST_BUDGET_EXCEEDED', '单章预算已耗尽，请追加预算后继续', {
      projectRemainingCents,
      dayRemainingCents,
      chapterBudgetCents: snapshot.chapterBudgetCents,
    })
  }
  return {
    projectRemainingCents,
    dayRemainingCents,
    limitCents: snapshot.budgetAction === 'warn' ? Math.ceil(baseLimit * 1.1) : baseLimit,
  }
}
