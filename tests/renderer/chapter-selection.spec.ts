import { describe, expect, it } from 'vitest'
import { pickInitialChapter } from '../../apps/desktop/src/renderer/src/utils/chapter-selection.js'

function row(chapterNo: number, status: string) {
  return { chapterNo, status }
}

describe('pickInitialChapter', () => {
  it('优先下一待写章', () => {
    expect(
      pickInitialChapter([row(1, 'done'), row(2, 'done'), row(3, 'P4'), row(4, 'idle')], 2),
    ).toBe(3)
  })

  it('章卡表没有下一章时使用下一待写章，而不是回退第 1 章', () => {
    expect(pickInitialChapter([row(1, 'done'), row(2, 'done')], 2)).toBe(3)
  })

  it('没有章卡时使用 archived + 1', () => {
    expect(pickInitialChapter([], 7)).toBe(8)
  })

  it('跳过已归档/完成状态，选择第一个未完成章', () => {
    expect(pickInitialChapter([row(3, 'done'), row(5, 'P3'), row(6, 'idle')], 3)).toBe(5)
  })

  it('负数或异常归档数收敛到第 1 章', () => {
    expect(pickInitialChapter([], -2)).toBe(1)
    expect(pickInitialChapter([], Number.NaN)).toBe(1)
  })
})
