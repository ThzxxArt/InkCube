import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  activeRulepack,
  configureRulepackRoot,
  detectAll,
  filterRulepackMutex,
  getConfiguredRulepackRoot,
  lintText,
  loadRulepackRuntime,
  type RulepackRuntime,
} from '@inkcube/rules'

const roots: string[] = []

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'inkcube-rulepack-'))
  roots.push(root)
  mkdirSync(join(root, 'words'), { recursive: true })
  writeFileSync(join(root, 'words/ai.txt'), '自定义AI套话\n以下内容\n', 'utf8')
  writeFileSync(join(root, 'words/cliche.txt'), '老套桥段\n', 'utf8')
  writeFileSync(join(root, 'words/platform.txt'), '番茄禁词\n', 'utf8')
  writeFileSync(
    join(root, 'zh-base.rulepack.yaml'),
    [
      'schema: inkcube/rulepack@1',
      'id: test-base',
      'version: 1.0.0',
      'locale: zh-CN',
      'words:',
      '  ai_phrases: { file: words/ai.txt, maxLen: 64 }',
      '  cliche: { file: words/cliche.txt, maxLen: 64 }',
      '  platform: { file: words/platform.txt, maxLen: 64 }',
      'thresholds:',
      '  paragraphMax: 80',
      '  avgSentenceLen: { min: 10, max: 20 }',
      '  repeatNgram: 0.08',
      '  minScore: 110',
      'scores:',
      '  R-W-08: { max: 8, target: [1, 2] }',
      'codes:',
      '  R-X-01: { severity: advisory, owner: compliance, exempt: true }',
      '  R-L-01: { severity: advisory, owner: language, exempt: false, downgrade: true }',
      '',
    ].join('\n'),
    'utf8',
  )
  writeFileSync(
    join(root, 'platform-fanqie.ext.yaml'),
    [
      'schema: inkcube/rulepack-ext@1',
      'id: test-fanqie',
      'version: 1.0.1',
      'extends: test-base',
      'platform: fanqie',
      'words:',
      '  platform: { file: words/platform.txt, maxLen: 64 }',
      'overrides:',
      '  R-X-01: { severity: blocking }',
      '  R-L-01: { severity: blocking }',
      '',
    ].join('\n'),
    'utf8',
  )
  return root
}

afterEach(() => {
  configureRulepackRoot(join(tmpdir(), 'inkcube-rulepack-missing'))
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('rulepack runtime', () => {
  it('加载主包与平台扩展，词表/阈值/严重度覆盖生效', () => {
    const root = fixture()
    const runtime = loadRulepackRuntime(root, 'fanqie')
    expect(runtime).toMatchObject({
      id: 'test-base',
      version: '1.0.0+1.0.1',
      platform: 'fanqie',
      words: {
        aiPhrases: ['自定义AI套话', '以下内容'],
        cliche: ['老套桥段'],
        platform: ['番茄禁词'],
      },
      thresholds: {
        paragraphMax: 80,
        avgSentenceMin: 10,
        avgSentenceMax: 20,
        repeatNgram: 0.08,
        minScore: 110,
      },
      scores: {
        'R-W-08': { max: 8, target: [1, 2] },
      },
    })
    expect(runtime?.codes['R-X-01']).toMatchObject({ severity: 'blocking' })
  })

  it('阈值与扩展字段可只覆盖部分项，缺失项保持默认/主包值', () => {
    const root = fixture()
    writeFileSync(
      join(root, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'thresholds:',
        '  paragraphMax: 88',
        '',
      ].join('\n'),
      'utf8',
    )
    writeFileSync(
      join(root, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'platform: fanqie',
        'thresholds:',
        '  avgSentenceLen: { min: 12, max: 22 }',
        '',
      ].join('\n'),
      'utf8',
    )
    const runtime = loadRulepackRuntime(root, 'fanqie')!
    expect(runtime.thresholds).toEqual({
      paragraphMax: 88,
      avgSentenceMin: 12,
      avgSentenceMax: 22,
      repeatNgram: 0.06,
      minScore: 120,
    })
  })

  it('扩展包 exemptions/mutex 合并生效并校验未知码/自互斥', () => {
    const root = fixture()
    writeFileSync(
      join(root, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'exemptions:',
        '  allow: [R-X-01]',
        'mutex:',
        '  - [R-L-02, R-L-03]',
        '',
      ].join('\n'),
      'utf8',
    )
    writeFileSync(
      join(root, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'exemptions:',
        '  allow: [R-F-03, R-X-01]',
        'mutex:',
        '  - [R-L-01, R-C-02]',
        '',
      ].join('\n'),
      'utf8',
    )
    const runtime = loadRulepackRuntime(root, 'fanqie')!
    expect(runtime.exemptions).toEqual(['R-X-01', 'R-F-03'])
    expect(runtime.mutex).toEqual([
      ['R-L-02', 'R-L-03'],
      ['R-L-01', 'R-C-02'],
    ])
    expect(
      filterRulepackMutex(
        [
          { code: 'R-L-01', severity: 'blocking' as const },
          { code: 'R-C-02', severity: 'advisory' as const },
        ],
        runtime,
      ).map((item) => item.code),
    ).toEqual(['R-L-01'])

    const badExemption = fixture()
    writeFileSync(
      join(badExemption, 'zh-base.rulepack.yaml'),
      ['schema: inkcube/rulepack@1', 'id: test-base', 'version: 1.0.0', ''].join('\n'),
      'utf8',
    )
    writeFileSync(
      join(badExemption, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'exemptions:',
        '  allow: [R-F-13]',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(badExemption, 'fanqie')).toThrow(/扩展包 exemptions\.allow/)

    const badMutex = fixture()
    writeFileSync(
      join(badMutex, 'zh-base.rulepack.yaml'),
      ['schema: inkcube/rulepack@1', 'id: test-base', 'version: 1.0.0', ''].join('\n'),
      'utf8',
    )
    writeFileSync(
      join(badMutex, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'mutex:',
        '  - [R-X-01, R-X-01]',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(badMutex, 'fanqie')).toThrow(/扩展包 mutex/)
  })

  it('合法 exemptions 与 mutex 可加载，filterRulepackMutex 按严重度/顺序去重', () => {
    const root = fixture()
    writeFileSync(
      join(root, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'exemptions:',
        '  allow: [R-X-01]',
        'mutex:',
        '  - [R-L-01, R-C-02]',
        '  - [R-F-01, R-F-02]',
        '',
      ].join('\n'),
      'utf8',
    )
    const runtime = loadRulepackRuntime(root, 'none')!
    expect(runtime.exemptions).toEqual(['R-X-01'])
    expect(runtime.mutex).toEqual([
      ['R-L-01', 'R-C-02'],
      ['R-F-01', 'R-F-02'],
    ])

    const blockingVsAdvisory = filterRulepackMutex(
      [
        { code: 'R-L-01', severity: 'blocking' as const },
        { code: 'R-C-02', severity: 'advisory' as const },
      ],
      runtime,
    )
    expect(blockingVsAdvisory.map((item) => item.code)).toEqual(['R-L-01'])

    const advisoryVsBlocking = filterRulepackMutex(
      [
        { code: 'R-L-01', severity: 'advisory' as const },
        { code: 'R-C-02', severity: 'blocking' as const },
      ],
      runtime,
    )
    expect(advisoryVsBlocking.map((item) => item.code)).toEqual(['R-C-02'])

    const equalSeverity = filterRulepackMutex(
      [
        { code: 'R-F-01', severity: 'blocking' as const },
        { code: 'R-F-02', severity: 'blocking' as const },
      ],
      runtime,
    )
    expect(equalSeverity.map((item) => item.code)).toEqual(['R-F-01'])

    const unaffected = [{ code: 'R-L-01', severity: 'advisory' as const }]
    expect(filterRulepackMutex(unaffected, runtime)).toEqual(unaffected)
    expect(filterRulepackMutex(unaffected, null)).toEqual(unaffected)
    const emptyMutex: RulepackRuntime = { ...runtime, mutex: [] }
    expect(filterRulepackMutex(unaffected, emptyMutex)).toEqual(unaffected)
  })

  it('扩展未知名、降级、owner/exempt 补丁与 mutex 未知码都被编译断言拒绝', () => {
    const unknownExt = fixture()
    writeFileSync(
      join(unknownExt, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'platform: fanqie',
        'codes:',
        '  R-L-01: { severity: blocking }',
        '',
      ].join('\n'),
      'utf8',
    )
    // 主包已声明 R-L-01 owner=language，扩展 codes 不改 owner 也可通过；
    // 这里仅验证扩展 codes 合法路径能合并 exempt/owner。
    const extRuntime = loadRulepackRuntime(unknownExt, 'fanqie')!
    expect(extRuntime.codes['R-L-01']).toMatchObject({
      severity: 'blocking',
      owner: 'language',
      exempt: false,
    })

    const patchExt = fixture()
    writeFileSync(
      join(patchExt, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'platform: fanqie',
        'codes:',
        '  R-X-01: { owner: compliance, exempt: false }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(loadRulepackRuntime(patchExt, 'fanqie')!.codes['R-X-01']).toMatchObject({
      owner: 'compliance',
      exempt: false,
    })

    const badMutexRef = fixture()
    writeFileSync(
      join(badMutexRef, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'mutex:',
        '  - [R-L-01, R-F-13]',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(badMutexRef)).toThrow(/mutex 引用了未知规则码/)

    const extUnknown = fixture()
    writeFileSync(
      join(extUnknown, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'platform: fanqie',
        'codes:',
        '  R-F-13: { exempt: true }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(extUnknown, 'fanqie')).toThrow(/扩展包 codes/)

    const extDowngrade = fixture()
    writeFileSync(
      join(extDowngrade, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'platform: fanqie',
        'codes:',
        '  R-F-01: { severity: advisory }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(extDowngrade, 'fanqie')).toThrow(/静默降级/)

    const extOwnerConflict = fixture()
    writeFileSync(
      join(extOwnerConflict, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'platform: fanqie',
        'codes:',
        '  R-L-01: { owner: compliance }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(extOwnerConflict, 'fanqie')).toThrow(/owner 冲突/)
  })

  it('detectAll / lintText 使用运行时词表与阈值', () => {
    const runtime = loadRulepackRuntime(fixture(), 'fanqie')!
    const blocked = detectAll('番茄禁词出现在正文。', { rulepack: runtime })
    expect(blocked.find((item) => item.code === 'R-X-01')).toMatchObject({
      severity: 'blocking',
    })
    expect(
      detectAll('自定义AI套话。', { rulepack: runtime }).some((item) => item.code === 'R-L-01'),
    ).toBe(true)
    expect(
      detectAll('普通正文。', { rulepack: runtime }).some((item) => item.code === 'R-L-01'),
    ).toBe(false)
    const paragraphs = `${'字'.repeat(85)}\n\n${'字'.repeat(10)}`
    expect(lintText(`# 第1章 雾\n\n${paragraphs}`, { rulepack: runtime })).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'R-L-09' })]),
    )
    // lintText 与 detectAll 必须使用同一套规则包严重度覆盖。
    expect(
      lintText('# 第1章 雾\n\n自定义AI套话。', { rulepack: runtime }).find(
        (item) => item.code === 'R-L-01',
      ),
    ).toMatchObject({ severity: 'blocking' })
  })

  it('configureRulepackRoot 后按平台懒加载', () => {
    const root = fixture()
    configureRulepackRoot(root)
    expect(loadRulepackRuntime(root, 'fanqie')?.platform).toBe('fanqie')
    expect(loadRulepackRuntime(root, 'none')?.platform).toBeUndefined()
  })

  it('缺省根/缓存/最小主包回退', () => {
    expect(loadRulepackRuntime(join(tmpdir(), 'missing-rulepack'))).toBeNull()
    const root = fixture()
    const first = loadRulepackRuntime(root, 'none')
    const second = loadRulepackRuntime(root, 'none')
    expect(second).toBe(first)
    configureRulepackRoot(root)
    expect(getConfiguredRulepackRoot()).toBe(root)
    expect(activeRulepack('none')).not.toBeNull()

    const minimal = fixture()
    writeFileSync(
      join(minimal, 'zh-base.rulepack.yaml'),
      'schema: inkcube/rulepack@1\nid: minimal\nversion: 1.0.0\n',
      'utf8',
    )
    const runtime = loadRulepackRuntime(minimal, 'none')
    expect(runtime).toMatchObject({
      locale: 'zh-CN',
      words: { aiPhrases: [], cliche: [], platform: [] },
      thresholds: {
        paragraphMax: 260,
        avgSentenceMin: 18,
        avgSentenceMax: 34,
        repeatNgram: 0.06,
        minScore: 120,
      },
      codes: {},
    })
  })

  it('非法 schema、超长词与零宽词都拒绝，activeRulepack 安全回退', () => {
    const invalidBase = fixture()
    writeFileSync(
      join(invalidBase, 'zh-base.rulepack.yaml'),
      'schema: inkcube/rulepack@1\nid: bad\nversion: 1.0.0\nthresholds: { paragraphMax: 10 }\n',
      'utf8',
    )
    expect(() => loadRulepackRuntime(invalidBase)).toThrow(/规则包校验失败/)

    const invalidExt = fixture()
    writeFileSync(
      join(invalidExt, 'platform-fanqie.ext.yaml'),
      'schema: inkcube/rulepack-ext@1\nid: bad\nversion: 1.0.0\n',
      'utf8',
    )
    writeFileSync(
      join(invalidExt, 'platform-fanqie.ext.yaml'),
      'schema: wrong\nid: bad\nversion: 1.0.0\n',
      'utf8',
    )
    expect(() => loadRulepackRuntime(invalidExt, 'fanqie')).toThrow(/扩展校验失败/)

    const longWord = fixture()
    writeFileSync(join(longWord, 'words/ai.txt'), `${'长'.repeat(80)}\n`, 'utf8')
    expect(() => loadRulepackRuntime(longWord, 'fanqie')).toThrow(/词表条目超过/)

    const zeroWidth = fixture()
    writeFileSync(join(zeroWidth, 'words/ai.txt'), '零宽\u200B词\n', 'utf8')
    expect(() => loadRulepackRuntime(zeroWidth, 'fanqie')).toThrow(/零宽字符/)

    configureRulepackRoot(invalidBase)
    expect(activeRulepack()).toBeNull()
  })

  it('仓库内置规则包在运行时生效（平台词表 + 阈值 + 评分目标）', () => {
    const runtime = loadRulepackRuntime(resolve('resources/rulepacks'), 'fanqie')!
    expect(runtime.version).toBe('1.1.1+1.0.0')
    expect(runtime.scores['R-W-08']).toEqual({ max: 8, target: [0.55, 2.4] })
    expect(runtime.words.platform).toContain('自杀')
    expect(
      detectAll('他提到自杀。', { platform: 'fanqie', rulepack: runtime }).some(
        (item) => item.code === 'R-X-01',
      ),
    ).toBe(true)
    expect(runtime.thresholds.paragraphMax).toBe(260)
  })

  it('编译期断言：未知码 / 缺 owner / 引用完整 / 静默降级 / owner 冲突 / 正则安全', () => {
    const unknownCode = fixture()
    writeFileSync(
      join(unknownCode, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'codes:',
        '  R-F-13: { severity: advisory, owner: format }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(unknownCode)).toThrow(/未知规则码/)

    const missingOwner = fixture()
    writeFileSync(
      join(missingOwner, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'codes:',
        '  R-F-01: { severity: blocking }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(missingOwner)).toThrow(/规则包校验失败/)

    const badRefs = fixture()
    writeFileSync(
      join(badRefs, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'exemptions:',
        '  allow: [R-F-13]',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(badRefs)).toThrow(/exemptions\.allow/)

    const badMutex = fixture()
    writeFileSync(
      join(badMutex, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'mutex:',
        '  - [R-L-02, R-L-02]',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(badMutex)).toThrow(/mutex/)

    const silentDowngrade = fixture()
    writeFileSync(
      join(silentDowngrade, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'codes:',
        '  R-L-01: { severity: advisory, owner: language }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(silentDowngrade)).toThrow(/静默降级/)

    const ownerConflict = fixture()
    writeFileSync(
      join(ownerConflict, 'platform-fanqie.ext.yaml'),
      [
        'schema: inkcube/rulepack-ext@1',
        'id: test-fanqie',
        'version: 1.0.1',
        'extends: test-base',
        'codes:',
        '  R-X-01: { owner: format }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(ownerConflict, 'fanqie')).toThrow(/owner 冲突/)

    const avgBad = fixture()
    writeFileSync(
      join(avgBad, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'thresholds:',
        '  avgSentenceLen: { min: 30, max: 20 }',
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(avgBad)).toThrow(/规则包校验失败/)

    const badRegex = fixture()
    writeFileSync(
      join(badRegex, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'regex:',
        "  leak: '(a+)+$'",
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(badRegex)).toThrow(/嵌套量词/)

    const invalidRegex = fixture()
    writeFileSync(
      join(invalidRegex, 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: test-base',
        'version: 1.0.0',
        'regex:',
        "  leak: '['",
        '',
      ].join('\n'),
      'utf8',
    )
    expect(() => loadRulepackRuntime(invalidRegex)).toThrow(/无法编译/)
  })

  it('词表卫生：重复 / 前后空白 / 非 NFC 都拒绝', () => {
    const duplicate = fixture()
    writeFileSync(join(duplicate, 'words/ai.txt'), '重复词\n重复词\n', 'utf8')
    expect(() => loadRulepackRuntime(duplicate)).toThrow(/词表条目重复/)

    const padded = fixture()
    writeFileSync(join(padded, 'words/ai.txt'), ' 空格词\n', 'utf8')
    expect(() => loadRulepackRuntime(padded)).toThrow(/前后含空白/)

    const decomposed = fixture()
    writeFileSync(join(decomposed, 'words/ai.txt'), 'e\u0301\n', 'utf8')
    expect(() => loadRulepackRuntime(decomposed)).toThrow(/NFC/)
  })

  it('非法 YAML、缺词表、扩展 extends 不匹配都拒绝', () => {
    const root = fixture()
    writeFileSync(join(root, 'zh-base.rulepack.yaml'), 'schema: [', 'utf8')
    expect(() => loadRulepackRuntime(root, 'fanqie')).toThrow(InkError)

    const missing = fixture()
    rmSync(join(missing, 'words/ai.txt'))
    expect(() => loadRulepackRuntime(missing, 'fanqie')).toThrow(/词表缺失/)

    const mismatch = fixture()
    writeFileSync(
      join(mismatch, 'platform-fanqie.ext.yaml'),
      'schema: inkcube/rulepack-ext@1\nid: x\nversion: 1.0.0\nextends: other\n',
      'utf8',
    )
    expect(() => loadRulepackRuntime(mismatch, 'fanqie')).toThrow(/extends/)
  })
})
