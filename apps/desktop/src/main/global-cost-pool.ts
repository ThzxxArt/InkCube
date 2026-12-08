/**
 * 应用级日预算的 in-flight 预占。
 *
 * 成本只在模型返回后写 `cost_ledger`；多项目并行时，仅看已落库金额会让
 * 两个项目同时通过检查。这里在调用前预占一个保守估算，结束后释放。
 */
export class GlobalCostPool {
  private reserved = 0

  get reservedCents(): number {
    return this.reserved
  }

  reserve(cents: number): () => void {
    const amount = Number.isFinite(cents) && cents > 0 ? cents : 0
    this.reserved += amount
    let released = false
    return () => {
      if (released) return
      released = true
      this.reserved = Math.max(0, this.reserved - amount)
    }
  }
}

export function estimateCallCostCents(
  totalTokens: number,
  price: { inputPerMTok: number; outputPerMTok: number },
  cap = 100,
): number {
  const tokens = Number.isFinite(totalTokens) && totalTokens > 0 ? totalTokens : 0
  const rate = Math.max(price.inputPerMTok, price.outputPerMTok)
  return Math.max(1, Math.min(cap, Math.ceil(((tokens * rate) / 1_000_000) * 100)))
}
