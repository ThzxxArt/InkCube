import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { CostService } from '@inkcube/engine'
import { openDatabase } from '@inkcube/store'

describe('cost service', () => {
  it('reserve / settle 写 cost_ledger 并更新预算', () => {
    const database = openDatabase()
    try {
      const cost = new CostService(database, { projectCents: 100, chapterCents: 50, dayCents: 200 })
      const reservation = cost.reserve(30, { projectId: 'p1', agentId: 'drafter' })
      expect(cost.usage()).toEqual({ spentCents: 0, reservedCents: 30, remainingCents: 70 })
      cost.settle(reservation, 20, { model: 'flash', tokensIn: 10, tokensOut: 5 })
      expect(cost.usage()).toEqual({ spentCents: 20, reservedCents: 0, remainingCents: 80 })
      const row = database.db.prepare('SELECT cost_cents, tokens_in FROM cost_ledger').get() as {
        cost_cents: number
        tokens_in: number
      }
      expect(row).toEqual({ cost_cents: 20, tokens_in: 10 })
    } finally {
      database.close()
    }
  })

  it('预算耗尽与非法预占/结算', () => {
    const database = openDatabase()
    try {
      const cost = new CostService(database, { projectCents: 10, chapterCents: 10, dayCents: 10 })
      expect(() => cost.reserve(11)).toThrow(InkError)
      expect(() => cost.reserve(Number.NaN)).toThrow(InkError)
      expect(() => cost.settle('missing', 1)).toThrow(InkError)
      const id = cost.reserve(5)
      expect(() => cost.settle(id, -1)).toThrow(InkError)
      expect(cost.usage()).toEqual({ spentCents: 0, reservedCents: 5, remainingCents: 5 })
      cost.settle(id, 5)
      expect(cost.usage()).toEqual({ spentCents: 5, reservedCents: 0, remainingCents: 5 })
    } finally {
      database.close()
    }
  })
})
