import { describe, expect, it } from 'vitest'
import type { QualityRow } from '@inkcube/contract'
import {
  chapterRowAction,
  chapterStatusLabel,
  chapterStatusType,
  nextChapterNo,
} from '../../apps/desktop/src/renderer/src/utils/chapter-status.js'
import { isChapterProgressFor } from '../../apps/desktop/src/renderer/src/utils/chapter-progress.js'

function row(overrides: Partial<QualityRow>): QualityRow {
  return {
    chapterNo: 4,
    title: '雾',
    status: 'P3',
    wordCount: 0,
    score: null,
    blockingCount: 0,
    ...overrides,
  }
}

describe('chapter status helpers', () => {
  it('归档/阶段/空状态使用可读名称与颜色', () => {
    expect(chapterStatusLabel('done')).toBe('已归档')
    expect(chapterStatusLabel('P4')).toBe('阶段 P4')
    expect(chapterStatusLabel('idle')).toBe('未开始')
    expect(chapterStatusLabel(undefined)).toBe('未开始')
    expect(chapterStatusType('done')).toBe('success')
    expect(chapterStatusType('P4')).toBe('warning')
    expect(chapterStatusType('draft')).toBe('info')
  })

  it('下一章不会超过总章数', () => {
    expect(nextChapterNo(3, 120)).toBe(4)
    expect(nextChapterNo(120, 120)).toBe(120)
    expect(nextChapterNo(0, 0)).toBe(1)
  })

  it('空白的下一章直接给生成入口', () => {
    expect(chapterRowAction(row({ chapterNo: 5, status: 'P2' }), 5)).toEqual({
      kind: 'generate',
      label: '生成',
      disabled: false,
    })
  })

  it('已有草稿的下一章不给覆盖式生成入口', () => {
    expect(chapterRowAction(row({ chapterNo: 5, wordCount: 120 }), 5)).toEqual({
      kind: 'open',
      label: '继续写',
      disabled: false,
    })
  })

  it('已归档章只查看，未来空章等待', () => {
    expect(chapterRowAction(row({ status: 'done' }), 4)).toMatchObject({
      kind: 'open',
      label: '查看',
    })
    expect(chapterRowAction(row({ chapterNo: 9, status: 'idle' }), 4)).toMatchObject({
      kind: 'wait',
      disabled: true,
    })
  })
})

describe('chapter progress filtering', () => {
  it('只接受当前项目与当前章节的生成进度', () => {
    const event = {
      projectId: 'a',
      chapterNo: 4,
      message: 'P3',
      at: '2026-12-13T00:00:00.000Z',
    }
    expect(isChapterProgressFor(event, 'a', 4)).toBe(true)
    expect(isChapterProgressFor(event, 'b', 4)).toBe(false)
    expect(isChapterProgressFor(event, 'a', 5)).toBe(false)
    expect(isChapterProgressFor(null, 'a', 4)).toBe(false)
  })
})
