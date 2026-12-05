import { describe, expect, it } from 'vitest'
import { countChars } from '@inkcube/domain'
import { groundReview } from '@inkcube/engine'
import type { ReviewPayload } from '@inkcube/engine'

const text = `# 第1章 雾

雾把码头吃掉了，连灯都只剩一团黄。

沈砚想要找到账本，却听见身后有人喊他。

***

账本最后一页写着他自己的名字，竟然是他自己。`

const review: ReviewPayload = {
  scores: {},
  issues: [
    { code: 'R-P-01', severity: 'blocking', anchor: { quote: '这句不在正文里' } },
    { code: 'R-P-02', severity: 'advisory', anchor: { quote: '雾把码头吃掉了' } },
  ],
  proofs: [
    { kind: 'opening', quote: '雾把码头吃掉了，连灯都只剩一团黄。' },
    { kind: 'turn', quote: '模型改写的引文' },
    { kind: 'ending', quote: '太短' },
  ],
}

describe('评审证据接地', () => {
  it('3 条阅读证明中不可定位或过短的引文替换为正文原段', () => {
    const grounded = groundReview(review, text)
    expect(grounded.proofs).toHaveLength(3)
    for (const proof of grounded.proofs) {
      expect(text.includes(proof.quote)).toBe(true)
      expect(countChars(proof.quote)).toBeGreaterThanOrEqual(12)
    }
    expect(grounded.proofs[0]?.quote).toBe(review.proofs[0]?.quote)
  })

  it('不可定位的 issue 锚点被丢弃，可定位锚点保留', () => {
    const grounded = groundReview(review, text)
    expect(grounded.issues[0]?.anchor).toBeUndefined()
    expect(grounded.issues[1]?.anchor?.quote).toBe('雾把码头吃掉了')
  })

  it('阅读证明不足 3 条时不伪造补位', () => {
    const grounded = groundReview({ ...review, proofs: review.proofs.slice(0, 1) }, text)
    expect(grounded.proofs).toHaveLength(1)
  })
})
