import { randomUUID } from 'node:crypto'
import { InkError } from '@inkcube/contract'
import type { InkDatabase } from '@inkcube/store'

export interface CostBudgets {
  projectCents: number
  chapterCents: number
  dayCents: number
  nightCents?: number
}

export interface CostUsage {
  spentCents: number
  reservedCents: number
  remainingCents: number
}

export interface CostMeta {
  projectId?: string | null
  agentId?: string
  model?: string
  tokensIn?: number
  tokensOut?: number
  cacheHitTokens?: number
}

interface Reservation {
  estimateCents: number
  meta: CostMeta
}

export class CostService {
  private readonly reservations = new Map<string, Reservation>()
  private spentCents = 0

  constructor(
    private readonly database: InkDatabase,
    private readonly budgets: CostBudgets,
    private readonly options: { persist?: boolean } = {},
  ) {}

  reserve(estimateCents: number, meta: CostMeta = {}): string {
    if (!Number.isFinite(estimateCents) || estimateCents < 0) {
      throw new InkError('INK_COST_ESTIMATE_UNAVAILABLE', '成本预估不可用')
    }
    const reserved = [...this.reservations.values()].reduce(
      (sum, item) => sum + item.estimateCents,
      0,
    )
    if (this.spentCents + reserved + estimateCents > this.limit(meta)) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '预算不足，已拒绝调用')
    }
    const id = randomUUID()
    this.reservations.set(id, { estimateCents, meta })
    return id
  }

  settle(reservationId: string, actualCents: number, meta: CostMeta = {}): void {
    const reservation = this.reservations.get(reservationId)
    if (!reservation)
      throw new InkError('INK_COST_ESTIMATE_UNAVAILABLE', `未知预占：${reservationId}`)
    if (!Number.isFinite(actualCents) || actualCents < 0) {
      throw new InkError('INK_COST_ESTIMATE_UNAVAILABLE', '实际成本不可用')
    }
    // 先校验再释放预占：非法结算不能把 reservation 吞掉。
    this.reservations.delete(reservationId)
    const merged = { ...reservation.meta, ...meta }
    this.spentCents += actualCents
    if (this.options.persist === false) return
    this.database.db
      .prepare(
        `INSERT INTO cost_ledger
         (id, project_id, day, agent_id, model, tokens_in, tokens_out, cache_hit_tokens, cost_cents, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        merged.projectId ?? null,
        new Date().toISOString().slice(0, 10),
        merged.agentId ?? null,
        merged.model ?? null,
        merged.tokensIn ?? 0,
        merged.tokensOut ?? 0,
        merged.cacheHitTokens ?? 0,
        Math.round(actualCents),
        new Date().toISOString(),
      )
  }

  usage(): CostUsage {
    const reserved = [...this.reservations.values()].reduce(
      (sum, item) => sum + item.estimateCents,
      0,
    )
    return {
      spentCents: this.spentCents,
      reservedCents: reserved,
      remainingCents: Math.max(0, this.budgets.projectCents - this.spentCents - reserved),
    }
  }

  private limit(meta: CostMeta): number {
    const values = [
      this.budgets.projectCents,
      this.budgets.dayCents,
      this.budgets.chapterCents,
      this.budgets.nightCents,
    ].filter(
      (value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0,
    )
    const base = values.length > 0 ? Math.min(...values) : 0
    // 项目预算是不可越过的硬上限，0 也必须参与硬限制。
    return meta.projectId === undefined
      ? base
      : Math.min(base, Math.max(0, this.budgets.projectCents))
  }
}
