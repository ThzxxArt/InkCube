import { describe, expect, it } from 'vitest'
import type { PluginManifest, UiSlot } from '@inkcube/contract'
import { evaluatePluginGates, type PluginGateDefinition } from '@inkcube/engine'
import type { PluginContext, ToolDefinition, UiContribution } from '@inkcube/sdk'
import proseRadar, {
  analyzeProse,
  buildProseRadarGate,
  buildProseRadarTool,
  countGraphemes,
  detectRepeats,
  detectTics,
  dialogueChars,
  readConfig,
  splitParagraphs,
  splitSentences,
} from '../../plugins/ink-prose-radar/src/index.js'

interface Captured {
  slot: UiSlot
  contribution: UiContribution
}

function captureContext(config: unknown): {
  ctx: PluginContext
  ui: Captured[]
  gates: Array<Record<string, unknown>>
  tools: ToolDefinition[]
} {
  const ui: Captured[] = []
  const gates: Array<Record<string, unknown>> = []
  const tools: ToolDefinition[] = []
  const ctx = {
    pluginId: 'ink-plugin-prose-radar',
    manifest: {} as PluginManifest,
    permissions: [],
    fs: {
      readFile: async () => '',
      writeFile: async () => undefined,
    },
    net: { fetchText: async () => '' },
    secrets: { get: () => ({ ref: 'keychain://test', redacted: true as const }) },
    pluginConfig: config,
    effect: () => undefined,
    log: () => undefined,
    registerTool: (tool: ToolDefinition) => {
      tools.push(tool)
    },
    registerAgent: () => undefined,
    registerGate: (gate: Record<string, unknown>) => {
      gates.push(gate)
    },
    registerStage: () => undefined,
    registerUi: (slot: UiSlot, contribution: UiContribution) => {
      ui.push({ slot, contribution })
    },
    invokeTool: async () => ({ ok: true }),
  }
  return { ctx: ctx as unknown as PluginContext, ui, gates, tools }
}

const messy = `# 第1章 雨夜

他站在码头边，看着远处那艘已经熄灯的货船，心里反复想着下午在仓库里看到的那本账册和沈砚说过的话，突然觉得整件事并没有表面上那么简单。雨水顺着屋檐落下来，打在生锈的铁皮上，发出细碎的声响；他想起三年前父亲离开时也是这样的天气，想起母亲把那只旧木箱锁进柜子时没有回头，想起自己第一次拿到仓库钥匙的那个下午，阳光从高窗照进来，灰尘在半空里慢慢飘，像一群不肯落地的飞虫，而账册上那个被裁掉的缺口，正对着他此刻站的位置。

雨下得很大。

他没有动。

远处传来汽笛声。

突然，一道闪电划过天空。

突然，仓库的灯灭了。

突然，有人在他身后喊了一声。

他缓缓转过身，微微皱起眉头，淡淡地看了一眼，又轻轻把手放回口袋。

“你终于来了。”沈砚说。

“我一直在等你。”他说。

“账本呢？”她问。

“在这里。”他答。

“为什么不早点给我？”她又问。

“因为我不确定。”他说。

他深吸一口气，嘴角勾起一抹笑，眼神复杂，心中一凛，不由自主地后退半步。对于这样的局面来说，他并没有太多选择，在等待的过程中，他已经想过很多种可能。

他下意识地后退半步。

他下意识地后退半步。

他下意识地后退半步。

他推开门，走进雨里。`

const longText = `# 第3章 长夜

他沿着铁轨一直往前走，脚下的碎石在夜里发出细碎的响声，远处的信号灯每隔几秒就亮一次，把整片荒草照得忽明忽暗，而他始终没有回头去看身后那辆停在路边的旧卡车，因为他知道车上的人正在等他先做出选择。风从北边吹过来，带着河水的腥气，也带着某种说不清的铁锈味，他把衣领竖起来，手指在口袋里摸到那枚已经磨得发亮的铜钥匙，铜钥匙的边缘有一道很深的缺口，那是父亲当年用钳子硬生生剪出来的记号。他想起父亲把这枚钥匙交给他时没有说一句话，只把他的手按在桌面上，让他记住钥匙的重量，也记住这把钥匙能打开的那扇门后面究竟藏着什么。他走了很久，久到身后的卡车灯已经看不见，久到铁轨两侧的荒草高过膝盖，久到月亮从云层后面完全露出来，把整条路照成一条发白的带子。

仓库的门没有锁，门轴却涩得厉害，他用力推了三次才推开一条勉强能侧身进去的缝，缝里涌出来的不是霉味，而是一股干燥的、像旧纸被太阳晒过之后留下的热气。他站在门口没有立刻进去，先让眼睛适应黑暗，再把手电筒从包里取出来，光圈扫过一排排货架，最后停在最里面那只没有标签的木箱上。木箱的盖子裂了一道缝，缝里夹着半张发黄的纸，纸上的字被水浸过，只剩下几个模糊的数字和一串他看不懂的符号。他把手电筒夹在腋下，腾出两只手去搬箱子，箱子比想象中沉，底部像是压着一层铁板，他试了两次都没能把它挪动半分，只好蹲下来沿着箱角一点点摸，终于在靠墙的一侧摸到一枚凸起的铆钉。

他知道自己应该马上离开，也知道只要再往前走一步，就再也没有回头的余地，可是那只木箱像一块磁石，把他的目光和脚步一起吸过去。他蹲下来，把铜钥匙插进锁孔，锁芯里传来一声很轻的响动，像有人在他耳边叹了一口气，又像很远的地方有一扇门同时被推开。箱盖抬起的一瞬间，灰尘在光柱里翻涌，他看见最上面放着一本没有封皮的账册，账册旁边是一张黑白照片，照片背面写着一个他从未听过的名字。他伸手去拿照片，指尖碰到纸面时才发现那张纸是湿的，像是刚从水里捞出来，又像是这间仓库本身在出汗。他抬头看了一眼屋顶，屋顶的裂缝里漏下几缕月光，月光落在账册上，把那些密密麻麻的名字照得清清楚楚。

照片上的女人站在一座桥前，桥下的水很急，女人的手里抱着一只很小的木盒，木盒上刻着和他手中铜钥匙一模一样的缺口。他把照片翻过来，又翻回去，指尖在名字上停了很久，直到手电筒的光开始发暗，才听见身后传来脚步声。脚步声很慢，每一步都踩在他刚刚走过的碎石上，他没有回头，只把账册塞进怀里，手掌按在箱盖上，等着那个人先开口。来人没有说话，只把一件带着雨水的外套搭在他肩上，然后退后两步，像是给他留出足够的时间，也像是给自己留出足够的距离。`

const clean = `# 第2章 归来

沈砚把伞收起来，靠在门边。屋里没有开灯，只有灶台上的一盏小灯还亮着。她听见里屋有人咳嗽，便把脚步放轻，沿着墙根走过去。

“回来了？”老人问。

“回来了。”她把药包放在桌上，又补了一句，“码头封了，船明天才开。”

老人没有接话，只把碗往她面前推了推。碗里是半碗温着的粥，上面浮着几粒葱花。她坐下来，慢慢喝完，才把今天在仓库里看见的账册拿出来。

“第三页少了半张。”她说，“不是撕的，是有人用刀片裁走的。”

老人抬起眼，目光在她脸上停了一会儿，又落回那本账册。窗外的雨声渐渐小了，屋檐下却还在滴水，一声接一声，像有人在数着什么。

“明天去找老周。”老人说，“他知道这本账以前经谁的手。”

她点头，把账册收进怀里。临走前，她回头看了一眼桌上的空碗，忽然想起十年前母亲也是这样把碗推到她面前。她没有说话，推门走进雨里。`

describe('文风雷达 · 配置与基础工具', () => {
  it('清单配置有边界，非法值回退默认', () => {
    expect(readConfig(undefined)).toMatchObject({
      maxChars: 50_000,
      topRepeats: 8,
      sensitivity: 'standard',
      gateEnabled: true,
      extraPhrases: [],
    })
    expect(
      readConfig({
        maxChars: 1,
        topRepeats: 99,
        sensitivity: 'extreme',
        gateEnabled: false,
        extraPhrases: [' 代写 ', '代写', 'x', 123, '这是一个超过二十个字符上限的关注词请忽略掉'],
      }),
    ).toMatchObject({
      maxChars: 50_000,
      topRepeats: 8,
      sensitivity: 'standard',
      gateEnabled: false,
      extraPhrases: ['代写'],
    })
    expect(readConfig({ sensitivity: 'strict', maxChars: 50_000 }).sensitivity).toBe('strict')
  })

  it('字数、段落、句子拆分与宿主口径同量级', () => {
    const text = '# 标题\n\n第一段。第二句！\n\n第二段……\n\n***\n\n第三段？'
    expect(countGraphemes('你好，世界')).toBe(5)
    expect(splitParagraphs(text)).toEqual(['第一段。第二句！', '第二段……', '第三段？'])
    expect(splitSentences(text)).toEqual(['第一段', '第二句', '第二段……', '第三段'])
  })

  it('工具拒绝空文本、非字符串与超长文本', async () => {
    const tool = buildProseRadarTool({ maxChars: 20_000 })
    expect(tool.validate?.({ text: '' })).toBe(false)
    expect(tool.validate?.({ text: 123 })).toBe(false)
    expect(tool.validate?.(null)).toBe(false)
    expect(tool.validate?.({ text: '字'.repeat(20_001) })).toBe(false)
    expect(tool.validate?.({ text: '正常文本' })).toBe(true)

    const result = await tool.handler(
      { text: '他走进屋，看见桌上放着一封信。' },
      {
        projectId: 'p1',
        traceId: 't1',
      },
    )
    expect(result.ok).toBe(true)
    expect(result.render).toContain('分')
    expect(result.value).toMatchObject({ chars: expect.any(Number), score: expect.any(Number) })
  })

  it('结果确定性：同一文本重复分析完全一致', () => {
    const config = readConfig()
    expect(analyzeProse(messy, config)).toEqual(analyzeProse(messy, config))
  })
})

describe('文风雷达 · 分析结果', () => {
  it('识别长句、段落墙、重复短语、口水词与弱钩子', () => {
    const config = readConfig({ sensitivity: 'strict' })
    const result = analyzeProse(messy, config)
    const codes = result.warnings.map((warning) => warning.code)
    expect(codes).toContain('RHY-06')
    expect(codes).toContain('RHY-07')
    expect(codes).toContain('RHY-08')
    expect(result.repeats.length).toBeGreaterThan(0)
    expect(result.repeats[0]?.count).toBeGreaterThanOrEqual(3)
    expect(result.tics.some((item) => item.word === '突然')).toBe(true)
    expect(result.score).toBeLessThan(80)
    expect(result.summary).toContain('分')
    expect(result.dialogueRatio).toBeGreaterThan(0)

    const long = analyzeProse(longText, config)
    const longCodes = long.warnings.map((warning) => warning.code)
    expect(longCodes).toContain('RHY-01')
    expect(longCodes).toContain('RHY-03')
    expect(longCodes).toContain('RHY-09')
    expect(long.paragraph.max).toBeGreaterThan(260)
    expect(long.sentence.avg).toBeGreaterThan(42)
  })

  it('干净文本不产生风险提示并保持高分', () => {
    const result = analyzeProse(clean, readConfig())
    expect(result.warnings.filter((warning) => warning.severity !== 'info')).toEqual([])
    expect(result.score).toBeGreaterThanOrEqual(85)
    expect(result.repeats).toEqual([])
  })

  it('超长输入按 maxChars 截断，重复短语不会跨句拼接', () => {
    const config = readConfig({ maxChars: 20_000 })
    const result = analyzeProse('字'.repeat(25_000), config)
    expect(result.inputChars).toBe(25_000)
    expect(result.chars).toBe(20_000)
    expect(result.truncated).toBe(true)

    const repeats = detectRepeats('他推开门。他推开门。他推开门。', readConfig())
    expect(repeats).toEqual([])
    expect(splitSentences('他推开门。他推开门。')).toHaveLength(2)
  })

  it('超长对话独白也计入对话占比，不会被 500 字上限截断', () => {
    const longMonologue = `“${'字'.repeat(600)}”`
    const result = analyzeProse(longMonologue, readConfig())
    expect(result.dialogueChars).toBe(600)
    expect(result.dialogueRatio).toBeGreaterThan(0.9)
    expect(dialogueChars('「短」和『长』')).toBe(2)
    expect(dialogueChars('“未闭合')).toBe(0)
    expect(dialogueChars('"Hello"')).toBe(5)
  })

  it('口水词阈值随 sensitivity 收紧或放宽', () => {
    const text = '他突然停下。他突然回头。他突然笑了。他突然走了。'
    const relaxed = detectTics(text, countGraphemes(text), readConfig({ sensitivity: 'relaxed' }))
    const strict = detectTics(text, countGraphemes(text), readConfig({ sensitivity: 'strict' }))
    expect(relaxed).toEqual([])
    expect(strict.some((item) => item.word === '突然')).toBe(true)
  })
})

describe('文风雷达 · 门控与贡献点', () => {
  it('注册 XG 门控、工具、质量列与视图', async () => {
    const capture = captureContext({ sensitivity: 'strict', extraPhrases: ['代写'] })
    await proseRadar.apply(capture.ctx, { sensitivity: 'strict', extraPhrases: ['代写'] })
    expect(capture.gates[0]?.id).toBe('XG-prose-radar')
    expect(capture.tools[0]?.name).toBe('prose.radar')
    expect(capture.ui.map((entry) => entry.slot).sort()).toEqual(['quality.column', 'stage.views'])
    const view = capture.ui.find((entry) => entry.contribution.id === 'prose-radar-view')
    expect(view?.contribution.data).toMatchObject({
      panel: 'prose-radar',
      tool: 'prose.radar',
      gate: 'XG-prose-radar',
      sensitivity: 'strict',
    })
  })

  it('门控规则全部 advisory，追加关注词生成独立规则', () => {
    const { gate } = buildProseRadarGate({ extraPhrases: ['代写', '<script>'] })
    expect(gate.rules?.length).toBe(7)
    expect(gate.rules?.every((rule) => rule.severity === 'advisory')).toBe(true)
    expect(gate.rules?.at(-1)).toMatchObject({
      code: 'PHR-07',
      message: '命中作者关注词',
    })
    expect(gate.rules?.at(-1)?.pattern).toContain('<script>')
    expect(gate.appliesTo).toEqual(['P3', 'P5'])
  })

  it('gateEnabled=false 时只保留手动工具，不注册规则', () => {
    const { gate } = buildProseRadarGate({ gateEnabled: false })
    expect(gate.rules).toEqual([])
  })

  it('gateEnabled=false 时不注册空门控，但工具与视图仍在', async () => {
    const capture = captureContext({ gateEnabled: false })
    await proseRadar.apply(capture.ctx, { gateEnabled: false })
    expect(capture.gates).toEqual([])
    expect(capture.tools.map((tool) => tool.name)).toEqual(['prose.radar'])
    expect(capture.ui.map((entry) => entry.contribution.id)).toContain('prose-radar-view')
  })

  it('关注词再多也不会生成超过门控正则上限的失效规则', () => {
    const extraPhrases = Array.from({ length: 30 }, (_, index) => `关注词${index}号很长的占位内容`)
    const { gate } = buildProseRadarGate({ extraPhrases })
    const rule = gate.rules?.at(-1)
    expect(rule?.code).toBe('PHR-07')
    expect((rule?.pattern ?? '').length).toBeLessThanOrEqual(400)
    expect(rule?.pattern).toContain('关注词0号')
  })

  it('XG 门控按 overuse 阈值产生 advisory finding', () => {
    const { gate } = buildProseRadarGate({ sensitivity: 'strict' })
    const text =
      '他突然停下。他突然回头。他突然笑了。他突然走了。他突然坐下。他突然起身。' +
      '他缓缓抬头，微微皱眉，淡淡开口，轻轻叹气，缓缓起身，微微点头，淡淡一笑，轻轻摇头。'
    const findings = evaluatePluginGates({
      stage: 'P3',
      chapterNo: 1,
      text,
      externalGates: [gate as unknown as PluginGateDefinition],
    })
    const codes = findings.map((finding) => finding.code)
    expect(codes).toContain('PHR-01')
    expect(codes).toContain('PHR-02')
    expect(findings.every((finding) => finding.severity === 'advisory')).toBe(true)
  })
})
