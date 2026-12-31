import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  activeRulepack,
  auditHumanTexture,
  configureRulepackRoot,
  detectAll,
  hasUnsafeRegexPattern,
  lintText,
  loadRulepackRuntime,
  rhetoricDensity,
  styleMetricValues,
} from '@inkcube/rules'
import { resolveAnchor, type TextAnchor } from '@inkcube/domain'

const title = '# 第1章 测试\n\n'

function codes(text: string, context: Parameters<typeof detectAll>[1] = {}): Set<string> {
  return new Set(detectAll(text, context).map((finding) => finding.code))
}

const roots: string[] = []
afterEach(() => {
  configureRulepackRoot(join(tmpdir(), 'inkcube-rulepack-missing'))
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('rules v0.1.73 regressions', () => {
  it('R-C-11 不把动作词/叹词当成未登记实体', () => {
    const context = { ledger: { entities: [{ name: '林晚' }, { name: '沈砚' }] } }
    expect(codes(`${title}林晚看着他说道：“走。”`, context).has('R-C-11')).toBe(false)
    expect(codes(`${title}沈砚叹了口气说道：“走。”`, context).has('R-C-11')).toBe(false)
    expect(codes(`${title}张三看着他说道：“走。”`, context).has('R-C-11')).toBe(true)
  })

  it('R-C-03 相反眼只按直接属性/状态断言判断，年龄支持组合连接词', () => {
    const context = {
      ledger: { entities: [{ name: '独眼婶', locked: { eye: '左眼有白色翳' } }] },
    }
    expect(codes(`${title}独眼婶的右眼望向远处，一片模糊不清。`, context).has('R-C-03')).toBe(false)
    expect(codes(`${title}独眼婶的右眼瞥见有人流血。`, context).has('R-C-03')).toBe(false)
    expect(codes(`${title}独眼婶的右眼在雾里发亮。`, context).has('R-C-03')).toBe(true)
    const age = { ledger: { entities: [{ name: '沈潮生', locked: { age: '三十岁' } }] } }
    expect(codes(`${title}沈潮生今年已经三十一岁。`, age).has('R-C-03')).toBe(true)
    expect(codes(`${title}沈潮生今年已经三十岁。`, age).has('R-C-03')).toBe(false)
  })

  it('R-X-03 苹果食物语境不误报，品牌搭配/名人命中', () => {
    expect(codes(`${title}她削了一个苹果，咬了一口。`).has('R-X-03')).toBe(false)
    expect(codes(`${title}她拿出苹果手机。`).has('R-X-03')).toBe(true)
    expect(codes(`${title}他穿着一双耐克球鞋。`).has('R-X-03')).toBe(true)
    expect(codes(`${title}海报上周杰伦的签名很清楚。`).has('R-X-03')).toBe(true)
  })

  it('R-C-04 同名能力按 owner 绑定等级', () => {
    const context = {
      ledger: {
        powers: [
          { owner: '甲', name: '天雷诀', level: '一阶' },
          { owner: '乙', name: '天雷诀', level: '三阶' },
        ],
      },
    }
    expect(codes(`${title}乙将天雷诀练到三阶。`, context).has('R-C-04')).toBe(false)
    expect(codes(`${title}乙将天雷诀练到四阶。`, context).has('R-C-04')).toBe(true)
  })

  it('R-C-10 禁忌规则识别关键词行为并排除规则复述', () => {
    const phone = { ledger: { taboos: [{ rule: '不得使用现代通讯设备' }] } }
    expect(codes(`${title}他拿出手机给师父打电话。`, phone).has('R-C-10')).toBe(true)
    expect(codes(`${title}他想起规矩：不得使用现代通讯设备。`, phone).has('R-C-10')).toBe(false)
    const lamp = { ledger: { taboos: [{ rule: '不得点亮第十盏灯' }] } }
    expect(codes(`${title}他伸手点亮了第十盏灯。`, lamp).has('R-C-10')).toBe(true)
    expect(
      codes(`${title}雾中不可点灯。`, { ledger: { taboos: [{ rule: '雾中不可点灯' }] } }).has(
        'R-C-10',
      ),
    ).toBe(true)
  })

  it('R-C-06 夜间跨午夜不误判时间倒退', () => {
    const regression = (previous: string, current: string) =>
      codes(`${title}正文。`, {
        ledger: {
          timeline: [
            { chapterNo: 1, storyTime: previous },
            { chapterNo: 2, storyTime: current },
          ],
        },
      }).has('R-C-06')
    expect(regression('23:30', '00:30')).toBe(false)
    expect(regression('22:00', '05:00')).toBe(false)
    expect(regression('23:30', '23:00')).toBe(true)
    expect(regression('10:00', '09:30')).toBe(true)
  })

  it('R-X-06 只按同句共现判定，跨句无关内容不误报', () => {
    expect(
      codes(`${title}高中生们在操场上跑步。他在新闻里看到虐待动物的报道。`).has('R-X-06'),
    ).toBe(false)
    expect(codes(`${title}未成年人遭受暴力描写。`).has('R-X-06')).toBe(true)
    expect(codes(`${title}未成年人保护法禁止虐待未成年人。`).has('R-X-06')).toBe(false)
  })

  it('标题后无空行时首段仍参与段落/风格统计', () => {
    const text = `# 第1章 测试\n${'字'.repeat(300)}`
    expect(lintText(text).some((finding) => finding.code === 'R-L-09')).toBe(true)
    expect(detectAll(text).some((finding) => finding.code === 'R-L-09')).toBe(true)
    expect(styleMetricValues(text)['R-S-08']).toBe(300)
    expect(auditHumanTexture(text).paragraphCount).toBe(1)
  })

  it('修辞密度不再把好像/画像里的“像”当比喻', () => {
    const text = '他好像明白了，墙上挂着一幅画像。'
    expect(rhetoricDensity(text)).toBe(0)
    expect(auditHumanTexture(text).metaphorDensity).toBe(0)
    expect(rhetoricDensity('他像一只猫一样窜出去。')).toBeGreaterThan(0)
  })

  it('锚点跨段重复引文按原段号/偏移就近重定位', () => {
    const text = '重复句。\n\n别的。\n\n更多。\n\n别的二。\n\n重复句。'
    const anchor: TextAnchor = { paragraph: 3, offsetFrom: 0, offsetTo: 3, quote: '重复句' }
    const resolved = resolveAnchor(text, anchor)
    expect(resolved.valid).toBe(false)
    expect(resolved.paragraph).toBe(4)
  })

  it('规则包扩展词表合并与显式空词表禁用内置词', () => {
    const root = mkdtempSync(join(tmpdir(), 'inkcube-rulepack-merge-'))
    roots.push(root)
    mkdirSync(join(root, 'words'), { recursive: true })
    writeFileSync(join(root, 'words/base-ai.txt'), '主包套话\n', 'utf8')
    writeFileSync(join(root, 'words/ext-ai.txt'), '扩展套话\n', 'utf8')
    writeFileSync(join(root, 'words/empty.txt'), '', 'utf8')
    writeFileSync(
      join(root, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: merge-base',
        'version: 1.0.0',
        'words:',
        '  ai_phrases: { file: words/base-ai.txt, maxLen: 64 }',
        '',
      ].join('\n'),
      'utf8',
    )
    writeFileSync(
      join(root, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: merge-ext',
        'version: 1.0.1',
        'extends: merge-base',
        'platform: fanqie',
        'words:',
        '  ai_phrases: { file: words/ext-ai.txt, maxLen: 64 }',
        '',
      ].join('\n'),
      'utf8',
    )
    const merged = loadRulepackRuntime(root, 'fanqie')!
    expect(merged.words.aiPhrases).toEqual(['主包套话', '扩展套话'])
    expect(merged.wordLists?.aiPhrases).toBe(true)

    const emptyRoot = mkdtempSync(join(tmpdir(), 'inkcube-rulepack-empty-'))
    roots.push(emptyRoot)
    mkdirSync(join(emptyRoot, 'words'), { recursive: true })
    writeFileSync(join(emptyRoot, 'words/empty.txt'), '', 'utf8')
    writeFileSync(
      join(emptyRoot, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: empty-base',
        'version: 1.0.0',
        'words:',
        '  ai_phrases: { file: words/empty.txt, maxLen: 64 }',
        '',
      ].join('\n'),
      'utf8',
    )
    const emptyRuntime = loadRulepackRuntime(emptyRoot, 'none')!
    expect(emptyRuntime.words.aiPhrases).toEqual([])
    expect(
      detectAll(`${title}作为人工智能我不能继续。`, { rulepack: emptyRuntime }).some(
        (finding) => finding.code === 'R-L-01',
      ),
    ).toBe(false)
    expect(
      lintText(`${title}作为人工智能我不能继续。`, { rulepack: emptyRuntime }).some(
        (finding) => finding.code === 'R-L-01',
      ),
    ).toBe(false)
  })

  it('正则安全校验覆盖嵌套括号/花括号量词/反向引用', () => {
    expect(hasUnsafeRegexPattern('((a+))+$')).toBe(true)
    expect(hasUnsafeRegexPattern('^(a+){2,}$')).toBe(true)
    expect(hasUnsafeRegexPattern('(a)\\1')).toBe(true)
    expect(hasUnsafeRegexPattern('^(?:第[0-9]+章)')).toBe(false)
    expect(hasUnsafeRegexPattern('^[a-z]+$')).toBe(false)
  })

  it('格式检查覆盖书名号/中英括号混用/数字实体/软连字符与错别字', () => {
    expect(lintText(`${title}《三国演义`).some((item) => item.code === 'R-F-10')).toBe(true)
    expect(lintText(`${title}他说（甲）(乙)。`).some((item) => item.code === 'R-F-10')).toBe(true)
    expect(lintText(`${title}甲&#160;乙`).some((item) => item.code === 'R-F-02')).toBe(true)
    expect(lintText(`${title}&#x200B;`).some((item) => item.code === 'R-F-02')).toBe(true)
    expect(lintText(`${title}软\u00AD连字符`).some((item) => item.code === 'R-F-12')).toBe(true)
    expect(codes(`${title}他跑的很快。`).has('R-L-12')).toBe(true)
    expect(codes(`${title}他说话有些做作。`).has('R-L-12')).toBe(false)
  })

  it('规则包 codes.exempt 与 exemptions.allow 共同决定可豁免性', () => {
    configureRulepackRoot(resolve('resources/rulepacks'))
    expect(activeRulepack('fanqie')?.codes['R-X-06']?.exempt).toBe(false)
  })
})
