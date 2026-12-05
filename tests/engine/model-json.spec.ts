import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { parseModelJson, repairJson } from '@inkcube/engine'

describe('模型 JSON 收尾解析', () => {
  it('原样解析正常 JSON', () => {
    expect(parseModelJson('前言 {"a":1,"b":[2,3]} 后记')).toEqual({ a: 1, b: [2, 3] })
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
})
