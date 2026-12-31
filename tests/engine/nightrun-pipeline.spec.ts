import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { countChars, SCORE_DIMENSIONS } from '@inkcube/domain'
import {
  applyStyleSeverity,
  NightChapterPipeline,
  NightRunService,
  WorkspaceService,
  parseReview,
  parseSemantic,
  sanitizeGeneratedMarkdown,
  type NightModel,
} from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

const QUOTE = '雾把码头吃掉了，连灯都只剩一团黄。'
const DRAFT = `# 第1章 雾

${[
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
].join('\n\n')}`

const plan = {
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
}

const review = {
  scores: Object.fromEntries(SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max])),
  issues: [],
  proofs: [
    { kind: 'opening', quote: QUOTE },
    { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
    { kind: 'ending', quote: '账本最后一页写着他自己的名字，竟然是他自己。' },
  ],
  styleReview: {
    verdict: 'aligned',
    summary: '冷硬悬疑风格贴合：短句、物证与试探性对话保持克制。',
  },
}

const semantic = {
  semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
    id,
    pass: true,
    note: '',
    quote: QUOTE,
  })),
}
const ledgerDelta = {
  delta: [
    {
      op: 'entity.upsert',
      kind: '人物',
      name: '沈砚',
      aliases: ['阿砚'],
      summary: '主角',
      locked: '左眼有疤',
    },
    { op: 'timeline.add', storyTime: '雾港夜', summary: '沈砚拿到账本' },
  ],
}

const summary = {
  summary: {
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
  handoff: { nextChapter: 2, openThreads: [], notes: '继续追踪账本' },
}

function fakeModel(overrides: Record<string, unknown> = {}): NightModel {
  return {
    async complete(request) {
      const payload =
        overrides[request.purpose] ??
        (
          {
            plan,
            draft: DRAFT,
            revise: DRAFT,
            review,
            summary,
            semantic,
            ledger: ledgerDelta,
          } as Record<string, unknown>
        )[request.purpose]
      return {
        text: typeof payload === 'string' ? payload : JSON.stringify(payload),
        costCents: 7,
        tokensIn: 100,
        tokensOut: 50,
      }
    },
  }
}

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  const project = service.create({
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 10,
    wordsMin: 10,
    wordsMax: 2000,
    budgetCents: 3000,
    rootPath: root,
  })
  return { service, root, project }
}

describe('night chapter pipeline', () => {
  it('正文清洗去掉全部 Markdown 标签，分割线转成 ……', () => {
    const raw = [
      '# 第1章 雾',
      '**粗体**和*斜体*，还有`代码`。',
      '---',
      '## 小标题',
      '- 列表项',
      '> 引用',
      '[链接](https://example.com) 和 ![图](cover.png)',
      '| 甲 | 乙 |',
      '| --- | --- |',
      '***',
      '结尾。',
    ].join('\n\n')
    const clean = sanitizeGeneratedMarkdown(raw)
    expect(clean).not.toMatch(/\*\*|^#{1,6}\s|^\s*[-+*]\s|^\s*>|`|\[[^\]]+\]\(|^\s*\|/mu)
    expect(clean).not.toContain('---')
    expect(clean).not.toContain('***')
    expect(clean).toContain('……')
    expect(clean).toContain('粗体')
    expect(clean).toContain('链接')
    expect(clean).toContain('甲 乙')
  })

  it('章卡 → 初稿 → 评审 → 摘要 → 门控 → 归档', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const progress: string[] = []
      const outcome = await pipeline.run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel(),
          onProgress: (message) => progress.push(message),
        },
        service.projectSettings(root),
      )
      expect(outcome.gatePass).toBe(true)
      expect(outcome.archived).toBe(true)
      expect(outcome.score).toBeGreaterThanOrEqual(120)
      expect(outcome.rejected).toBe(0)
      expect(outcome.costCents).toBe(28)
      expect(progress).toHaveLength(6)
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(service.readReview(root, 1)).not.toBeNull()
      expect(service.quality(root)[0]?.score).toBe(outcome.score)
      expect(existsSync(join(root, 'plans/ch001.world.yaml'))).toBe(true)
      expect(service.readWorldPlan(root, 1)?.rules).toHaveLength(1)
    } finally {
      service.closeAll()
    }
  })

  it('陈旧 delta 在 syncLedger=false 时按当前正文 hash 重新绑定', async () => {
    const { service, root, project } = setup()
    try {
      service.applyLedgerDelta(root, 1, [], 'stale-subject-hash')
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model: fakeModel() },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      const raw = readFileSync(join(root, 'ledger/ch001.delta.yaml'), 'utf8')
      expect(raw).not.toContain('stale-subject-hash')
      expect(raw).toContain(service.readChapter(root, 1).contentHash ?? '')
    } finally {
      service.closeAll()
    }
  })

  it('P8 摘要缺少到期伏笔编号时触发一次修复并继续归档', async () => {
    const { service, root, project } = setup()
    const base = fakeModel()
    let summaryCalls = 0
    const model: NightModel = {
      async complete(request) {
        if (request.purpose !== 'summary') return base.complete(request)
        summaryCalls += 1
        if (summaryCalls === 1) return base.complete(request)
        return {
          text: JSON.stringify({
            summary: { ...summary.summary, 伏笔动作: 'FS-009 本章回收' },
            handoff: summary.handoff,
          }),
          costCents: 7,
          tokensIn: 100,
          tokensOut: 50,
        }
      },
    }
    try {
      service.saveForeshadow(root, {
        code: 'FS-009',
        title: '到期伏笔',
        state: 'planted',
        plantedChapter: 1,
        plannedPayoff: 1,
      })
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model },
        service.projectSettings(root),
      )
      expect(summaryCalls).toBe(2)
      expect(outcome.archived).toBe(true)
      expect(String(service.readSummary(root, 1)?.summary?.伏笔动作)).toContain('FS-009')
    } finally {
      service.closeAll()
    }
  })

  it('P4 首次 JSON 缺字段时执行一次结构修复，修复成功后继续归档', async () => {
    const { service, root, project } = setup()
    const base = fakeModel()
    const reviewPrompts: string[] = []
    const reviewThinking: Array<string | undefined> = []
    let reviewCalls = 0
    const model: NightModel = {
      async complete(request) {
        if (request.purpose !== 'review') return base.complete(request)
        reviewPrompts.push(request.prompt)
        reviewThinking.push(request.thinking?.mode)
        reviewCalls += 1
        if (reviewCalls === 1) {
          return { text: '{"scores":{},"issues":[]}', costCents: 7, tokensIn: 100, tokensOut: 50 }
        }
        return base.complete(request)
      },
    }
    try {
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      expect(outcome.costCents).toBe(35)
      expect(reviewCalls).toBe(2)
      expect(reviewPrompts[1]).toContain('结构化输出修复')
      expect(reviewPrompts[1]).toContain('缺维度 R-W-01')
      // 首次评审不覆盖思考设置；修复调用必须关闭思考。
      expect(reviewThinking[0]).toBeUndefined()
      expect(reviewThinking[1]).toBe('off')
    } finally {
      service.closeAll()
    }
  })

  it('模型缩窄章卡字数区间时，自动生成章卡仍跟随项目设置', async () => {
    const { service, root, project } = setup()
    try {
      await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel({ plan: { ...plan, wordTarget: { min: 500, max: 1000 } } }),
        },
        service.projectSettings(root),
      )
      const saved = service.readChapterPlan(root, 1)
      expect(saved?.wordTarget).toEqual({ min: 10, max: 2000 })
      expect(saved?.wordTargetSource).toBe('project')
    } finally {
      service.closeAll()
    }
  })

  it('P0–P9 每个阶段都有结构化运行/完成事件', async () => {
    const { service, root, project } = setup()
    try {
      const events: Array<{ stage: string; status: string; message?: string }> = []
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel(),
          onStage: (event) => events.push(event),
        },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      const passed = new Set(
        events.filter((event) => event.status === 'passed').map((event) => event.stage),
      )
      expect([...passed]).toEqual(
        expect.arrayContaining(['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']),
      )
      for (const stage of ['P0', 'P1', 'P2', 'P3', 'P4', 'P6', 'P7', 'P8', 'P9']) {
        const running = events.findIndex(
          (event) => event.stage === stage && event.status === 'running',
        )
        const done = events.findIndex((event) => event.stage === stage && event.status === 'passed')
        expect(running, `${stage} 应先 running`).toBeGreaterThanOrEqual(0)
        expect(done, `${stage} 应再 passed`).toBeGreaterThan(running)
      }
      expect(
        events.find((event) => event.stage === 'P5' && event.status === 'passed')?.message,
      ).toBe('首稿无需修订')
    } finally {
      service.closeAll()
    }
  })

  it('协作式中止在当前阶段落盘后停止，不截断正文', async () => {
    const { service, root, project } = setup()
    try {
      let stop = false
      const events: Array<{ stage: string; status: string }> = []
      const run = new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel(),
          shouldStop: () => stop,
          onStage: (event) => {
            events.push(event)
            if (event.stage === 'P3' && event.status === 'passed') stop = true
          },
        },
        service.projectSettings(root),
      )
      await expect(run).rejects.toMatchObject({ code: 'INK_RUN_CANCELLED' })
      expect(service.readChapter(root, 1).status).toBe('P3')
      expect(service.readChapterPlan(root, 1)).not.toBeNull()
      expect(service.readChapter(root, 1).text.length).toBeGreaterThan(100)
      expect(service.readReview(root, 1)).toBeNull()
      expect(events.some((event) => event.stage === 'P4')).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('夜航连续跑完 2 章，报告与章节状态一致', async () => {
    const { service, root, project } = setup()
    try {
      const cost = service.costService(
        root,
        { projectCents: 3000, chapterCents: 3000, dayCents: 3000 },
        false,
      )
      const night = new NightRunService(cost)
      const pipeline = new NightChapterPipeline(service)
      const report = await night.run(
        {
          chapters: 2,
          startChapter: 1,
          budgetCents: 3000,
          minScore: 90,
          autoRevise: false,
          onError: 'pause',
        },
        async (chapterNo, attempt) =>
          pipeline.run(
            root,
            { project, chapterNo, attempt, model: fakeModel() },
            service.projectSettings(root),
          ),
      )
      expect(report.completed).toBe(2)
      expect(report.skipped).toBe(0)
      expect(report.paused).toBe(false)
      expect(report.records.map((record) => record.chapterNo)).toEqual([1, 2])
      expect(report.records.every((record) => record.status === 'done')).toBe(true)
      expect(report.costCents).toBeGreaterThan(0)
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(service.readChapter(root, 2).status).toBe('done')
      expect(service.nextChapterNo(root)).toBe(3)
    } finally {
      service.closeAll()
    }
  })

  it('夜航遇 G-C 人工闸门挂起，通过后从下一章续跑', async () => {
    const { service, root, project } = setup()
    try {
      service.saveCheckpointSettings(root, { enabled: true, every: 1 })
      const cost = service.costService(
        root,
        { projectCents: 3000, chapterCents: 3000, dayCents: 3000 },
        false,
      )
      const night = new NightRunService(cost)
      const pipeline = new NightChapterPipeline(service)
      const first = await night.run(
        {
          chapters: 2,
          startChapter: 1,
          budgetCents: 500,
          minScore: 90,
          autoRevise: false,
          onError: 'pause',
          shouldPause: () => service.checkpointStatus(root).pending,
          externalPauseReason: () =>
            service.checkpointStatus(root).pending ? 'checkpoint' : undefined,
        },
        async (chapterNo, attempt) =>
          pipeline.run(
            root,
            { project, chapterNo, attempt, model: fakeModel() },
            service.projectSettings(root),
          ),
      )
      expect(first.completed).toBe(1)
      expect(first.paused).toBe(true)
      expect(first.pauseReason).toBe('checkpoint')
      expect(first.records.map((record) => record.chapterNo)).toEqual([1])
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(service.readChapter(root, 2).status).not.toBe('done')
      expect(service.checkpointStatus(root)).toMatchObject({ pending: true, chapterNo: 1 })
      expect(service.nextChapterNo(root)).toBe(2)

      // 闸门未通过前，下一章流水线必须在模型调用前拒绝。
      let calls = 0
      const guarded = fakeModel()
      await expect(
        pipeline.run(
          root,
          {
            project,
            chapterNo: 2,
            attempt: 1,
            model: {
              async complete(request) {
                calls += 1
                return guarded.complete(request)
              },
            },
          },
          service.projectSettings(root),
        ),
      ).rejects.toMatchObject({ code: 'INK_GATE_BLOCKED' })
      expect(calls).toBe(0)

      service.passCheckpoint(root, '已人工抽查第 1 章摘要与交接')
      const resumed = await night.run(
        {
          chapters: 1,
          startChapter: service.nextChapterNo(root),
          budgetCents: 500,
          minScore: 90,
          autoRevise: false,
          onError: 'pause',
          shouldPause: () => service.checkpointStatus(root).pending,
          externalPauseReason: () =>
            service.checkpointStatus(root).pending ? 'checkpoint' : undefined,
        },
        async (chapterNo, attempt) =>
          pipeline.run(
            root,
            { project, chapterNo, attempt, model: fakeModel() },
            service.projectSettings(root),
          ),
      )
      expect(resumed.completed).toBe(1)
      expect(resumed.records.map((record) => record.chapterNo)).toEqual([2])
      expect(resumed.paused).toBe(true)
      expect(resumed.pauseReason).toBe('checkpoint')
      expect(service.readChapter(root, 2).status).toBe('done')
      expect(service.checkpointStatus(root)).toMatchObject({ pending: true, chapterNo: 2 })
      expect(service.nextChapterNo(root)).toBe(3)
    } finally {
      service.closeAll()
    }
  })

  it('章节中断后 nextChapterNo 回到未完成章，重跑不重复前一章', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const first = await pipeline.run(
        root,
        { project, chapterNo: 1, attempt: 1, model: fakeModel() },
        service.projectSettings(root),
      )
      expect(first.archived).toBe(true)
      const firstText = service.readChapter(root, 1).text
      let stop = false
      const interrupted = pipeline.run(
        root,
        {
          project,
          chapterNo: 2,
          attempt: 1,
          model: fakeModel(),
          shouldStop: () => stop,
          onStage: (event) => {
            if (event.stage === 'P3' && event.status === 'passed') stop = true
          },
        },
        service.projectSettings(root),
      )
      await expect(interrupted).rejects.toMatchObject({ code: 'INK_RUN_CANCELLED' })
      expect(service.nextChapterNo(root)).toBe(2)
      expect(service.readChapter(root, 1).text).toBe(firstText)

      const resumed = await pipeline.run(
        root,
        { project, chapterNo: 2, attempt: 1, model: fakeModel() },
        service.projectSettings(root),
      )
      expect(resumed.archived).toBe(true)
      expect(service.readChapter(root, 2).status).toBe('done')
      expect(service.nextChapterNo(root)).toBe(3)
      expect(service.readChapter(root, 3).text).toBe('')
    } finally {
      service.closeAll()
    }
  })

  it('自动修订后的阶段是 P5，不是 P3', async () => {
    const { service, root, project } = setup()
    try {
      service.saveDraft(root, 1, DRAFT)
      let stop = false
      const run = new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 2,
          model: fakeModel(),
          shouldStop: () => stop,
          onStage: (event) => {
            if (event.stage === 'P5' && event.status === 'passed') stop = true
          },
        },
        service.projectSettings(root),
      )
      await expect(run).rejects.toMatchObject({ code: 'INK_RUN_CANCELLED' })
      expect(service.pipelineStatus(root, 1).stage).toBe('P5')
      expect(service.readChapter(root, 1).status).toBe('P5')
    } finally {
      service.closeAll()
    }
  })

  it('严格风格偏差不跳过 P4：先评分，再以 P4 风格结论阻断归档', async () => {
    const { service, root, project } = setup()
    try {
      service.confirmStyle(root, true)
      let reviewCalls = 0
      const base = fakeModel({
        review: {
          ...review,
          styleReview: { verdict: 'deviates', summary: '对白几乎缺失，读者听不到双方试探。' },
          issues: [
            {
              code: 'R-S-02',
              severity: 'advisory',
              message: '对峙段落全用概述，读者听不到沈砚与管事的试探；应改成短问答。',
              anchor: { quote: QUOTE },
            },
          ],
        },
      })
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'review') reviewCalls += 1
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model },
        service.projectSettings(root),
      )
      expect(reviewCalls).toBe(1)
      expect(outcome.scoreAvailable).toBe(true)
      expect(outcome.score).toBeGreaterThan(0)
      expect(outcome.archived).toBe(false)
      expect(outcome.gatePass).toBe(false)
      expect(outcome.blockingCodes).toEqual(expect.arrayContaining(['R-S-02']))
      expect(service.readReview(root, 1)?.total).toBeTypeOf('number')
      expect(service.pipelineStatus(root, 1).stage).toBe('P4')
    } finally {
      service.closeAll()
    }
  })

  it('普通模式下 P4 风格问题只作 advisory，不阻断归档', async () => {
    const { service, root, project } = setup()
    try {
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel({
            review: {
              ...review,
              styleReview: { verdict: 'deviates', summary: '对白偏少，但故事仍成立。' },
              issues: [
                {
                  code: 'R-S-02',
                  severity: 'advisory',
                  message: '对峙段落以概述为主，读者听不到双方试探；可作为风格建议。',
                  anchor: { quote: QUOTE },
                },
              ],
            },
          }),
        },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      expect(outcome.gatePass).toBe(true)
      expect(outcome.blockingCodes).not.toContain('R-S-02')
      expect(service.readReview(root, 1)?.styleReview).toMatchObject({ verdict: 'deviates' })
    } finally {
      service.closeAll()
    }
  })

  it('桌面端全流程：语义 P6 / 账本 P7 / 终审 P8 产物真实落盘', async () => {
    const { service, root, project } = setup()
    try {
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel(),
          semanticCheck: true,
          syncLedger: true,
        },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      expect(outcome.costCents).toBe(42)
      expect(existsSync(join(root, 'checks/ch001.check.yaml'))).toBe(true)
      expect(existsSync(join(root, 'ledger/ch001.delta.yaml'))).toBe(true)
      expect(existsSync(join(root, 'reviews/ch001.final.yaml'))).toBe(true)
      expect(service.entities(root).find((entity) => entity.name === '沈砚')?.locked).toBe(
        '左眼有疤',
      )
      expect(service.readChapter(root, 1).status).toBe('done')
    } finally {
      service.closeAll()
    }
  })

  it('P7 账本 delta 缺 timeline 字段会触发结构修复并继续归档', async () => {
    const { service, root, project } = setup()
    try {
      let ledgerCalls = 0
      let repairPrompt = ''
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose !== 'ledger') return base.complete(request)
          ledgerCalls += 1
          if (ledgerCalls === 1) {
            return {
              text: JSON.stringify({ delta: [{ op: 'timeline.add', location: '第七码头' }] }),
              costCents: 7,
            }
          }
          repairPrompt = request.prompt
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model,
          semanticCheck: true,
          syncLedger: true,
        },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      expect(outcome.costCents).toBe(49)
      expect(ledgerCalls).toBe(2)
      expect(repairPrompt).toContain('timeline.add')
      expect(repairPrompt).toContain('storyTime')
      expect(repairPrompt).toContain('summary')
      const timeline = service.ledgerOverview(root).timeline
      expect(timeline).toHaveLength(1)
      expect(timeline[0]).toMatchObject({ storyTime: '雾港夜', summary: '沈砚拿到账本' })
    } finally {
      service.closeAll()
    }
  })

  it('P7 账本 delta 修复后仍缺字段时拒绝且不写账本', async () => {
    const { service, root, project } = setup()
    try {
      let ledgerCalls = 0
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose !== 'ledger') return base.complete(request)
          ledgerCalls += 1
          return {
            text: JSON.stringify({ delta: [{ op: 'timeline.add', location: '码头' }] }),
            costCents: 7,
          }
        },
      }
      await expect(
        new NightChapterPipeline(service).run(
          root,
          {
            project,
            chapterNo: 1,
            attempt: 1,
            model,
            semanticCheck: true,
            syncLedger: true,
          },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(/timeline\.add 缺 storyTime\/summary/u)
      expect(ledgerCalls).toBe(2)
      expect(service.ledgerOverview(root).timeline).toHaveLength(0)
      expect(service.pipelineStatus(root, 1).stage).not.toBe('P7')
      expect(existsSync(join(root, 'ledger/ch001.delta.yaml'))).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('全流程解析器拒绝非法语义项与账本 delta', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      await expect(
        pipeline.run(
          root,
          {
            project,
            chapterNo: 1,
            attempt: 1,
            model: fakeModel({ semantic: { semantic: [null] } }),
            semanticCheck: true,
          },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        pipeline.run(
          root,
          {
            project,
            chapterNo: 1,
            attempt: 1,
            model: fakeModel({ ledger: { delta: [null] } }),
            semanticCheck: true,
            syncLedger: true,
          },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('语义 / 账本 / 摘要解析器边界全部拒绝', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const base = {
        project,
        chapterNo: 1,
        attempt: 1,
        semanticCheck: true,
        syncLedger: true,
      }
      const semanticCases = [
        { semantic: 'not-array' },
        { semantic: Array.from({ length: 5 }, () => ({})) },
        {
          semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-04'].map((id) => ({
            id,
            pass: true,
          })),
        },
      ]
      for (const semantic of semanticCases) {
        await expect(
          pipeline.run(
            root,
            { ...base, model: fakeModel({ semantic }) },
            service.projectSettings(root),
          ),
        ).rejects.toThrow(InkError)
      }
      const ledgerCases = [{ delta: 'not-array' }, { delta: [{}] }]
      for (const ledger of ledgerCases) {
        await expect(
          pipeline.run(
            root,
            { ...base, model: fakeModel({ ledger }) },
            service.projectSettings(root),
          ),
        ).rejects.toThrow(InkError)
      }
      const summaryCases = [{ summary: {}, handoff: {} }, { summary: summary.summary }]
      for (const summary of summaryCases) {
        await expect(
          pipeline.run(
            root,
            { ...base, model: fakeModel({ summary }) },
            service.projectSettings(root),
          ),
        ).rejects.toThrow(InkError)
      }
    } finally {
      service.closeAll()
    }
  })

  it('P1 世界切片优先复用蓝图与账本，损坏蓝图回退到项目基线', async () => {
    const { service, root, project } = setup()
    try {
      service.saveBlueprintDocument(root, {
        logline: '巡夜人的账本',
        themes: ['身份'],
        worldRules: [{ title: '雾港潮汐', detail: '雾中视觉半径不超过五米' }],
        factions: [],
        characters: [{ name: '沈砚', role: '主角', motivation: '查案' }],
        volumes: [{ title: '第一卷', chapters: 3, arc: '起' }],
        foreshadows: [],
      })
      service.confirmBlueprint(root)
      service.saveEntity(root, {
        kind: '设定规则',
        name: '账本规则',
        aliases: [],
        summary: '名字写入后不可擦除',
      })
      service.saveEntity(root, {
        kind: '地点',
        name: '第七码头',
        aliases: [],
        summary: '常年浓雾',
      })
      const pipeline = new NightChapterPipeline(service)
      const outcome = await pipeline.run(
        root,
        { project, chapterNo: 1, attempt: 1, model: fakeModel() },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      const world = service.readWorldPlan(root, 1) as {
        rules: Array<{ title: string }>
        locations: Array<{ name: string }>
      }
      expect(world.rules.some((rule) => rule.title === '账本规则')).toBe(true)
      expect(world.locations.some((location) => location.name === '第七码头')).toBe(true)
      expect(service.pipelineStatus(root, 1).stage).toBe('done')
    } finally {
      service.closeAll()
    }
  })

  it('P6 语义失败时停在 P6 并保留门控报告', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const outcome = await pipeline.run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel({
            semantic: {
              semantic: semantic.semantic.map((item, index) =>
                index === 0 ? { ...item, pass: false, note: '人物状态冲突' } : item,
              ),
            },
          }),
          semanticCheck: true,
        },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(false)
      expect(outcome.gatePass).toBe(false)
      expect(service.pipelineStatus(root, 1).stage).toBe('P6')
      expect(service.issues(root, 1).some((issue) => issue.code === 'SEM-01')).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('自动修订复用首次生成的章卡，不重新调用 P2', async () => {
    const { service, root, project } = setup()
    try {
      const purposes: string[] = []
      const model: NightModel = {
        async complete(request) {
          purposes.push(request.purpose)
          const payload =
            (
              {
                plan,
                draft: DRAFT,
                revise: DRAFT,
                review,
                summary,
                semantic,
                ledger: ledgerDelta,
              } as Record<string, unknown>
            )[request.purpose] ?? plan
          return {
            text: typeof payload === 'string' ? payload : JSON.stringify(payload),
            costCents: 3,
          }
        },
      }
      const pipeline = new NightChapterPipeline(service)
      const first = await pipeline.run(
        root,
        { project, chapterNo: 1, attempt: 1, model },
        service.projectSettings(root),
      )
      expect(first.archived).toBe(true)
      expect(purposes).toContain('plan')
      expect(service.readChapterPlan(root, 1)?.title).toBe(plan.title)

      // 已归档章只读，自动修订重跑前必须显式重开（P3）；直接重跑必须被拒绝。
      await expect(
        pipeline.run(
          root,
          { project, chapterNo: 1, attempt: 2, model },
          service.projectSettings(root),
        ),
      ).rejects.toMatchObject({ code: 'INK_GATE_BLOCKED' })
      service.transitionStage(root, 1, 'P3', '重新打开验证复用章卡')
      purposes.length = 0
      const second = await pipeline.run(
        root,
        { project, chapterNo: 1, attempt: 2, model },
        service.projectSettings(root),
      )
      expect(second.archived).toBe(true)
      expect(purposes).not.toContain('plan')
      expect(service.readChapterPlan(root, 1)?.title).toBe(plan.title)
    } finally {
      service.closeAll()
    }
  })

  it('已有章卡时跳过 P2 模型调用', async () => {
    const { service, root, project } = setup()
    try {
      const purposes: string[] = []
      const model: NightModel = {
        async complete(request) {
          purposes.push(request.purpose)
          const payload =
            (
              {
                plan,
                draft: DRAFT,
                revise: DRAFT,
                review,
                summary,
                semantic,
                ledger: ledgerDelta,
              } as Record<string, unknown>
            )[request.purpose] ?? plan
          return {
            text: typeof payload === 'string' ? payload : JSON.stringify(payload),
            costCents: 7,
          }
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model, plan },
        service.projectSettings(root),
      )
      expect(purposes).toEqual(['draft', 'review', 'summary'])
      expect(outcome.report.blocking).toEqual([])
      expect(outcome.archived).toBe(true)
      expect(service.readChapterPlan(root, 1)?.title).toBe('雾')
    } finally {
      service.closeAll()
    }
  })

  it('第二章每个角色都拿到前章正文、摘要、账本与详细规则', async () => {
    const { service, root, project } = setup()
    try {
      service.saveDraft(root, 1, DRAFT)
      service.saveSummary(root, 1, summary.summary, summary.handoff)
      const chapterTwoDraft = DRAFT.replace('# 第1章', '# 第2章')
      const requests: Array<{
        purpose: string
        system: string
        prompt: string
        contextMeta?: { included?: Array<{ block: string; kind?: string }> }
      }> = []
      const base = fakeModel({ draft: chapterTwoDraft })
      const capturing: NightModel = {
        async complete(request) {
          requests.push(request)
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 2,
          attempt: 1,
          model: capturing,
          plan,
          semanticCheck: true,
          syncLedger: true,
        },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      const byPurpose = new Map(requests.map((request) => [request.purpose, request]))
      for (const purpose of ['draft', 'review', 'semantic', 'ledger', 'summary']) {
        const request = byPurpose.get(purpose)
        expect(request, `${purpose} 请求缺失`).toBeDefined()
        expect(request!.system).toContain('规则必须按详细要求执行')
        expect(request!.contextMeta?.included?.some((block) => block.block === 'role_rules')).toBe(
          true,
        )
      }
      expect(byPurpose.get('draft')!.system).toContain('N-01')
      expect(byPurpose.get('review')!.system).toContain('N-01')
      expect(byPurpose.get('semantic')!.system).toContain('N-02')
      expect(byPurpose.get('ledger')!.system).toContain('N-16')
      expect(byPurpose.get('summary')!.system).toContain('N-19')
      expect(byPurpose.get('draft')!.system).toContain('R-F-01')
      expect(byPurpose.get('review')!.system).toContain('R-F-01')
      expect(byPurpose.get('semantic')!.system).toContain('R-C-03')
      expect(byPurpose.get('draft')!.prompt).toContain('### previous_text_ch001')
      expect(byPurpose.get('draft')!.prompt).toContain('### summary_ch001')
      expect(byPurpose.get('draft')!.prompt).toContain('### handoff_ch001')
      expect(byPurpose.get('draft')!.prompt).toContain('雾把码头吃掉了')
      expect(byPurpose.get('review')!.prompt).toContain('### current_text')
      expect(byPurpose.get('review')!.prompt).toContain('### previous_text_ch001')
      expect(byPurpose.get('review')!.prompt).toContain('### ledger')
      expect(byPurpose.get('semantic')!.prompt).toContain('### previous_text_ch001')
    } finally {
      service.closeAll()
    }
  })

  it('评价证明失配时门控阻断，保留草稿不归档', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const outcome = await pipeline.run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel({
            review: {
              ...review,
              proofs: [{ kind: 'opening', quote: '这句不在正文里因此无法定位' }],
            },
          }),
        },
        service.projectSettings(root),
      )
      expect(outcome.gatePass).toBe(false)
      expect(outcome.archived).toBe(false)
      expect(outcome.rejected).toBeGreaterThan(0)
      // 评审已执行且证据不成立：阶段停在 P4，等待 P5 定向修订，
      // 不能把已经产生的评审结论伪装成“从未评审”的 P3。
      expect(service.readChapter(root, 1).status).toBe('P4')
      expect(service.pipelineStatus(root, 1).stage).toBe('P4')
    } finally {
      service.closeAll()
    }
  })

  it('非法模型输出与缺字段会抛错', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      await expect(
        pipeline.run(
          root,
          {
            project,
            chapterNo: 1,
            attempt: 1,
            model: fakeModel({ plan: 'not-json' }),
          },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        pipeline.run(
          root,
          {
            project,
            chapterNo: 2,
            attempt: 1,
            model: fakeModel({
              summary: { summary: { 主线推进: '只有一项' }, handoff: {} },
            }),
          },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('第二次尝试带上次评审反馈，并把分数写回 review', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const first = await pipeline.run(
        root,
        { project, chapterNo: 1, attempt: 1, model: fakeModel() },
        service.projectSettings(root),
      )
      expect(first.archived).toBe(true)
      service.transitionStage(root, 1, 'P3', '第二次尝试：重开已归档章')
      const second = await pipeline.run(
        root,
        { project, chapterNo: 1, attempt: 2, model: fakeModel() },
        service.projectSettings(root),
      )
      expect(second.gatePass).toBe(true)
      expect(service.readReview(root, 1)?.total).toBeTypeOf('number')
    } finally {
      service.closeAll()
    }
  })

  it('P4 的 machineOverrides 会进入 P6 门控，放行启发式误报', async () => {
    const { service, root, project } = setup()
    try {
      const badPlan = {
        ...plan,
        goal: '完全不同的主线目标',
        obstacle: '完全不同的阻力',
        hook: '完全不同的章末钩子',
        beats: plan.beats.map((beat, index) => ({
          goal: `虚构节拍${index + 1}`,
          obstacle: `虚构阻力${index + 1}`,
          turn: `虚构转折${index + 1}`,
        })),
      }
      const overrideCodes = ['R-P-03', 'R-P-04', 'R-P-05', 'R-P-08']
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel({
            review: {
              ...review,
              machineOverrides: overrideCodes.map((code) => ({
                code,
                reason: '人工核对正文后确认机检误报',
                quote: QUOTE,
              })),
            },
          }),
          plan: badPlan,
        },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(true)
      expect(outcome.blockingCodes).not.toContain('R-P-03')
      const saved = service.readReview(root, 1)?.machineOverrides as
        Array<{ code: string }> | undefined
      expect(saved?.map((item) => item.code)).toEqual(expect.arrayContaining(overrideCodes))
    } finally {
      service.closeAll()
    }
  })

  it('P3 字数阻断在 P4 前短路，不为一篇必然被拒的稿子支付评审', async () => {
    const { service, root, project } = setup()
    try {
      const settings = {
        ...service.projectSettings(root),
        wordsMin: 9000,
        wordsMax: 9500,
      }
      const longPlan = { ...plan, wordTarget: { min: 9000, max: 9500 } }
      let reviewCalls = 0
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'review') reviewCalls += 1
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model, plan: longPlan },
        settings,
      )
      expect(reviewCalls).toBe(0)
      expect(outcome.scorePassed).toBe(false)
      expect(outcome.scoreAvailable).toBe(false)
      expect(outcome.gatePass).toBe(false)
      expect(outcome.blockingCodes).toContain('R-W-14')
      expect(service.readReview(root, 1)).toBeNull()
      expect(service.issues(root, 1).map((issue) => issue.code)).toContain('R-W-14')
    } finally {
      service.closeAll()
    }
  })

  it('8000 字以上长章最多做 5 轮长度修复，而不是固定 3 轮', async () => {
    const { service, root, project } = setup()
    try {
      const settings = {
        ...service.projectSettings(root),
        wordsMin: 8000,
        wordsMax: 9000,
      }
      const longPlan = { ...plan, wordTarget: { min: 8000, max: 9000 } }
      const progress: string[] = []
      let repairCalls = 0
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft' && request.prompt.includes('length_repair')) {
            repairCalls += 1
            return {
              text: `${DRAFT}\n\n${'补'.repeat(repairCalls * 200)}`,
              costCents: 1,
            }
          }
          return base.complete(request)
        },
      }
      await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model,
          plan: longPlan,
          onProgress: (message) => progress.push(message),
        },
        settings,
      )
      expect(repairCalls).toBe(5)
      expect(progress.some((message) => message.includes('字数/结构修复第 1/5 轮'))).toBe(true)
      expect(progress.some((message) => message.includes('字数/结构修复第 5/5 轮'))).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('300–500 字微章的修复预算不再被 900 token 地板推高', async () => {
    const { service, root, project } = setup()
    try {
      const settings = {
        ...service.projectSettings(root),
        wordsMin: 300,
        wordsMax: 500,
      }
      const longPlan = { ...plan, wordTarget: { min: 300, max: 500 } }
      let repairMaxTokens = 0
      let repairThinkingMode: string | undefined
      let repairThinkingEffort: string | undefined
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft' && request.prompt.includes('length_repair')) {
            repairMaxTokens = request.maxTokens
            repairThinkingMode = request.thinking?.mode
            repairThinkingEffort = request.thinking?.effort
            return { text: `${DRAFT}\n\n补齐一段动作与对话。`, costCents: 1 }
          }
          return base.complete(request)
        },
      }
      await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model, plan: longPlan },
        settings,
      )
      expect(repairMaxTokens).toBeGreaterThan(0)
      expect(repairMaxTokens).toBeLessThanOrEqual(600)
      expect(repairThinkingMode).toBe('on')
      expect(repairThinkingEffort).toBe('low')
    } finally {
      service.closeAll()
    }
  })

  it('用户关闭思考时，字数修复仍保留 low 思考完成压缩', async () => {
    const { service, root, project } = setup()
    try {
      let repairMode: string | undefined
      let repairEffort: string | undefined
      let calls = 0
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft' && request.prompt.includes('length_repair')) {
            calls += 1
            repairMode = request.thinking?.mode
            repairEffort = request.thinking?.effort
            return { text: DRAFT, costCents: 1 }
          }
          return base.complete(request)
        },
      }
      await new NightChapterPipeline(service)
        .run(
          root,
          {
            project,
            chapterNo: 1,
            attempt: 1,
            model,
            plan: { ...plan, wordTarget: { min: 100, max: 120 } },
            thinking: { mode: 'off', effort: 'none', budgetTokens: null, display: 'omitted' },
            shouldStop: () => calls >= 1,
          },
          service.projectSettings(root),
        )
        .catch(() => undefined)
      expect(repairMode).toBe('on')
      expect(repairEffort).toBe('low')
    } finally {
      service.closeAll()
    }
  })

  it('修复稿被截断时不直接放弃，会提高预算继续补完整', async () => {
    const { service, root, project } = setup()
    try {
      const settings = {
        ...service.projectSettings(root),
        wordsMin: 300,
        wordsMax: 500,
      }
      const shortPlan = { ...plan, wordTarget: { min: 300, max: 500 } }
      const repairBudgets: number[] = []
      const base = fakeModel()
      let repairCalls = 0
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft' && request.prompt.includes('length_repair')) {
            repairCalls += 1
            repairBudgets.push(request.maxTokens)
            if (repairCalls === 1) {
              return { text: '# 第1章 雾\n\n雾里有人。他摸', costCents: 1, finishReason: 'length' }
            }
            return { text: DRAFT, costCents: 1, finishReason: 'stop' }
          }
          return base.complete(request)
        },
      }
      await new NightChapterPipeline(service)
        .run(root, { project, chapterNo: 1, attempt: 1, model, plan: shortPlan }, settings)
        .catch(() => undefined)
      expect(repairCalls).toBeGreaterThanOrEqual(2)
      expect(repairBudgets[1]!).toBeGreaterThan(repairBudgets[0]!)
    } finally {
      service.closeAll()
    }
  })

  it('初稿超字数时先做一次长度修复，再进入 P4', async () => {
    const { service, root, project } = setup()
    try {
      const repairedBody = [
        ...Array.from({ length: 12 }, (_, index) => `第${index + 1}段动作有推进。`),
        '……',
      ].join('\n\n')
      const repaired = `# 第1章 雾\n\n${repairedBody}\n`
      const prompts: string[] = []
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft') prompts.push(request.prompt)
          if (request.purpose === 'draft' && request.prompt.includes('### current_text')) {
            return { text: repaired, costCents: 1 }
          }
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service)
        .run(
          root,
          {
            project,
            chapterNo: 1,
            attempt: 1,
            model,
            plan: { ...plan, wordTarget: { min: 100, max: 120 } },
            shouldStop: () => prompts.length >= 2,
          },
          service.projectSettings(root),
        )
        .catch((error: unknown) => error)
      expect(prompts).toHaveLength(2)
      expect(prompts[1]).toContain('字数硬约束')
      expect(outcome).toMatchObject({ code: 'INK_RUN_CANCELLED' })
      const text = service.readChapter(root, 1).text
      expect(countChars(text)).toBeGreaterThanOrEqual(100)
      expect(countChars(text)).toBeLessThanOrEqual(120)
    } finally {
      service.closeAll()
    }
  })

  it('finishReason=length 的半章不会直接进入 P4，会先修复为完整正文', async () => {
    const { service, root, project } = setup()
    try {
      let repairCalls = 0
      let draftCalls = 0
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft' && request.prompt.includes('length_repair')) {
            repairCalls += 1
            return { text: DRAFT, costCents: 1, finishReason: 'stop' }
          }
          if (request.purpose === 'draft') {
            draftCalls += 1
            return { text: '# 第1章 雾\n\n雾里有人。他摸', costCents: 1, finishReason: 'length' }
          }
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model },
        service.projectSettings(root),
      )
      expect(draftCalls).toBe(1)
      expect(repairCalls).toBe(1)
      expect(outcome.archived).toBe(true)
      expect(service.readChapter(root, 1).text).toContain('账本最后一页')
    } finally {
      service.closeAll()
    }
  })

  it('结尾完整的 finishReason=length 正文不再触发补写', async () => {
    const { service, root, project } = setup()
    try {
      let repairCalls = 0
      const base = fakeModel()
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft' && request.prompt.includes('length_repair')) {
            repairCalls += 1
          }
          if (request.purpose === 'draft') {
            return { text: DRAFT, costCents: 1, finishReason: 'length' }
          }
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model },
        service.projectSettings(root),
      )
      expect(repairCalls).toBe(0)
      expect(outcome.archived).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('字数修复轮遇预算硬停止时直接中止，不吞掉异常继续门控', async () => {
    const { service, root, project } = setup()
    try {
      let draftCalls = 0
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft') {
            draftCalls += 1
            if (draftCalls === 1) {
              return { text: '# 第1章 雾\n\n雾里有人。', costCents: 1 }
            }
            throw new InkError('INK_COST_BUDGET_EXCEEDED', '预算耗尽')
          }
          return fakeModel().complete(request)
        },
      }
      await expect(
        new NightChapterPipeline(service).run(
          root,
          { project, chapterNo: 1, attempt: 1, model },
          service.projectSettings(root),
        ),
      ).rejects.toMatchObject({ code: 'INK_COST_BUDGET_EXCEEDED' })
      expect(draftCalls).toBe(2)
    } finally {
      service.closeAll()
    }
  })

  it('连续截断时明确失败，不把半章落盘归档', async () => {
    const { service, root, project } = setup()
    try {
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft') {
            return { text: '# 第1章 雾\n\n雾里有人。他摸', costCents: 1, finishReason: 'length' }
          }
          return fakeModel().complete(request)
        },
      }
      await expect(
        new NightChapterPipeline(service).run(
          root,
          { project, chapterNo: 1, attempt: 1, model },
          service.projectSettings(root),
        ),
      ).rejects.toMatchObject({
        code: 'INK_LLM_OUTPUT_TRUNCATED',
        details: { repairRounds: 6 },
      })
      expect(service.readChapter(root, 1).text).not.toContain('他摸')
    } finally {
      service.closeAll()
    }
  })

  it('段落数超过 80 时先做确定性归并，不再为纯段落数调用模型', async () => {
    const { service, root, project } = setup()
    try {
      const shortPlan = { ...plan, wordTarget: { min: 250, max: 400 } }
      const crowded = `# 第1章 雾\n\n${Array.from({ length: 100 }, () => '短段。').join('\n\n')}`
      let reviewCalls = 0
      let repairCalls = 0
      const base = fakeModel({ draft: crowded })
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'review') reviewCalls += 1
          if (request.purpose === 'draft' && request.prompt.includes('段落数必须回到 12–80')) {
            repairCalls += 1
          }
          return base.complete(request)
        },
      }
      await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model, plan: shortPlan },
        service.projectSettings(root),
      )
      expect(repairCalls).toBe(0)
      expect(reviewCalls).toBe(1)
      const text = service.readChapter(root, 1).text
      expect(countChars(text)).toBeLessThanOrEqual(400)
      expect(text.split(/\n\s*\n/u).filter(Boolean).length).toBeLessThanOrEqual(80)
    } finally {
      service.closeAll()
    }
  })

  it('结构修复不能以把 3000 字压成 300 字为代价', async () => {
    const { service, root, project } = setup()
    try {
      const longPlan = { ...plan, wordTarget: { min: 4000, max: 5000 } }
      const settings = {
        ...service.projectSettings(root),
        wordsMin: 4000,
        wordsMax: 5000,
      }
      const crowded = `# 第1章 雾\n\n${Array.from(
        { length: 100 },
        (_, index) => `第${index + 1}段：${'雾'.repeat(25)}。`,
      ).join('\n\n')}`
      const shrunken = `# 第1章 雾\n\n${Array.from(
        { length: 20 },
        (_, index) => `第${index + 1}段：短。`,
      ).join('\n\n')}`
      let reviewCalls = 0
      const base = fakeModel({ draft: crowded })
      const model: NightModel = {
        async complete(request) {
          if (request.purpose === 'review') reviewCalls += 1
          if (request.prompt.includes('段落数必须回到 12–80')) {
            return { text: shrunken, costCents: 1 }
          }
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model, plan: longPlan },
        settings,
      )
      expect(reviewCalls).toBe(0)
      expect(outcome.scoreAvailable).toBe(false)
      expect(outcome.words).toBeGreaterThanOrEqual(2500)
      expect(outcome.blockingCodes).toContain('R-W-14')
      expect(countChars(service.readChapter(root, 1).text)).toBeGreaterThanOrEqual(2500)
    } finally {
      service.closeAll()
    }
  })

  it('正文首部重复纯文本标题会被清理', async () => {
    const { service, root, project } = setup()
    try {
      const duplicated = `# 第1章 雾\n\n第1章 雾\n\n${DRAFT.split('\n').slice(2).join('\n')}`
      await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model: fakeModel({ draft: duplicated }) },
        service.projectSettings(root),
      )
      const text = service.readChapter(root, 1).text
      expect(text.match(/第1章 雾/gu)).toHaveLength(1)
    } finally {
      service.closeAll()
    }
  })

  it('模型写错章号时首行强制校正为章卡章号', async () => {
    const { service, root, project } = setup()
    try {
      const wrong = DRAFT.replace('# 第1章 雾', '# 第9章 别的标题')
      await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model: fakeModel({ draft: wrong }) },
        service.projectSettings(root),
      )
      const text = service.readChapter(root, 1).text
      expect(text.startsWith('# 第1章 雾')).toBe(true)
      expect(text).not.toContain('# 第9章')
    } finally {
      service.closeAll()
    }
  })

  it('第二次尝试带上次 P6 语义失败项', async () => {
    const { service, root, project } = setup()
    try {
      service.saveDraft(root, 1, DRAFT)
      service.saveCheck(root, 1, {
        schema: 'inkcube/check@1',
        chapter: 1,
        subjectHash: 'previous',
        machine: { total: 0, hits: [] },
        semantic: [
          {
            id: 'SEM-05',
            pass: false,
            note: '存单位置前后矛盾：先放进里怀，后文仍在柜台。',
            quote: '存单还在柜台上。',
          },
        ],
        verdict: 'fail',
      })
      service.recordGateReport(root, 1, 'P5', {
        pass: false,
        blocking: [
          {
            gate: 'PG-03',
            code: 'R-W-14',
            severity: 'blocking',
            message: '字数不足',
          },
        ],
        advisory: [],
        evaluatedAt: new Date().toISOString(),
        rulepackVersion: '1.0.0',
      })
      let draftPrompt = ''
      const base = fakeModel()
      const capturing: NightModel = {
        async complete(request) {
          if (request.purpose === 'draft' || request.purpose === 'revise')
            draftPrompt = request.prompt
          return base.complete(request)
        },
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 2, model: capturing },
        service.projectSettings(root),
      )
      expect(outcome.gatePass).toBe(true)
      expect(draftPrompt).toContain('SEM-05')
      expect(draftPrompt).toContain('存单位置前后矛盾')
      expect(draftPrompt).toContain('字数不足')
      expect(draftPrompt).toContain('### current_text')
      expect(draftPrompt).toContain('雾把码头吃掉了')
      expect(service.revisionRoundStats(root, 1)).toEqual({ manual: 0, auto: 1, total: 1 })
    } finally {
      service.closeAll()
    }
  })

  it('上次 review 无 total 时不做回归比较', async () => {
    const { service, root, project } = setup()
    try {
      service.saveReview(root, 1, { schema: 'inkcube/review@1', scores: {}, issues: [] })
      const pipeline = new NightChapterPipeline(service)
      const outcome = await pipeline.run(
        root,
        { project, chapterNo: 1, attempt: 2, model: fakeModel() },
        service.projectSettings(root),
      )
      expect(outcome.gatePass).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('章卡缺字段、beat 不足、review 缺分数时拒绝继续', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const settings = service.projectSettings(root)
      const cases: Array<Record<string, unknown>> = [
        { plan: { beats: plan.beats } },
        { plan: { title: '  ', beats: plan.beats } },
        { plan: { title: '雾', beats: [] } },
        { plan: { title: '雾', beats: plan.beats.map(() => ({ goal: '目标' })) } },
        { review: '{}' },
        {
          review: {
            ...review,
            scores: { ...review.scores, 'R-W-01': 'bad' },
          },
        },
        { summary: { summary: null, handoff: {} } },
        { summary: { summary: {}, handoff: null } },
      ]
      for (const override of cases) {
        await expect(
          pipeline.run(
            root,
            { project, chapterNo: 1, attempt: 1, model: fakeModel(override) },
            settings,
          ),
        ).rejects.toThrow(InkError)
      }
    } finally {
      service.closeAll()
    }
  })

  it('P4 评审 blocking issue 阻止夜航归档', async () => {
    const { service, root, project } = setup()
    try {
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel({
            review: {
              ...review,
              issues: [
                {
                  code: 'N-02',
                  severity: 'blocking',
                  message: '角色知识边界越界',
                  anchor: { quote: QUOTE },
                },
              ],
            },
          }),
        },
        service.projectSettings(root),
      )
      expect(outcome.archived).toBe(false)
      expect(outcome.gatePass).toBe(false)
      expect(outcome.blockingCodes).toContain('N-02')
      expect(service.pipelineStatus(root, 1).stage).toBe('P4')
      expect(service.readChapter(root, 1).status).not.toBe('done')
    } finally {
      service.closeAll()
    }
  })

  it('可选章卡字段、issue 默认值和 fenced 正文都可处理', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const minimalPlan = { title: '雾', hook: '账本最后', beats: plan.beats }
      const outcome = await pipeline.run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel({
            plan: minimalPlan,
            draft: `\`\`\`markdown\n${DRAFT}\n\`\`\``,
            review: {
              scores: review.scores,
              issues: [
                { code: 'R-P-01', severity: 'advisory', anchor: { quote: QUOTE } },
                { code: 'R-L-09', message: '普通问题' },
                { code: 'R-C-01', severity: 'report', anchor: { note: 'no quote' } },
              ],
              proofs: [
                { quote: QUOTE },
                { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
                { kind: 'ending', quote: '账本最后一页写着他自己的名字，竟然是他自己。' },
              ],
              styleReview: review.styleReview,
            },
          }),
        },
        service.projectSettings(root),
      )
      expect(outcome.gatePass).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('第二章装配上一章摘要、交接、世界规则、账本与修订问题', async () => {
    const { service, root, project } = setup()
    try {
      service.saveDraft(root, 1, DRAFT)
      service.saveSummary(root, 1, summary.summary, summary.handoff)
      service.saveWorldPlan(root, 2, {
        schema: 'inkcube/world-plan@1',
        rules: [{ title: '雾中视觉', detail: '半径不超过 5 米' }],
      })
      service.saveReview(root, 2, {
        scores: review.scores,
        total: 100,
        proofs: review.proofs,
      })
      const sparsePlan = {
        title: '雾',
        hook: '账本最后',
        beats: plan.beats,
      }
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 2,
          attempt: 2,
          model: fakeModel({ plan: sparsePlan, draft: DRAFT }),
        },
        service.projectSettings(root),
      )
      expect(outcome.words).toBeGreaterThan(0)
      expect(service.readChapterPlan(root, 2)?.title).toBe('雾')
      expect(service.readChapterPlan(root, 2)?.wordTarget).toEqual({ min: 10, max: 2000 })
    } finally {
      service.closeAll()
    }
  })

  it('已有章卡缺省可选字段时直接复用', async () => {
    const { service, root, project } = setup()
    try {
      const outcome = await new NightChapterPipeline(service).run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel(),
          plan: {
            title: '雾',
            hook: '账本最后',
            beats: plan.beats,
          } as never,
        },
        service.projectSettings(root),
      )
      expect(outcome.words).toBeGreaterThan(0)
      expect(service.readChapterPlan(root, 1)).toMatchObject({
        pov: '',
        goal: '',
        hook: '账本最后',
      })
    } finally {
      service.closeAll()
    }
  })

  it('已有章卡非法时拒绝运行，模型章卡缺字段也拒绝', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      await expect(
        pipeline.run(
          root,
          {
            project,
            chapterNo: 1,
            attempt: 1,
            model: fakeModel(),
            plan: { title: '', beats: plan.beats } as never,
          },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        pipeline.run(
          root,
          {
            project,
            chapterNo: 1,
            attempt: 1,
            model: fakeModel(),
            plan: { title: '雾', beats: plan.beats.slice(0, 4) } as never,
          },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        pipeline.run(
          root,
          {
            project,
            chapterNo: 2,
            attempt: 1,
            model: fakeModel({
              plan: {
                title: '雾',
                beats: plan.beats.map((beat) => ({ ...beat, goal: undefined })),
              },
            }),
          },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('parseReview 对缺省 issue / proof 字段做保守兜底', () => {
    const parsed = parseReview(
      JSON.stringify({
        scores: review.scores,
        issues: [
          { severity: 'report', anchor: {} },
          { severity: 'unknown', message: '普通' },
        ],
        proofs: [{}],
      }),
    )
    expect(parsed.issues[0]).toMatchObject({ code: 'R-X-00', severity: 'report', message: '' })
    expect(parsed.issues[1]?.severity).toBe('advisory')
    expect(parsed.issues[0]?.anchor).toEqual({ quote: '' })
    expect(parsed.proofs[0]).toEqual({ kind: 'quote', quote: '' })
    const sparse = parseReview(JSON.stringify({ scores: review.scores }))
    expect(sparse.issues).toEqual([])
    expect(sparse.proofs).toEqual([])
    const clamped = parseReview(
      JSON.stringify({
        scores: { ...review.scores, 'R-W-12': 7, 'R-W-01': -2 },
        issues: [],
        proofs: [],
      }),
    )
    expect(clamped.scores['R-W-12']).toBe(5)
    expect(clamped.scores['R-W-01']).toBe(0)
    const withOverrides = parseReview(
      JSON.stringify({
        scores: review.scores,
        issues: [],
        proofs: [],
        machineOverrides: [{ code: 'R-P-03', reason: '目标明确', quote: QUOTE }, {}],
      }),
    )
    expect(withOverrides.machineOverrides).toEqual([
      { code: 'R-P-03', reason: '目标明确', quote: QUOTE },
    ])
    expect(() =>
      parseReview(
        JSON.stringify({
          scores: review.scores,
          issues: [],
          proofs: [],
          machineOverrides: [{ code: 'R-P-04', reason: '存在具体阻力' }],
        }),
      ),
    ).toThrow('缺正文引文')
    const withStyle = parseReview(
      JSON.stringify({
        scores: review.scores,
        issues: [],
        proofs: [],
        styleReview: { verdict: 'deviates', summary: '对白密度过低，冲突被写成概述。' },
      }),
    )
    expect(withStyle.styleReview).toEqual({
      verdict: 'deviates',
      summary: '对白密度过低，冲突被写成概述。',
    })
    const badStyle = parseReview(
      JSON.stringify({
        scores: review.scores,
        issues: [],
        proofs: [],
        styleReview: { verdict: 'bad', summary: '' },
      }),
    )
    expect(badStyle.styleReview).toBeUndefined()
    expect(() =>
      parseReview(
        JSON.stringify({
          scores: review.scores,
          issues: [],
          proofs: [],
        }),
        true,
      ),
    ).toThrow('styleReview')
    expect(
      parseReview(
        JSON.stringify({
          scores: review.scores,
          issues: [],
          proofs: [],
          styleReview: { verdict: 'aligned', summary: '贴合冷硬悬疑。' },
        }),
        true,
      ).styleReview,
    ).toEqual({ verdict: 'aligned', summary: '贴合冷硬悬疑。' })
  })

  it('issue severity 与“不判 blocking”正文结论冲突时降为 advisory', () => {
    const scores = Object.fromEntries(
      SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
    )
    const review = parseReview(
      JSON.stringify({
        scores,
        issues: [
          {
            code: 'R-P-05',
            severity: 'blocking',
            message: '六条 beat 均覆盖，覆盖率达标；此处不判 blocking，仅记录核对结论。',
            anchor: { quote: QUOTE },
          },
        ],
        proofs: [
          { kind: 'opening', quote: QUOTE },
          { kind: 'turn', quote: QUOTE },
          { kind: 'ending', quote: QUOTE },
        ],
      }),
    )
    expect(review.issues[0]?.severity).toBe('advisory')
  })

  it('严格模式下 verdict=aligned 不把 R-S 建议升级为 blocking', () => {
    const scores = Object.fromEntries(
      SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
    )
    const review = parseReview(
      JSON.stringify({
        scores,
        issues: [
          {
            code: 'R-S-01',
            severity: 'blocking',
            message: '短句偏多，但整体贴合，不构成偏离。',
            anchor: { quote: QUOTE },
          },
        ],
        proofs: [
          { kind: 'opening', quote: QUOTE },
          { kind: 'turn', quote: QUOTE },
          { kind: 'ending', quote: QUOTE },
        ],
        styleReview: { verdict: 'aligned', summary: '短句是对话驱动的自然结果。' },
      }),
    )
    expect(applyStyleSeverity(review, true).issues[0]?.severity).toBe('advisory')
  })

  it('夜航在 G-C / G-B 未确认时不调用模型', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      let calls = 0
      const model: NightModel = {
        async complete() {
          calls += 1
          return { text: '{}', costCents: 0 }
        },
      }
      writeFileSync(
        join(root, 'state/checkpoint.yaml'),
        `schema: inkcube/checkpoint@1\nchapterNo: 1\ncreatedAt: '${new Date().toISOString()}'\n`,
        'utf8',
      )
      await expect(
        pipeline.run(
          root,
          { project, chapterNo: 1, attempt: 1, model },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(/G-C/)
      expect(calls).toBe(0)

      service.passCheckpoint(root)
      writeFileSync(join(root, 'outline/blueprint.yaml'), 'schema: inkcube/blueprint@1\n', 'utf8')
      await expect(
        pipeline.run(
          root,
          { project, chapterNo: 1, attempt: 1, model },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(/G-B/)
      expect(calls).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('parseReview 把越界评分夹取到合法区间，parseSemantic 只接受布尔语义', () => {
    const inflated = Object.fromEntries(
      SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max + 50]),
    )
    const high = parseReview(JSON.stringify({ scores: inflated }))
    for (const dimension of SCORE_DIMENSIONS) {
      expect(high.scores[dimension.id]).toBe(dimension.max)
    }
    const low = parseReview(JSON.stringify({ scores: { ...review.scores, 'R-W-01': -1 } }))
    expect(low.scores['R-W-01']).toBe(0)
    const semantic = (pass: unknown) =>
      JSON.stringify({
        semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
          id,
          pass,
          note: '检查',
        })),
      })
    expect(parseSemantic(semantic('false')).every((item) => item.pass === false)).toBe(true)
    expect(parseSemantic(semantic('true')).every((item) => item.pass === true)).toBe(true)
    expect(() => parseSemantic(semantic('no'))).toThrow(InkError)
    expect(() => parseSemantic(semantic(1))).toThrow(InkError)
  })

  it('夜航应用单条豁免，与人工 submitStage 使用同一语义', async () => {
    const { service, root, project } = setup()
    try {
      service.saveExemption(root, {
        chapterNo: 1,
        code: 'R-F-03',
        reason: '剧情需要保留角色原话的引号混用，人工确认',
      })
      const draft = `${DRAFT}\n\n"他说，“走。”"`
      const outcome = await new NightChapterPipeline(service).run(
        root,
        { project, chapterNo: 1, attempt: 1, model: fakeModel({ draft }) },
        service.projectSettings(root),
      )
      expect(outcome.report.blocking).toHaveLength(0)
      expect(outcome.archived).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('无标题正文自动补标题，空 JSON 与非法 JSON 抛错', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new NightChapterPipeline(service)
      const outcome = await pipeline.run(
        root,
        {
          project,
          chapterNo: 1,
          attempt: 1,
          model: fakeModel({ draft: '```markdown\n没有标题的正文。\n```' }),
        },
        service.projectSettings(root),
      )
      expect(service.readChapter(root, 1).text).toContain('# 第1章 雾')
      expect(outcome.archived).toBe(false)

      await expect(
        pipeline.run(
          root,
          { project, chapterNo: 2, attempt: 1, model: fakeModel({ plan: 'no json' }) },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        pipeline.run(
          root,
          { project, chapterNo: 3, attempt: 1, model: fakeModel({ plan: '{bad}' }) },
          service.projectSettings(root),
        ),
      ).rejects.toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })
})
