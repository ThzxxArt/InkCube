import { describe, expect, it } from 'vitest'
import {
  formatInlineValue,
  formatJson,
  isStructuredValue,
} from '../../apps/desktop/src/renderer/src/utils/json-display.js'

describe('json display helpers', () => {
  it('对象与数组按 2 空格缩进换行展示', () => {
    const handoff = {
      nextChapter: 4,
      openThreads: ['账本名字', '船票去向'],
      notes: '继续追查',
    }
    expect(formatJson(handoff)).toBe(
      [
        '{',
        '  "nextChapter": 4,',
        '  "openThreads": [',
        '    "账本名字",',
        '    "船票去向"',
        '  ],',
        '  "notes": "继续追查"',
        '}',
      ].join('\n'),
    )
    expect(formatJson('第一行\n第二行')).toBe('第一行\n第二行')
    expect(formatJson(undefined)).toBe('')
    expect(formatJson(null)).toBe('null')
  })

  it('摘要标量/数组内联展示，嵌套对象保持格式化 JSON', () => {
    expect(formatInlineValue('沈砚拿到账本')).toBe('沈砚拿到账本')
    expect(formatInlineValue(['沈砚', '阿棠'])).toBe('沈砚、阿棠')
    expect(formatInlineValue(null)).toBe('')
    expect(formatInlineValue({ 等级: '低', 说明: '门控通过' })).toContain('\n  "等级": "低"')
    expect(formatInlineValue([{ 名称: '账本' }])).toContain('\n  {\n    "名称": "账本"\n  }\n')
  })

  it('区分可内联数组与需要块级展示的结构', () => {
    expect(isStructuredValue({ nextChapter: 4 })).toBe(true)
    expect(isStructuredValue([{ 名称: '账本' }])).toBe(true)
    expect(isStructuredValue(['账本', '船票'])).toBe(false)
    expect(isStructuredValue('文本')).toBe(false)
    expect(isStructuredValue(null)).toBe(false)
  })

  it('循环对象不抛异常', () => {
    const circular: Record<string, unknown> = {}
    circular['self'] = circular
    expect(typeof formatJson(circular)).toBe('string')
  })
})
