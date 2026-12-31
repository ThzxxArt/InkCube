import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import {
  densityTargetForGenre,
  MACHINE_DIMENSION_IDS,
  scoreChapter,
  scoreMachine,
} from '@inkcube/engine'
import type { MachineScoringContext } from '@inkcube/engine'
import { loadRulepackRuntime } from '@inkcube/rules'

const QUOTE = '雾把码头吃掉了，连灯都只剩一团黄。'
const body = [
  QUOTE,
  '沈砚想要找到账本，却听见身后有人喊他。',
  '目标一：混入码头。目标二：找到账本。',
  '目标三：与管事对峙。目标四：拿到账本。',
  '目标五：离开雾港。',
  '阿棠从雾里走出来。',
  '……',
  '管事老刁拦住了路。',
  '沈砚必须做出选择。',
  '他向前一步。',
  '雾更浓了。',
  '账本最后一页写着他自己的名字，竟然是他自己。',
].join('\n\n')
const text = `# 第1章 雾\n\n${body}`
const context: MachineScoringContext = {
  wordsMin: 10,
  wordsMax: 2000,
  entityNames: ['沈砚', '阿棠'],
  ledger: {
    entities: [
      { name: '沈砚', status: 'alive' },
      { name: '阿棠', status: 'alive' },
    ],
  },
}

describe('machine scoring (R-W-08/10/13/14/15)', () => {
  it('五个机检维度都在合法区间', () => {
    const result = scoreMachine(text, context)
    expect(Object.keys(result.dimensions).sort()).toEqual(MACHINE_DIMENSION_IDS.sort())
    for (const dimension of SCORE_DIMENSIONS.filter((item) => item.source === 'machine')) {
      const value = result.dimensions[dimension.id as keyof typeof result.dimensions]
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(dimension.max)
    }
  })

  it('…… 场景转场与 *** 等价，不再误扣 R-W-14', () => {
    const result = scoreMachine(text, context)
    expect(result.dimensions['R-W-14']).toBe(5)
    expect(result.hits.some((hit) => hit.evidence === '场景 < 2')).toBe(false)
  })

  it('单场景章节不再因场景数扣 R-W-14', () => {
    const singleScene = text.replace('……', '沈砚又看了一眼码头。')
    const result = scoreMachine(singleScene, context)
    expect(result.dimensions['R-W-14']).toBe(5)
    expect(result.hits.some((hit) => hit.evidence === '场景 < 2')).toBe(false)
  })

  it('R-W-10 平均句长不把章节标题字符计入分子', () => {
    const body =
      '一二三四五六七八九十，一二三四五六七八九十。\n\n一二三四五六七八九十，一二三四五六七八九十。'
    const short = scoreMachine(`# 第1章 短\n\n${body}`, {
      styleTargets: { 'R-S-01': [20, 24] },
    })
    const long = scoreMachine(`# 第1章 ${'很长的标题'.repeat(8)}\n\n${body}`, {
      styleTargets: { 'R-S-01': [20, 24] },
    })
    expect(long.dimensions['R-W-10']).toBe(short.dimensions['R-W-10'])
    expect(long.hits.some((hit) => hit.evidence === 's1 不满足')).toBe(false)
  })

  it('R-W-14 按 ±5% 容差扣 0.5，真正越界才扣 2', () => {
    const short = '字'.repeat(100)
    const tolerance = scoreMachine(short, { wordsMin: 101, wordsMax: 1000 })
    const toleranceHit = tolerance.hits.find(
      (hit) => hit.dimension === 'R-W-14' && hit.evidence.includes('门控允许'),
    )
    expect(toleranceHit?.deduction).toBe(0.5)
    const outside = scoreMachine(short, { wordsMin: 900, wordsMax: 1000 })
    const outsideHit = outside.hits.find(
      (hit) => hit.dimension === 'R-W-14' && hit.evidence.includes('门控允许'),
    )
    expect(outsideHit?.deduction).toBe(2)
  })

  it('格式 / 结构 / 连续性扣分', () => {
    const format = scoreMachine(`${text}\n\n**粗体**`, context)
    expect(format.dimensions['R-W-13']).toBeLessThan(6)
    const structure = scoreMachine(text, { ...context, wordsMin: 9000 })
    expect(structure.dimensions['R-W-14']).toBeLessThan(5)
    const continuity = scoreMachine(text, {
      ...context,
      ledger: { entities: [{ name: '沈砚', status: 'dead' }] },
    })
    expect(continuity.dimensions['R-W-15']).toBeLessThan(4)
    const semantic = scoreMachine(text, {
      ...context,
      semantic: [{ id: 'SEM-01', pass: false }],
    })
    expect(semantic.dimensions['R-W-15']).toBeLessThan(4)
  })

  it('R-W-10/R-W-14 消费规则包阈值而不是只认常量', () => {
    const runtime = loadRulepackRuntime(resolve('resources/rulepacks'), 'fanqie')!
    const custom = {
      ...runtime,
      thresholds: {
        ...runtime.thresholds,
        avgSentenceMin: 8,
        avgSentenceMax: 12,
        repeatNgram: 0.05,
        paragraphMax: 80,
      },
    }
    const shortBody = Array.from({ length: 12 }, () => '短句一行。').join('\n\n')
    const comfortable = scoreMachine(`# 第1章 雾\n\n${shortBody}`, {
      wordsMin: 10,
      wordsMax: 2000,
      stylePack: 'none',
      rulepack: custom,
      platform: 'fanqie',
    })
    expect(comfortable.hits.some((hit) => hit.evidence === 's1 不满足')).toBe(false)
    expect(comfortable.hits.some((hit) => hit.evidence.startsWith('长段落'))).toBe(false)
    const longOne = scoreMachine(`# 第1章 雾\n\n${'雾'.repeat(81)}\n\n${shortBody}`, {
      wordsMin: 10,
      wordsMax: 2000,
      stylePack: 'none',
      rulepack: custom,
      platform: 'fanqie',
    })
    expect(longOne.hits.some((hit) => hit.evidence === '长段落 1')).toBe(true)
  })

  it('语言流畅度与信息密度可扣分', () => {
    const language = scoreMachine(`${text}\n\n${'的'.repeat(50)}`, context)
    expect(language.dimensions['R-W-10']).toBeLessThan(6)
    const sparse = scoreMachine('# 第1章 空\n\n只是一段。', { ...context, entityNames: [] })
    expect(sparse.dimensions['R-W-08']).toBeLessThan(8)
  })

  it('R-W-10 句长目标跟随风格包，不把短句风格一刀切', () => {
    const wide = scoreMachine(text, {
      ...context,
      styleTargets: { 'R-S-01': [0, 100] },
    })
    const fixed = scoreMachine(text, context)
    expect(wide.dimensions['R-W-10']).toBeGreaterThan(fixed.dimensions['R-W-10'])
  })

  it('翻译腔扣 R-W-10，但正常“对于这件事”和单个比喻不扣', () => {
    const base = scoreMachine(text, context)
    const translated = scoreMachine(`${text}\n\n对于他来说，这个决定使得他改变了。`, context)
    expect(translated.dimensions['R-W-10']).toBeLessThan(base.dimensions['R-W-10'])
    expect(translated.hits.some((hit) => hit.code === 'R-L-13')).toBe(true)

    const normal = scoreMachine(
      `${text}\n\n对于这件事，他没有多说。雾像一块湿布搭在码头上。`,
      context,
    )
    expect(normal.hits.some((hit) => hit.code === 'R-L-13')).toBe(false)
    expect(normal.dimensions['R-W-10']).toBe(base.dimensions['R-W-10'])
  })

  it('传入章卡后按章卡识别目标与钩子，不误报 R-P-01/03/08', () => {
    const planText = `# 第1章 雾

沈砚推开码头木门，铜牌在掌心发凉。

……

他把铜牌交给守卫，转身走进雾里。`
    const withoutPlan = scoreMachine(planText, { ...context, entityNames: [] })
    expect(withoutPlan.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining(['R-P-01', 'R-P-03', 'R-P-08']),
    )
    const withPlan = scoreMachine(planText, {
      ...context,
      entityNames: [],
      plan: {
        goal: '沈砚推开码头木门',
        hook: '转身走进雾里',
        beats: [
          { goal: '沈砚推开', obstacle: '守卫', turn: '交牌' },
          { goal: '把铜牌交给守卫', obstacle: '雾', turn: '入雾' },
        ],
      },
    })
    const codes = withPlan.findings.map((finding) => finding.code)
    expect(codes).not.toContain('R-P-01')
    expect(codes).not.toContain('R-P-03')
    expect(codes).not.toContain('R-P-08')
  })

  it('scoreChapter 用机检覆盖 5 维并合成总分', () => {
    const machine = scoreMachine(text, context)
    const model = Object.fromEntries(
      SCORE_DIMENSIONS.filter((dimension) => dimension.source !== 'machine').map((dimension) => [
        dimension.id,
        dimension.max,
      ]),
    )
    const score = scoreChapter(1, model, machine)
    expect(score.total).toBeGreaterThan(0)
    expect(score.machineTotal).toBeGreaterThan(0)
    expect(score.dimensions['R-W-08']).toBe(machine.dimensions['R-W-08'])
  })

  it('题材密度、格式 advisory、结构三段与连续性 advisory 分支', () => {
    for (const genre of ['玄幻', '悬疑', '言情', '其他']) {
      expect(scoreMachine(text, { ...context, genre }).dimensions['R-W-08']).toBeGreaterThanOrEqual(
        0,
      )
    }
    const advisory = scoreMachine(`${text}\n\n中文,中文`, context)
    expect(advisory.dimensions['R-W-13']).toBeLessThan(6)
    const structure = scoreMachine(text, { ...context, wordsMin: 9000 })
    expect(structure.hits.some((hit) => hit.dimension === 'R-W-14')).toBe(true)
    const continuity = scoreMachine(text, {
      ...context,
      ledger: { entities: [{ name: '沈砚', aliases: ['阿砚'] }] },
    })
    expect(continuity.dimensions['R-W-15']).toBeLessThanOrEqual(4)
  })

  it('语言四项失败与语义 SEM-03 扣分', () => {
    const broken = `${text}\n\n${'的'.repeat(20)}的。`
    const language = scoreMachine(broken, context)
    expect(language.dimensions['R-W-10']).toBeLessThan(6)
    const semantic = scoreMachine(text, {
      ...context,
      semantic: [
        { id: 'SEM-01', pass: false },
        { id: 'SEM-03', pass: false },
        { id: 'SEM-04', pass: false },
      ],
    })
    expect(semantic.dimensions['R-W-15']).toBe(0)
  })

  it('R-W-08 目标区间来自规则包，并按题材修正', () => {
    const runtime = loadRulepackRuntime(resolve('resources/rulepacks'))!
    expect(densityTargetForGenre(undefined, runtime)).toEqual([0.55, 2.4])
    expect(densityTargetForGenre('玄幻', runtime)).toEqual([0.66, 2.88])
    expect(
      densityTargetForGenre(undefined, {
        ...runtime,
        scores: { 'R-W-08': { max: 8, target: [1, 2] } },
      }),
    ).toEqual([1, 2])
    const custom = {
      ...runtime,
      scores: { 'R-W-08': { max: 8, target: [10, 20] as [number, number] } },
    }
    expect(scoreMachine(text, { ...context, rulepack: custom }).dimensions['R-W-08']).toBe(0)
  })

  it('真实 2000 字章节的信息密度不再长期 0 分', () => {
    const names = Array.from({ length: 10 }, (_, index) => `人物${index}`)
    const realistic = `${names.join('')}${'雾'.repeat(1900)}${'他走进码头。'.repeat(20)}`
    const result = scoreMachine(realistic, { entityNames: names, genre: '悬疑' })
    expect(result.dimensions['R-W-08']).toBeGreaterThanOrEqual(6)
  })

  it('信息密度偏离档位与空文本', () => {
    const names = Array.from({ length: 18 }, (_, index) => `e${index}`)
    const dense = scoreMachine(`${names.join('')}${'x'.repeat(1000)}`, { entityNames: names })
    expect(dense.dimensions['R-W-08']).toBeGreaterThanOrEqual(6)
    expect(scoreMachine('', {}).dimensions['R-W-08']).toBe(0)
    for (const count of [15, 12, 5]) {
      const sample = scoreMachine(`${names.slice(0, count).join('')}${'x'.repeat(1000)}`, {
        entityNames: names.slice(0, count),
      })
      expect(sample.dimensions['R-W-08']).toBeGreaterThanOrEqual(0)
    }
  })

  it('格式 advisory / 结构长段落 / 连续性 advisory 分支', () => {
    const advisory = scoreMachine(`${text}\n\n中文,中文`, context)
    expect(advisory.dimensions['R-W-13']).toBeLessThan(6)
    const longParagraph = scoreMachine(`# 第1章\n\n${'字'.repeat(300)}`, context)
    expect(longParagraph.dimensions['R-W-14']).toBeLessThan(5)
    const continuity = scoreMachine(`${text}\n\n别称`, {
      ...context,
      ledger: { entities: [{ name: '沈砚', aliases: ['阿砚'] }] },
    })
    expect(continuity.dimensions['R-W-15']).toBeLessThanOrEqual(4)
  })
})
