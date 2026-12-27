import { describe, expect, it } from 'vitest'
import {
  idiomDensity,
  measureStyleMetrics,
  rhetoricDensity,
  styleMetricValues,
} from '@inkcube/rules'

describe('style metrics 口径', () => {
  it('空文本与纯标题返回 0，不产生 NaN', () => {
    expect(idiomDensity('')).toBe(0)
    expect(rhetoricDensity('')).toBe(0)
    expect(styleMetricValues('')).toMatchObject({
      'R-S-01': 0,
      'R-S-02': 0,
      'R-S-03': 0,
      'R-S-04': 0,
      'R-S-07': 0,
      'R-S-08': 0,
    })
  })

  it('只有标题行时句长/短句率/中位段长均为 0', () => {
    expect(styleMetricValues('# 第1章 雾')).toMatchObject({
      'R-S-01': 0,
      'R-S-07': 0,
      'R-S-08': 0,
    })
  })

  it('统计词表成语与五类四字结构', () => {
    const text = '不寒而栗。密密麻麻。自言自语。将计就计。生机勃勃。津津有味。'
    expect(idiomDensity(text)).toBeGreaterThan(3)
    expect(idiomDensity('这里写着成语两个字，也写着四字。')).toBe(0)
  })

  it('修辞标记按明确比喻词统计', () => {
    expect(rhetoricDensity('雾像一张网，仿佛有人收网，宛如潮水。')).toBeGreaterThan(0)
    expect(rhetoricDensity('如果今天下雨，那么明天就晴。')).toBe(0)
  })

  it('对话占比只看引号内字符', () => {
    const text = '他说：“别动。”她答：“走。”'
    expect(styleMetricValues(text)['R-S-02']).toBeGreaterThan(0)
  })

  it('段长中位：奇数段取中间，偶数段取中间两段平均', () => {
    const odd = '短。\n\n中等长度的段落。\n\n这是一个更长一些的段落。'
    const even = '短。\n\n中等段落。\n\n更长一点的段落。\n\n最长的一个段落在这里。'
    expect(styleMetricValues(odd)['R-S-08']).toBeGreaterThan(0)
    expect(styleMetricValues(even)['R-S-08']).toBeGreaterThan(0)
  })

  it('场景分隔符不污染句长与短句率统计', () => {
    const withSeparator = '# 第1章 雾\n\n第一段足够长。\n\n……\n\n第二段足够长。'
    const withoutSeparator = '# 第1章 雾\n\n第一段足够长。\n\n第二段足够长。'
    expect(styleMetricValues(withSeparator)).toEqual(styleMetricValues(withoutSeparator))
    expect(styleMetricValues(withSeparator)['R-S-01']).toBe(7)
  })

  it('measureStyleMetrics 映射目标区间并跳过未知指标', () => {
    const text = '短句。\n\n雾像一张网。'
    const measured = measureStyleMetrics(text, {
      'R-S-01': [18, 26],
      'R-S-02': [0, 1],
      'R-S-03': [2, 6],
      'R-S-99': [0, 1],
    })
    expect(measured.map((item) => item.code)).toEqual(['R-S-01', 'R-S-02', 'R-S-03'])
    expect(measured[0]?.pass).toBe(false)
    expect(measured[1]?.pass).toBe(true)
    expect(measured[2]?.label).toBe('成语/四字格密度')
  })
})
