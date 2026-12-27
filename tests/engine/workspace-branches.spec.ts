import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import { WorkspaceService } from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

const quote = '雾把码头吃掉了，连灯都只剩一团黄。'

function input(root: string) {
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
  }
}

function text(extra = ''): string {
  return `# 第1章 雾\n\n${quote}\n\n沈砚想要找到账本，却听见身后有人喊他。\n\n……\n\n账本最后一页写着他自己的名字。${extra}`
}

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  return { base, root, service }
}

function handleOf(service: WorkspaceService, root: string): InkDatabase {
  const handle = (
    service as unknown as { handles: Map<string, { database: InkDatabase }> }
  ).handles.get(root)
  if (!handle) throw new Error('handle missing')
  return handle.database
}

describe('workspace branch coverage', () => {
  it('健康度红黄绿、下一章与设置默认分支', async () => {
    const { root, service } = setup()
    try {
      const project = service.create(input(root))
      expect(service.nextChapterNo(root)).toBe(1)
      service.saveDraft(root, 1, text())
      await service.archive(root, 1, '雾', text(), 110)
      expect(service.detail(root).health).toBe('yellow')
      service.saveDraft(root, 2, text())
      await service.archive(root, 2, '雾二', text(), 80)
      expect(service.detail(root).health).toBe('red')
      expect(service.nextChapterNo(root)).toBe(3)
      service.savePlannedChapter(root, 6, '未来章')
      expect(() => service.updateProject(root, { totalChapters: 5 })).toThrow(InkError)
      const unchanged = service.updateProject(root, {})
      expect(unchanged.totalChapters).toBe(12)
      for (const patch of [
        { wordsMin: 0 },
        { wordsMax: 5 },
        { budgetCents: 0 },
        { totalChapters: 0 },
      ]) {
        expect(() => service.updateProject(root, patch)).toThrow(InkError)
      }
      expect(service.detail(root).id).toBe(project.id)
    } finally {
      service.closeAll()
    }
  })

  it('复制 / 删除的边界错误', () => {
    const { root, service } = setup()
    try {
      const project = service.create(input(root))
      expect(() =>
        service.copyProject({ projectId: 'missing', title: 'x', rootPath: root }),
      ).toThrow(InkError)
      expect(() =>
        service.copyProject({ projectId: project.id, title: '', rootPath: join(root, '..', 'x') }),
      ).toThrow(InkError)
      expect(() =>
        service.copyProject({ projectId: project.id, title: 'x', rootPath: '' }),
      ).toThrow(InkError)
      expect(() =>
        service.copyProject({ projectId: project.id, title: 'x', rootPath: join(root, 'inside') }),
      ).toThrow(InkError)
      rmSync(join(root, 'outline'), { recursive: true, force: true })
      const copied = service.copyProject({
        projectId: project.id,
        title: '无大纲副本',
        rootPath: join(root, '..', 'copy'),
      })
      expect(copied.title).toBe('无大纲副本')
      expect(() => service.deleteProject({ projectId: 'missing', confirmTitle: 'x' })).toThrow(
        InkError,
      )
      expect(
        service.deleteProject({ projectId: project.id, confirmTitle: '雾港档案' }).movedTo,
      ).toContain('deleted-')
    } finally {
      service.closeAll()
    }
  })

  it('复制保留 minScore；导入跳过空白规划章从第 1 章开始', () => {
    const { base, root, service } = setup()
    try {
      const project = service.create({ ...input(root), minScore: 133 })
      const copyRoot = join(base, 'copy')
      service.copyProject({ projectId: project.id, title: '保留门槛副本', rootPath: copyRoot })
      expect(service.projectSettings(copyRoot).minScore).toBe(133)

      service.savePlannedChapter(root, 5, '空白规划章')
      const imported = service.importChapters(root, [
        { title: '导入一', content: '第一段。', startLine: 1, chars: 4 },
        { title: '导入二', content: '第二段。', startLine: 3, chars: 4 },
      ])
      expect(imported.map((chapter) => chapter.chapterNo)).toEqual([1, 2])
      expect(service.readChapter(root, 1).text).toContain('# 第1章 导入一')
    } finally {
      service.closeAll()
    }
  })

  it('重复保存相同正文不追加 revision，也不把阶段退回 P3', () => {
    const { root, service } = setup()
    try {
      service.create(input(root))
      const body = '# 第1章 重复保存\n\n正文。'
      service.saveDraft(root, 1, body)
      service.transitionStage(root, 1, 'P4')
      const before = service.revisions(root, 1).length
      service.saveDraft(root, 1, body)
      expect(service.revisions(root, 1)).toHaveLength(before)
      expect(service.pipelineStatus(root, 1).stage).toBe('P4')
      expect(service.readChapter(root, 1).text).toBe(body)
    } finally {
      service.closeAll()
    }
  })

  it('恢复状态的分支与坏书架恢复', () => {
    const { base, root, service } = setup()
    try {
      service.create(input(root))
      expect(service.recoveryStatus(root)).toEqual({ needsHumanReview: false, partial: [] })
      expect(service.acknowledgeRecovery(root).partial).toEqual([])
      mkdirSync(join(root, 'state'), { recursive: true })
      writeFileSync(
        join(root, 'state/recovery.json'),
        JSON.stringify({ partial: 'bad', at: 42, note: 9 }),
        'utf8',
      )
      expect(service.recoveryStatus(root)).toEqual({
        needsHumanReview: false,
        partial: [],
        at: undefined,
        note: undefined,
      })
      writeFileSync(
        join(root, 'state/recovery.json'),
        JSON.stringify({ partial: ['tx'], at: 'now', note: 'n' }),
        'utf8',
      )
      expect(service.acknowledgeRecovery(root).needsHumanReview).toBe(false)
      expect(service.acknowledgeRecovery(root).needsHumanReview).toBe(false)
      writeFileSync(join(base, 'shelf.json'), JSON.stringify([join(base, 'broken')]), 'utf8')
      const broken = new WorkspaceService(join(base, 'shelf.json'))
      try {
        const results = broken.recoverAll()
        expect(results[0]?.needsHumanReview).toBe(true)
      } finally {
        broken.closeAll()
      }
    } finally {
      service.closeAll()
    }
  })

  it('issue 的各种锚点 / gate / severity 组合与过期豁免', () => {
    const { root, service } = setup()
    try {
      const project = service.create(input(root))
      service.saveDraft(root, 1, text())
      const db = handleOf(service, root).db
      db.prepare(
        `INSERT INTO gate_result
         (id, project_id, chapter_no, stage, rulepack_version, pass, blocking_json, advisory_json, evaluated_at)
         VALUES ('g1', ?, 1, 'P6', '1.0.0', 0, ?, ?, '2026-12-04T00:00:00.000Z')`,
      ).run(
        project.id,
        JSON.stringify([
          {
            gate: 'PG-06',
            code: 'R-C-03',
            severity: 'blocking',
            message: '锁定漂移',
            quote,
            fixHint: '改正文',
          },
          { gate: 'bad', code: 'R-X-00', severity: 'report', message: 'x' },
          null,
          'bad',
        ]),
        JSON.stringify([
          {
            gate: 'PG-04',
            code: 'R-F-06',
            severity: 'advisory',
            message: '段首空格',
            anchor: { quote: '不存在的引文' },
            fixHint: '删空格',
          },
        ]),
      )
      const issues = service.issues(root, 1)
      expect(issues[0]?.anchor?.quote).toBe(quote)
      expect(issues[0]?.fixHint).toBe('改正文')
      expect(issues[0]?.gate).toBe('PG-06')
      expect(issues[1]?.gate).toBeUndefined()
      expect(issues[2]?.severity).toBe('advisory')
      // 引文找不到时仍保留原始锚点，UI 才能显示“锚点失效”而不是静默丢失。
      expect(issues[2]?.anchor?.quote).toBe('不存在的引文')

      const exemption = service.saveExemption(root, {
        chapterNo: 1,
        code: 'R-F-06',
        reason: '段首空格用于排版试验记录',
      })
      service.saveExemption(root, {
        chapterNo: 1,
        code: 'R-F-06',
        reason: '第二次覆盖同一章的同一码理由',
      })
      expect(service.exemptions(root, 1)).toHaveLength(1)
      expect(readFileSync(join(root, 'journal.jsonl'), 'utf8')).toContain('gate.exemption')
      writeFileSync(
        join(root, 'state/exemptions.yaml'),
        [
          'schema: inkcube/exemptions@1',
          'items:',
          `  - id: ${exemption.id}`,
          `    projectId: ${project.id}`,
          '    chapterNo: 1',
          '    code: R-F-06',
          '    reason: expired',
          '    actor: human:author',
          '    createdAt: 2026-01-01T00:00:00.000Z',
          '    expiresAt: 2026-01-02T00:00:00.000Z',
          '  - id: keep',
          `    projectId: ${project.id}`,
          '    chapterNo: 2',
          '    code: R-F-03',
          '    reason: other chapter',
          '    actor: human:author',
          '    createdAt: 2026-01-01T00:00:00.000Z',
          '  - bad',
        ].join('\n'),
        'utf8',
      )
      expect(service.exemptions(root, 1)).toHaveLength(0)
      expect(service.exemptions(root, 2)).toHaveLength(1)
      expect(service.exemptions(root)).toHaveLength(1)
    } finally {
      service.closeAll()
    }
  })

  it('任务书模板缺失时返回 INK_BRIEF_STALE', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'), {
      resourcesDir: join(base, 'missing-resources'),
    })
    try {
      service.create(input(root))
      expect(() => service.brief(root, 'P3')).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('八类账本空字段 / 章卡缺字段 / checkpoint 脏状态', async () => {
    const { root, service } = setup()
    try {
      const project = service.create(input(root))
      const db = handleOf(service, root).db
      db.prepare(
        `INSERT INTO ledger_entity (id, project_id, kind, name, aliases_json, fields_json, locked_json, first_chapter, status, version)
         VALUES ('e1', ?, '人物', '无名', null, '{}', null, null, null, 1)`,
      ).run(project.id)
      db.prepare(
        `INSERT INTO ledger_foreshadow (id, project_id, code, title, planted_chapter, planned_payoff, paid_chapter, state, weight)
         VALUES ('f1', ?, 'FS-X', '无回收', 1, null, null, 'planted', 1)`,
      ).run(project.id)
      db.prepare(
        `INSERT INTO ledger_timeline (id, project_id, seq, story_time, chapter_no, summary, location, cast_json)
         VALUES ('t1', ?, 1, 'now', 1, 's', null, null)`,
      ).run(project.id)
      db.prepare(
        `INSERT INTO ledger_item (id, project_id, chapter_no, name, owner, state, evidence)
         VALUES ('i1', ?, 1, '物', null, 'holding', null)`,
      ).run(project.id)
      db.prepare(
        `INSERT INTO ledger_power (id, project_id, chapter_no, owner, name, level, cost, limits, evidence)
         VALUES ('p1', ?, 1, '甲', '能力', null, null, null, null)`,
      ).run(project.id)
      db.prepare(
        `INSERT INTO ledger_faction (id, project_id, chapter_no, a, b, relation, since, evidence)
         VALUES ('fa1', ?, 1, '甲', '乙', '敌对', 1, null)`,
      ).run(project.id)
      db.prepare(
        `INSERT INTO ledger_address (id, project_id, chapter_no, from_entity, to_entity, term, context, evidence)
         VALUES ('ad1', ?, 1, '甲', '乙', '兄', null, null)`,
      ).run(project.id)
      db.prepare(
        `INSERT INTO ledger_taboo (id, project_id, scope, rule, penalty)
         VALUES ('tb1', ?, 'world', '禁火', null)`,
      ).run(project.id)

      expect(service.entities(root)[0]?.status).toBe('active')
      const snapshot = service.ledgerSnapshot(root)
      expect(snapshot.entities?.[0]?.status).toBe('active')
      expect(snapshot.foreshadows?.[0]?.plannedPayoff).toBeUndefined()
      expect(snapshot.timeline?.[0]?.location).toBeUndefined()
      expect(snapshot.items?.[0]?.owner).toBeUndefined()
      expect(snapshot.powers?.[0]?.level).toBeUndefined()
      const overview = service.ledgerOverview(root)
      expect(overview.timeline[0]?.location).toBe('')
      expect(overview.factions[0]?.evidence).toBe('')
      expect(overview.powers[0]?.level).toBe('')
      expect(overview.items[0]?.owner).toBe('')
      expect(overview.addresses[0]?.evidence).toBe('')
      expect(overview.taboos[0]?.penalty).toBe('')

      mkdirSync(join(root, 'plans'), { recursive: true })
      writeFileSync(join(root, 'plans/ch001.chapter.yaml'), 'title: 只有标题\n', 'utf8')
      const plan = service.readChapterPlan(root, 1)
      expect(plan?.title).toBe('只有标题')
      expect(plan?.beats).toEqual([])
      expect(plan?.wordTarget).toBeUndefined()
      writeFileSync(join(root, 'plans/ch001.chapter.yaml'), 'key: [unclosed', 'utf8')
      expect(service.readChapterPlan(root, 1)).toBeNull()

      mkdirSync(join(root, 'summary'), { recursive: true })
      mkdirSync(join(root, 'handoff'), { recursive: true })
      writeFileSync(join(root, 'summary/ch001.card.yaml'), '：bad', 'utf8')
      writeFileSync(join(root, 'handoff/ch001.yaml'), '[]', 'utf8')
      expect(service.checkpointSample(root, 1).summary).toBeNull()
      expect(service.checkpointSample(root, 1).handoff).toBeNull()

      mkdirSync(join(root, 'state'), { recursive: true })
      writeFileSync(
        join(root, 'state/checkpoint.yaml'),
        ['chapterNo: not-number', 'createdAt: 42', 'passedAt: 9', 'note: null'].join('\n'),
        'utf8',
      )
      const status = service.checkpointStatus(root)
      expect(status.pending).toBe(true)
      expect(status.chapterNo).toBeNull()
      expect(status.createdAt).toBeUndefined()
      const passed = service.passCheckpoint(root, '   ')
      expect(passed.pending).toBe(false)
      expect(passed.note).toBe('')
      expect(service.passCheckpoint(root).pending).toBe(false)

      writeFileSync(
        join(root, 'state/checkpoint.yaml'),
        'chapterNo: 1\narchivedChapters: 1\npassedAt: null\n',
        'utf8',
      )
      expect(() => service.transitionStage(root, 1, 'P0')).toThrow(InkError)
      expect(() => service.submitStage(root, 1, 'P0')).toThrow(InkError)
      await expect(service.archive(root, 1, 'x', text())).rejects.toThrow(InkError)
      service.passCheckpoint(root)
      expect(service.checkpointStatus(root).pending).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('任务书缺失、快照空名、拒绝理由、质量报告脏 issue', () => {
    const { base, root, service } = setup()
    try {
      service.create(input(root))
      const missing = new WorkspaceService(join(base, 'other-shelf.json'), {
        resourcesDir: join(base, 'missing-resources'),
      })
      try {
        expect(() => missing.brief(root, 'P4')).toThrow(InkError)
      } finally {
        missing.closeAll()
      }
      const brokenResources = join(base, 'resources')
      mkdirSync(join(brokenResources, 'briefs'), { recursive: true })
      writeFileSync(join(brokenResources, 'briefs/P4.yaml'), '', 'utf8')
      const broken = new WorkspaceService(join(base, 'broken-shelf.json'), {
        resourcesDir: brokenResources,
      })
      try {
        expect(() => broken.brief(root, 'P4')).toThrow(InkError)
      } finally {
        broken.closeAll()
      }

      service.saveDraft(root, 1, text())
      const revision = service.revisions(root, 1)[0]!
      expect(service.snapshotRevision(root, 1, revision.id, '   ').name).toContain('snapshot')
      expect(() => service.recordSuggestionRejection(root, 1, 'no')).toThrow(InkError)
      service.recordSuggestionRejection(root, 1, '这段建议不符合人物动机')
      service.saveReview(root, 1, {
        scores: {},
        issues: [null, 'bad', { severity: 2, message: 3 }],
      })
      expect(service.qualityReport(root)).toContain('R-X-00')
      expect(service.issues(root, 1).length).toBeGreaterThan(0)
    } finally {
      service.closeAll()
    }
  })

  it('恢复历史版本清理陈旧修订基线', () => {
    const { root, service } = setup()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, 'old')
      const first = service.revisions(root, 1)[0]!
      service.saveReview(root, 1, { scores: {}, issues: [] })
      service.saveDraft(root, 1, 'new')
      service.captureRevisionBaseline(root, 1, 'old', 'new')
      expect(service.readRevisionBaseline(root, 1)).not.toBeNull()
      service.restoreRevision(root, 1, first.id, '回到旧稿')
      expect(service.readRevisionBaseline(root, 1)).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('人工 P4 复审会清理旧 P5 失败门控记录', () => {
    const { root, service } = setup()
    try {
      const project = service.create({ ...input(root), stylePack: 'none' })
      const filler = Array.from({ length: 12 }, () => '雾更浓了，码头很安静。')
      const fullText = [
        '# 第1章 雾',
        quote,
        '沈砚想要找到账本，却听见身后有人喊他。',
        '目标一 阻力 转折。目标二 阻力 转折。目标三 阻力 转折。目标四 阻力 转折。目标五 阻力 转折。',
        ...filler,
        '账本最后一页写着他自己的名字。',
      ].join('\n\n')
      service.saveDraft(root, 1, fullText)
      service.saveChapterPlan(root, 1, {
        title: '雾',
        pov: '沈砚',
        goal: '找到账本',
        obstacle: '管事阻拦',
        hook: '账本最后',
        beats: Array.from({ length: 5 }, (_, index) => ({
          goal: `目标${index + 1}`,
          obstacle: '阻力',
          turn: '转折',
        })),
        wordTarget: { min: 10, max: 2000 },
      })
      const chapter = service.readChapter(root, 1)
      const scores = Object.fromEntries(
        SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
      )
      service.saveReview(root, 1, {
        schema: 'inkcube/review@1',
        chapter: 1,
        subjectHash: chapter.contentHash ?? '',
        scores,
        modelScores: scores,
        total: 150,
        issues: [],
        proofs: [
          { kind: 'opening', quote },
          { kind: 'turn', quote },
          { kind: 'ending', quote },
        ],
        reviewedAt: new Date().toISOString(),
      })
      service.incrementRevisionRound(root, 1)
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
        { pipelineStage: 'P5' },
      )
      const db = handleOf(service, root).db
      db.prepare(
        `INSERT INTO gate_result
         (id, project_id, chapter_no, stage, rulepack_version, pass, blocking_json, advisory_json, evaluated_at)
         VALUES ('p5-old', ?, 1, 'P5', '1.0.0', 0, ?, '[]', ?)`,
      ).run(
        project.id,
        JSON.stringify([
          { gate: 'PG-08', code: 'R-W-01', severity: 'blocking', message: '旧 P5 阻断' },
        ]),
        new Date().toISOString(),
      )
      const report = service.submitStage(root, 1, 'P4')
      expect(report.pass).toBe(true)
      expect(
        (
          db
            .prepare(
              "SELECT count(*) AS count FROM gate_result WHERE project_id = ? AND chapter_no = 1 AND stage = 'P5'",
            )
            .get(project.id) as { count: number }
        ).count,
      ).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('轨迹边界：无请求校验、缺失 run、projectIdForRun 跳过坏项目', () => {
    const { base, root, service } = setup()
    try {
      const project = service.create(input(root))
      const run = service.traceStart(root, {
        projectId: project.id,
        agentId: 'drafter',
        model: 'flash',
      })
      // 模型回调手上通常只有 projectId，没有项目根目录；服务层必须同时接受两者。
      expect(service.costSummary(project.id).budgetCents).toBe(3000)
      const byId = service.traceStart(project.id, {
        projectId: project.id,
        agentId: 'drafter',
        model: 'flash',
      })
      expect(service.verifyTrace(project.id, byId.id).trace).toBe(true)
      expect(service.verifyTrace(root, run.id).trace).toBe(true)
      service.traceAppend(root, run.id, 'user', { content: '缺少请求快照' })
      expect(service.verifyTrace(root, run.id).trace).toBe(false)
      expect(() => service.traceReplayRequest(root, 'missing')).toThrow(InkError)
      service.traceAppend(root, run.id, 'tool', { content: '工具结果' })
      service.traceAppend(root, run.id, 'assistant', { content: '' })
      const replay = service.traceReplayRequest(root, run.id, 2)
      expect(replay.messages.map((message) => message.role)).toContain('tool')
      expect(replay.model).toBe('flash')

      writeFileSync(join(base, 'shelf.json'), JSON.stringify([join(base, 'broken'), root]), 'utf8')
      expect(service.projectIdForRun(run.id)).toBe(project.id)
      expect(service.projectIdForRun('missing')).toBeUndefined()
    } finally {
      service.closeAll()
    }
  })

  it('无归档对比、默认恢复理由与 quality 自评/机检', async () => {
    const { root, service } = setup()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, text())
      expect(service.compareWithArchive(root, 1).hasArchivedVersion).toBe(false)
      const first = service.revisions(root, 1)[0]!
      service.saveDraft(root, 1, text('改'), 'agent:drafter', 'revise')
      const restored = service.restoreRevision(root, 1, first.id)
      expect(restored.text).toBe(text())
      expect(service.readRevisionBaseline(root, 1)).toBeNull()
      service.saveReview(root, 1, {
        scores: { 'R-W-01': 12, 'R-W-08': 3 },
        modelScores: { 'R-W-01': 14, 'R-W-08': 8 },
        machine: { dimensions: { 'R-W-08': 3, 'R-W-13': 6 } },
        total: 100,
      })
      const row = service.quality(root)[0]!
      expect(row.modelScore).toBe(22)
      expect(row.machineTotal).toBe(9)
      await service.archive(root, 1, '雾', text(), 100)
      expect(() => service.revisionContent(root, 1, 'missing')).toThrow(InkError)
      expect(service.compareWithArchive(root, 1).changedCharacters).toBe(0)
    } finally {
      service.closeAll()
    }
  })
})
