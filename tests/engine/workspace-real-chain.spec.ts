import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import { inspectMaterialFile, WorkspaceService } from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

const quote = '雾把码头吃掉了，连灯都只剩一团黄。'

function validBody(): string {
  return [
    quote,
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
}

function text(): string {
  return `# 第1章 雾\n\n${validBody()}`
}

function createInput(root: string) {
  return {
    title: '雾港档案',
    genre: '悬疑' as const,
    platform: 'fanqie' as const,
    stylePack: 'cold-suspense' as const,
    totalChapters: 12,
    wordsMin: 10,
    wordsMax: 2000,
    budgetCents: 3000,
    rootPath: root,
    meta: {
      author: '夜航员',
      tags: ['雾港', '账本'],
      premise: '巡夜人在账本最后一页看见自己的名字。',
      targetAudience: '男频悬疑读者',
      pov: '第三人称限制视角',
      updateCadence: '日更 4000 字',
    },
  }
}

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  return { base, root, service }
}

describe('workspace real project chain', () => {
  it('项目详情 / 设置更新 / 复制 / 删除回收', async () => {
    const { base, root, service } = setup()
    try {
      const project = service.create(createInput(root))
      const detail = service.detail(root)
      expect(detail.health).toBe('green')
      expect(detail.wordsMin).toBe(10)
      expect(detail.meta).toMatchObject({
        author: '夜航员',
        tags: ['雾港', '账本'],
        targetAudience: '男频悬疑读者',
        pov: '第三人称限制视角',
        updateCadence: '日更 4000 字',
      })
      expect(detail.recovery.needsHumanReview).toBe(false)
      expect(service.confirmStyle(root, true)).toMatchObject({
        stylePack: 'cold-suspense',
        strict: true,
      })
      expect(readFileSync(join(root, 'state/style-gate.yaml'), 'utf8')).toContain('confirmedAt')

      const updated = service.updateProject(root, {
        budgetCents: 9900,
        minScore: 128,
        totalChapters: 24,
        wordsMin: 200,
        wordsMax: 3000,
      })
      expect(updated.budgetCents).toBe(9900)
      expect(updated.minScore).toBe(128)
      expect(updated.totalChapters).toBe(24)
      expect(() => service.updateProject(root, { minScore: 999 })).toThrow(InkError)
      expect(() => service.updateProject(root, { wordsMin: 9000, wordsMax: 10 })).toThrow(InkError)

      service.saveChapterPlan(root, 1, {
        title: '雾',
        pov: '沈砚',
        goal: '找到账本',
        obstacle: '管事阻拦',
        hook: '账本最后',
        beats: Array.from({ length: 6 }, (_, index) => ({
          goal: `目标${index + 1}`,
          obstacle: '阻力',
          turn: '转折',
        })),
      })
      service.applyLedgerDelta(root, 1, [
        { op: 'entity.upsert', kind: '人物', name: '沈砚', aliases: ['阿砚'], summary: '主角' },
      ])
      service.saveBlueprint(root, { schema: 'inkcube/blueprint@1', logline: '雾港' })
      const material = await inspectMaterialFile(
        '世界设定.md',
        new TextEncoder().encode('雾灯必须以鲸油为燃料。'),
      )
      service.saveMaterials(root, [material])
      const copyRoot = join(base, 'copy')
      const copied = service.copyProject({
        projectId: project.id,
        title: '雾港档案·副本',
        rootPath: copyRoot,
      })
      expect(copied.title).toBe('雾港档案·副本')
      expect(service.styleStrict(copyRoot)).toBe(true)
      expect(service.detail(copyRoot).meta).toMatchObject({
        author: '夜航员',
        tags: ['雾港', '账本'],
      })
      expect(readFileSync(join(copyRoot, 'outline/blueprint.yaml'), 'utf8')).toContain('雾港')
      expect(service.outline(copyRoot)).toHaveLength(1)
      expect(readFileSync(join(copyRoot, 'plans/ch001.chapter.yaml'), 'utf8')).toContain('找到账本')
      expect(service.materials(copyRoot).map((item) => item.name)).toEqual(['世界设定.md'])
      expect(service.materialSnapshots(copyRoot)[0]?.content).toContain('鲸油')
      expect(service.entities(copyRoot).map((entity) => entity.name)).toContain('沈砚')
      expect(service.quality(copyRoot)).toHaveLength(1)
      expect(service.quality(copyRoot)[0]).toMatchObject({
        chapterNo: 1,
        status: 'P2',
        wordCount: 0,
      })

      expect(() => service.deleteProject({ projectId: project.id, confirmTitle: '错名' })).toThrow(
        InkError,
      )
      const deleted = service.deleteProject({ projectId: project.id, confirmTitle: '雾港档案' })
      expect(service.list().some((item) => item.id === project.id)).toBe(false)
      expect(readFileSync(join(deleted.movedTo, 'inkcube.db')).length).toBeGreaterThan(0)
    } finally {
      service.closeAll()
    }
  })

  it('示例项目生成真实章节 / 账本 / 轨迹，并从下一章继续', async () => {
    const { base, root, service } = setup()
    try {
      const sample = await service.createSampleProject(root)
      expect(sample.title).toBe('雾港档案')
      expect(sample.archivedChapters).toBe(3)
      expect(service.nextChapterNo(root)).toBe(4)
      expect(service.detail(root).totalWords).toBeGreaterThan(0)
      expect(service.entities(root).map((entity) => entity.name)).toContain('沈砚')
      const ledger = service.ledgerOverview(root)
      expect(ledger.foreshadows[0]?.code).toBe('FS-001')
      expect(ledger.timeline.length).toBeGreaterThan(0)
      expect(ledger.factions.length).toBeGreaterThan(0)
      expect(ledger.powers.length).toBeGreaterThan(0)
      expect(ledger.items.length).toBeGreaterThan(0)
      expect(ledger.addresses.length).toBeGreaterThan(0)
      expect(ledger.taboos.length).toBeGreaterThan(0)
      expect(service.runs(root).length).toBeGreaterThan(0)
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(service.readChapterPlan(root, 4)?.title).toBe('账本末页')
      expect(service.pipelineStatus(root, 4).stage).toBe('P2')
      expect(service.compareWithArchive(root, 1).hasArchivedVersion).toBe(true)

      const again = await service.createSampleProject(root)
      expect(again.id).toBe(sample.id)
      expect(base).toBeTruthy()
    } finally {
      service.closeAll()
    }
  })

  it('修订版本读取 / 恢复 / 归档对比与拒绝已归档恢复', async () => {
    const { root, service } = setup()
    try {
      service.create(createInput(root))
      service.saveDraft(root, 1, text(), 'human:first')
      const first = service.revisions(root, 1)[0]!
      service.saveDraft(root, 1, `${text()}\n\n新的一行。`, 'agent:drafter', 'revise')
      const detail = service.revisionContent(root, 1, first.id)
      expect(detail.content).toBe(text())
      expect(detail.preview).toContain('雾把码头')

      const restored = service.restoreRevision(root, 1, first.id, '恢复初版')
      expect(restored.text).toBe(text())
      expect(restored.status).toBe('P3')
      expect(service.revisionRounds(root, 1)).toBe(0)
      expect(service.incrementRevisionRound(root, 1)).toBe(1)
      expect(service.incrementRevisionRound(root, 1)).toBe(2)
      expect(service.revisionRounds(root, 1)).toBe(2)
      expect(service.revisionRoundStats(root, 1)).toEqual({ manual: 2, auto: 0, total: 2 })
      expect(service.incrementAutoRevisionRound(root, 1)).toBe(1)
      expect(service.revisionRoundStats(root, 1)).toEqual({ manual: 2, auto: 1, total: 3 })

      await service.archive(root, 1, '雾', text(), 130)
      expect(service.compareWithArchive(root, 1).changedCharacters).toBe(0)
      expect(() => service.restoreRevision(root, 1, first.id)).toThrow(InkError)
      expect(() => service.saveDraft(root, 1, `${text()}\n\n归档后直接写。`)).toThrow(InkError)
      service.transitionStage(root, 1, 'P3', '重新打开做对比测试')
      service.saveDraft(root, 1, `${text()}\n\n改过的段落。`)
      const compared = service.compareWithArchive(root, 1)
      expect(compared.hasArchivedVersion).toBe(true)
      expect(compared.insertedCharacters).toBeGreaterThan(0)
    } finally {
      service.closeAll()
    }
  })

  it('issue 锚点 / 豁免 / 成本与轨迹增量', () => {
    const { root, service } = setup()
    try {
      const project = service.create(createInput(root))
      service.saveDraft(root, 1, text())
      const scores = Object.fromEntries(SCORE_DIMENSIONS.map((dimension) => [dimension.id, 10]))
      service.saveReview(root, 1, {
        scores,
        issues: [
          {
            code: 'R-F-03',
            severity: 'blocking',
            message: '引号混用',
            anchor: { quote },
          },
        ],
      })
      const before = service.issues(root, 1)
      expect(before[0]?.code).toBe('R-F-03')
      expect(before[0]?.anchor?.paragraph).toBeGreaterThanOrEqual(0)
      expect(before[0]?.exempt).toBe(true)

      const exemption = service.saveExemption(root, {
        chapterNo: 1,
        code: 'R-F-03',
        reason: '作者确认此处引号属于排版试验',
      })
      expect(exemption.projectId).toBe(project.id)
      expect(service.exemptions(root, 1)).toHaveLength(1)
      expect(service.issues(root, 1)[0]?.exempted).toBe(true)
      expect(() =>
        service.saveExemption(root, { chapterNo: 1, code: 'R-C-03', reason: '锁定字段不能豁免' }),
      ).toThrow(InkError)
      expect(() =>
        service.saveExemption(root, { chapterNo: 1, code: 'R-F-03', reason: '太短' }),
      ).toThrow(InkError)

      const run = service.traceStart(root, {
        projectId: project.id,
        chapterNo: 1,
        agentId: 'drafter',
        stage: 'P3',
        model: 'deepseek-v4-flash',
      })
      service.traceRequest(root, run.id, {
        messages: [
          { role: 'system', content: 'system' },
          { role: 'user', content: '写第 1 章' },
        ],
        model: 'deepseek-v4-flash',
        maxOutputTokens: 1000,
      })
      service.traceAppend(root, run.id, 'assistant', { content: '正文' })
      service.traceFinish(root, run.id, 'ok', { tokensIn: 100, tokensOut: 50, costCents: 2 })
      expect(service.eventsSince(root, 0)).toHaveLength(4)
      expect(service.verifyTrace(root, run.id)).toMatchObject({
        trace: true,
        sequence: true,
        transaction: true,
      })
      expect(service.projectIdForRun(run.id)).toBe(project.id)
      const replay = service.traceReplayRequest(root, run.id)
      expect(replay.messages.map((message) => message.role)).toEqual(['system', 'user'])
      expect(replay.messages.at(-1)?.content).toBe('写第 1 章')

      service.recordCost(root, {
        agentId: 'drafter',
        model: 'deepseek-v4-flash',
        tokensIn: 100,
        tokensOut: 50,
        costCents: 2,
      })
      const cost = service.costSummary(root)
      expect(cost.projectCents).toBe(2)
      expect(cost.tokensIn).toBe(100)
      expect(cost.chapterUsage[0]?.chapterNo).toBe(1)
    } finally {
      service.closeAll()
    }
  })

  it('机检覆盖模型自评并写 machine_score 证据', () => {
    const { root, service } = setup()
    try {
      service.create(createInput(root))
      service.saveDraft(root, 1, text())
      const max = Object.fromEntries(
        SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
      )
      service.saveReview(root, 1, {
        scores: max,
        issues: [],
        proofs: [
          { kind: 'opening', quote: '雾把码头吃掉了，连灯都只剩一团黄。' },
          { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
          { kind: 'ending', quote: '账本最后一页写着他自己的名字，竟然是他自己。' },
        ],
      })
      service.markStage(root, 1, 'P3')
      const report = service.submitStage(root, 1, 'P4')
      expect(report.pass).toBe(true)
      const status = service.pipelineStatus(root, 1)
      expect(status.stage).toBe('P4')
      expect(status.score).not.toBe(150)
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      const rows = handle?.database.db
        .prepare('SELECT count(*) AS count FROM machine_score')
        .get() as { count: number }
      expect(rows.count).toBe(5)
      const review = service.readReview(root, 1)
      expect(review?.modelScores).toBeTruthy()
      expect(review?.machine).toBeTruthy()
      // 正文变化后旧机检证据必须失效，否则质量台会拿上一版分数冒充当前分。
      service.saveDraft(root, 1, `${text()}\n\n正文已变化。`)
      const after = handle?.database.db
        .prepare('SELECT count(*) AS count FROM machine_score')
        .get() as { count: number }
      expect(after.count).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('INV-TX：归档 committed manifest 与磁盘文件一致，篡改后失败', async () => {
    const { root, service } = setup()
    try {
      const project = service.create(createInput(root))
      service.saveDraft(root, 1, text())
      await service.archive(root, 1, '雾', text(), 120)
      const run = service.runs(root).find((item) => item.stage === 'P9')
      expect(run).toBeTruthy()
      expect(service.verifyTrace(root, run!.id)).toMatchObject({
        trace: true,
        sequence: true,
        transaction: true,
      })
      writeFileSync(join(root, 'chapters/chapter-001.md'), `${text()}\n篡改`, 'utf8')
      const tampered = service.verifyTrace(root, run!.id)
      expect(tampered.transaction).toBe(false)
      expect(tampered.error).toContain('INV-TX')
      expect(project.id).toBeTruthy()
    } finally {
      service.closeAll()
    }
  })

  it('INV-TX 校验四位数章号归档文件（chapter-1000.md）', async () => {
    const { root, service } = setup()
    try {
      service.create({ ...createInput(root), totalChapters: 2000 })
      const body = '# 第1000章 雾\n\n雾把码头吃掉了。'
      service.saveDraft(root, 1000, body)
      await service.archive(root, 1000, '雾', body, 120)
      const run = service
        .runs(root)
        .filter((item) => item.stage === 'P9')
        .at(-1)
      expect(run).toBeTruthy()
      expect(service.verifyTrace(root, run!.id)).toMatchObject({
        trace: true,
        sequence: true,
        transaction: true,
      })
      writeFileSync(join(root, 'chapters/chapter-1000.md'), `${body}\n篡改`, 'utf8')
      const tampered = service.verifyTrace(root, run!.id)
      expect(tampered.transaction).toBe(false)
      expect(tampered.error).toContain('INV-TX')
    } finally {
      service.closeAll()
    }
  })

  it('INV-TX 不把后续章节更新的账本聚合文件误判为篡改', async () => {
    const { root, service } = setup()
    try {
      const project = service.create(createInput(root))
      service.saveDraft(root, 1, text())
      await service.archive(root, 1, '雾', text(), 120)
      const run = service.runs(root).find((item) => item.stage === 'P9')
      expect(run).toBeTruthy()
      writeFileSync(join(root, 'ledger/entities.yaml'), 'entities: []\n', 'utf8')
      expect(service.verifyTrace(root, run!.id)).toMatchObject({
        trace: true,
        sequence: true,
        transaction: true,
      })
      expect(project.id).toBeTruthy()
    } finally {
      service.closeAll()
    }
  })

  it('INV-TX 对重新归档前的旧事务只校验 journal 状态', async () => {
    const { root, service } = setup()
    try {
      const project = service.create(createInput(root))
      service.saveDraft(root, 1, text())
      await service.archive(root, 1, '雾', text(), 120)
      const firstRun = service.runs(root).find((item) => item.stage === 'P9')
      expect(firstRun).toBeTruthy()
      const revised = `${text()}\n\n他在雾里又走了一步。`
      service.transitionStage(root, 1, 'P3', '重新归档测试')
      service.saveDraft(root, 1, revised)
      await service.archive(root, 1, '雾', revised, 121)
      expect(service.verifyTrace(root, firstRun!.id)).toMatchObject({
        trace: true,
        sequence: true,
        transaction: true,
      })
      const latestRun = service.runs(root).find((item) => item.stage === 'P9')
      expect(latestRun).toBeTruthy()
      expect(service.verifyTrace(root, latestRun!.id)).toMatchObject({
        trace: true,
        sequence: true,
        transaction: true,
      })
      expect(project.id).toBeTruthy()
    } finally {
      service.closeAll()
    }
  })

  it('崩溃恢复状态可读、可确认，recoverAll 不残留锁定', () => {
    const { root, service } = setup()
    try {
      service.create(createInput(root))
      mkdirSync(join(root, 'state'), { recursive: true })
      writeFileSync(
        join(root, 'state/recovery.json'),
        JSON.stringify({
          schema: 'inkcube/recovery@1',
          partial: ['tx-1'],
          at: '2026-12-04T00:00:00.000Z',
          note: 'half',
        }),
      )
      expect(service.recoveryStatus(root)).toMatchObject({
        needsHumanReview: true,
        partial: ['tx-1'],
      })
      expect(service.recoveryStatus(root).note).toBe('half')
      expect(service.acknowledgeRecovery(root).needsHumanReview).toBe(false)
      expect(service.recoveryStatus(root).partial).toEqual(['tx-1'])

      service.closeAll()
      const reopened = new WorkspaceService(join(root, '..', 'shelf.json'))
      try {
        expect(reopened.recoverAll()).toHaveLength(1)
        expect(reopened.recoveryStatus(root).needsHumanReview).toBe(false)
        expect(reopened.open(root).id).toBeTruthy()
      } finally {
        reopened.closeAll()
      }
    } finally {
      service.closeAll()
    }
  })
})
