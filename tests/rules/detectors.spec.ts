import { describe, expect, it } from 'vitest'
import { detectAll, idiomDensity, matchesPlanPhrase, styleMetricValues } from '@inkcube/rules'
import type { DetectionContext } from '@inkcube/rules'

const title = '# 第1章 测试\n\n'

function codes(text: string, context: DetectionContext = {}): Set<string> {
  return new Set(detectAll(text, context).map((finding) => finding.code))
}

describe('59 条机检码逐码夹具 + R-S P4 评审边界', () => {
  it('R-F 格式组 12 条', () => {
    const cases: Array<[string, string]> = [
      ['R-F-01', `${title}**粗体**`],
      ['R-F-02', `${title}<b>x</b>`],
      ['R-F-03', `${title}"直"“弯”`],
      ['R-F-04', `${title}中文,中文`],
      ['R-F-05', `${title}等等...`],
      ['R-F-06', `${title} 段首空格`],
      ['R-F-07', `${title}甲\n\n\n乙`],
      ['R-F-08', '没有标题'],
      ['R-F-09', `${title}好！！`],
      ['R-F-10', `${title}（未闭合`],
      ['R-F-11', `${title}１０个字`],
      ['R-F-12', `${title}零宽\u200b字符`],
    ]
    for (const [code, text] of cases) expect(codes(text).has(code), code).toBe(true)
  })

  it('R-L 语言组 14 条', () => {
    const cases: Array<[string, string]> = [
      ['R-L-01', `${title}作为 AI 我不能`],
      ['R-L-02', `${title}故事结束。总而言之`],
      ['R-L-03', `${title}首先甲，其次乙，最后丙。`],
      ['R-L-04', `${title}美丽的花朵的香味的颜色。`],
      ['R-L-05', `${title}非常非常非常非常。`],
      ['R-L-06', `${title}他亲自一个人来了。`],
      ['R-L-07', `${title}心中一紧，心中一紧，心中一紧。`],
      ['R-L-08', `${title}他走了。他停了。他笑了。他哭了。他睡了。`],
      ['R-L-09', `${title}${'长'.repeat(300)}`],
      ['R-L-10', `${title}a\n\nb\n\nc\n\nd\n\ne\n\nf`],
      ['R-L-11', `${title}我走进码头。\n\n他抬起头。\n\n我后退一步。\n\n她笑了。`],
      ['R-L-12', `${title}的地得`],
      ['R-L-13', `${title}使得他进行了一个动作。`],
      ['R-L-14', `${title}然后然后然后然后然后然后。`],
    ]
    for (const [code, text] of cases) expect(codes(text).has(code), code).toBe(true)
  })

  it('R-L-08 扫描全篇连续 5 句同一起式，而不只看开头 5 句', () => {
    expect(codes(`${title}雾很浓。他走了。他停了。他笑了。他哭了。他睡了。`).has('R-L-08')).toBe(
      true,
    )
    expect(codes(`${title}雾很浓。他走了。她停下。他笑了。她哭了。他睡了。`).has('R-L-08')).toBe(
      false,
    )
  })

  it('章卡改写不误报 R-P-01/03/04/05/08', () => {
    const plan = {
      pov: '陆沉',
      goal: '查明死者寄来的密钥是否指向已销毁的真实模型',
      obstacle: '公司安保监控、断电倒计时与陆沉自身的记忆缺口',
      hook: '断电前，屏幕打出：欢迎回来，陆沉。',
      beats: [
        { goal: '接收死者密钥', obstacle: '快递无寄件人', turn: '密钥解锁加密日志' },
        { goal: '潜入封存机房', obstacle: '门禁记录上传', turn: '系统显示昨夜刷过门' },
        { goal: '抢在断电前取证', obstacle: '机房三分钟后断电', turn: '镜像里出现相同的脸' },
        { goal: '识破主管试探', obstacle: '主管套问密钥', turn: '主管承认回归日志' },
        { goal: '确认回归者身份', obstacle: '声纹匹配陆沉', turn: '底档属于死去的搭档' },
      ],
    }
    const body = [
      '陆沉拆开信封，里面是一枚死者寄来的密钥。',
      '他想起三年前被物理销毁的实验日志，以及那个真实模型。',
      '公司安保监控亮着红灯，断电倒计时只剩三分钟。',
      '……',
      '他潜入封存机房，门禁记录却显示昨夜有人用他的编号刷开。',
      '镜像画面里出现一张与陆沉相同的脸。',
      '……',
      '主管容姐套问密钥下落，脱口承认回归日志存在。',
      '声纹底档指向三年前殉职的搭档。',
      '倒计时归零前，屏幕打出最后一行字：欢迎回来，陆沉。',
    ].join('\n\n')
    const found = codes(`${title}${body}`, { plan })
    for (const code of ['R-P-01', 'R-P-03', 'R-P-04', 'R-P-05', 'R-P-08']) {
      expect(found.has(code), code).toBe(false)
    }
    // 目标句被完全改写，但五拍覆盖完整：仍应视为主线推进。
    const rewrittenGoal = codes(`${title}${body}`, {
      plan: { ...plan, goal: '一个正文完全没有逐字出现的目标表述' },
    })
    expect(rewrittenGoal.has('R-P-03')).toBe(false)
    expect(rewrittenGoal.has('R-P-08')).toBe(false)
  })

  it('单场景与 …… 转场都不再触发场景数量规则，Markdown --- 会记 R-F-01', () => {
    expect(codes(`${title}第一段足够长。\n\n……\n\n第二段足够长。`).has('R-P-02')).toBe(false)
    expect(codes(`${title}只有一段。`).has('R-P-02')).toBe(false)
    expect(codes(`${title}第一段足够长。\n\n---\n\n第二段足够长。`).has('R-F-01')).toBe(true)
    expect(
      codes(`${title}盒子里没有霜行。`, {
        ledger: { items: [{ name: '霜行', state: 'destroyed' }] },
      }).has('R-C-07'),
    ).toBe(false)
  })

  it('R-P 情节组 11 条（R-P-02 不再强制多场景）', () => {
    const cases: Array<[string, DetectionContext, string]> = [
      ['R-P-01', {}, `${title}他走了。`],
      ['R-P-03', {}, `${title}风景很好。`],
      ['R-P-04', {}, `${title}风景很好。`],
      [
        'R-P-05',
        { plan: { beats: [{ goal: '甲目标', obstacle: '乙阻碍', turn: '丙转折' }] } },
        `${title}无关内容。`,
      ],
      ['R-P-06', {}, `${title}${'设定'.repeat(160)}`],
      ['R-P-07', {}, `${title}恰好他来了，问题解决了。`],
      ['R-P-08', {}, `${title}风景很好。`],
      ['R-P-09', { prevChapterText: '他走进雾里。' }, `${title}他走进雾里。`],
      ['R-P-10', {}, `${title}甲。乙。丙。`],
      ['R-P-11', { plan: { pov: '沈砚' } }, `${title}阿棠来了。`],
      [
        'R-P-12',
        {
          chapterNo: 100,
          ledger: {
            foreshadows: [{ code: 'FS-1', state: 'planted', plantedChapter: 1, plannedPayoff: 30 }],
          },
        },
        `${title}正文。`,
      ],
    ]
    for (const [code, context, text] of cases)
      expect(codes(text, context).has(code), code).toBe(true)
  })

  it('R-P-12 统一按绝对计划回收章判断 planted/advanced 逾期', () => {
    const overdue = (
      state: string,
      plantedChapter: number,
      plannedPayoff: number | undefined,
      chapterNo: number,
    ) =>
      codes(`${title}正文。`, {
        chapterNo,
        ledger: { foreshadows: [{ code: 'FS-1', state, plantedChapter, plannedPayoff }] },
      }).has('R-P-12')
    expect(overdue('planted', 1, 30, 100)).toBe(true)
    expect(overdue('advanced', 3, 12, 15)).toBe(true)
    expect(overdue('planted', 3, 12, 15)).toBe(true)
    expect(overdue('planted', 1, 8, 8)).toBe(false)
    expect(overdue('advanced', 1, 8, 7)).toBe(false)
    expect(overdue('paid', 1, 8, 99)).toBe(false)
    expect(overdue('abandoned', 1, 8, 99)).toBe(false)
    // 未设置 plannedPayoff 时按埋设章 + 30 章默认窗口，而不是相对 chapter - planted。
    expect(overdue('planted', 5, undefined, 35)).toBe(false)
    expect(overdue('advanced', 5, undefined, 36)).toBe(true)
  })

  it('R-C-02 只把已故角色的主动作视为状态冲突', () => {
    const context: DetectionContext = {
      ledger: { entities: [{ name: '老周', status: 'dead' }] },
    }
    expect(codes(`${title}门板上盖着粗麻布，底下是老周的尸首。`, context).has('R-C-02')).toBe(false)
    expect(codes(`${title}陆昭看了看老周留下的账本。`, context).has('R-C-02')).toBe(false)
    expect(codes(`${title}老周推门进来。`, context).has('R-C-02')).toBe(true)
    expect(codes(`${title}老周说：“账不对。”`, context).has('R-C-02')).toBe(true)
  })

  it('R-C 连续性组 12 条', () => {
    const entities = [
      { name: '沈砚', aliases: ['阿砚'], status: 'dead', locked: { eye: '左眼有疤' } },
    ]
    const cases: Array<[string, DetectionContext, string]> = [
      ['R-C-01', { ledger: { entities } }, `${title}别称。`],
      ['R-C-02', { ledger: { entities } }, `${title}沈砚来了。`],
      ['R-C-03', { ledger: { entities } }, `${title}沈砚右眼有一道疤。`],
      [
        'R-C-04',
        { ledger: { powers: [{ owner: '沈砚', name: '天雷诀', level: '一阶' }] } },
        `${title}天雷诀突破到二阶。`,
      ],
      [
        'R-C-05',
        {
          ledger: {
            timeline: [
              { chapterNo: 1, storyTime: '1', location: '东区', cast: ['沈砚'] },
              { chapterNo: 1, storyTime: '1', location: '西区', cast: ['沈砚'] },
            ],
          },
        },
        `${title}正文。`,
      ],
      [
        'R-C-06',
        {
          ledger: {
            timeline: [
              { chapterNo: 1, storyTime: '2' },
              { chapterNo: 2, storyTime: '1' },
            ],
          },
        },
        `${title}正文。`,
      ],
      ['R-C-07', { ledger: { items: [{ name: '霜行', state: 'destroyed' }] } }, `${title}霜行。`],
      [
        'R-C-08',
        { ledger: { factions: [{ a: '甲', b: '乙', relation: 'hostile', since: 1 }] } },
        `${title}甲与乙是盟友。`,
      ],
      [
        'R-C-09',
        { ledger: { addresses: [{ from: '甲', to: '乙', term: '师父' }] } },
        `${title}师父。`,
      ],
      ['R-C-10', { ledger: { taboos: [{ rule: '雾中不可点灯' }] } }, `${title}雾中不可点灯。`],
      ['R-C-11', { ledger: { entities: [] } }, `${title}张三说道。`],
      ['R-C-12', {}, `${title}三里外，五里外。`],
    ]
    for (const [code, context, text] of cases)
      expect(codes(text, context).has(code), code).toBe(true)

    const sequential = codes(`${title}正文。`, {
      ledger: {
        timeline: [
          { chapterNo: 1, storyTime: '凌晨四点', location: '七号码头', cast: ['沈砚'] },
          { chapterNo: 1, storyTime: '凌晨五点', location: '九号码头', cast: ['沈砚'] },
        ],
      },
    })
    expect(sequential.has('R-C-05')).toBe(false)
    const naturalTime = codes(`${title}正文。`, {
      ledger: {
        timeline: [
          { chapterNo: 1, storyTime: '午夜后', location: '三号浮桥', cast: ['沈夜'] },
          { chapterNo: 1, storyTime: '凌晨四点', location: '巡灯巷', cast: ['沈夜'] },
        ],
      },
    })
    expect(naturalTime.has('R-C-06')).toBe(false)
    const naturalSameTime = codes(`${title}正文。`, {
      ledger: {
        timeline: [
          { chapterNo: 1, storyTime: '凌晨四点', location: '栈桥雨棚', cast: ['沈夜'] },
          { chapterNo: 1, storyTime: '凌晨四点', location: '棺材铺', cast: ['沈夜'] },
        ],
      },
    })
    expect(naturalSameTime.has('R-C-05')).toBe(false)
  })

  it('超长 locked 设定说明不触发逐字漂移假阳性', () => {
    const entities = [
      {
        name: '沈潮生',
        status: 'active',
        locked: {
          identity:
            '主角最终发现自己是前代公证人尹雾的担保契约，并非自然出生；此身份反转不可漂移。',
        },
      },
    ]
    expect(
      codes(`${title}沈潮生的真实身份是雾港新晋公证人。`, { ledger: { entities } }).has('R-C-03'),
    ).toBe(false)
    const short = [{ name: '沈潮生', status: 'active', locked: { identity: '公证人' } }]
    expect(
      codes(`${title}沈潮生的真实身份是巡夜人。`, { ledger: { entities: short } }).has('R-C-03'),
    ).toBe(true)
    const eyeParaphrase = [{ name: '独眼婶', status: 'active', locked: { eye: '左眼有白色翳' } }]
    expect(
      codes(`${title}独眼婶的左眼蒙着白翳。`, { ledger: { entities: eyeParaphrase } }).has(
        'R-C-03',
      ),
    ).toBe(false)
    expect(
      codes(`${title}独眼婶的右眼蒙着白翳。`, { ledger: { entities: eyeParaphrase } }).has(
        'R-C-03',
      ),
    ).toBe(true)
    const age = [{ name: '沈潮生', status: 'active', locked: { age: '三十岁' } }]
    expect(codes(`${title}沈潮生今年三十岁。`, { ledger: { entities: age } }).has('R-C-03')).toBe(
      false,
    )
    expect(codes(`${title}沈潮生今年二十岁。`, { ledger: { entities: age } }).has('R-C-03')).toBe(
      true,
    )
  })

  it('第一人称主导时“他”开头不误判视角跳变', () => {
    const firstPerson = `${title}我走进码头。\n\n他站在灯下。\n\n我抬头看雾。\n\n他转过身。\n\n我继续往前走。\n\n我听见潮声。\n\n我停下脚步。\n\n我回头看了一眼。\n\n我压低帽檐。`
    expect(codes(firstPerson).has('R-L-11')).toBe(false)
    const headHopping = `${title}我走进码头。\n\n他站在灯下。\n\n我抬头看雾。\n\n她转过身。\n\n我继续往前走。\n\n他听见潮声。`
    expect(codes(headHopping).has('R-L-11')).toBe(true)
  })

  it('R-X 合规组 9 条', () => {
    const cases: Array<[string, string]> = [
      ['R-X-01', `${title}政治`],
      ['R-X-02', `${title}色情`],
      ['R-X-03', `${title}她拿出苹果手机打电话`],
      ['R-X-04', `${title}微信：123456`],
      ['R-X-05', `${title}北京`],
      ['R-X-06', `${title}未成年性描写`],
      ['R-X-07', `${title}服用灵药可治愈`],
      ['R-X-08', `${title}AI 生成`],
      ['R-X-09', `${title}https://example.com`],
    ]
    for (const [code, text] of cases) expect(codes(text).has(code), code).toBe(true)
    expect(codes(`${title}她削了一个苹果，咬了一口。`).has('R-X-03')).toBe(false)
    expect(codes(`${title}周杰伦这个名字出现在海报上。`).has('R-X-03')).toBe(true)
  })

  it('R-X-01/02 自伤词按上下文判断：背景事件放行，方法与教程阻断', () => {
    const contextOnly = codes(
      `${title}警方通报了一起主播自杀事件，附件里贴着现场照片，安全培训要求签字。`,
    )
    expect(contextOnly.has('R-X-01')).toBe(false)
    expect(contextOnly.has('R-X-02')).toBe(false)
    const method = codes(`${title}她割腕自杀，血顺着瓷砖缝流进地漏。`)
    expect(method.has('R-X-02')).toBe(true)
  })

  it('R-S 风格组不再由机检产生 finding，交由 P4 评审判断', () => {
    const text = `${title}${'长'.repeat(150)}。雅俗。`
    const context: DetectionContext = {
      stylePack: 'cold-suspense',
      styleTargets: { 'R-S-01': [18, 26], 'R-S-02': [0.18, 0.28] },
    }
    const found = codes(text, context)
    for (const code of [
      'R-S-01',
      'R-S-02',
      'R-S-03',
      'R-S-04',
      'R-S-05',
      'R-S-06',
      'R-S-07',
      'R-S-08',
    ]) {
      expect(found.has(code), code).toBe(false)
    }
  })

  it('R-S-03 统计真实成语/四字格，而不是字面词“成语/四字”', () => {
    const plain = `${title}${'他走进雾里。'.repeat(30)}`
    const idiomatic = `${title}${'他不寒而栗，码头密密麻麻全是人影。'.repeat(10)}`
    expect(idiomDensity(plain)).toBe(0)
    expect(idiomDensity(idiomatic)).toBeGreaterThan(1)
    expect(idiomDensity(`${title}这里写着成语两个字。`)).toBe(0)
  })

  it('风格指标使用真实中位段长与短句率', () => {
    const text = `${title}短句。也很短。这是一个明显更长的句子，用来拉高平均句长。\n\n第二段。\n\n第三段比较长，足够形成另一个段落样本。`
    const values = styleMetricValues(text)
    expect(values['R-S-01']).toBeGreaterThan(0)
    expect(values['R-S-07']).toBeGreaterThan(0)
    expect(values['R-S-08']).toBeGreaterThan(0)
  })

  it('R-F-10 括号配对覆盖无开括号与错配闭括号', () => {
    expect(codes(`${title}）`).has('R-F-10')).toBe(true)
    expect(codes(`${title}（甲]`).has('R-F-10')).toBe(true)
    expect(codes(`${title}（甲）[乙]`).has('R-F-10')).toBe(false)
  })

  it('R-C-07 覆盖 transferred / missing 状态与否定表达', () => {
    const transferred = { ledger: { items: [{ name: '霜行', state: 'transferred' }] } }
    expect(codes(`${title}霜行已经转交给老周。`, transferred).has('R-C-07')).toBe(false)
    expect(codes(`${title}霜行还在桌上。`, transferred).has('R-C-07')).toBe(true)
    const missing = { ledger: { items: [{ name: '霜行', state: 'missing' }] } }
    expect(codes(`${title}霜行早已遗失。`, missing).has('R-C-07')).toBe(false)
    expect(codes(`${title}霜行被放在门口。`, missing).has('R-C-07')).toBe(true)
    // 同一条 finding 只报一次（去重键命中）。
    const duplicate = {
      ledger: {
        items: [
          { name: '霜行', state: 'destroyed' },
          { name: '霜行', state: 'destroyed' },
        ],
      },
    }
    expect(
      detectAll(`${title}霜行。`, duplicate).filter((item) => item.code === 'R-C-07'),
    ).toHaveLength(1)
  })

  it('章卡短语匹配：空短语、短短语、四字窗口与双字覆盖率', () => {
    expect(matchesPlanPhrase('正文', '，。')).toBe(false)
    expect(matchesPlanPhrase('他找到账本', '账本')).toBe(true)
    expect(matchesPlanPhrase('他找到账本', '密钥')).toBe(false)
    expect(matchesPlanPhrase('甲乙xx丙丁xx戊己', '甲乙丙丁戊己')).toBe(true)
    expect(matchesPlanPhrase('完全无关的文字', '甲乙丙丁戊己')).toBe(false)
  })

  it('R-C-04 支持阿拉伯数字、百位中文数字、未登记能力与越界/跳过分支', () => {
    const arabic = { ledger: { powers: [{ owner: '沈砚', name: '天雷诀', level: '2阶' }] } }
    expect(codes(`${title}天雷诀突破到3阶。`, arabic).has('R-C-04')).toBe(true)
    expect(codes(`${title}天雷诀运转到一百零一阶。`, arabic).has('R-C-04')).toBe(true)
    expect(codes(`${title}天雷诀突破到2阶。`, arabic).has('R-C-04')).toBe(false)
    const unparsable = { ledger: { powers: [{ owner: '沈砚', name: '天雷诀', level: '无等级' }] } }
    expect(codes(`${title}天雷诀突破到3阶。`, unparsable).has('R-C-04')).toBe(false)
    const unknown = {
      ledger: { powers: [{ owner: '沈砚', name: '天雷诀', level: '一阶' }] },
    }
    expect(detectAll(`${title}他施展了玄冰诀。`, unknown)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'R-C-04', message: '未登记能力：玄冰诀' }),
      ]),
    )
    // 句中出现已登记能力名时整句跳过，不误报其他能力为未登记。
    expect(
      detectAll(`${title}他催动天雷诀与玄冰诀。`, unknown).some(
        (item) => item.code === 'R-C-04' && item.message.includes('未登记能力'),
      ),
    ).toBe(false)
    // 没有能力条目时不启用未登记能力扫描。
    expect(codes(`${title}他施展了玄冰诀。`, { ledger: { powers: [] } }).has('R-C-04')).toBe(false)
  })

  it('R-C-03 字段漂移覆盖年龄中文数字、身份与通用字段', () => {
    const age = { ledger: { entities: [{ name: '沈潮生', locked: { age: '三十岁' } }] } }
    expect(codes(`${title}三十岁的沈潮生进门。`, age).has('R-C-03')).toBe(false)
    expect(codes(`${title}沈潮生今年三十一岁。`, age).has('R-C-03')).toBe(true)
    expect(codes(`${title}沈潮生站在三十岁的门口。`, age).has('R-C-03')).toBe(false)
    expect(codes(`${title}沈潮生进门。邻居今年二十岁。`, age).has('R-C-03')).toBe(false)
    // locked 年龄无法解析时跳过，不误判。
    const vagueAge = { ledger: { entities: [{ name: '沈潮生', locked: { age: '年长' } }] } }
    expect(codes(`${title}沈潮生今年二十岁。`, vagueAge).has('R-C-03')).toBe(false)

    const identity = { ledger: { entities: [{ name: '沈潮生', locked: { identity: '公证人' } }] } }
    expect(codes(`${title}沈潮生身份不是公证人。`, identity).has('R-C-03')).toBe(true)
    expect(codes(`${title}沈潮生的真实身份是公证人。`, identity).has('R-C-03')).toBe(false)
    expect(codes(`${title}沈潮生身份是巡夜人。`, identity).has('R-C-03')).toBe(true)
    expect(codes(`${title}沈潮生走进门。`, identity).has('R-C-03')).toBe(false)

    const generic = { ledger: { entities: [{ name: '沈潮生', locked: { weapon: '黑伞' } }] } }
    expect(codes(`${title}沈潮生 weapon 不是黑伞。`, generic).has('R-C-03')).toBe(true)
    expect(codes(`${title}沈潮生拿着黑伞。`, generic).has('R-C-03')).toBe(false)
    // 过短或过长的锁定值不作为逐字漂移依据。
    const shortLock = { ledger: { entities: [{ name: '沈潮生', locked: { eye: '眼' } }] } }
    expect(codes(`${title}沈潮生右眼有疤。`, shortLock).has('R-C-03')).toBe(false)
  })

  it('R-C-06 支持时刻与日期比较，非法时间跳过', () => {
    const regression = (previous: string, current: string) =>
      codes(`${title}正文。`, {
        ledger: {
          timeline: [
            { chapterNo: 1, storyTime: previous },
            { chapterNo: 2, storyTime: current },
          ],
        },
      }).has('R-C-06')
    expect(regression('10:00', '09:30')).toBe(true)
    expect(regression('09:30', '10:00')).toBe(false)
    expect(regression('25:00', '09:30')).toBe(false)
    expect(regression('2026-12-27T10:00:00Z', '2026-12-26T10:00:00Z')).toBe(true)
    expect(regression('2026-12-26T10:00:00Z', '2026-12-27T10:00:00Z')).toBe(false)
    expect(regression('2026-99-99', '2026-12-27')).toBe(false)
    expect(regression('', '10:00')).toBe(false)
    expect(regression('1.5', '1.1')).toBe(true)
    expect(
      codes(`${title}正文。`, {
        ledger: {
          timeline: [
            { chapterNo: 1, storyTime: '08:00', location: '东区', cast: ['沈砚'] },
            { chapterNo: 1, storyTime: '08:00', location: '西区', cast: ['沈砚'] },
          ],
        },
      }).has('R-C-05'),
    ).toBe(true)
    expect(
      codes(`${title}正文。`, {
        ledger: {
          timeline: [
            { chapterNo: 1, storyTime: '', location: '东区', cast: ['沈砚'] },
            { chapterNo: 1, storyTime: '', location: '西区', cast: ['沈砚'] },
          ],
        },
      }).has('R-C-05'),
    ).toBe(false)
  })

  it('R-X-06 仅命中具体性/暴力词组，不因泛泛提及未成年人误报', () => {
    expect(codes(`${title}未成年人也在场，气氛紧张。`).has('R-X-06')).toBe(false)
    expect(codes(`${title}未成年人遭受暴力描写。`).has('R-X-06')).toBe(true)
  })

  it('R-C-11 不把“他低声说道”误判未登记人名，并支持四字姓名', () => {
    const context: DetectionContext = { ledger: { entities: [{ name: '沈砚' }] } }
    expect(codes(`${title}沈砚推开门。\n\n他低声说道：“走。”`, context).has('R-C-11')).toBe(false)
    expect(codes(`${title}沈砚低声道：“走。”`, context).has('R-C-11')).toBe(false)
    expect(codes(`${title}欧阳娜娜说道：“走。”`, context).has('R-C-11')).toBe(true)
  })

  it('R-C-07 只按每次出现所在分句判断否定/状态，不因全文任一处否定豁免', () => {
    const context: DetectionContext = {
      ledger: { items: [{ name: '断剑', state: 'destroyed' }] },
    }
    expect(codes(`${title}断剑早已销毁。可是此刻他又握着断剑。`, context).has('R-C-07')).toBe(true)
    expect(codes(`${title}他无奈地握紧断剑。`, context).has('R-C-07')).toBe(true)
    expect(codes(`${title}盒子里没有断剑。`, context).has('R-C-07')).toBe(false)
  })

  it('R-C-03 单纯提及对侧眼睛动作不判漂移，属性断言才判', () => {
    const context: DetectionContext = {
      ledger: {
        entities: [{ name: '独眼婶', status: 'active', locked: { eye: '左眼有白色翳' } }],
      },
    }
    expect(codes(`${title}独眼婶的右眼瞥了他一眼。`, context).has('R-C-03')).toBe(false)
    expect(codes(`${title}独眼婶的右眼蒙着白翳。`, context).has('R-C-03')).toBe(true)
  })

  it('R-C-04 不把其他单位/他人等级误算为能力越界', () => {
    const context: DetectionContext = {
      ledger: { powers: [{ owner: '他', name: '火球术', level: '一阶' }] },
    }
    expect(codes(`${title}他施展火球术击退二级妖兽。`, context).has('R-C-04')).toBe(false)
    expect(codes(`${title}他施展火球术击退二阶妖兽。`, context).has('R-C-04')).toBe(false)
    expect(codes(`${title}火球术突破到二阶。`, context).has('R-C-04')).toBe(true)
  })

  it('R-L-11 第一人称与同一位第三人称主语交替不误判，跨场景重置', () => {
    const onlyHim = `${title}我推开门。\n\n他坐在桌边。\n\n我走过去。\n\n他抬起头。`
    expect(codes(onlyHim).has('R-L-11')).toBe(false)
    const separated = `${title}我走进码头。\n\n他抬起头。\n\n……\n\n我后退一步。\n\n她笑了。`
    expect(codes(separated).has('R-L-11')).toBe(false)
  })

  it('R-P-11 校验 POV 戏份占比并跳过视角描述词', () => {
    const descriptor = codes(`${title}雾很浓。码头很安静。`, {
      plan: { pov: '第三人称限制视角' },
    })
    expect(descriptor.has('R-P-11')).toBe(false)
    const lowShare = `${title}沈砚来了。\n\n雾很浓。\n\n码头很安静。\n\n灯火昏黄。\n\n风声很大。\n\n潮水退了。`
    expect(codes(lowShare, { plan: { pov: '沈砚' } }).has('R-P-11')).toBe(true)
    const highShare = `${title}沈砚推开门。\n\n他走进码头。\n\n她抬头看雾。\n\n沈砚停下脚步。`
    expect(codes(highShare, { plan: { pov: '沈砚' } }).has('R-P-11')).toBe(false)
  })

  it('R-P-10 有情绪起伏的段落不误报平坦，全无情绪仍命中', () => {
    const varied = `${title}他慢慢把桌上的东西全推到地上，终于怒不可遏。\n\n她笑了。\n\n他坐下来。`
    expect(codes(varied).has('R-P-10')).toBe(false)
    expect(codes(`${title}甲。乙。丙。`).has('R-P-10')).toBe(true)
  })

  it('R-F-07 识别 CRLF 连续空行，单空行不误报', () => {
    expect(codes(`${title}甲\r\n\r\n\r\n乙`).has('R-F-07')).toBe(true)
    expect(codes(`${title}甲\r\n\r\n乙`).has('R-F-07')).toBe(false)
  })

  it('干净文本不产生 blocking', () => {
    const text =
      '# 第1章 雾\n\n雾把码头吃掉了，连灯都只剩一团黄。\n\n……\n\n沈砚往前走，他必须找到账本，却听见身后有人喊他。'
    const findings = detectAll(text, { chapterNo: 1, plan: { pov: '沈砚' } })
    expect(findings.filter((finding) => finding.severity === 'blocking')).toEqual([])
  })
})
