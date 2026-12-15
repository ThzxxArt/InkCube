import { describe, expect, it } from 'vitest'
import {
  BLOCKING_CODES,
  DEFAULT_RULE_SEVERITIES,
  RULE_CODES,
  assertRulepackIntegrity,
  evaluateTextGates,
  inspectRulepackIntegrity,
  lintText,
} from '@inkcube/rules'

const clean = '# 第1章 雾\n\n雾把码头吃掉了，连灯都只剩一团黄。\n\n沈砚往前走。'

describe('规则包（规则书 §6）', () => {
  it('67 码 / 26 blocking / 41 advisory 闭合', () => {
    const report = inspectRulepackIntegrity()
    expect(report.codes).toBe(67)
    expect(report.blocking).toBe(26)
    expect(report.advisory).toBe(41)
    expect(report.groups).toEqual({ F: 12, L: 14, P: 12, C: 12, X: 9, S: 8 })
    expect(RULE_CODES).toHaveLength(67)
    expect(BLOCKING_CODES).toHaveLength(26)
    expect(() => assertRulepackIntegrity()).not.toThrow()
    expect(DEFAULT_RULE_SEVERITIES).toEqual(
      Object.fromEntries(RULE_CODES.map((code) => [code.code, code.severity])),
    )
  })

  it('干净正文通过确定性 lint', () => {
    const findings = lintText(clean)
    expect(findings.filter((item) => item.severity === 'blocking')).toEqual([])
    expect(evaluateTextGates(clean).pass).toBe(true)
  })

  it('能抓住 Markdown 残留与错误省略号', () => {
    const findings = lintText('# 第1章 标题\n\n**他笑了**...')
    expect(findings.some((item) => item.code === 'R-F-01')).toBe(true)
    expect(findings.some((item) => item.code === 'R-F-05')).toBe(true)
    expect(evaluateTextGates('# 第1章 标题\n\n**他笑了**...').pass).toBe(false)
  })

  it('能抓住 AI 自述语', () => {
    const findings = lintText('# 第1章 标题\n\n作为 AI，我无法继续。')
    expect(findings.some((item) => item.code === 'R-L-01')).toBe(true)
  })
})
