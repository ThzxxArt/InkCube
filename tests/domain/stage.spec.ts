import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { assertLegalTransition, isLegalTransition, nextStages, STAGE_ORDER } from '@inkcube/domain'

describe('状态机（架构书 §8.2）', () => {
  it('主链与显式边合法', () => {
    expect(isLegalTransition('idle', 'P0')).toBe(true)
    expect(isLegalTransition('P0', 'P1')).toBe(true)
    expect(isLegalTransition('P4', 'P6')).toBe(true)
    expect(isLegalTransition('P5', 'P6')).toBe(true)
    expect(isLegalTransition('P5', 'P3')).toBe(true)
    expect(isLegalTransition('P6', 'P3')).toBe(true)
    expect(isLegalTransition('P9', 'done')).toBe(true)
    expect(isLegalTransition('done', 'P3')).toBe(true)
  })

  it('任意阶段可回退到前一阶段', () => {
    expect(isLegalTransition('P7', 'P6')).toBe(true)
    expect(isLegalTransition('P4', 'P3')).toBe(true)
  })

  it('非法迁移被拒绝', () => {
    expect(isLegalTransition('P0', 'P2')).toBe(false)
    expect(isLegalTransition('P3', 'P6')).toBe(false)
    expect(isLegalTransition('done', 'P4')).toBe(false)
    expect(() => assertLegalTransition('P0', 'P2')).toThrow(InkError)
  })

  it('阶段顺序与可去阶段', () => {
    expect(STAGE_ORDER).toHaveLength(12)
    expect(nextStages('P4')).toEqual(expect.arrayContaining(['P3', 'P5', 'P6', 'idle']))
  })
})
