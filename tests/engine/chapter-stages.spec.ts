import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import { ChapterStageService, WorkspaceService, type StageModel } from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'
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

const delta = {
  delta: [
    {
      op: 'entity.upsert',
      kind: '人物',
      name: '沈砚',
      aliases: ['阿砚'],
      summary: '主角',
      locked: '左眼有疤',
    },
    { op: 'item.upsert', name: '账本', owner: '沈砚', state: 'transferred', evidence: '最后一页' },
    {
      op: 'foreshadow.upsert',
      code: 'FS-001',
      title: '账本名字',
      state: 'advanced',
      plannedPayoff: 10,
    },
    {
      op: 'timeline.add',
      storyTime: '雾港夜',
      summary: '沈砚拿到账本',
      location: '第七码头',
      cast: ['沈砚'],
    },
    {
      op: 'faction.upsert',
      a: '沈砚',
      b: '老刁',
      relation: '敌对',
      since: 1,
      evidence: '码头对峙',
    },
    {
      op: 'power.upsert',
      owner: '沈砚',
      name: '心眼',
      level: '一阶',
      cost: '记忆',
      limits: '每日一次',
      evidence: '看穿谎话',
    },
    {
      op: 'address.upsert',
      from: '阿棠',
      to: '沈砚',
      term: '砚哥',
      context: '私下',
      evidence: '雾里相认',
    },
  ],
}

const summaryPayload = {
  summary: {
    主线推进: '沈砚拿到账本',
    场景: '第七码头',
    cast: ['沈砚', '阿棠'],
    道具变动: '账本转入沈砚手中',
    时间跨度: '一夜',
    伏笔动作: '账本名字推进',
    情绪曲线: '紧张到震动',
    钩子: '最后一页写着自己的名字',
    风险: '老刁可能追来',
    下章接口: '沈砚离开码头',
  },
  handoff: { nextChapter: 2, openThreads: ['账本名字'], notes: '继续追踪账本' },
}

const reviewPayload = {
  scores: Object.fromEntries(SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max])),
  issues: [] as Array<{ code: string; severity: string; message: string }>,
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

const worldPayload = {
  rules: [{ title: '雾中视觉', detail: '雾中视觉半径不超过 5 米' }],
  locations: [{ name: '第七码头', detail: '东区入夜断电' }],
  constraints: ['章内不得出现现代通讯设备'],
  forbidden: ['御剑飞行'],
}

const semanticPayload = {
  semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
    id,
    pass: true,
  })),
}

function fakeModel(overrides: Record<string, unknown> = {}): StageModel {
  return {
    async complete(request) {
      const payload = overrides[request.purpose] ?? (request.purpose === 'revise' ? DRAFT : delta)
      return {
        text: typeof payload === 'string' ? payload : JSON.stringify(payload),
        costCents: 5,
      }
    },
  }
}

function passP6(service: WorkspaceService, root: string): void {
  const chapter = service.readChapter(root, 1)
  service.saveCheck(root, 1, {
    schema: 'inkcube/check@1',
    subjectHash: chapter.contentHash ?? '',
    machine: { total: 0, hits: [] },
    semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
      id,
      pass: true,
    })),
    verdict: 'pass',
  })
  // P8/P9 还会重跑 P7；给测试夹具一个与正文绑定的空 delta 和 P7 门控通过记录。
  service.applyLedgerDelta(root, 1, [], chapter.contentHash ?? undefined)
  service.recordGateReport(
    root,
    1,
    'P7',
    {
      pass: true,
      blocking: [],
      advisory: [],
      evaluatedAt: new Date().toISOString(),
      rulepackVersion: '1.0.0',
    },
    { pipelineStage: 'P6' },
  )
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
  service.saveDraft(root, 1, DRAFT)
  service.saveChapterPlan(root, 1, {
    title: '雾',
    pov: '沈砚',
    goal: '找到账本',
    obstacle: '管事阻拦',
    hook: '账本最后',
    beats: [
      { goal: '目标一', obstacle: '盘查', turn: '掩护' },
      { goal: '目标二', obstacle: '管事', turn: '引开' },
      { goal: '目标三', obstacle: '对峙', turn: '断电' },
      { goal: '目标四', obstacle: '账本', turn: '拿到' },
      { goal: '目标五', obstacle: '雾', turn: '离开' },
    ],
  })
  const scores = Object.fromEntries(
    SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
  )
  const initialChapter = service.readChapter(root, 1)
  service.saveReview(root, 1, {
    scores,
    subjectHash: initialChapter.contentHash ?? '',
    issues: [{ code: 'R-P-01', severity: 'advisory', message: '钩子不足' }],
    proofs: [
      { kind: 'opening', quote: QUOTE },
      { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
      { kind: 'ending', quote: '账本最后一页写着他自己的名字，竟然是他自己。' },
    ],
  })
  service.recordGateReport(
    root,
    1,
    'P4',
    {
      pass: true,
      blocking: [],
      advisory: [],
      evaluatedAt: new Date().toISOString(),
      rulepackVersion: '1.0.0',
    },
    { pipelineStage: 'P3' },
  )
  return { service, root, project }
}

describe('P5/P6/P7/P8 chapter stages', () => {
  it('语义失败引文不可定位时保留结论并丢弃证据', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      service.markStage(root, 1, 'P4')
      const result = await stages.semanticCheck(
        root,
        project,
        1,
        fakeModel({
          semantic: {
            semantic: semanticPayload.semantic.map((item, index) =>
              index === 0
                ? { ...item, pass: false, note: '物品状态冲突', quote: '这句不在正文里' }
                : item,
            ),
          },
        }),
      )
      expect(result.issues).toBe(1)
      expect(result.semantic[0]?.quote).toBeUndefined()
      expect(result.semantic[0]?.note).toContain('引文未能在正文定位')
      expect(result.report.pass).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('P5 修订按 review issues 更新正文并推进状态', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      const report = await stages.revise(root, project, 1, fakeModel())
      expect(report.costCents).toBe(5)
      expect(report.issues).toBe(1)
      expect(report.text).toContain('# 第1章 雾')
      expect(service.readChapter(root, 1).text).toBe(report.text)
      expect(service.readChapter(root, 1).status).toBe('P5')
      expect(service.pipelineStatus(root, 1).stage).toBe('P5')
      // 旧 P4 评审绑定修订前正文，P5 后既不自动重评审，也不能跳级进入 P6/P7。
      expect(() => stages.check(root, 1)).toThrow(/重新评审 P4/u)
      expect(() => service.transitionStage(root, 1, 'P6')).toThrow(/重新评审 P4/u)
      const reviewed = await stages.review(root, project, 1, fakeModel({ review: reviewPayload }))
      expect(reviewed.report.pass).toBe(true)
      expect(service.pipelineStatus(root, 1).stage).toBe('P4')
      expect(() => new ChapterStageService(service).check(root, 1)).not.toThrow()
      expect(service.readChapter(root, 1).status).toBe('P6')
    } finally {
      service.closeAll()
    }
  })

  it('P4 评审 blocking issue 不得推进阶段，评审详情同步判失败', async () => {
    const { service, root, project } = setup()
    try {
      const result = await new ChapterStageService(service).review(
        root,
        project,
        1,
        fakeModel({
          review: {
            ...reviewPayload,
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
      )
      expect(result.report.pass).toBe(false)
      expect(result.report.blocking.some((finding) => finding.code === 'N-02')).toBe(true)
      expect(service.pipelineStatus(root, 1).stage).not.toBe('P4')
      const detail = service.reviewDetail(root, 1)
      expect(detail?.pass).toBe(false)
      expect(detail?.blockingReasons?.some((reason) => reason.includes('N-02'))).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('P5 修订后复审触发 PG-08 分数回归，并保留修订前基线', async () => {
    const { service, root, project } = setup()
    try {
      const original = service.readChapter(root, 1)
      service.saveReview(root, 1, {
        ...reviewPayload,
        subjectHash: original.contentHash,
      })
      service.markStage(root, 1, 'P4')
      const stages = new ChapterStageService(service)
      await stages.revise(root, project, 1, fakeModel({ revise: `${DRAFT}\n\n新增的修订段。` }))
      const lowerScores = Object.fromEntries(
        SCORE_DIMENSIONS.map((dimension) => [dimension.id, Math.max(1, dimension.max - 2)]),
      )
      const result = await stages.review(
        root,
        project,
        1,
        fakeModel({ review: { ...reviewPayload, scores: lowerScores } }),
      )
      expect(result.report.pass).toBe(false)
      expect(result.report.blocking.some((finding) => finding.gate === 'PG-08')).toBe(true)
      expect(service.pipelineStatus(root, 1).stage).toBe('P5')
      const detail = service.reviewDetail(root, 1)
      expect(detail?.revision?.previousScore).toBe(150)
      expect(detail?.revision?.scoreDelta).toBeLessThan(-5)
    } finally {
      service.closeAll()
    }
  })

  it('P5 只改无关段落时复审提示未触及原 blocker 锚点', async () => {
    const { service, root } = setup()
    try {
      const stages = new ChapterStageService(service)
      // setup 的评审 blocker 没有锚点；补一条带锚点的旧问题后重新应用修订。
      const chapter = service.readChapter(root, 1)
      service.saveReview(root, 1, {
        ...reviewPayload,
        subjectHash: chapter.contentHash,
        issues: [
          {
            code: 'R-P-01',
            severity: 'blocking',
            message: '钩子不足',
            anchor: { quote: QUOTE },
          },
        ],
      })
      service.markStage(root, 1, 'P4')
      stages.applyRevision(root, 1, `${DRAFT}\n\n只在结尾补了一句无关的话。`)
      const baseline = service.readRevisionBaseline(root, 1)
      expect(baseline?.touchedIssueAnchors).toBe(false)
      expect(baseline?.blockingCodes).toEqual(['R-P-01'])
      // 普通保存再次改动正文后，旧基线必须失效，避免下一次复审误用旧评分。
      service.saveDraft(root, 1, `${DRAFT}\n\n再一次普通编辑。`)
      expect(service.readRevisionBaseline(root, 1)).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('P5 接受无改动正文不消耗修订轮次', () => {
    const { service, root } = setup()
    try {
      const stages = new ChapterStageService(service)
      const before = service.readChapter(root, 1)
      const applied = stages.applyRevision(root, 1, before.text)
      expect(applied.text).toBe(before.text)
      expect(service.revisionRounds(root, 1)).toBe(0)
      expect(service.pipelineStatus(root, 1).stage).toBe('P3')
    } finally {
      service.closeAll()
    }
  })

  it('P5 任务书兼容缺失字段的 issue/semantic，并补齐修订标题', async () => {
    const { service, root, project } = setup()
    try {
      const chapter = service.readChapter(root, 1)
      service.saveReview(root, 1, {
        subjectHash: chapter.contentHash,
        issues: [{}],
        proofs: [],
      })
      service.saveCheck(root, 1, {
        subjectHash: chapter.contentHash,
        semantic: [{ pass: false }],
      })
      let prompt = ''
      const result = await new ChapterStageService(service).suggest(root, project, 1, {
        async complete(request) {
          prompt = request.prompt
          return { text: '没有标题的修订正文。', costCents: 1 }
        },
      })
      expect(prompt).toContain('revision_instructions')
      expect(result.text.startsWith('# 第1章 雾')).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('P5 修订会校正错误章号并清理重复标题', async () => {
    const { service, root, project } = setup()
    try {
      const chapter = service.readChapter(root, 1)
      service.saveReview(root, 1, {
        subjectHash: chapter.contentHash,
        issues: [],
        proofs: [],
      })
      const result = await new ChapterStageService(service).suggest(root, project, 1, {
        async complete() {
          return {
            text: '# 第9章 错题\n\n雾\n\n第1章 雾\n\n修订后的正文。',
            costCents: 1,
          }
        },
      })
      expect(result.text).toBe('# 第1章 雾\n\n修订后的正文。\n')
    } finally {
      service.closeAll()
    }
  })

  it('P5 修订后旧 P4 评审不能推进 P6/P7', async () => {
    const { service, root, project } = setup()
    try {
      const original = service.readChapter(root, 1)
      service.saveReview(root, 1, {
        ...reviewPayload,
        subjectHash: original.contentHash,
      })
      const stages = new ChapterStageService(service)
      const revised = await stages.revise(
        root,
        project,
        1,
        fakeModel({ revise: `${DRAFT}\n\n新增的修订段。` }),
      )
      expect(revised.text).toContain('新增的修订段')
      expect(service.pipelineStatus(root, 1).stage).toBe('P5')
      expect(() => stages.check(root, 1)).toThrow(/重新评审 P4/u)
      expect(() => service.submitStage(root, 1, 'P6', service.readChapter(root, 1).text)).toThrow(
        /重新评审 P4/u,
      )

      service.markStage(root, 1, 'P6')
      let calls = 0
      await expect(
        stages.syncLedger(root, project, service.projectSettings(root), 1, {
          async complete() {
            calls += 1
            return { text: '{"delta":[]}', costCents: 0 }
          },
        }),
      ).rejects.toThrow(/重新评审 P4/u)
      expect(calls).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('外部改写正文后，P4/P7 阶段拒绝使用旧索引 hash', async () => {
    const { service, root, project } = setup()
    try {
      service.markStage(root, 1, 'P6')
      const chapter = service.readChapter(root, 1)
      service.saveCheck(root, 1, {
        schema: 'inkcube/check@1',
        subjectHash: chapter.contentHash,
        machine: { total: 0, hits: [] },
        semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
          id,
          pass: true,
        })),
        verdict: 'pass',
      })
      service.applyLedgerDelta(root, 1, [], chapter.contentHash ?? undefined)
      writeFileSync(
        join(root, 'chapters/chapter-001.md'),
        `${chapter.text}\n\n外部编辑器改写。`,
        'utf8',
      )
      let calls = 0
      const stages = new ChapterStageService(service)
      const model: StageModel = {
        async complete() {
          calls += 1
          return { text: '{"delta":[]}', costCents: 0 }
        },
      }
      await expect(
        stages.syncLedger(root, project, service.projectSettings(root), 1, model),
      ).rejects.toThrow('索引 hash')
      await expect(stages.review(root, project, 1, model)).rejects.toThrow('索引 hash')
      expect(calls).toBe(0)
      expect(service.ledgerSnapshot(root).entities).toHaveLength(0)
    } finally {
      service.closeAll()
    }
  })

  it('P7 账本 delta 绑定正文 hash，旧 delta 不能通过 P7', () => {
    const { service, root } = setup()
    try {
      const original = service.readChapter(root, 1)
      service.applyLedgerDelta(root, 1, [], original.contentHash ?? undefined)
      const next = `${original.text}\n\n新增的一段。`
      service.saveDraft(root, 1, next)
      service.markStage(root, 1, 'P6')
      // 正文变化后旧 P6 check 已失效；P7 必须直接拒绝，而不是带着旧 delta 通过。
      expect(() => service.submitStage(root, 1, 'P7', next)).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('幂等提交绑定正文 hash，正文变化后不复用旧报告', () => {
    const { service, root } = setup()
    try {
      const key = 'idem-subject-hash'
      const changed = `${DRAFT}\n\n幂等测试新增正文。`
      const first = service.submitStage(root, 1, 'P3', DRAFT, key)
      const second = service.submitStage(root, 1, 'P3', changed, key)
      const third = service.submitStage(root, 1, 'P3', changed, key)
      expect(first.idempotent).toBe(false)
      expect(second.idempotent).toBe(false)
      expect(third.idempotent).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('人工修订超过 3 轮仍可继续，空章修订与空章机检仍拒绝', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      for (let round = 0; round < 5; round += 1) service.incrementRevisionRound(root, 1)
      expect(service.revisionRoundStats(root, 1)).toEqual({ manual: 5, auto: 0, total: 5 })
      const suggestion = await stages.suggest(
        root,
        project,
        1,
        fakeModel({ revise: `${DRAFT}\n\n第六轮修订新增段。` }),
      )
      const applied = stages.applyRevision(root, 1, suggestion.text)
      expect(applied.text).toContain('第六轮修订新增段')
      expect(service.revisionRoundStats(root, 1)).toEqual({ manual: 6, auto: 0, total: 6 })
      service.incrementAutoRevisionRound(root, 1)
      expect(service.revisionRoundStats(root, 1)).toEqual({ manual: 6, auto: 1, total: 7 })
      service.saveDraft(root, 2, '')
      expect(() => stages.check(root, 2)).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('P5 建议模式不落盘，接受后才写 P5', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      const suggestion = await stages.suggest(root, project, 1, fakeModel())
      expect(suggestion.text).toContain('# 第1章 雾')
      expect(service.readChapter(root, 1).text).toBe(DRAFT)
      expect(service.readChapter(root, 1).status).toBe('P3')

      const applied = stages.applyRevision(root, 1, suggestion.text)
      expect(applied.text).toBe(suggestion.text)
      expect(service.readChapter(root, 1).status).toBe('P5')
      expect(() => stages.applyRevision(root, 1, '   ')).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('P5 修订会把 P6 语义失败项带入任务书', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      service.markStage(root, 1, 'P4')
      service.saveCheck(root, 1, {
        subjectHash: service.readChapter(root, 1).contentHash,
        semantic: [
          {
            id: 'SEM-01',
            pass: false,
            note: '前文声音被夺走，入厅后未交代恢复却正常对话。',
            quote: QUOTE,
          },
        ],
      })
      let prompt = ''
      await stages.suggest(root, project, 1, {
        async complete(request) {
          prompt = request.prompt
          return { text: DRAFT, costCents: 1 }
        },
      })
      expect(prompt).toContain('SEM-01')
      expect(prompt).toContain('声音被夺走')
      expect(prompt).toContain('P6 语义连续性问题')
    } finally {
      service.closeAll()
    }
  })

  it('P4 评审与 P5 修订都拿到当前正文、前章正文与详细规则', async () => {
    const { service, root, project } = setup()
    try {
      const chapterTwo = DRAFT.replace('# 第1章', '# 第2章')
      service.saveDraft(root, 2, chapterTwo)
      service.saveChapterPlan(root, 2, {
        ...(service.readChapterPlan(root, 1) as NonNullable<
          ReturnType<typeof service.readChapterPlan>
        >),
        title: '名字',
      })
      service.saveSummary(root, 1, summaryPayload.summary, summaryPayload.handoff)
      const stages = new ChapterStageService(service)
      let reviewSystem = ''
      let reviewPrompt = ''
      const result = await stages.review(root, project, 2, {
        async complete(request) {
          reviewSystem = request.system
          reviewPrompt = request.prompt
          return { text: JSON.stringify(reviewPayload), costCents: 1 }
        },
      })
      expect(result.total).toBeGreaterThanOrEqual(120)
      expect(reviewSystem).toContain('R-F-01')
      expect(reviewSystem).toContain('N-01')
      expect(reviewPrompt).toContain('### current_text')
      expect(reviewPrompt).toContain('### previous_text_ch001')
      expect(reviewPrompt).toContain('### summary_ch001')
      expect(reviewPrompt).toContain('### machine_score')

      service.markStage(root, 1, 'P4')
      let revisePrompt = ''
      await stages.suggest(root, project, 1, {
        async complete(request) {
          revisePrompt = request.prompt
          return { text: DRAFT, costCents: 1 }
        },
      })
      expect(revisePrompt).toContain('### current_text')
      expect(revisePrompt).toContain('### revision_instructions')
    } finally {
      service.closeAll()
    }
  })

  it('无章卡时评审仍能装配上下文；损坏蓝图回退为空切片', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      service.saveDraft(root, 3, DRAFT)
      const result = await stages.review(root, project, 3, fakeModel({ review: reviewPayload }))
      expect(result.total).toBeGreaterThan(0)

      mkdirSync(join(root, 'outline'), { recursive: true })
      writeFileSync(join(root, 'outline/blueprint.yaml'), 'schema: [broken', 'utf8')
      const fallback = await stages.review(root, project, 3, fakeModel({ review: reviewPayload }))
      expect(fallback.total).toBeGreaterThan(0)
    } finally {
      service.closeAll()
    }
  })

  it('P5 建议消费上次机检扣分，缺标题时自动补章标题', async () => {
    const { service, root, project } = setup()
    try {
      service.saveDraft(root, 1, DRAFT)
      const hash = service.readChapter(root, 1).contentHash ?? ''
      service.saveReview(root, 1, {
        schema: 'inkcube/review@1',
        chapter: 1,
        subjectHash: hash,
        modelScores: reviewPayload.scores,
        scores: reviewPayload.scores,
        issues: [],
        proofs: reviewPayload.proofs,
        machine: {
          dimensions: { 'R-W-14': 3 },
          hits: [
            {
              dimension: 'R-W-14',
              code: 'R-W-14',
              deduction: 2,
              evidence: '字数 2400 低于目标 [2600,3400]',
            },
          ],
        },
      })
      let prompt = ''
      const result = await new ChapterStageService(service).suggest(root, project, 1, {
        async complete(request) {
          prompt = request.prompt
          return { text: '沈砚走进雾里。', costCents: 1 }
        },
      })
      expect(prompt).toContain('上次机检扣分项')
      expect(prompt).toContain('字数 2400 低于目标')
      expect(result.text.startsWith('# 第1章 雾')).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('P6 语义校验在没有章卡、非首章时仍能装配前章正文', async () => {
    const { service, root, project } = setup()
    try {
      service.saveDraft(root, 1, DRAFT)
      service.saveDraft(root, 2, DRAFT)
      const hash = service.readChapter(root, 2).contentHash ?? ''
      service.saveReview(root, 2, {
        schema: 'inkcube/review@1',
        chapter: 2,
        subjectHash: hash,
        modelScores: reviewPayload.scores,
        scores: reviewPayload.scores,
        issues: [],
        proofs: reviewPayload.proofs,
      })
      service.recordGateReport(
        root,
        2,
        'P4',
        {
          pass: true,
          blocking: [],
          advisory: [],
          evaluatedAt: new Date().toISOString(),
          rulepackVersion: '1.0.0',
        },
        { pipelineStage: 'P4' },
      )
      service.markStage(root, 2, 'P4')
      let prompt = ''
      const result = await new ChapterStageService(service).semanticCheck(root, project, 2, {
        async complete(request) {
          prompt = request.prompt
          return { text: JSON.stringify(semanticPayload), costCents: 1 }
        },
      })
      expect(result.semantic).toHaveLength(5)
      expect(prompt).toContain('### current_text')
      expect(prompt).toContain('### previous_text_ch001')
    } finally {
      service.closeAll()
    }
  })

  it('P4 独立评审写入 review 并推进状态', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      const result = await stages.review(root, project, 1, fakeModel({ review: reviewPayload }))
      expect(result.total).toBeGreaterThanOrEqual(120)
      expect(result.issues).toBe(0)
      expect(result.report.pass).toBe(true)
      expect(service.readChapter(root, 1).status).toBe('P4')
      expect(service.readReview(root, 1)?.total).toBe(result.total)
      expect(service.readReview(root, 1)?.modelScores).toBeDefined()
      expect(service.readReview(root, 1)?.machine).toBeDefined()
      service.saveDraft(root, 2, '')
      await expect(
        stages.review(root, project, 2, fakeModel({ review: reviewPayload })),
      ).rejects.toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('P1 世界规则与 P6 语义校验接入门控', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      service.markStage(root, 1, 'P0')
      const world = await stages.worldPlan(root, project, 1, fakeModel({ world: worldPayload }))
      expect(world.rules).toBe(1)
      expect(world.report.pass).toBe(true)
      expect(existsSync(join(root, 'plans/ch001.world.yaml'))).toBe(true)
      expect(service.readChapter(root, 1).status).toBe('P1')

      const minimal = await stages.worldPlan(
        root,
        project,
        1,
        fakeModel({ world: { rules: [{ title: '规则', detail: '细节' }] } }),
      )
      expect(minimal.rules).toBe(1)

      service.markStage(root, 1, 'P4')
      const semantic = await stages.semanticCheck(
        root,
        project,
        1,
        fakeModel({ semantic: semanticPayload }),
      )
      expect(semantic.issues).toBe(0)
      expect(semantic.report.pass).toBe(true)
      expect(existsSync(join(root, 'checks/ch001.check.yaml'))).toBe(true)
      expect(service.readChapter(root, 1).status).toBe('P6')

      const failed = await stages.semanticCheck(
        root,
        project,
        1,
        fakeModel({
          semantic: {
            semantic: semanticPayload.semantic.map((item, index) =>
              index === 0
                ? {
                    ...item,
                    pass: false,
                    note: '沈砚已死亡仍在行动',
                    quote: '沈砚想要找到账本',
                  }
                : item,
            ),
          },
        }),
      )
      expect(failed.issues).toBe(1)
      expect(failed.report.pass).toBe(false)
      expect(failed.report.blocking.some((finding) => finding.code === 'SEM-01')).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('P7 人工同步缺 timeline 字段会触发一次修复并写入账本', async () => {
    const { service, root, project } = setup()
    try {
      service.markStage(root, 1, 'P6')
      passP6(service, root)
      let calls = 0
      let repairPrompt = ''
      const result = await new ChapterStageService(service).syncLedger(
        root,
        project,
        service.projectSettings(root),
        1,
        {
          async complete(request) {
            calls += 1
            if (calls === 1) {
              return {
                text: JSON.stringify({ delta: [{ op: 'timeline.add', location: '码头' }] }),
                costCents: 5,
              }
            }
            repairPrompt = request.prompt
            return { text: JSON.stringify(delta), costCents: 5 }
          },
        },
      )
      expect(calls).toBe(2)
      expect(result.costCents).toBe(10)
      expect(result.timeline).toBe(1)
      expect(repairPrompt).toContain('timeline.add')
      expect(repairPrompt).toContain('storyTime')
      expect(service.readChapter(root, 1).status).toBe('P7')
      expect(service.ledgerOverview(root).timeline[0]).toMatchObject({
        storyTime: '雾港夜',
        summary: '沈砚拿到账本',
      })
    } finally {
      service.closeAll()
    }
  })

  it('P7 人工同步修复后仍缺字段时不写账本', async () => {
    const { service, root, project } = setup()
    try {
      service.markStage(root, 1, 'P6')
      passP6(service, root)
      let calls = 0
      await expect(
        new ChapterStageService(service).syncLedger(
          root,
          project,
          service.projectSettings(root),
          1,
          {
            async complete() {
              calls += 1
              return {
                text: JSON.stringify({ delta: [{ op: 'timeline.add', summary: '只有摘要' }] }),
                costCents: 5,
              }
            },
          },
        ),
      ).rejects.toThrow(/timeline\.add 缺 storyTime/u)
      expect(calls).toBe(2)
      expect(service.ledgerOverview(root).timeline).toHaveLength(0)
      expect(service.readChapter(root, 1).status).not.toBe('P7')
    } finally {
      service.closeAll()
    }
  })

  it('P4 评审缺快照绑定、手工越过 P6 校验均被阶段守卫拒绝', () => {
    const { service, root } = setup()
    try {
      service.markStage(root, 1, 'P4')
      service.saveReview(root, 1, {
        scores: reviewPayload.scores,
        issues: [],
        proofs: reviewPayload.proofs,
      })
      expect(() => service.transitionStage(root, 1, 'P6')).toThrow(/缺少正文快照绑定/u)
      expect(() => new ChapterStageService(service).check(root, 1)).toThrow(/缺少正文快照绑定/u)

      service.saveReview(root, 1, {
        ...reviewPayload,
        subjectHash: service.readChapter(root, 1).contentHash,
      })
      expect(service.transitionStage(root, 1, 'P6').stage).toBe('P6')
      expect(() => service.transitionStage(root, 1, 'P7')).toThrow(/P6 检查|P6 一致性/u)
    } finally {
      service.closeAll()
    }
  })

  it('P7/P8/P9 阶段迁移必须校验当前正文绑定的 delta、定稿产物与门控', () => {
    const { service, root } = setup()
    try {
      const hash = service.readChapter(root, 1).contentHash ?? ''
      service.markStage(root, 1, 'P4')
      expect(service.transitionStage(root, 1, 'P6').stage).toBe('P6')
      service.saveCheck(root, 1, {
        schema: 'inkcube/check@1',
        subjectHash: hash,
        machine: { total: 0, hits: [] },
        semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
          id,
          pass: true,
        })),
        verdict: 'pass',
      })
      expect(service.transitionStage(root, 1, 'P7').stage).toBe('P7')

      service.applyLedgerDelta(root, 1, [], 'sha256:stale')
      expect(() => service.transitionStage(root, 1, 'P8')).toThrow(
        /P7 账本 delta 与当前正文不一致/u,
      )
      service.applyLedgerDelta(root, 1, [], hash)
      expect(() => service.transitionStage(root, 1, 'P8')).toThrow(/P7 账本同步尚未通过/u)
      service.recordGateReport(
        root,
        1,
        'P7',
        {
          pass: true,
          blocking: [],
          advisory: [],
          evaluatedAt: new Date().toISOString(),
          rulepackVersion: '1.0.0',
        },
        { pipelineStage: 'P7' },
      )
      expect(service.transitionStage(root, 1, 'P8').stage).toBe('P8')

      expect(() => service.transitionStage(root, 1, 'P9')).toThrow(/P8 定稿/u)
      service.saveFinal(root, 1, {
        schema: 'inkcube/final@1',
        chapter: 1,
        subjectHash: 'sha256:stale',
      })
      expect(() => service.transitionStage(root, 1, 'P9')).toThrow(/P8 定稿产物与当前正文不一致/u)
      service.saveFinal(root, 1, { schema: 'inkcube/final@1', chapter: 1, subjectHash: hash })
      expect(() => service.transitionStage(root, 1, 'P9')).toThrow(/P8 定稿门控尚未通过/u)
      service.recordGateReport(
        root,
        1,
        'P8',
        {
          pass: true,
          blocking: [],
          advisory: [],
          evaluatedAt: new Date().toISOString(),
          rulepackVersion: '1.0.0',
        },
        { pipelineStage: 'P8' },
      )
      expect(service.transitionStage(root, 1, 'P9').stage).toBe('P9')
    } finally {
      service.closeAll()
    }
  })

  it('存在修订基线时，比 P4 通过记录更新的 P5 回归失败会阻止进入 P6', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      await stages.revise(root, project, 1, fakeModel())
      const reviewed = await stages.review(root, project, 1, fakeModel({ review: reviewPayload }))
      expect(reviewed.report.pass).toBe(true)
      service.recordGateReport(
        root,
        1,
        'P5',
        {
          pass: false,
          blocking: [],
          advisory: [],
          evaluatedAt: new Date().toISOString(),
          rulepackVersion: '1.0.0',
        },
        { pipelineStage: 'P5' },
      )
      expect(() => stages.check(root, 1)).toThrow(/P5 修订回归门控未通过/u)
      expect(() => service.transitionStage(root, 1, 'P6')).toThrow(/P5 修订回归门控未通过/u)
    } finally {
      service.closeAll()
    }
  })

  it('P5 修订回归门控失败后即使复审也不能推进 P6/P7', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      await stages.revise(root, project, 1, fakeModel({ revise: `${DRAFT}\n\n新增的修订段。` }))
      const lowerScores = Object.fromEntries(
        SCORE_DIMENSIONS.map((dimension) => [dimension.id, Math.max(1, dimension.max - 2)]),
      )
      const reviewed = await stages.review(
        root,
        project,
        1,
        fakeModel({ review: { ...reviewPayload, scores: lowerScores } }),
      )
      expect(reviewed.report.pass).toBe(false)
      expect(reviewed.report.blocking.some((finding) => finding.gate === 'PG-08')).toBe(true)
      expect(service.pipelineStatus(root, 1).stage).toBe('P5')
      expect(service.reviewDetail(root, 1)?.stale).toBe(false)
      expect(() => stages.check(root, 1)).toThrow(/P4 门控|回归门控/u)
      expect(() => service.transitionStage(root, 1, 'P6')).toThrow(/P4 门控|回归门控/u)
      let calls = 0
      await expect(
        stages.syncLedger(root, project, service.projectSettings(root), 1, {
          async complete() {
            calls += 1
            return { text: '{"delta":[]}', costCents: 0 }
          },
        }),
      ).rejects.toThrow(InkError)
      expect(calls).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('P7 账本 delta 事务写入七类表并落盘', async () => {
    const { service, root, project } = setup()
    try {
      service.markStage(root, 1, 'P6')
      passP6(service, root)
      const result = await new ChapterStageService(service).syncLedger(
        root,
        project,
        service.projectSettings(root),
        1,
        fakeModel(),
      )
      expect(result).toMatchObject({
        entities: 1,
        items: 1,
        foreshadows: 1,
        timeline: 1,
        factions: 1,
        powers: 1,
        addresses: 1,
      })
      expect(result.report.pass).toBe(true)
      expect(service.entities(root).find((item) => item.name === '沈砚')?.locked).toBe('左眼有疤')
      expect(service.readChapter(root, 1).status).toBe('P7')
      expect(existsSync(join(root, 'ledger/ch001.delta.yaml'))).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('账本增量不会把已推进的伏笔回退为 planted', () => {
    const { service, root } = setup()
    try {
      service.applyLedgerDelta(root, 1, [
        { op: 'foreshadow.upsert', code: 'FS-001', title: '账本名字' },
      ])
      service.applyLedgerDelta(root, 2, [
        { op: 'foreshadow.upsert', code: 'FS-001', title: '账本名字', state: 'advanced' },
      ])
      service.applyLedgerDelta(root, 3, [
        { op: 'foreshadow.upsert', code: 'FS-001', title: '账本名字', state: 'planted' },
      ])
      expect(service.foreshadows(root).find((item) => item.code === 'FS-001')?.state).toBe(
        'advanced',
      )
    } finally {
      service.closeAll()
    }
  })

  it('P8 定稿会重跑 P3/P5 字数门控，超出章卡目标不能归档', async () => {
    const { service, root, project } = setup()
    try {
      service.saveChapterPlan(root, 1, {
        ...(service.readChapterPlan(root, 1) as NonNullable<
          ReturnType<typeof service.readChapterPlan>
        >),
        wordTarget: { min: 9000, max: 9500 },
      })
      passP6(service, root)
      service.markStage(root, 1, 'P7')
      await expect(
        new ChapterStageService(service).finalize(
          root,
          project,
          1,
          fakeModel({ summary: summaryPayload }),
        ),
      ).rejects.toMatchObject({ code: 'INK_GATE_BLOCKED' })
      expect(service.readChapter(root, 1).status).not.toBe('done')
      expect(existsSync(join(root, 'summary/ch001.card.yaml'))).toBe(false)
      expect(existsSync(join(root, 'reviews/ch001.final.yaml'))).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('P8 摘要卡与交接写入并归档', async () => {
    const { service, root, project } = setup()
    try {
      passP6(service, root)
      service.markStage(root, 1, 'P7')
      const result = await new ChapterStageService(service).finalize(
        root,
        project,
        1,
        fakeModel({ summary: summaryPayload }),
      )
      expect(result.costCents).toBe(5)
      expect(result.receipt.idempotent).toBe(false)
      expect(result.report.pass).toBe(true)
      expect(existsSync(join(root, 'summary/ch001.card.yaml'))).toBe(true)
      expect(existsSync(join(root, 'handoff/ch001.yaml'))).toBe(true)
      expect(existsSync(join(root, 'reviews/ch001.final.yaml'))).toBe(true)
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(service.pipelineStatus(root, 1).stage).toBe('done')
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      const journal = handle?.database.db
        .prepare(
          "SELECT manifest_json FROM journal WHERE state = 'committed' ORDER BY at DESC LIMIT 1",
        )
        .get() as { manifest_json: string } | undefined
      const manifest = JSON.parse(journal?.manifest_json ?? '{}') as {
        files?: Array<{ path: string }>
      }
      const archivedPaths = new Set((manifest.files ?? []).map((file) => file.path))
      expect([...archivedPaths]).toEqual(
        expect.arrayContaining([
          'chapters/chapter-001.md',
          'summary/ch001.card.yaml',
          'handoff/ch001.yaml',
          'reviews/ch001.final.yaml',
        ]),
      )
    } finally {
      service.closeAll()
    }
  })

  it('P5 缺评审 / 空章，P7 非法状态与未知操作都拒绝', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      service.saveDraft(root, 2, DRAFT)
      await expect(stages.revise(root, project, 2, fakeModel())).rejects.toThrow(InkError)
      await expect(stages.revise(root, project, 3, fakeModel())).rejects.toThrow(InkError)
      await expect(
        stages.syncLedger(root, project, service.projectSettings(root), 3, fakeModel()),
      ).rejects.toThrow(InkError)
      expect(() => service.applyLedgerDelta(root, 1, [{ op: 'unknown' as never }])).toThrow(
        InkError,
      )
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'item.upsert', name: 'x', state: 'bad' }]),
      ).toThrow(InkError)
      expect(() =>
        service.applyLedgerDelta(root, 1, [
          { op: 'foreshadow.upsert', code: 'FS', title: 'x', state: 'bad' },
        ]),
      ).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('item.upsert 接受 missing/lost 与常见状态别名', () => {
    const { service, root } = setup()
    try {
      const result = service.applyLedgerDelta(root, 1, [
        { op: 'item.upsert', name: '第七号卷宗', owner: '档案馆', state: 'missing' },
        { op: 'item.upsert', name: '旧船票', owner: '沈砚', state: '遗失' },
        { op: 'item.upsert', name: '账本', owner: '沈砚', state: 'held' },
        { op: 'item.upsert', name: '钥匙', owner: '沈砚', state: '转交' },
      ])
      expect(result.items).toBe(4)
      const items = service.ledgerSnapshot(root).items ?? []
      expect(items.find((item) => item.name === '第七号卷宗')?.state).toBe('missing')
      expect(items.find((item) => item.name === '旧船票')?.state).toBe('missing')
      expect(items.find((item) => item.name === '账本')?.state).toBe('holding')
      expect(items.find((item) => item.name === '钥匙')?.state).toBe('transferred')
    } finally {
      service.closeAll()
    }
  })

  it('P5/P7 可选与脏分支：fenced 修订、无 issues、delta 更新与非法项', async () => {
    const { service, root, project } = setup()
    try {
      service.saveDraft(root, 2, DRAFT)
      service.saveReview(root, 2, { schema: 'inkcube/review@1' })
      const revised = await new ChapterStageService(service).revise(
        root,
        project,
        2,
        fakeModel({ revise: '```markdown\n没有标题的修订正文。\n```' }),
      )
      expect(revised.issues).toBe(0)
      expect(revised.text.startsWith('# 第2章')).toBe(true)

      const first = service.applyLedgerDelta(root, 1, [
        {
          op: 'entity.upsert',
          kind: '人物',
          name: '沈砚',
          aliases: ['阿砚'],
          summary: '主角',
          locked: '左眼有疤',
        },
        { op: 'item.upsert', name: '账本', owner: '沈砚', state: 'holding' },
        { op: 'foreshadow.upsert', code: 'FS-001', title: '账本名字' },
        { op: 'timeline.add', storyTime: '夜', summary: '第一夜' },
        { op: 'faction.upsert', a: '沈砚', b: '老刁', relation: '敌对', since: 1 },
        {
          op: 'power.upsert',
          owner: '沈砚',
          name: '心眼',
          level: '一阶',
          cost: '记忆',
          limits: '每日一次',
          evidence: '看穿谎话',
        },
        {
          op: 'address.upsert',
          from: '阿棠',
          to: '沈砚',
          term: '砚哥',
          context: '私下',
          evidence: '雾里相认',
        },
      ])
      expect(first).toMatchObject({
        entities: 1,
        items: 1,
        foreshadows: 1,
        timeline: 1,
        factions: 1,
        powers: 1,
        addresses: 1,
      })

      const second = service.applyLedgerDelta(root, 2, [
        {
          op: 'entity.upsert',
          kind: '人物',
          name: '沈砚',
          summary: '主角更新',
        },
        { op: 'item.upsert', name: '账本', state: 'destroyed' },
        { op: 'foreshadow.upsert', code: 'FS-001', title: '账本名字', state: 'paid' },
        { op: 'timeline.add', storyTime: '夜二', summary: '第二夜', cast: ['沈砚'] },
        {
          op: 'faction.upsert',
          a: '沈砚',
          b: '老刁',
          relation: '暂时合作',
          since: 2,
          evidence: '共同敌人',
        },
        { op: 'power.upsert', owner: '沈砚', name: '心眼', level: '二阶' },
        { op: 'address.upsert', from: '阿棠', to: '沈砚', term: '砚哥', context: '公开' },
      ])
      expect(second).toMatchObject({
        entities: 1,
        items: 1,
        foreshadows: 1,
        timeline: 1,
        factions: 1,
        powers: 1,
        addresses: 1,
      })
      expect(service.entities(root).find((item) => item.name === '沈砚')?.summary).toBe('主角更新')
      const partialSnapshot = service.ledgerSnapshot(root)
      expect(partialSnapshot.items?.find((item) => item.name === '账本')).toMatchObject({
        owner: '沈砚',
        state: 'destroyed',
      })
      expect(
        service.ledgerOverview(root).powers.find((item) => item.name === '心眼'),
      ).toMatchObject({
        level: '二阶',
        cost: '记忆',
        limits: '每日一次',
      })

      const third = service.applyLedgerDelta(root, 3, [
        // 空 aliases/summary/status 不能把第二章写入的实体资料清空。
        { op: 'entity.upsert', kind: '人物', name: '沈砚', aliases: [], summary: '', status: '' },
        { op: 'faction.upsert', a: '阿棠', b: '沈砚', relation: '师徒' },
        { op: 'power.upsert', owner: '阿棠', name: '听雾' },
        { op: 'address.upsert', from: '沈砚', to: '老刁', term: '刁管事' },
      ])
      expect(third).toMatchObject({ entities: 1, factions: 1, powers: 1, addresses: 1 })
      expect(service.entities(root).find((item) => item.name === '沈砚')).toMatchObject({
        aliases: ['阿砚'],
        summary: '主角更新',
        status: 'active',
      })

      const fourth = service.applyLedgerDelta(root, 4, [
        { op: 'faction.upsert', a: '沈砚', b: '老刁', relation: '决裂' },
        {
          op: 'power.upsert',
          owner: '沈砚',
          name: '心眼',
          cost: '寿命',
          limits: '三次',
          evidence: '代价',
        },
        { op: 'address.upsert', from: '阿棠', to: '沈砚', term: '砚哥', evidence: '当众' },
      ])
      expect(fourth).toMatchObject({ factions: 1, powers: 1, addresses: 1 })
      expect(
        service.ledgerOverview(root).addresses.find((item) => item.term === '砚哥'),
      ).toMatchObject({ context: '公开', evidence: '当众' })

      // 真实模型会把 since/weight 写成“三年前/高”；不能把 NaN 直接写进 NOT NULL 列。
      service.applyLedgerDelta(root, 5, [
        { op: 'faction.upsert', a: '甲', b: '乙', relation: '敌对', since: '三年前' },
        {
          op: 'foreshadow.upsert',
          code: 'FS-TEXT',
          title: '文本数值',
          plantedChapter: '去年',
          weight: '高',
        },
      ])
      expect(
        service.ledgerOverview(root).factions.find((item) => item.a === '甲' && item.b === '乙')
          ?.since,
      ).toBe(5)
      expect(service.foreshadows(root).find((item) => item.code === 'FS-TEXT')).toMatchObject({
        plantedChapter: 5,
        weight: 1,
      })

      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'entity.upsert', kind: '', name: '' }]),
      ).toThrow(InkError)
      expect(() => service.applyLedgerDelta(root, 1, [{ op: 'item.upsert', name: '' }])).toThrow(
        InkError,
      )
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'foreshadow.upsert', code: 'FS-X' }]),
      ).toThrow(InkError)
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'foreshadow.upsert', code: '', title: '' }]),
      ).toThrow(InkError)
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'timeline.add', summary: '', storyTime: '' }]),
      ).toThrow(InkError)
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'faction.upsert', a: '', b: '', relation: '' }]),
      ).toThrow(InkError)
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'power.upsert', owner: '', name: '' }]),
      ).toThrow(InkError)
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'address.upsert', from: '', to: '', term: '' }]),
      ).toThrow(InkError)
      expect(() => service.applyLedgerDelta(root, 1, [{ op: 'faction.upsert' }])).toThrow(InkError)
      expect(() => service.applyLedgerDelta(root, 1, [{ op: 'power.upsert' }])).toThrow(InkError)
      expect(() => service.applyLedgerDelta(root, 1, [{ op: 'address.upsert' }])).toThrow(InkError)

      const stages = new ChapterStageService(service)
      await expect(
        stages.syncLedger(
          root,
          project,
          service.projectSettings(root),
          1,
          fakeModel({ ledger: '{"delta":[{"name":"x"}]}' }),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        stages.syncLedger(
          root,
          project,
          service.projectSettings(root),
          1,
          fakeModel({ ledger: '{bad}' }),
        ),
      ).rejects.toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('P6 机检保留同正文语义失败并阻断', () => {
    const { service, root } = setup()
    try {
      service.markStage(root, 1, 'P4')
      const chapter = service.readChapter(root, 1)
      service.saveCheck(root, 1, {
        schema: 'inkcube/check@1',
        chapter: 1,
        subjectHash: chapter.contentHash,
        semantic: [{ id: 'SEM-01', pass: false, note: '人物状态冲突' }],
      })
      const report = new ChapterStageService(service).check(root, 1)
      expect(report.pass).toBe(false)
      expect(report.blocking.some((finding) => finding.code === 'SEM-01')).toBe(true)
      expect(service.readCheck(root, 1)?.semantic).toEqual([
        { id: 'SEM-01', pass: false, note: '人物状态冲突' },
      ])
    } finally {
      service.closeAll()
    }
  })

  it('P6 语义检查保留机检命中，不覆盖 check 文件', async () => {
    const { service, root, project } = setup()
    try {
      service.saveReview(root, 1, {
        subjectHash: service.readChapter(root, 1).contentHash ?? '',
        scores: Object.fromEntries(
          SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
        ),
        issues: [],
        proofs: [],
      })
      service.markStage(root, 1, 'P4')
      const result = await new ChapterStageService(service).semanticCheck(
        root,
        project,
        1,
        fakeModel({ semantic: semanticPayload }),
      )
      expect(result.issues).toBe(0)
      const check = service.readCheck(root, 1)
      expect(check?.machine).toBeDefined()
      expect(check?.semantic).toHaveLength(5)
      expect((check?.semantic as Array<{ id: string }>).map((item) => item.id)).toEqual([
        'SEM-01',
        'SEM-02',
        'SEM-03',
        'SEM-04',
        'SEM-05',
      ])
    } finally {
      service.closeAll()
    }
  })

  it('P6 门控读取账本快照并阻断连续性冲突', async () => {
    const { service, root } = setup()
    try {
      service.applyLedgerDelta(root, 1, [
        { op: 'item.upsert', name: '账本', owner: '沈砚', state: 'destroyed' },
        { op: 'entity.upsert', kind: '人物', name: '沈砚', status: 'dead', locked: '左眼有疤' },
        {
          op: 'foreshadow.upsert',
          code: 'FS-001',
          title: '账本名字',
          plannedPayoff: 1,
        },
      ])
      service.saveDraft(root, 2, `${DRAFT}\n\n沈砚的右眼在雾里发亮。`)
      const snapshot = service.ledgerSnapshot(root)
      expect(snapshot.items?.[0]).toMatchObject({ name: '账本', state: 'destroyed' })
      expect(snapshot.entities?.[0]).toMatchObject({
        name: '沈砚',
        status: 'dead',
        locked: { eye: '左眼有疤' },
      })
      expect(snapshot.foreshadows?.[0]).toMatchObject({
        code: 'FS-001',
        plannedPayoff: 1,
      })
      expect(service.foreshadows(root)[0]).toMatchObject({
        code: 'FS-001',
        title: '账本名字',
        state: 'advanced',
      })
      expect(service.involvedEntities(root, 1).map((entity) => entity.name)).toContain('沈砚')
      expect(service.involvedEntities(root, 3)).toEqual([])

      const conflicts = service.reconcileLedger(root, 2)
      expect(conflicts.map((item) => item.code)).toEqual(
        expect.arrayContaining(['R-C-02', 'R-C-03', 'R-C-07']),
      )
      expect(conflicts.find((item) => item.code === 'R-C-03')?.diff).toMatchObject({
        type: 'locked_drift',
        entity: '沈砚',
        field: 'eye',
        expected: '左眼有疤',
      })
      expect(service.reconcileLedger(root, 3)).toEqual([])

      // 正文中没有出现账本首次登记的实体 → missing_in_text；
      // 正文出现未登记说话人 → missing_in_ledger。
      service.saveEntity(root, {
        kind: '人物',
        name: '未出场者',
        aliases: [],
        summary: '账本登记但本章未出现',
        firstChapter: 2,
      })
      service.saveDraft(root, 2, `${DRAFT}\n\n沈砚的右眼在雾里发亮。\n\n陌生人说道：“雾要散了。”`)
      const structured = service.reconcileLedger(root, 2)
      expect(structured).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'R-C-01',
            message: expect.stringContaining('未出场者'),
            diff: expect.objectContaining({ type: 'missing_in_text', entity: '未出场者' }),
          }),
          expect.objectContaining({
            code: 'R-C-11',
            diff: expect.objectContaining({ type: 'missing_in_ledger' }),
          }),
        ]),
      )

      service.markStage(root, 2, 'P6')
      service.saveReview(root, 2, {
        ...reviewPayload,
        subjectHash: service.readChapter(root, 2).contentHash,
      })
      service.recordGateReport(
        root,
        2,
        'P4',
        {
          pass: true,
          blocking: [],
          advisory: [],
          evaluatedAt: new Date().toISOString(),
          rulepackVersion: '1.0.0',
        },
        { pipelineStage: 'P6' },
      )
      const report = new ChapterStageService(service).check(root, 2)
      expect(report.pass).toBe(false)
      expect(report.blocking.some((finding) => finding.code === 'R-C-07')).toBe(true)
      expect(report.blocking.some((finding) => finding.code === 'R-C-03')).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('P1 / P6 非法模型输出全部拒绝', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      service.markStage(root, 1, 'P0')
      const worldOnlyRules = await stages.worldPlan(
        root,
        project,
        1,
        fakeModel({
          world: {
            rules: [{ title: '雾中视觉', detail: '半径五米' }],
            locations: [null, { name: '', detail: '' }, { name: '码头', detail: '' }],
            constraints: '不是数组',
            forbidden: [null, '御剑'],
          },
        }),
      )
      expect(worldOnlyRules.rules).toBe(1)
      expect(worldOnlyRules.report.pass).toBe(true)
      await expect(
        stages.worldPlan(
          root,
          project,
          1,
          fakeModel({ world: { rules: [{ title: '只有标题' }] } }),
        ),
      ).rejects.toThrow(InkError)
      const noLocations = await stages.worldPlan(
        root,
        project,
        1,
        fakeModel({ world: { rules: [{ title: 'a', detail: 'b' }], locations: 'x' } }),
      )
      expect(noLocations.rules).toBe(1)
      await expect(
        stages.worldPlan(root, project, 1, fakeModel({ world: '没有 JSON' })),
      ).rejects.toThrow(InkError)
      await expect(
        stages.worldPlan(root, project, 1, fakeModel({ world: '{bad}' })),
      ).rejects.toThrow(InkError)
      await expect(
        stages.worldPlan(root, project, 1, fakeModel({ world: { rules: [] } })),
      ).rejects.toThrow(InkError)
      await expect(
        stages.worldPlan(root, project, 1, fakeModel({ world: { rules: 'x' } })),
      ).rejects.toThrow(InkError)
      await expect(
        stages.worldPlan(
          root,
          project,
          1,
          fakeModel({ world: { rules: [{ title: '', detail: '' }] } }),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        stages.worldPlan(root, project, 1, fakeModel({ world: { rules: [null] } })),
      ).rejects.toThrow(InkError)
      service.markStage(root, 1, 'P4')

      await expect(
        stages.semanticCheck(root, project, 2, fakeModel({ semantic: semanticPayload })),
      ).rejects.toThrow(InkError)
      await expect(
        stages.semanticCheck(root, project, 1, fakeModel({ semantic: '{}' })),
      ).rejects.toThrow(InkError)
      await expect(
        stages.semanticCheck(
          root,
          project,
          1,
          fakeModel({ semantic: { semantic: semanticPayload.semantic.slice(0, 4) } }),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        stages.semanticCheck(root, project, 1, fakeModel({ semantic: { semantic: [null] } })),
      ).rejects.toThrow(InkError)
      await expect(
        stages.semanticCheck(
          root,
          project,
          1,
          fakeModel({
            semantic: {
              semantic: semanticPayload.semantic.map((item, index) =>
                index === 0 ? { pass: true } : item,
              ),
            },
          }),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        stages.semanticCheck(
          root,
          project,
          1,
          fakeModel({
            semantic: {
              semantic: semanticPayload.semantic.map((item, index) =>
                index === 0 ? { ...item, id: 'SEM-02' } : item,
              ),
            },
          }),
        ),
      ).rejects.toThrow(InkError)
      await expect(
        stages.semanticCheck(root, project, 1, fakeModel({ semantic: { semantic: [1] as never } })),
      ).rejects.toThrow(InkError)
      // 合法语义输出里引文定位不到正文时保留结论并标注，不阻断保存。
      const located = await stages.semanticCheck(
        root,
        project,
        1,
        fakeModel({
          semantic: {
            semantic: semanticPayload.semantic.map((item, index) =>
              index === 0 ? { ...item, quote: '正文中不存在的引文', note: '' } : item,
            ),
          },
        }),
      )
      expect(located.semantic[0]?.quote).toBeUndefined()
      expect(located.semantic[0]?.note).toContain('引文未能在正文定位')
      await expect(
        stages.syncLedger(
          root,
          project,
          service.projectSettings(root),
          1,
          fakeModel({ ledger: '没有 JSON' }),
        ),
      ).rejects.toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('P8 空章与摘要卡非法输出全部拒绝', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      await expect(
        stages.finalize(root, project, 2, fakeModel({ summary: summaryPayload })),
      ).rejects.toThrow(InkError)

      const invalid: unknown[] = [
        '没有 JSON 对象',
        '{bad}',
        { summary: {}, handoff: {} },
        { summary: summaryPayload.summary, handoff: {} },
        { summary: [], handoff: {} },
        { summary: summaryPayload.summary },
        { summary: { ...summaryPayload.summary, cast: [] }, handoff: summaryPayload.handoff },
        { summary: { ...summaryPayload.summary, 风险: '   ' }, handoff: summaryPayload.handoff },
      ]
      for (const payload of invalid) {
        await expect(
          stages.finalize(root, project, 1, fakeModel({ summary: payload })),
        ).rejects.toThrow(InkError)
      }
      expect(existsSync(join(root, 'summary/ch001.card.yaml'))).toBe(false)
      expect(existsSync(join(root, 'reviews/ch001.final.yaml'))).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('过期评审、P6 门槛、P8 门槛与 P7 delta 非法项全部拒绝', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      const chapter = service.readChapter(root, 1)

      service.saveReview(root, 1, {
        ...reviewPayload,
        subjectHash: 'sha256:stale',
      })
      await expect(stages.suggest(root, project, 1, fakeModel())).rejects.toThrow(InkError)

      service.markStage(root, 1, 'P7')
      await expect(stages.finalize(root, project, 1, fakeModel())).rejects.toThrow(InkError)

      service.saveReview(root, 1, {
        ...reviewPayload,
        scores: { 'R-W-01': 1 },
        subjectHash: chapter.contentHash,
      })
      service.markStage(root, 1, 'P4')
      expect(() => stages.check(root, 1)).toThrow(InkError)
      service.markStage(root, 1, 'P7')
      await expect(stages.finalize(root, project, 1, fakeModel())).rejects.toThrow(InkError)

      service.markStage(root, 1, 'P6')
      for (const ledger of [
        { delta: 'not-array' },
        { delta: [null] },
        { delta: [{}] },
        { delta: Array.from({ length: 101 }, () => ({ op: 'timeline.add' })) },
      ]) {
        await expect(
          stages.syncLedger(root, project, service.projectSettings(root), 1, fakeModel({ ledger })),
        ).rejects.toThrow(InkError)
      }
    } finally {
      service.closeAll()
    }
  })

  it('P8 阶段在合法摘要下真实落盘并归档', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      passP6(service, root)
      service.markStage(root, 1, 'P7')
      const result = await stages.finalize(root, project, 1, fakeModel({ summary: summaryPayload }))
      expect(result.receipt.txid).toBeTruthy()
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(existsSync(join(root, 'summary/ch001.card.yaml'))).toBe(true)
      expect(existsSync(join(root, 'handoff/ch001.yaml'))).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('P8 摘要/交接缺到期或逾期伏笔编号时触发一次修复并继续归档', async () => {
    const { service, root, project } = setup()
    let calls = 0
    const base = fakeModel()
    const model: StageModel = {
      async complete(request) {
        if (request.purpose !== 'summary') return base.complete(request)
        calls += 1
        if (calls === 1) return { text: JSON.stringify(summaryPayload), costCents: 5 }
        return {
          text: JSON.stringify({
            summary: { ...summaryPayload.summary, 伏笔动作: 'FS-009 本章实质推进' },
            handoff: summaryPayload.handoff,
          }),
          costCents: 5,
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
      passP6(service, root)
      service.markStage(root, 1, 'P7')
      const result = await new ChapterStageService(service).finalize(root, project, 1, model)
      expect(calls).toBe(2)
      expect(result.costCents).toBe(10)
      expect(result.report.pass).toBe(true)
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(String(service.readSummary(root, 1)?.summary?.伏笔动作)).toContain('FS-009')
    } finally {
      service.closeAll()
    }
  })

  it('P8 摘要/交接修复后仍缺到期伏笔编号时拒绝且不落盘', async () => {
    const { service, root, project } = setup()
    let calls = 0
    const base = fakeModel()
    const model: StageModel = {
      async complete(request) {
        if (request.purpose !== 'summary') return base.complete(request)
        calls += 1
        return { text: JSON.stringify(summaryPayload), costCents: 5 }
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
      passP6(service, root)
      service.markStage(root, 1, 'P7')
      await expect(
        new ChapterStageService(service).finalize(root, project, 1, model),
      ).rejects.toThrow(/未记录到期或逾期伏笔：FS-009/u)
      expect(calls).toBe(2)
      expect(existsSync(join(root, 'summary/ch001.card.yaml'))).toBe(false)
      expect(existsSync(join(root, 'reviews/ch001.final.yaml'))).toBe(false)
      expect(service.readChapter(root, 1).status).not.toBe('done')
    } finally {
      service.closeAll()
    }
  })

  it('P8 摘要缺字段时先做一次结构修复，修复成功后落盘', async () => {
    const { service, root, project } = setup()
    const base = fakeModel({ summary: summaryPayload })
    let summaryCalls = 0
    const model: StageModel = {
      async complete(request) {
        if (request.purpose !== 'summary') return base.complete(request)
        summaryCalls += 1
        if (summaryCalls === 1) {
          return { text: '{"summary":{},"handoff":{}}', costCents: 5 }
        }
        return base.complete(request)
      },
    }
    try {
      const stages = new ChapterStageService(service)
      passP6(service, root)
      service.markStage(root, 1, 'P7')
      const result = await stages.finalize(root, project, 1, model)
      expect(result.costCents).toBe(10)
      expect(summaryCalls).toBe(2)
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(existsSync(join(root, 'summary/ch001.card.yaml'))).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('P7 账本 delta 的伏笔编号统一大写并写入 paidChapter', () => {
    const { service, root } = setup()
    try {
      service.applyLedgerDelta(root, 1, [
        {
          op: 'foreshadow.upsert',
          code: 'fs-009',
          title: '账本名字',
          state: 'advanced',
          plannedPayoff: 2,
        },
      ])
      expect(service.foreshadows(root)).toContainEqual(
        expect.objectContaining({ code: 'FS-009', state: 'advanced' }),
      )
      // 后续章节用混合大小写编号回收：命中同一行并写 paidChapter。
      service.applyLedgerDelta(root, 2, [
        { op: 'foreshadow.upsert', code: 'Fs-009', title: '账本名字', state: 'paid' },
      ])
      expect(service.ledgerSnapshot(root).foreshadows).toContainEqual(
        expect.objectContaining({ code: 'FS-009', state: 'paid', paidChapter: 2 }),
      )
      // 回退请求被忽略，不新增重复记录。
      service.applyLedgerDelta(root, 3, [
        { op: 'foreshadow.upsert', code: 'FS-009', title: '账本名字', state: 'planted' },
      ])
      const rows = service.foreshadows(root).filter((item) => item.code === 'FS-009')
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ state: 'paid', paidChapter: 2 })
    } finally {
      service.closeAll()
    }
  })

  it('P5 修订输出被截断时拒绝保存半章，正常 length 结束但完整文本可继续', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      await expect(
        stages.suggest(root, project, 1, {
          async complete() {
            return { text: '# 第1章 雾\n\n半截', costCents: 1, finishReason: 'length' }
          },
        }),
      ).rejects.toThrow(/截断/)
      const complete = await stages.suggest(root, project, 1, {
        async complete() {
          return {
            text: `${DRAFT}\n\n${'补足完整正文。'.repeat(80)}`,
            costCents: 1,
            finishReason: 'length',
          }
        },
      })
      expect(complete.text).toContain('第1章 雾')
    } finally {
      service.closeAll()
    }
  })

  it('P8 定稿拒绝空 handoff，评审保留 machineOverrides', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      const reviewed = await stages.review(
        root,
        project,
        1,
        fakeModel({
          review: {
            ...reviewPayload,
            machineOverrides: [{ code: 'R-W-14', reason: '实际字数达标', quote: QUOTE }],
          },
        }),
      )
      expect(reviewed.report.pass).toBe(true)
      passP6(service, root)
      service.markStage(root, 1, 'P7')
      await expect(
        stages.finalize(
          root,
          project,
          1,
          fakeModel({ summary: { summary: summaryPayload.summary, handoff: {} } }),
        ),
      ).rejects.toThrow(/handoff 不能为空/)
    } finally {
      service.closeAll()
    }
  })

  it('P4 评审记录不会被 P6 提交重算机检分覆盖', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      const result = await stages.review(root, project, 1, fakeModel({ review: reviewPayload }))
      expect(result.report.pass).toBe(true)
      const before = service.readReview(root, 1)
      try {
        service.submitStage(root, 1, 'P6')
      } catch {
        // 即使 P6 门控阻断，也不能改写 P4 评审文件。
      }
      expect(service.readReview(root, 1)).toEqual(before)
    } finally {
      service.closeAll()
    }
  })

  it('已归档章与非法阶段的模型入口在调用模型前被拒绝', async () => {
    const { service, root, project } = setup()
    try {
      const stages = new ChapterStageService(service)
      passP6(service, root)
      service.markStage(root, 1, 'P7')
      await stages.finalize(root, project, 1, fakeModel({ summary: summaryPayload }))
      expect(service.readChapter(root, 1).status).toBe('done')
      let calls = 0
      const model: StageModel = {
        async complete() {
          calls += 1
          return { text: '{}', costCents: 1 }
        },
      }
      expect(() => stages.check(root, 1)).toThrow(/已归档/)
      await expect(stages.review(root, project, 1, model)).rejects.toThrow(/已归档/)
      await expect(stages.worldPlan(root, project, 1, model)).rejects.toThrow(/已归档/)
      await expect(stages.semanticCheck(root, project, 1, model)).rejects.toThrow(/已归档/)
      await expect(stages.suggest(root, project, 1, model)).rejects.toThrow(/已归档/)
      expect(calls).toBe(0)

      service.saveDraft(root, 2, '# 第2章 雾\n\n正文。')
      expect(() => stages.check(root, 2)).toThrow(/不能执行 P6/)
    } finally {
      service.closeAll()
    }
  })
})
