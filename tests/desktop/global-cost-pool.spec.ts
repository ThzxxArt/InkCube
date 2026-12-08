import { describe, expect, it } from 'vitest'
import {
  GlobalCostPool,
  estimateCallCostCents,
} from '../../apps/desktop/src/main/global-cost-pool.js'

describe('global cost pool', () => {
  it('预占累加，释放幂等', () => {
    const pool = new GlobalCostPool()
    const releaseFirst = pool.reserve(10)
    const releaseSecond = pool.reserve(20)
    expect(pool.reservedCents).toBe(30)
    releaseFirst()
    releaseFirst()
    expect(pool.reservedCents).toBe(20)
    releaseSecond()
    expect(pool.reservedCents).toBe(0)
  })

  it('调用估算受价格与上限约束', () => {
    const price = { inputPerMTok: 2, outputPerMTok: 8 }
    expect(estimateCallCostCents(8000, price)).toBe(7)
    expect(estimateCallCostCents(10_000_000, price)).toBe(100)
    expect(estimateCallCostCents(0, price)).toBe(1)
    expect(estimateCallCostCents(-1, price)).toBe(1)
  })
})
