import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { normalizeSummaryPayload, parseModelJson, repairJson } from '@inkcube/engine'

describe('模型 JSON 收尾解析', () => {
  it('原样解析正常 JSON', () => {
    expect(parseModelJson('前言 {"a":1,"b":[2,3]} 后记')).toEqual({ a: 1, b: [2, 3] })
    expect(parseModelJson('前言 [{"a":1},{"a":2}] 后记')).toEqual([{ a: 1 }, { a: 2 }])
    expect(parseModelJson('[注意] {"a":1}')).toEqual({ a: 1 })
    expect(parseModelJson('{"a":1}\n参考[1]')).toEqual({ a: 1 })
    expect(parseModelJson('[{"a":1}]\n参考}')).toEqual([{ a: 1 }])
  })

  it('删除闭括号前的尾逗号', () => {
    expect(repairJson('{"a":1,}')).toBe('{"a":1}')
    expect(repairJson('{"a":[1,2,],}')).toBe('{"a":[1,2]}')
  })

  it('补齐被截断的数组和对象', () => {
    expect(parseModelJson('{"rules":[{"title":"雾","detail":"细节"},')).toEqual({
      rules: [{ title: '雾', detail: '细节' }],
    })
  })

  it('截断在字符串中间时补齐引号与括号', () => {
    expect(parseModelJson('{"rules":[{"title":"雾')).toEqual({ rules: [{ title: '雾' }] })
  })

  it('没有 JSON 对象时抛可重试错误', () => {
    expect(() => parseModelJson('没有 JSON')).toThrow(InkError)
  })

  it('截断尾逗号、孤立反斜杠与前置引用数组都能安全解析', () => {
    expect(repairJson('{"a":1,')).toBe('{"a":1}')
    expect(parseModelJson('{"a":1,')).toEqual({ a: 1 })
    expect(parseModelJson('{"a":"x\\')).toEqual({ a: 'x' })
    expect(parseModelJson('[1] {"ok":true}')).toEqual({ ok: true })
    expect(parseModelJson('示例 {x} 后 {"ok":true}')).toEqual({ ok: true })
    expect(parseModelJson('[{"a":1}]')).toEqual([{ a: 1 }])
  })
})

describe('摘要卡结构归一化', () => {
  const summary = { 主线推进: '推进', cast: ['程砚'] }
  const handoff = { nextChapter: 2, openThreads: ['铃声'], notes: '继续' }

  it('顶层 handoff 原样通过', () => {
    expect(normalizeSummaryPayload({ summary, handoff })).toEqual({ summary, handoff })
  })

  it('把 summary 内嵌套的 handoff 提升到顶层', () => {
    const nested = { ...summary, handoff }
    expect(normalizeSummaryPayload({ summary: nested })).toEqual({ summary, handoff })
    expect(nested).not.toHaveProperty('handoff')
  })

  it('缺 summary 或 handoff 无法还原/为空对象时拒绝', () => {
    expect(() => normalizeSummaryPayload({ handoff })).toThrow(InkError)
    expect(() => normalizeSummaryPayload({ summary, handoff: 'bad' })).toThrow(InkError)
    expect(() => normalizeSummaryPayload({ summary, handoff: {} })).toThrow(/handoff 不能为空/)
    expect(() => normalizeSummaryPayload(null)).toThrow(InkError)
  })
})
