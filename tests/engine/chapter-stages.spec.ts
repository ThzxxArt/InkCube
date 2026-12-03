import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import { ChapterStageService, WorkspaceService, type StageModel } from '@inkcube/engine'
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
  '***',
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
  ],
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
  service.saveReview(root, 1, {
    scores,
    issues: [{ code: 'R-P-01', severity: 'blocking', message: '钩子不足' }],
    proofs: [
      { kind: 'opening', quote: QUOTE },
      { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
      { kind: 'ending', quote: '账本最后一页写着他自己的名字，竟然是他自己。' },
    ],
  })
  return { service, root, project }
}

describe('P5/P6/P7 chapter stages', () => {
  it('P5 修订按 review issues 更新正文并推进状态', async () => {
    const { service, root, project } = setup()
    try {
      const report = await new ChapterStageService(service).revise(root, project, 1, fakeModel())
      expect(report.costCents).toBe(5)
      expect(report.issues).toBe(1)
      expect(report.text).toContain('# 第1章 雾')
      expect(service.readChapter(root, 1).text).toBe(report.text)
      expect(service.readChapter(root, 1).status).toBe('P5')
      expect(service.pipelineStatus(root, 1).stage).toBe('P5')
      expect(() => new ChapterStageService(service).check(root, 1)).not.toThrow()
      expect(service.readChapter(root, 1).status).toBe('P6')
    } finally {
      service.closeAll()
    }
  })

  it('P7 账本 delta 事务写入四类表并落盘', async () => {
    const { service, root, project } = setup()
    try {
      const result = await new ChapterStageService(service).syncLedger(
        root,
        project,
        service.projectSettings(root),
        1,
        fakeModel(),
      )
      expect(result).toMatchObject({ entities: 1, items: 1, foreshadows: 1, timeline: 1 })
      expect(result.report.pass).toBe(true)
      expect(service.entities(root).find((item) => item.name === '沈砚')?.locked).toBe('左眼有疤')
      expect(service.readChapter(root, 1).status).toBe('P7')
      expect(existsSync(join(root, 'ledger/ch001.delta.yaml'))).toBe(true)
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
      ])
      expect(first).toMatchObject({ entities: 1, items: 1, foreshadows: 1, timeline: 1 })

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
      ])
      expect(second).toMatchObject({ entities: 1, items: 1, foreshadows: 1, timeline: 1 })
      expect(service.entities(root).find((item) => item.name === '沈砚')?.summary).toBe('主角更新')
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'entity.upsert', kind: '', name: '' }]),
      ).toThrow(InkError)
      expect(() => service.applyLedgerDelta(root, 1, [{ op: 'item.upsert', name: '' }])).toThrow(
        InkError,
      )
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'foreshadow.upsert', code: '', title: '' }]),
      ).toThrow(InkError)
      expect(() =>
        service.applyLedgerDelta(root, 1, [{ op: 'timeline.add', summary: '', storyTime: '' }]),
      ).toThrow(InkError)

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
})
