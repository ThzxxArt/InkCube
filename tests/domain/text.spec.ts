import { describe, expect, it } from 'vitest'
import {
  countChars,
  countParagraphs,
  extractChapterTitle,
  formatChapterHeading,
  stripChapterHeading,
  stripMarkdown,
} from '@inkcube/domain'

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

  it('统计段落数并剥离标题块', () => {
    expect(countParagraphs('a\n\nb\n\n\nc')).toBe(3)
    expect(countParagraphs('# 第1章 雾\n\n第一段\n\n第二段')).toBe(2)
    expect(countParagraphs('# 第1章 雾\n第一段\n\n第二段')).toBe(2)
    expect(countParagraphs('# 第1章 雾')).toBe(0)
  })

  it('提取并规范化章节标题', () => {
    expect(extractChapterTitle('# 第1章 雾\n\n正文', '第1章')).toBe('雾')
    expect(extractChapterTitle('# 雾\n\n正文', '第1章')).toBe('雾')
    expect(extractChapterTitle('正文', '第2章')).toBe('第2章')
    expect(extractChapterTitle('# 第1章', '第1章')).toBe('第1章')
    expect(extractChapterTitle('#', '第1章')).toBe('第1章')
  })

  it('去重章节标题并生成导出标题', () => {
    expect(stripChapterHeading('# 第1章 雾\n\n正文')).toBe('正文')
    expect(stripChapterHeading('\n\n# 雾\n正文')).toBe('正文')
    expect(stripChapterHeading('正文')).toBe('正文')
    expect(formatChapterHeading(1, '雾')).toBe('第1章 雾')
    expect(formatChapterHeading(1, '第1章 雾')).toBe('第1章 雾')
  })
})
