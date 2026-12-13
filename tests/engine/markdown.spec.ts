import { describe, expect, it } from 'vitest'
import { looksTruncated, mergeExcessParagraphs } from '@inkcube/engine'

const compact = (value: string): string => value.replace(/\s/gu, '')

describe('段落归并', () => {
  it('把 160 个短段确定性归并到 80 段以内，且不丢字', () => {
    const paragraphs = Array.from({ length: 160 }, (_, index) => `第${index + 1}段动作。`)
    const text = `# 第1章 雾\n\n${paragraphs.join('\n\n')}\n`
    const merged = mergeExcessParagraphs(text)
    const blocks = merged.split(/\n\s*\n/u).filter(Boolean)
    expect(blocks.length).toBeLessThanOrEqual(80)
    expect(compact(merged)).toBe(compact(text))
    expect(merged.startsWith('# 第1章 雾')).toBe(true)
  })

  it('标题与场景转场不参与合并', () => {
    const text = `# 第1章 雾\n\n${Array.from({ length: 60 }, (_, index) => `第${index}段。`).join('\n\n')}\n\n……\n\n${Array.from({ length: 60 }, (_, index) => `后${index}段。`).join('\n\n')}\n`
    const merged = mergeExcessParagraphs(text)
    expect(merged).toContain('\n\n……\n\n')
    expect(merged.split(/\n\s*\n/u).filter((block) => block.trim() === '……')).toHaveLength(1)
    expect(merged.split(/\n\s*\n/u).filter(Boolean).length).toBeLessThanOrEqual(80)
  })

  it('合并后超过 260 字的段落不强行合并', () => {
    const left = '甲'.repeat(140)
    const right = '乙'.repeat(140)
    const text = `${left}\n\n${right}\n`
    expect(mergeExcessParagraphs(text)).toBe(text)
  })

  it('段数超限但没有可合并的相邻短段时原样返回', () => {
    const text = Array.from({ length: 100 }, (_, index) => `第${index}段${'甲'.repeat(200)}`).join(
      '\n\n',
    )
    expect(mergeExcessParagraphs(text)).toBe(text)
  })

  it('英文段落合并时补空格，避免粘词', () => {
    const text = Array.from({ length: 100 }, (_, index) => `word${index}`).join('\n\n')
    const merged = mergeExcessParagraphs(text)
    expect(merged).toContain('word0 word1')
    expect(merged.split(/\n\s*\n/u).filter(Boolean).length).toBeLessThanOrEqual(80)
  })

  it('段数已经合规时原样返回', () => {
    const text = '# 第1章 雾\n\n第一段。\n\n第二段。\n'
    expect(mergeExcessParagraphs(text)).toBe(text)
  })
})

describe('截断判断', () => {
  it('半句与空文本视为截断', () => {
    expect(looksTruncated('雾里有人。他摸')).toBe(true)
    expect(looksTruncated('')).toBe(true)
    expect(looksTruncated('他推开门——')).toBe(true)
  })

  it('完整句、对白与省略号结尾不视为截断', () => {
    for (const text of ['雾里有人。', '“你来了。”', '他站在原地……', '灯灭了！', '（本章完）']) {
      expect(looksTruncated(text), text).toBe(false)
    }
  })
})
