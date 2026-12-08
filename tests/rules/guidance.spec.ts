import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import {
  DIMENSION_GUIDANCE,
  NARRATIVE_RULES,
  RULE_CODES,
  RULE_CONSUMERS,
  RULE_GUIDANCE,
  SEMANTIC_CHECKS,
} from '@inkcube/rules'

describe('规则包详细说明层', () => {
  it('67 条机检码都有非标题式的详细要求与检查口径', () => {
    const codes = new Set(RULE_CODES.map((code) => code.code))
    const guided = new Set(Object.keys(RULE_GUIDANCE))
    expect([...codes].sort()).toEqual([...guided].sort())
    for (const code of RULE_CODES) {
      const guidance = RULE_GUIDANCE[code.code]
      expect(guidance, `${code.code} 缺详细说明`).toBeDefined()
      expect(guidance!.requirement.length, `${code.code} requirement 太短`).toBeGreaterThan(20)
      expect(guidance!.requirement, `${code.code} requirement 不应复述标题`).not.toBe(code.title)
      expect(guidance!.check.length, `${code.code} check 太短`).toBeGreaterThan(8)
    }
  })

  it('15 个评分维度都有描述、满分证据与扣分点', () => {
    expect(Object.keys(DIMENSION_GUIDANCE).sort()).toEqual(
      SCORE_DIMENSIONS.map((dimension) => dimension.id).sort(),
    )
    for (const dimension of SCORE_DIMENSIONS) {
      const guidance = DIMENSION_GUIDANCE[dimension.id]
      expect(guidance, `${dimension.id} 缺维度说明`).toBeDefined()
      expect(guidance!.description.length).toBeGreaterThan(15)
      expect(guidance!.fullScore.length).toBeGreaterThan(10)
      expect(guidance!.deductions.length).toBeGreaterThan(8)
    }
  })

  it('5 项语义检查与规则书 PG-06 定义一致', () => {
    expect(SEMANTIC_CHECKS.map((item) => item.id)).toEqual([
      'SEM-01',
      'SEM-02',
      'SEM-03',
      'SEM-04',
      'SEM-05',
    ])
    expect(SEMANTIC_CHECKS.map((item) => item.title)).toEqual([
      '人物行为与既定性格/动机',
      '场景地理与空间关系',
      '同一人物同一时刻两处',
      '情感/关系变化过渡',
      '世界硬规则',
    ])
    for (const item of SEMANTIC_CHECKS) {
      expect(item.requirement.length).toBeGreaterThan(15)
      expect(item.evidence.length).toBeGreaterThan(10)
    }
  })

  it('每条机检码都有消费方，机检引擎消费全量', () => {
    expect(Object.keys(RULE_CONSUMERS).sort()).toEqual(RULE_CODES.map((code) => code.code).sort())
    for (const code of RULE_CODES) {
      const consumers = RULE_CONSUMERS[code.code] ?? []
      expect(consumers.length, `${code.code} 没有消费方`).toBeGreaterThan(0)
      expect(consumers, `${code.code} 缺少机检引擎消费方`).toContain('engine')
    }
  })

  it('YAML 规则包与 TypeScript 规则目录不漂移', () => {
    const raw = parseYaml(
      readFileSync(resolve(process.cwd(), 'resources/rulepacks/zh-base.rulepack.yaml'), 'utf8'),
    ) as { codes?: Record<string, unknown> }
    expect(raw.codes).toBeDefined()
    expect(Object.keys(raw.codes!).sort()).toEqual(RULE_CODES.map((code) => code.code).sort())
    for (const code of Object.keys(raw.codes!)) {
      expect(RULE_GUIDANCE[code], `${code} 缺详细说明`).toBeDefined()
      expect(RULE_CONSUMERS[code], `${code} 缺消费方`).toContain('engine')
    }
  })

  it('每条叙事规则都有消费方、详细要求与检查口径', () => {
    const ids = new Set(NARRATIVE_RULES.map((rule) => rule.id))
    expect(ids.size).toBe(NARRATIVE_RULES.length)
    for (const rule of NARRATIVE_RULES) {
      expect(rule.consumers.length, `${rule.id} 没有消费方`).toBeGreaterThan(0)
      expect(rule.requirement.length, `${rule.id} requirement 太短`).toBeGreaterThan(30)
      expect(rule.check.length, `${rule.id} check 太短`).toBeGreaterThan(10)
      for (const consumer of rule.consumers) {
        expect(
          [
            'drafter',
            'reviewer',
            'continuity',
            'archivist',
            'outliner',
            'worldsmith',
            'showrunner',
            'engine',
          ],
          `${rule.id} 消费方非法：${consumer}`,
        ).toContain(consumer)
      }
    }
  })
})
