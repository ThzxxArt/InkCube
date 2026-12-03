import { describe, expect, it } from 'vitest'
import { countChars, countParagraphs, stripMarkdown } from '@inkcube/domain'

describe('countChars（规则书 §11.1）', () => {
  it('去掉 Markdown 标记但保留正文', () => {
    expect(stripMarkdown('**粗体**')).toBe('粗体')
    expect(countChars('# 第1章 标题\n\n正文')).toBe(7)
  })

  it('保留标点，省略号按两个码点计', () => {
    expect(countChars('你好，世界')).toBe(5)
    expect(countChars('……')).toBe(2)
    expect(countChars('——')).toBe(2)
  })

  it('emoji 按 grapheme 计 1', () => {
    expect(countChars('👨‍👩‍👧‍👦')).toBe(1)
  })

  it('排除空白', () => {
    expect(countChars('你 好\n世\t界')).toBe(4)
  })

  it('统计段落数', () => {
    expect(countParagraphs('a\n\nb\n\n\nc')).toBe(3)
  })
})
