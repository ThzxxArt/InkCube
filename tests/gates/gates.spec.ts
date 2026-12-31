import { describe, expect, it } from 'vitest'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import { evaluateGate, evaluateGates } from '@inkcube/engine'
import type { GateContext } from '@inkcube/engine'

const QUOTE = '雾把码头吃掉了，连灯都只剩一团黄。'

function baseContext(stage: GateContext['stage'] = 'P3'): GateContext {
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
  const maxScores = Object.fromEntries(
    SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
  )
  return {
    stage,
    chapterNo: 1,
    text: `# 第1章 雾\n\n${body}`,
    project: {
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'none',
      wordsMin: 10,
      wordsMax: 2000,
      totalChapters: 120,
      minScore: 120,
      budgetCents: 3000,
      rootPath: '/tmp/book',
      schemaVersion: 1,
    },
    plan: {
      title: '雾',
      pov: '沈砚',
      goal: '找到账本',
      obstacle: '管事阻拦',
      beats: [
        { goal: '目标一', obstacle: '盘查', turn: '用鱼筐掩护' },
        { goal: '目标二', obstacle: '管事', turn: '阿棠引开' },
        { goal: '目标三', obstacle: '对峙', turn: '断电' },
        { goal: '目标四', obstacle: '账本', turn: '拿到' },
        { goal: '目标五', obstacle: '雾', turn: '离开' },
      ],
      hook: '账本最后',
      wordTarget: { min: 10, max: 2000 },
    },
    review: {
      subjectHash: 'h1',
      scores: maxScores,
      issues: [],
      styleReview: { verdict: 'aligned', summary: '风格贴合。' },
      proofs: [
        { kind: 'strength', quote: QUOTE },
        { kind: 'weakness', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
        { kind: 'risk', quote: '账本最后一页写着他自己的名字，竟然是他自己。' },
      ],
    },
    check: {
      subjectHash: 'h1',
      machine: { hits: [] },
      semantic: [
        { id: 'SEM-01', pass: true },
        { id: 'SEM-02', pass: true },
        { id: 'SEM-03', pass: true },
        { id: 'SEM-04', pass: true },
        { id: 'SEM-05', pass: true },
      ],
    },
    summaryCard: {
      主线推进: '拿到账本',
      场景: '第七码头',
      cast: ['沈砚', '阿棠'],
      道具变动: '账本转手',
      时间跨度: '一夜',
      伏笔动作: 'FS-004 advance',
      情绪曲线: '紧张上升',
      钩子: '名字',
      风险: '无',
      下章接口: '离开码头',
    },
    handoff: { next: '离开码头' },
    artifacts: {
      project: { schema: 'inkcube/project@1', hash: 'h1' },
      world_plan: { schema: 'inkcube/world-plan@1', hash: 'h1' },
      chapter_plan: { schema: 'inkcube/chapter-plan@1', hash: 'h1' },
      draft: { schema: 'inkcube/draft@1', hash: 'h1' },
      review: { schema: 'inkcube/review@1', hash: 'h1' },
      check: { schema: 'inkcube/check@1', hash: 'h1' },
      ledger: { schema: 'inkcube/ledger@1', hash: 'h1' },
      final: { schema: 'inkcube/final@1', hash: 'h1' },
      summary: { schema: 'inkcube/summary@1', hash: 'h1' },
      handoff: { schema: 'inkcube/handoff@1', hash: 'h1' },
    },
    ledger: {
      entities: [
        { name: '沈砚', aliases: ['阿砚'], status: 'alive' },
        { name: '阿棠', aliases: [], status: 'alive' },
      ],
      timeline: [{ chapterNo: 1, storyTime: '1', location: '第七码头', cast: ['沈砚'] }],
      foreshadows: [],
      items: [],
      powers: [],
      factions: [],
      addresses: [],
      taboos: [],
    },
    rounds: 1,
    maxReviseRounds: 3,
    stylePack: 'none',
    styleStrict: false,
    subjectHash: 'h1',
    journal: [{ txid: 'tx1', state: 'pending' }],
    runEvents: [{ seq: 1 }, { seq: 2 }, { seq: 3 }],
  }
}

type Expected = 'pass' | 'blocking' | 'advisory'

interface Fixture {
  gate: string
  name: string
  expected: Expected
  mutate: (context: GateContext) => void
}

function fixture(
  gate: string,
  name: string,
  expected: Expected,
  mutate: (context: GateContext) => void = () => {},
): Fixture {
  return { gate, name, expected, mutate }
}

const fixtures: Fixture[] = [
  fixture('PG-01', '通过', 'pass'),
  fixture('PG-01', '缺少产物', 'blocking', (c) => {
    c.artifacts = {}
  }),
  fixture('PG-01', 'hash 缺失', 'blocking', (c) => {
    if (c.artifacts) c.artifacts.draft = { schema: 'x' }
  }),
  fixture('PG-01', 'subjectHash 不一致', 'blocking', (c) => {
    c.subjectHash = 'h2'
  }),

  fixture('PG-02', '通过', 'pass'),
  fixture('PG-02', '字数区间非法', 'blocking', (c) => {
    if (c.project) c.project.wordsMin = 5000
  }),
  fixture('PG-02', 'minScore 越界', 'blocking', (c) => {
    if (c.project) c.project.minScore = 89
  }),
  fixture('PG-02', 'schema 过新', 'blocking', (c) => {
    if (c.project) c.project.schemaVersion = 2
  }),

  fixture('PG-03', '通过', 'pass'),
  fixture('PG-03', '字数越界', 'blocking', (c) => {
    if (c.project) c.project.wordsMin = 9000
    if (c.plan) c.plan.wordTarget = { min: 9000, max: 9500 }
  }),
  fixture('PG-03', '段落数边界', 'blocking', (c) => {
    c.text = `# 第1章 雾\n\n${QUOTE}`
  }),
  fixture('PG-03', '单场景不阻断', 'pass', (c) => {
    c.text = c.text.replace('……', '沈砚又看了一眼码头。')
  }),

  fixture('PG-04', '通过', 'pass'),
  fixture('PG-04', 'Markdown 残留', 'blocking', (c) => {
    c.text += '\n\n**粗体**'
  }),
  fixture('PG-04', '错误省略号', 'blocking', (c) => {
    c.text += '\n\n等等...'
  }),
  fixture('PG-04', '括号不配对', 'blocking', (c) => {
    c.text += '\n\n（未闭合'
  }),

  fixture('PG-05', '通过', 'pass'),
  fixture('PG-05', '节拍不足', 'blocking', (c) => {
    if (c.plan) c.plan.beats = c.plan.beats?.slice(0, 4)
  }),
  fixture('PG-05', '节拍字段缺失', 'blocking', (c) => {
    if (c.plan?.beats?.[0]) c.plan.beats[0].goal = ''
  }),
  fixture('PG-05', '钩子未体现', 'blocking', (c) => {
    if (c.plan) c.plan.hook = '完全不存在的钩子'
  }),

  fixture('PG-06', '通过', 'pass'),
  fixture('PG-06', '锁定字段漂移', 'blocking', (c) => {
    c.text += '\n\n沈砚右眼有一道疤。'
    if (c.ledger?.entities?.[0]) c.ledger.entities[0].locked = { eye: '左眼有疤' }
  }),
  fixture('PG-06', '死亡人物出场', 'blocking', (c) => {
    if (c.ledger?.entities?.[0]) c.ledger.entities[0].status = 'dead'
  }),
  fixture('PG-06', '语义检查失败', 'blocking', (c) => {
    if (c.check?.semantic?.[0]) c.check.semantic[0].pass = false
  }),

  fixture('PG-07', '通过', 'pass'),
  fixture('PG-07', '总分不足', 'blocking', (c) => {
    if (c.review) c.review.scores = Object.fromEntries(SCORE_DIMENSIONS.map((d) => [d.id, 1]))
  }),
  fixture('PG-07', 'A 组不足', 'blocking', (c) => {
    if (c.review)
      c.review.scores = Object.fromEntries(
        SCORE_DIMENSIONS.map((d) => [d.id, d.group === 'A' ? 5 : d.max]),
      )
  }),
  fixture('PG-07', '维度为 0', 'blocking', (c) => {
    if (c.review?.scores) c.review.scores['R-W-01'] = 0
  }),

  fixture('PG-08', '通过', 'pass'),
  fixture('PG-08', '人工修订超过 3 轮仍可通过', 'pass', (c) => {
    c.rounds = 8
    c.previousScore = 120
    c.previousBlockingCodes = ['R-P-01']
    c.revisionTouchedIssueAnchors = true
    if (c.review)
      c.review.issues = [{ code: 'R-P-01', severity: 'blocking', anchor: { quote: QUOTE } }]
  }),
  fixture('PG-08', '分数倒退', 'blocking', (c) => {
    c.previousScore = 200
  }),
  fixture('PG-08', '新 blocker', 'blocking', (c) => {
    c.previousScore = 120
    c.previousBlockingCodes = ['R-P-02']
    if (c.review)
      c.review.issues = [{ code: 'R-P-01', severity: 'blocking', anchor: { quote: QUOTE } }]
  }),

  fixture('PG-09', '通过', 'pass'),
  fixture('PG-09', '证明缺失', 'blocking', (c) => {
    if (c.review) c.review.proofs = []
  }),
  fixture('PG-09', '引文过短', 'blocking', (c) => {
    if (c.review) c.review.proofs = [{ kind: 'strength', quote: '短' }]
  }),
  fixture('PG-09', 'issue 锚点失效', 'blocking', (c) => {
    if (c.review)
      c.review.issues = [
        { code: 'R-P-01', severity: 'advisory', anchor: { quote: '不存在的句子' } },
      ]
  }),

  fixture('PG-10', '通过', 'pass'),
  fixture('PG-10', '未知实体', 'blocking', (c) => {
    c.text += '\n\n张三说道：“来了。”'
    if (c.ledger) c.ledger.entities = []
  }),
  fixture('PG-10', '已知实体', 'pass', (c) => {
    c.text += '\n\n沈砚说道：“来了。”'
  }),
  fixture('PG-10', '空正文', 'pass', (c) => {
    c.text = '# 第1章 空'
  }),

  fixture('PG-11', '通过', 'pass'),
  fixture('PG-11', '平台禁词提示', 'advisory', (c) => {
    c.text += '\n\n政治。'
  }),
  fixture('PG-11', '侵权品牌', 'blocking', (c) => {
    c.text += '\n\n苹果手机。'
  }),
  fixture('PG-11', '未成年人保护', 'blocking', (c) => {
    c.text += '\n\n未成年性描写。'
  }),

  fixture('PG-12', '通过', 'pass'),
  fixture('PG-12', 'hash 不一致', 'blocking', (c) => {
    if (c.review) c.review.subjectHash = 'h2'
  }),
  fixture('PG-12', 'journal 状态非法', 'blocking', (c) => {
    c.journal = [{ txid: 'tx', state: 'bad' }]
  }),
  fixture('PG-12', 'seq 断洞', 'blocking', (c) => {
    c.runEvents = [{ seq: 1 }, { seq: 3 }]
  }),

  fixture('PG-13', '通过', 'pass', () => {}),
  fixture('PG-13', '章卡缺钩子', 'blocking', (c) => {
    c.stage = 'P2'
    if (c.plan) c.plan.hook = ''
  }),
  fixture('PG-13', '摘要卡缺字段', 'blocking', (c) => {
    c.stage = 'P8'
    c.summaryCard = { 主线推进: 'x' }
  }),
  fixture('PG-13', 'handoff 为空', 'blocking', (c) => {
    c.stage = 'P9'
    c.handoff = {}
  }),

  fixture('PG-14', 'none 通过', 'pass'),
  fixture('PG-14', 'P4 风格偏离 advisory', 'advisory', (c) => {
    c.stylePack = 'cold-suspense'
    c.review!.styleReview = { verdict: 'deviates', summary: '对峙段落缺少对话。' }
    c.review!.issues = [
      {
        code: 'R-S-02',
        severity: 'advisory',
        message: '沈砚与管事的对峙几乎全用概述，读者听不到双方试探。',
        anchor: { quote: QUOTE },
      },
    ]
  }),
  fixture('PG-14', 'strict 升 blocking', 'blocking', (c) => {
    c.stylePack = 'cold-suspense'
    c.styleStrict = true
    c.review!.styleReview = { verdict: 'deviates', summary: '对峙段落缺少对话。' }
    c.review!.issues = [
      {
        code: 'R-S-02',
        severity: 'advisory',
        message: '沈砚与管事的对峙几乎全用概述，读者听不到双方试探。',
        anchor: { quote: QUOTE },
      },
    ]
  }),
  fixture('PG-14', '第二风格偏离', 'advisory', (c) => {
    c.stylePack = 'sci-fi-hard'
    c.review!.styleReview = { verdict: 'deviates', summary: '技术推演被切成碎片。' }
    c.review!.issues = [
      {
        code: 'R-S-08',
        severity: 'advisory',
        message: '连续短段把技术推演切成碎片，读者看不出因果链。',
        anchor: { quote: QUOTE },
      },
    ]
  }),

  fixture('PG-15', '通过', 'pass'),
  fixture('PG-15', '格式 blocker', 'blocking', (c) => {
    c.text += '\n\n**粗体**'
  }),
  fixture('PG-15', '连续性 blocker', 'blocking', (c) => {
    if (c.ledger?.entities?.[0]) c.ledger.entities[0].status = 'dead'
  }),
  fixture('PG-15', '机检 hit', 'blocking', (c) => {
    if (c.check) c.check.machine = { hits: [{ code: 'R-F-01', severity: 'blocking', count: 1 }] }
  }),
]

describe('15 门控 × 4 夹具', () => {
  it('夹具总数 60', () => {
    expect(fixtures).toHaveLength(60)
  })

  for (const item of fixtures) {
    it(`${item.gate} · ${item.name}`, () => {
      const context = baseContext(
        item.gate === 'PG-13' && item.name === '章卡缺钩子'
          ? 'P2'
          : item.gate === 'PG-13' && item.name !== '通过'
            ? 'P8'
            : item.gate === 'PG-14'
              ? 'P4'
              : 'P3',
      )
      if (item.gate === 'PG-13')
        context.stage =
          item.name === '章卡缺钩子' ? 'P2' : item.name === '摘要卡缺字段' ? 'P8' : 'P9'
      item.mutate(context)
      const findings = evaluateGate(item.gate as never, context)
      const blocking = findings.filter((finding) => finding.severity === 'blocking')
      const advisory = findings.filter((finding) => finding.severity === 'advisory')
      if (item.expected === 'pass') expect(blocking, item.name).toHaveLength(0)
      if (item.expected === 'blocking') expect(blocking.length, item.name).toBeGreaterThan(0)
      if (item.expected === 'advisory') {
        expect(blocking, item.name).toHaveLength(0)
        expect(advisory.length, item.name).toBeGreaterThan(0)
      }
    })
  }

  it('PG-07 把评审 blocking issue 当作 P4 阻断，误报复核后放行', () => {
    const blocked = baseContext('P4')
    blocked.review!.issues = [
      { code: 'N-02', severity: 'blocking', message: '角色知识边界越界', anchor: { quote: QUOTE } },
    ]
    const findings = evaluateGate('PG-07', blocked)
    expect(
      findings.some(
        (finding) =>
          finding.code === 'N-02' &&
          finding.severity === 'blocking' &&
          finding.anchor?.quote === QUOTE,
      ),
    ).toBe(true)

    const overridden = baseContext('P4')
    overridden.review!.issues = [
      { code: 'R-P-01', severity: 'blocking', message: '机检误报', anchor: { quote: QUOTE } },
    ]
    overridden.review!.machineOverrides = [
      { code: 'R-P-01', reason: '人工核对确认误报', quote: QUOTE },
    ]
    expect(evaluateGate('PG-07', overridden)).toEqual([])
  })

  it('PG-08 只改无关段落时阻断，旧 blocker 有锚点且被改到时放行', () => {
    const untouched = baseContext('P5')
    untouched.previousScore = 120
    untouched.previousBlockingCodes = []
    untouched.revisionTouchedIssueAnchors = false
    expect(
      evaluateGate('PG-08', untouched).some((finding) => finding.severity === 'blocking'),
    ).toBe(true)
    const touched = baseContext('P5')
    touched.previousScore = 120
    touched.previousBlockingCodes = ['R-P-01']
    touched.revisionTouchedIssueAnchors = true
    touched.review!.issues = [{ code: 'R-P-01', severity: 'blocking', anchor: { quote: QUOTE } }]
    expect(evaluateGate('PG-08', touched)).toEqual([])
  })

  it('evaluateGates 聚合全部门控并返回 rulepackVersion', () => {
    const report = evaluateGates(baseContext())
    expect(report.rulepackVersion).toBeTruthy()
    expect(Array.isArray(report.blocking)).toBe(true)
    expect(Array.isArray(report.advisory)).toBe(true)
  })

  it('未知门控抛错', () => {
    expect(() => evaluateGate('PG-99' as never, baseContext())).toThrow('未知门控')
  })

  it('P2 只校验章卡结构，不拿空正文判节拍覆盖/钩子失败', () => {
    const context = baseContext('P2')
    context.text = ''
    expect(evaluateGate('PG-05', context)).toEqual([])
    const missingBeat = baseContext('P2')
    missingBeat.text = ''
    missingBeat.plan = {
      ...missingBeat.plan!,
      beats: [{ goal: '', obstacle: '', turn: '' }],
    }
    expect(evaluateGate('PG-05', missingBeat).length).toBeGreaterThan(0)
  })

  it('PG-05 复用模糊短语匹配，改写后的节拍/钩子不误杀', () => {
    const context = baseContext('P5')
    context.plan = {
      ...context.plan!,
      beats: context.plan!.beats!.map((beat, index) =>
        index === 0 ? { ...beat, goal: '调出对话日志' } : beat,
      ),
      hook: '断电前，屏幕打出：欢迎回来，陆沉。',
    }
    context.text = context.text
      .replace('目标一：混入码头。', '他调取对话日志，屏幕忽然亮起。')
      .replace('账本最后一页写着他自己的名字，竟然是他自己。', '欢迎回来，陆沉。')
    expect(evaluateGate('PG-05', context)).toEqual([])
  })

  it('PG-14 普通模式保留 P4 风格问题为 advisory，严格模式升 blocking', () => {
    const normal = baseContext('P4')
    normal.stylePack = 'cold-suspense'
    normal.review!.styleReview = { verdict: 'deviates', summary: '对峙缺少对话。' }
    normal.review!.issues = [
      {
        code: 'R-S-02',
        severity: 'advisory',
        message: '对峙段落全是概述，读者听不到双方试探。',
        anchor: { quote: QUOTE },
      },
    ]
    const normalReport = evaluateGate('PG-14', normal)
    expect(normalReport).toHaveLength(1)
    expect(normalReport[0]?.severity).toBe('advisory')
    expect(normalReport[0]?.message).toContain('对峙')

    const strict = baseContext('P4')
    strict.stylePack = 'cold-suspense'
    strict.styleStrict = true
    strict.review!.styleReview = normal.review!.styleReview
    strict.review!.issues = normal.review!.issues
    const strictReport = evaluateGate('PG-14', strict)
    expect(strictReport[0]?.severity).toBe('blocking')
    expect(strictReport[0]?.anchor?.quote).toBe(QUOTE)
  })

  it('PG-14 严格模式下 verdict=aligned 时 R-S 证据仍为 advisory，不反转结论', () => {
    const context = baseContext('P4')
    context.stylePack = 'cold-suspense'
    context.styleStrict = true
    context.review!.styleReview = { verdict: 'aligned', summary: '整体贴合，短句是场景自然结果。' }
    context.review!.issues = [
      {
        code: 'R-S-01',
        severity: 'blocking',
        message: '常态段落可以适当放长，但整体不构成偏离。',
        anchor: { quote: QUOTE },
      },
    ]
    const report = evaluateGate('PG-14', context)
    expect(report).toHaveLength(1)
    expect(report[0]?.severity).toBe('advisory')
  })

  it('PG-14 缺少 P4 风格结论时普通模式提醒、严格模式阻断', () => {
    const normal = baseContext('P4')
    normal.stylePack = 'cold-suspense'
    normal.review!.styleReview = undefined
    const normalFinding = evaluateGate('PG-14', normal)[0]
    expect(normalFinding?.severity).toBe('advisory')
    expect(normalFinding?.message).toContain('未返回风格评审结论')

    const strict = baseContext('P4')
    strict.stylePack = 'cold-suspense'
    strict.styleStrict = true
    strict.review!.styleReview = undefined
    expect(evaluateGate('PG-14', strict)[0]?.severity).toBe('blocking')
  })

  it('PG-07 不重复处理 R-S，避免普通模式风格建议被当成硬阻断', () => {
    const context = baseContext('P4')
    context.stylePack = 'cold-suspense'
    context.review!.styleReview = { verdict: 'deviates', summary: '风格偏离。' }
    context.review!.issues = [
      { code: 'R-S-02', severity: 'blocking', message: '风格偏离', anchor: { quote: QUOTE } },
    ]
    expect(evaluateGate('PG-07', context)).toEqual([])
    expect(evaluateGate('PG-14', context)[0]?.severity).toBe('advisory')
  })

  it('PG-05 只要节拍目标/阻力/转折任一可定位就算覆盖', () => {
    const context = baseContext('P5')
    context.plan = {
      ...context.plan!,
      beats: context.plan!.beats!.map((beat, index) =>
        index === 0
          ? {
              goal: '完全改写的目标短语',
              obstacle: '管事老刁拦住了路',
              turn: '沈砚做出选择',
            }
          : beat,
      ),
    }
    expect(evaluateGate('PG-05', context)).toEqual([])
  })

  it('PG-14 在 P5 修订稿上继续读取最新 P4 风格结论', () => {
    const context = baseContext('P5')
    context.stylePack = 'cold-suspense'
    context.review!.styleReview = { verdict: 'deviates', summary: '长句拖慢追逐。' }
    context.review!.issues = [
      {
        code: 'R-S-01',
        severity: 'advisory',
        message: '连续长句把追逐写成说明文。',
        anchor: { quote: QUOTE },
      },
    ]
    expect(evaluateGate('PG-14', context)[0]?.message).toContain('追逐')
  })

  it('PG-15 同一阻断码只报告一次', () => {
    const context = baseContext('P6')
    context.text += '\n\n**粗体**'
    context.check!.machine = { hits: [{ code: 'R-F-01', severity: 'blocking', count: 1 }] }
    const findings = evaluateGate('PG-15', context)
    expect(findings.filter((finding) => finding.code === 'R-F-01')).toHaveLength(1)
  })

  it('P4 可复核 R-P/R-L 启发式误报，但不能覆盖格式/连续性硬规则', () => {
    const context = baseContext('P6')
    context.check!.machine = {
      hits: [
        { code: 'R-P-03', severity: 'blocking', count: 1 },
        { code: 'R-F-01', severity: 'blocking', count: 1 },
      ],
    }
    context.review = {
      issues: [],
      machineOverrides: [{ code: 'R-P-03', reason: '正文目标明确，机检误报', quote: QUOTE }],
    }
    const findings = evaluateGate('PG-15', context)
    expect(
      findings.filter((item) => item.code === 'R-P-03' && item.severity === 'blocking'),
    ).toHaveLength(0)
    expect(findings.some((item) => item.code === 'R-P-03' && item.severity === 'advisory')).toBe(
      true,
    )
    expect(
      findings.filter((item) => item.code === 'R-F-01' && item.severity === 'blocking'),
    ).toHaveLength(1)

    const legacy = baseContext('P6')
    legacy.review = {
      issues: [
        {
          code: 'R-P-05',
          severity: 'blocking',
          message: '机检误报：五拍均已落地',
          anchor: { quote: QUOTE },
        },
      ],
    }
    legacy.check!.machine = { hits: [{ code: 'R-P-05', severity: 'blocking', count: 1 }] }
    expect(
      evaluateGate('PG-15', legacy).filter(
        (item) => item.code === 'R-P-05' && item.severity === 'blocking',
      ),
    ).toHaveLength(0)

    const unjustified = baseContext('P6')
    unjustified.check!.machine = { hits: [{ code: 'R-P-03', severity: 'blocking', count: 1 }] }
    unjustified.review = { issues: [], machineOverrides: [{ code: 'R-P-03' }] }
    expect(
      evaluateGate('PG-15', unjustified).filter(
        (item) => item.code === 'R-P-03' && item.severity === 'blocking',
      ),
    ).toHaveLength(1)

    const fakeQuote = baseContext('P6')
    fakeQuote.check!.machine = { hits: [{ code: 'R-P-03', severity: 'blocking', count: 1 }] }
    fakeQuote.review = {
      issues: [],
      machineOverrides: [{ code: 'R-P-03', reason: '误报', quote: '正文里没有这句' }],
    }
    expect(
      evaluateGate('PG-15', fakeQuote).filter(
        (item) => item.code === 'R-P-03' && item.severity === 'blocking',
      ),
    ).toHaveLength(1)
  })

  it('插件声明式门控参与求值并独立返回 XG', () => {
    const context = baseContext()
    if (context.plan) context.plan.pov = '不在场的人'
    context.externalGates = [
      {
        id: 'XG-test-regex',
        title: '测试正则门控',
        severity: 'advisory',
        order: 10,
        appliesTo: ['P3'],
        rules: [
          {
            code: 'R-X-01',
            pattern: '雾',
            message: '插件禁词',
            severity: 'advisory',
          },
        ],
      },
      {
        id: 'XG-test-pov',
        title: '测试 POV 门控',
        severity: 'advisory',
        order: 11,
        appliesTo: ['P3'],
        rules: [{ kind: 'pov-absent', code: 'R-P-11', message: 'POV 缺席' }],
      },
    ]
    const report = evaluateGates(context)
    expect(report.advisory.some((finding) => finding.gate === 'XG-test-regex')).toBe(true)
    expect(report.advisory.some((finding) => finding.gate === 'XG-test-pov')).toBe(true)
    expect(report.pass).toBe(true)
  })

  it('插件 blocking 门控会阻断，非法正则只产生 advisory', () => {
    const context = baseContext()
    context.externalGates = [
      {
        id: 'XG-test-block',
        title: '测试阻断门控',
        severity: 'blocking',
        order: 10,
        appliesTo: ['P3'],
        rules: [{ code: 'R-X-02', pattern: '雾', message: '必须失败' }],
      },
      {
        id: 'XG-test-bad',
        title: '测试坏正则',
        severity: 'advisory',
        order: 11,
        appliesTo: ['P3'],
        rules: [{ code: 'R-X-03', pattern: '(', message: '坏正则' }],
      },
    ]
    const report = evaluateGates(context)
    expect(report.pass).toBe(false)
    expect(report.blocking.some((finding) => finding.gate === 'XG-test-block')).toBe(true)
    expect(report.advisory.some((finding) => finding.code === 'INK_RULEPACK_INVALID')).toBe(true)
  })

  it('插件门控支持平台作用域', () => {
    const context = baseContext()
    context.externalGates = [
      {
        id: 'XG-test-platform',
        title: '测试平台作用域',
        severity: 'advisory',
        order: 10,
        appliesTo: ['P3'],
        rules: [
          {
            code: 'R-X-01',
            pattern: '雾',
            message: '仅起点生效',
            platforms: ['qidian'],
          },
        ],
      },
    ]
    expect(
      evaluateGates(context).advisory.some((finding) => finding.gate === 'XG-test-platform'),
    ).toBe(false)
    context.project!.platform = 'qidian'
    expect(
      evaluateGates(context).advisory.some((finding) => finding.gate === 'XG-test-platform'),
    ).toBe(true)
  })

  it('插件门控拒绝嵌套量词与超长正则', () => {
    const context = baseContext()
    context.externalGates = [
      {
        id: 'XG-test-redos',
        title: '测试 ReDoS',
        severity: 'advisory',
        order: 10,
        appliesTo: ['P3'],
        rules: [{ code: 'R-X-01', pattern: '(雾+)+', message: '嵌套量词' }],
      },
      {
        id: 'XG-test-long',
        title: '测试超长正则',
        severity: 'advisory',
        order: 11,
        appliesTo: ['P3'],
        rules: [{ code: 'R-X-01', pattern: '雾'.repeat(501), message: '超长' }],
      },
    ]
    const report = evaluateGates(context)
    expect(report.pass).toBe(true)
    expect(
      report.advisory.filter((finding) => finding.code === 'INK_RULEPACK_INVALID'),
    ).toHaveLength(2)
  })

  it('插件门控数据形状损坏时只产生 advisory，不阻断主流程', () => {
    const context = baseContext()
    context.externalGates = [
      {
        id: 'XG-malformed',
        title: '坏形状',
        severity: 'advisory',
        order: 10,
        appliesTo: ['P3'],
        rules: 'not-an-array',
      },
      {
        id: 'XG-malformed-rule',
        title: '坏规则',
        severity: 'advisory',
        order: 11,
        appliesTo: ['P3'],
        rules: [null, { code: 'R-X-01', pattern: '雾', flags: 42 }],
      },
    ] as unknown as GateContext['externalGates']
    const report = evaluateGates(context)
    expect(report.pass).toBe(true)
    expect(
      report.advisory.filter((finding) => finding.code === 'INK_RULEPACK_INVALID'),
    ).toHaveLength(2)
  })

  it('门控边界分支', () => {
    const cases: Array<[string, (context: GateContext) => void, boolean]> = [
      [
        'PG-01',
        (c) => {
          c.artifacts = { draft: { hash: 'h1' } }
        },
        true,
      ],
      [
        'PG-01',
        (c) => {
          c.artifacts = { draft: { schema: 'x' } }
        },
        true,
      ],
      [
        'PG-02',
        (c) => {
          c.project = undefined
        },
        true,
      ],
      [
        'PG-02',
        (c) => {
          if (c.project) c.project.genre = ''
        },
        true,
      ],
      [
        'PG-02',
        (c) => {
          if (c.project) c.project.totalChapters = 0
        },
        true,
      ],
      [
        'PG-02',
        (c) => {
          if (c.project) c.project.budgetCents = 0
        },
        true,
      ],
      [
        'PG-03',
        (c) => {
          c.project = undefined
          c.plan = { wordTarget: { min: 9000, max: 10000 }, wordTargetSource: 'manual' }
        },
        true,
      ],
      [
        'PG-03',
        (c) => {
          c.text += `\n\n${'长'.repeat(300)}`
        },
        true,
      ],
      [
        'PG-05',
        (c) => {
          c.plan = {}
        },
        true,
      ],
      [
        'PG-06',
        (c) => {
          if (c.check) c.check.semantic = [{ id: 'SEM-01', pass: false, note: '矛盾' }]
        },
        true,
      ],
      [
        'PG-07',
        (c) => {
          c.review = undefined
        },
        true,
      ],
      [
        'PG-08',
        (c) => {
          c.previousScore = 120
          if (c.review) c.review.issues = [{ code: 'R-P-01', severity: 'blocking' }]
        },
        true,
      ],
      [
        'PG-09',
        (c) => {
          c.review = undefined
        },
        true,
      ],
      [
        'PG-09',
        (c) => {
          if (c.review?.scores) delete c.review.scores['R-W-01']
        },
        true,
      ],
      [
        'PG-12',
        (c) => {
          delete c.review?.subjectHash
          delete c.check?.subjectHash
          c.subjectHash = undefined
        },
        false,
      ],
      [
        'PG-13',
        (c) => {
          c.stage = 'P2'
          c.plan = { title: 'x' }
        },
        true,
      ],
      [
        'PG-15',
        (c) => {
          if (c.check)
            c.check.machine = { hits: [{ code: 'R-F-01', severity: 'advisory', count: 0 }] }
        },
        false,
      ],
    ]
    for (const [gate, mutate, expectBlocking] of cases) {
      const context = baseContext()
      mutate(context)
      const findings = evaluateGate(gate as never, context)
      const blocking = findings.filter((item) => item.severity === 'blocking')
      if (expectBlocking) expect(blocking.length, gate).toBeGreaterThan(0)
      else expect(blocking, gate).toHaveLength(0)
    }
  })

  it('PG-03 不再强制场景转场：单场景与 …… 都可通过', () => {
    for (const separator of ['……', '***', '---', '___', '* * *']) {
      const context = baseContext()
      context.text = context.text.replace('\n\n……\n\n', `\n\n${separator}\n\n`)
      const blocking = evaluateGate('PG-03', context).filter((item) => item.severity === 'blocking')
      expect(blocking, separator).toHaveLength(0)
    }
    const singleScene = baseContext()
    singleScene.text = singleScene.text.replace('……', '沈砚又看了一眼码头。')
    expect(
      evaluateGate('PG-03', singleScene).filter((item) => item.severity === 'blocking'),
    ).toHaveLength(0)
  })

  it('PG-03 以章卡 wordTarget 为准，与稿件台显示一致', () => {
    const context = baseContext()
    // 项目区间很宽，但本章章卡要求 9000–9500；正文只有约 200 字。
    if (context.project) {
      context.project.wordsMin = 10
      context.project.wordsMax = 20000
    }
    context.plan = {
      ...context.plan,
      wordTarget: { min: 9000, max: 9500 },
      wordTargetSource: 'manual',
    }
    const blocking = evaluateGate('PG-03', context).filter((item) => item.severity === 'blocking')
    expect(blocking).toHaveLength(1)
    expect(blocking[0]?.message).toContain('门控允许')
    expect(blocking[0]?.message).toContain('8525')
  })

  it('PG-13 在 P8/P9 要求到期或逾期伏笔出现在摘要/交接中', () => {
    const context = baseContext('P8')
    context.chapterNo = 8
    context.summaryCard = { ...(context.summaryCard ?? {}), 伏笔动作: 'FS-004 advance' }
    context.handoff = { next: '离开码头', openThreads: ['继续追查 FS-004'] }
    context.ledger = {
      ...(context.ledger ?? {}),
      foreshadows: [
        {
          code: 'FS-004',
          title: '账本名字',
          state: 'planted',
          plantedChapter: 1,
          plannedPayoff: 8,
        },
        {
          code: 'FS-009',
          title: '旧船票',
          state: 'advanced',
          plantedChapter: 2,
          plannedPayoff: 5,
        },
        {
          code: 'FS-010',
          title: '未到期',
          state: 'planted',
          plantedChapter: 1,
          plannedPayoff: 12,
        },
        {
          code: 'FS-008',
          title: '本章已回收',
          state: 'paid',
          plantedChapter: 1,
          plannedPayoff: 8,
          paidChapter: 8,
        },
      ],
    }
    const pass = evaluateGate('PG-13', context).filter((item) => item.severity === 'blocking')
    expect(pass.map((item) => item.message).join('\n')).toContain('FS-009')
    expect(pass.map((item) => item.message).join('\n')).toContain('FS-008')
    expect(pass.map((item) => item.message).join('\n')).not.toContain('FS-004')
    expect(pass.map((item) => item.message).join('\n')).not.toContain('FS-010')

    context.summaryCard = { ...(context.summaryCard ?? {}), 伏笔动作: 'FS-004 推进；FS-008 回收' }
    context.handoff = { next: '离开码头', openThreads: ['FS-009 继续追查'] }
    expect(
      evaluateGate('PG-13', context).filter((item) => item.severity === 'blocking'),
    ).toHaveLength(0)
  })

  it('P1 校验世界规则产物，不要求章卡节拍', () => {
    const context = baseContext('P1')
    context.plan = undefined
    context.worldPlan = {
      rules: [{ title: '雾中视觉', detail: '半径不超过五米' }],
      locations: [{ name: '第七码头', detail: '东区断电' }],
    }
    const report = evaluateGates(context)
    expect(report.blocking.filter((item) => item.gate === 'PG-05')).toHaveLength(0)
    const invalid = evaluateGates({
      ...context,
      worldPlan: { rules: [] },
    })
    expect(invalid.blocking.some((item) => item.gate === 'PG-05')).toBe(true)
  })
})
