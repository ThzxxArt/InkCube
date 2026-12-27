import { describe, expect, it } from 'vitest'
import {
  assertRulepackIntegrity,
  assertScoreGate,
  codesByGroup,
  countParagraphsSafe,
  evaluateTextGates,
  inspectRulepackIntegrity,
  lintText,
} from '@inkcube/rules'

describe('rules lint branches', () => {
  it('覆盖格式 / 语言 / 合规各分支', () => {
    const cases: Array<{ text: string; code: string }> = [
      { text: '# 第1章 标题\n\n**粗体**', code: 'R-F-01' },
      { text: '# 第1章 标题\n\n<b>html</b>', code: 'R-F-02' },
      { text: '# 第1章 标题\n\n空格&nbsp;实体', code: 'R-F-02' },
      { text: '# 第1章 标题\n\n"直"“弯”', code: 'R-F-03' },
      { text: '# 第1章 标题\n\n中文,中文', code: 'R-F-04' },
      { text: '# 第1章 标题\n\n等等...', code: 'R-F-05' },
      { text: '# 第1章 标题\n\n 段首空格', code: 'R-F-06' },
      { text: '# 第1章 标题\n\n甲\n\n\n乙', code: 'R-F-07' },
      { text: '没有标题', code: 'R-F-08' },
      { text: '# 第1章 标题\n\n好！！', code: 'R-F-09' },
      { text: '# 第1章 标题\n\n（未闭合', code: 'R-F-10' },
      { text: '# 第1章 标题\n\n１０个字', code: 'R-F-11' },
      { text: '# 第1章 标题\n\n零宽\u200b字符', code: 'R-F-12' },
      { text: '# 第1章 标题\n\n作为 AI 我不能', code: 'R-L-01' },
      { text: '# 第1章 标题\n\n故事结束。总而言之', code: 'R-L-02' },
      { text: '# 第1章 标题\n\nhttps://example.com', code: 'R-X-09' },
      { text: '# 第1章 标题\n\n微信：12345678', code: 'R-X-04' },
    ]
    for (const item of cases) {
      expect(
        lintText(item.text).some((finding) => finding.code === item.code),
        item.code,
      ).toBe(true)
    }
  })

  it('段落过长与字数越界', () => {
    const long = `# 第1章 标题\n\n${'字'.repeat(300)}`
    expect(lintText(long).some((finding) => finding.code === 'R-L-09')).toBe(true)
    const short = '# 第1章 标题\n\n太短'
    const wordFindings = lintText(short, { wordsMin: 100, wordsMax: 200 })
    expect(wordFindings.find((finding) => finding.code === 'R-W-14')).toMatchObject({
      severity: 'blocking',
    })
    const gateReport = evaluateTextGates(short, { wordsMin: 100, wordsMax: 200 })
    expect(
      gateReport.blocking.some((finding) => finding.code === 'R-W-14' && finding.gate === 'PG-03'),
    ).toBe(true)
  })

  it('标题前有空行不误报 R-F-08', () => {
    expect(lintText('\n\n# 第1章 标题\n\n正文足够干净。').some((f) => f.code === 'R-F-08')).toBe(
      false,
    )
  })

  it('括号配对 / 空文本 / 安全段落统计', () => {
    expect(lintText('# 第1章 标题\n\n（配对）【也配对】')).toHaveLength(0)
    expect(countParagraphsSafe('a\n\nb')).toBe(2)
  })

  it('evaluateTextGates 同时返回 blocking 与 advisory', () => {
    const text = `# 第1章 标题\n\n作为 AI 我不能。\n\n${'字'.repeat(300)}`
    const report = evaluateTextGates(text)
    expect(report.pass).toBe(false)
    expect(report.blocking.length).toBeGreaterThan(0)
    expect(report.advisory.some((finding) => finding.gate === 'PG-15')).toBe(true)
    expect(report.blocking.some((finding) => finding.message.includes('作为 AI'))).toBe(true)
  })

  it('只有 advisory 时 pass=true', () => {
    const report = evaluateTextGates('# 第1章 标题\n\n中文,中文')
    expect(report.pass).toBe(true)
    expect(report.advisory[0]?.gate).toBe('PG-04')
  })

  it('分数门槛各分支', () => {
    expect(assertScoreGate(130, 70, true)).toEqual([])
    expect(assertScoreGate(110, 70, true)).toHaveLength(1)
    expect(assertScoreGate(130, 50, true)).toHaveLength(1)
    expect(assertScoreGate(130, 70, false)).toHaveLength(1)
    expect(assertScoreGate(110, 50, false)).toHaveLength(3)
  })

  it('按组查询规则码', () => {
    expect(codesByGroup('F')).toHaveLength(12)
    expect(codesByGroup('L')).toHaveLength(14)
    expect(codesByGroup('P')).toHaveLength(12)
    expect(codesByGroup('C')).toHaveLength(12)
    expect(codesByGroup('X')).toHaveLength(9)
    expect(codesByGroup('S')).toHaveLength(8)
  })

  it('场景分隔符 …… 不算 Markdown 残留，旧稿 *** / --- 会被标记', () => {
    const text = '# 第1章 雾\n\n第一场。\n\n……\n\n第二场。'
    expect(lintText(text).filter((finding) => finding.code === 'R-F-01')).toHaveLength(0)
    for (const separator of ['***', '---', '___', '* * *']) {
      const legacy = `# 第1章 雾\n\n第一场。\n\n${separator}\n\n第二场。`
      expect(
        lintText(legacy).some((finding) => finding.code === 'R-F-01'),
        separator,
      ).toBe(true)
    }
    expect(lintText('# 第1章 雾\n\n**粗体**').some((finding) => finding.code === 'R-F-01')).toBe(
      true,
    )
  })

  it('共享 AI 套话词表并识别 CRLF 连续空行', () => {
    expect(
      lintText('# 第1章 标题\n\n作为人工智能我无法继续。').some((f) => f.code === 'R-L-01'),
    ).toBe(true)
    expect(lintText('# 第1章 标题\r\n\r\n甲\r\n\r\n\r\n乙').some((f) => f.code === 'R-F-07')).toBe(
      true,
    )
  })

  it('规则包完整性错误分支全部可诊断', () => {
    const base = inspectRulepackIntegrity()
    const variants = [
      { ...base, dimensions: 1 },
      { ...base, dimensionTotal: 1 },
      { ...base, codes: 1 },
      { ...base, blocking: 1 },
      { ...base, advisory: 1 },
      { ...base, groups: { ...base.groups, F: 0 } },
    ]
    for (const variant of variants) {
      expect(() => assertRulepackIntegrity(variant)).toThrow()
    }
  })
})
