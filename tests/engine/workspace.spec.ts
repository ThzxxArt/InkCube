import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import { TraceService, WorkspaceService } from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'
import { openDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

function workspace(): { service: WorkspaceService; root: string; shelf: string } {
  const base = tempProject()
  const root = join(base, 'book')
  const shelf = join(base, 'shelf.json')
  return { service: new WorkspaceService(shelf), root, shelf }
}

const input = (root: string) => ({
  title: '雾港档案',
  genre: '悬疑' as const,
  platform: 'fanqie' as const,
  stylePack: 'cold-suspense' as const,
  totalChapters: 120,
  wordsMin: 10,
  wordsMax: 2000,
  budgetCents: 3000,
  rootPath: root,
})

describe('workspace service', () => {
  it('内置 Agent YAML 可被真实读取，缺失/损坏时安全回退', () => {
    const { service } = workspace()
    const base = tempProject()
    const resources = join(base, 'resources')
    mkdirSync(join(resources, 'agents'), { recursive: true })
    writeFileSync(join(resources, 'agents/broken.yaml'), 'temperature: [', 'utf8')
    const broken = new WorkspaceService(join(base, 'shelf.json'), { resourcesDir: resources })
    try {
      // 1.4 在 DeepSeek 关闭思考时实测会退化成乱码；执笔温度固定为 1.0。
      expect(service.agentProfile('drafter')).toMatchObject({
        id: 'drafter',
        temperature: 1.0,
        maxOutputTokens: 256000,
      })
      expect(service.agentProfile('continuity')?.temperature).toBe(0.2)
      expect(service.agentProfile('missing-agent')).toBeNull()
      expect(broken.agentProfile('broken')).toBeNull()
    } finally {
      service.closeAll()
      broken.closeAll()
    }
  })

  it('Agent 本章 token 用量可按章节/角色汇总', () => {
    const { service, root } = workspace()
    try {
      const project = service.create(input(root))
      const drafter = service.traceStart(root, {
        projectId: project.id,
        chapterNo: 2,
        agentId: 'drafter',
        stage: 'P3',
        model: 'fake',
      })
      service.traceFinish(root, drafter.id, 'ok', {
        tokensIn: 10,
        tokensOut: 120,
        costCents: 1,
      })
      const reviewer = service.traceStart(root, {
        projectId: project.id,
        chapterNo: 2,
        agentId: 'reviewer',
        stage: 'P4',
        model: 'fake',
      })
      service.traceFinish(root, reviewer.id, 'ok', {
        tokensIn: 5,
        tokensOut: 30,
        costCents: 1,
      })
      expect(service.agentTokensUsed(root, 2, 'drafter')).toBe(120)
      expect(service.agentTokensUsed(root, 2, 'reviewer')).toBe(30)
      expect(service.agentTokensUsed(root, 1, 'drafter')).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('创建、书架列表、打开与关闭', () => {
    const { service, root } = workspace()
    try {
      const summary = service.create(input(root))
      expect(summary.title).toBe('雾港档案')
      expect(service.list()).toHaveLength(1)
      expect(service.open(root).id).toBe(summary.id)
      service.close(root)
      expect(service.open(root).id).toBe(summary.id)
    } finally {
      service.closeAll()
    }
  })

  it('正文变化后摘要/交接/final 失效；恢复历史版本清理 gate_result', () => {
    const { service, root } = workspace()
    try {
      const project = service.create(input(root))
      const firstText = '# 第1章 雾\n\n第一版。'
      service.saveDraft(root, 1, firstText)
      const first = service.readChapter(root, 1)
      service.saveSummary(root, 1, { 主线推进: '第一版' }, { nextChapter: 2 })
      expect(readFileSync(join(root, 'summary/ch001.card.yaml'), 'utf8')).toContain(
        `subjectHash: ${first.contentHash}`,
      )
      expect(readFileSync(join(root, 'handoff/ch001.yaml'), 'utf8')).toContain(
        `subjectHash: ${first.contentHash}`,
      )

      service.saveDraft(root, 1, '# 第1章 雾\n\n第二版。')
      expect(existsSync(join(root, 'summary/ch001.card.yaml'))).toBe(false)
      expect(existsSync(join(root, 'handoff/ch001.yaml'))).toBe(false)
      expect(existsSync(join(root, 'reviews/ch001.final.yaml'))).toBe(false)

      const target = service
        .revisions(root, 1)
        .find((revision) => revision.contentHash === first.contentHash)
      expect(target).toBeDefined()
      const database = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)?.database
      database?.db
        .prepare(
          `INSERT INTO gate_result
           (id, project_id, chapter_no, stage, rulepack_version, pass, blocking_json, advisory_json, evaluated_at)
           VALUES ('g-restore', ?, 1, 'P6', '1.0.0', 0, '[]', '[]', ?)`,
        )
        .run(project.id, new Date().toISOString())
      service.restoreRevision(root, 1, target!.id, '回滚测试')
      expect(service.readChapter(root, 1).text).toBe(firstText)
      expect(
        (
          database?.db
            .prepare(
              'SELECT count(*) AS count FROM gate_result WHERE project_id = ? AND chapter_no = 1',
            )
            .get(project.id) as { count: number }
        ).count,
      ).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('DB 写入失败时恢复旧正文；成功保存会清理摘要主文件与 .bak', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n旧稿。')
      service.saveSummary(root, 1, { 主线推进: '一' }, { nextChapter: 2 })
      service.saveSummary(root, 1, { 主线推进: '二' }, { nextChapter: 2 })
      expect(existsSync(join(root, 'summary/ch001.card.yaml.bak'))).toBe(true)

      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      const database = handle?.database as unknown as {
        transaction: (work: () => unknown) => unknown
      }
      const original = database.transaction.bind(database)
      database.transaction = () => {
        throw new Error('db busy')
      }
      expect(() => service.saveDraft(root, 1, '# 第1章 雾\n\n新稿。')).toThrow('db busy')
      database.transaction = original
      expect(service.readChapter(root, 1).text).toContain('旧稿')
      expect(existsSync(join(root, 'summary/ch001.card.yaml.bak'))).toBe(true)

      service.saveDraft(root, 1, '# 第1章 雾\n\n第三稿。')
      expect(existsSync(join(root, 'summary/ch001.card.yaml'))).toBe(false)
      expect(existsSync(join(root, 'summary/ch001.card.yaml.bak'))).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('新章节保存失败时不留下半章', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      const database = handle?.database as unknown as {
        transaction: (work: () => unknown) => unknown
      }
      const original = database.transaction.bind(database)
      database.transaction = () => {
        throw new Error('db busy')
      }
      expect(() => service.saveDraft(root, 2, '# 第2章\n\n新章')).toThrow('db busy')
      database.transaction = original
      expect(service.readChapter(root, 2).text).toBe('')
      expect(existsSync(join(root, 'chapters/chapter-002.md'))).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('非法阶段提交被拒绝', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      expect(() => service.submitStage(root, 1, 'P9')).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('confirmStyle 严格模式可被自动链读取', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      expect(service.styleStrict(root)).toBe(false)
      service.confirmStyle(root, true)
      expect(service.styleStrict(root)).toBe(true)
      service.confirmStyle(root, false)
      expect(service.styleStrict(root)).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('书架主文件损坏时回退 .bak，不把项目从书架清空', () => {
    const { service, root, shelf } = workspace()
    try {
      const first = service.create(input(root))
      const secondRoot = join(dirname(root), 'book-2')
      service.create({ ...input(secondRoot), title: '第二本' })
      expect(existsSync(`${shelf}.bak`)).toBe(true)
      writeFileSync(shelf, '{"broken":', 'utf8')
      const listed = service.list()
      expect(listed.some((project) => project.id === first.id)).toBe(true)
      expect(listed.length).toBeGreaterThanOrEqual(1)
    } finally {
      service.closeAll()
    }
  })

  it('书架去重，并按全部项目聚合当日成本', () => {
    const base = tempProject()
    const shelf = join(base, 'shelf.json')
    const service = new WorkspaceService(shelf)
    const firstRoot = join(base, 'book-a')
    const secondRoot = join(base, 'book-b')
    try {
      const first = service.create({ ...input(firstRoot), title: '甲书' })
      const second = service.create({ ...input(secondRoot), title: '乙书' })
      writeFileSync(shelf, JSON.stringify([firstRoot, firstRoot, secondRoot]), 'utf8')
      expect(service.list()).toHaveLength(2)

      service.recordCost(firstRoot, {
        agentId: 'drafter',
        model: 'flash',
        tokensIn: 10,
        tokensOut: 20,
        costCents: 40,
      })
      service.recordCost(secondRoot, {
        agentId: 'drafter',
        model: 'flash',
        tokensIn: 10,
        tokensOut: 20,
        costCents: 60,
      })
      expect(service.globalTodayCostCents()).toBe(100)

      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(firstRoot)
      if (!handle) throw new Error('handle missing')
      handle.database.db
        .prepare("UPDATE cost_ledger SET day = '2000-01-01' WHERE project_id = ?")
        .run(first.id)
      expect(service.globalTodayCostCents()).toBe(60)
      expect(service.list().find((item) => item.id === second.id)?.title).toBe('乙书')
    } finally {
      service.closeAll()
    }
  })

  it('删除后同路径重建，旧 projectId 不会命中新库', () => {
    const { service, root } = workspace()
    try {
      const first = service.create(input(root))
      service.deleteProject({ projectId: first.id, confirmTitle: '雾港档案' })
      const second = service.create(input(root))
      expect(second.id).not.toBe(first.id)
      expect(service.rootFor(first.id)).toBeUndefined()
      expect(() => service.readChapter(first.id, 1)).toThrow(InkError)
      expect(service.rootFor(second.id)).toBe(root)
    } finally {
      service.closeAll()
    }
  })

  it('章节读取、草稿保存、状态与质量台', async () => {
    const { service, root } = workspace()
    try {
      const summary = service.create(input(root))
      const empty = service.readChapter(root, 1)
      expect(empty.text).toBe('')
      expect(empty.status).toBe('idle')
      const saved = service.saveDraft(root, 1, '# 第1章 雾\n\n雾把码头吃掉了。')
      expect(saved.wordCount).toBeGreaterThan(0)
      expect(saved.status).toBe('P3')
      expect(saved.contentHash).toHaveLength(64)
      expect(service.status(root, 1).text).toContain('雾把码头')
      const quality = service.quality(root)
      expect(quality[0]?.chapterNo).toBe(1)
      expect(quality[0]?.wordCount).toBe(saved.wordCount)
      const archived = await service.archive(root, 1, '雾', saved.text, 128)
      expect(archived.idempotent).toBe(false)
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(service.list()[0]?.id).toBe(summary.id)
    } finally {
      service.closeAll()
    }
  })

  it('质量台汇总每章真实成本与人工/自动修订轮次', () => {
    const { service, root } = workspace()
    try {
      const summary = service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n雾把码头吃掉了。')
      service.incrementManualRevisionRound(root, 1)
      service.incrementManualRevisionRound(root, 1)
      service.incrementAutoRevisionRound(root, 1)
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      if (!handle) throw new Error('handle missing')
      const trace = new TraceService(handle.database)
      const ok = trace.startRun({
        projectId: summary.id,
        chapterNo: 1,
        agentId: 'drafter',
        model: 'flash',
      })
      trace.finishRun(ok.id, 'ok', { costCents: 23 })
      const failed = trace.startRun({
        projectId: summary.id,
        chapterNo: 1,
        agentId: 'reviewer',
        model: 'pro',
      })
      trace.finishRun(failed.id, 'failed', { costCents: 7 })
      const row = service.quality(root)[0]
      expect(row).toMatchObject({
        chapterNo: 1,
        manualRounds: 2,
        autoRounds: 1,
        costCents: 30,
      })
      expect(service.qualityReport(root)).toContain('| 1 | 雾 | P3 |')
      expect(service.qualityReport(root)).toContain('| 2/1 | 30 |')
    } finally {
      service.closeAll()
    }
  })

  it('修订列表与命名快照', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n第一版正文。')
      service.saveDraft(root, 1, '# 第1章 雾\n\n第二版正文。')
      const revisions = service.revisions(root, 1)
      expect(revisions).toHaveLength(2)
      expect(revisions[0]?.preview).toContain('第二版')
      const snapshot = service.snapshotRevision(root, 1, revisions[1]!.id, '精修 前/快照')
      expect(snapshot.name).toContain('精修-前-快照')
      expect(existsSync(snapshot.path)).toBe(true)
      expect(readFileSync(snapshot.path, 'utf8')).toContain('第一版正文')
      expect(() => service.snapshotRevision(root, 1, 'missing', 'x')).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('轨迹列表 / 事件 / 回放 / 分叉', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const summary = service.open(root)
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      if (!handle) throw new Error('handle missing')
      const trace = new TraceService(handle.database)
      const run = trace.startRun({ projectId: summary.id, agentId: 'drafter', model: 'flash' })
      trace.appendRequest(run.id, { messages: [{ role: 'user', content: 'hi' }] })
      expect(service.runs(root)).toHaveLength(1)
      expect(service.events(root, run.id).length).toBeGreaterThan(0)
      expect(service.replay(root, run.id)).not.toBe(run.id)
      expect(service.fork(root, run.id, 1)).not.toBe(run.id)
      expect(() => service.replay(root, 'missing')).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('reviewDetail 从 review.yaml 解析维度', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      mkdirSync(join(root, 'reviews'), { recursive: true })
      writeFileSync(
        join(root, 'reviews/ch001.review.yaml'),
        `subjectHash: old-review
scores:
  R-W-01: { score: 15 }
  R-W-02: { score: 15 }
  R-W-03: { score: 15 }
  R-W-04: { score: 15 }
  R-W-05: { score: 15 }
  R-W-06: { score: 15 }
  R-W-07: { score: 10 }
  R-W-08: { score: 8 }
  R-W-09: { score: 10 }
  R-W-10: { score: 6 }
  R-W-11: { score: 6 }
  R-W-12: { score: 5 }
  R-W-13: { score: 6 }
  R-W-14: { score: 5 }
  R-W-15: { score: 4 }
`,
        'utf8',
      )
      const detail = service.reviewDetail(root, 1)
      expect(detail?.total).toBe(150)
      expect(detail?.groupA).toBe(90)
      expect(detail).toMatchObject({
        minScore: 120,
        pass: true,
        stale: false,
        issueCount: 0,
      })
      expect(detail?.reviewedAt).toBeTruthy()
      expect(detail?.blockingReasons).toEqual([])
      service.saveDraft(root, 1, '# 第1章 雾\n\n正文已经改过。')
      expect(service.reviewDetail(root, 1)?.stale).toBe(true)
      expect(service.reviewDetail(root, 2)).toBeNull()
      writeFileSync(join(root, 'reviews/ch002.review.yaml'), 'bad: [', 'utf8')
      expect(service.reviewDetail(root, 2)).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('非法书架 JSON / 不存在项目 / 未打开访问', () => {
    const { service, root, shelf } = workspace()
    writeFileSync(shelf, 'not-json', 'utf8')
    expect(service.list()).toEqual([])
    writeFileSync(shelf, '{}', 'utf8')
    expect(service.list()).toEqual([])
    expect(() => service.open(root)).toThrow(InkError)
    expect(() => service.readChapter(root, 1)).toThrow(InkError)
    expect(() => service.close(root)).not.toThrow()
  })

  it('书架损坏条目被跳过，rootFor/openByProjectId 可用', () => {
    const { service, root, shelf } = workspace()
    writeFileSync(shelf, JSON.stringify([join(root, 'missing')]), 'utf8')
    expect(service.list()).toEqual([])
    const summary = service.create(input(root))
    expect(service.rootFor(summary.id)).toBe(root)
    expect(service.openByProjectId(summary.id)).toBe(root)
    expect(() => service.openByProjectId('missing')).toThrow(InkError)
    const saved = service.saveDraft(root, 2, '没有标题的正文')
    expect(saved.title).toBe('第2章')
    service.closeAll()
  })

  it('项目备份生成可读快照并保留最近 5 份', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n备份正文。')
      const dir = join(root, 'backups')
      const created: string[] = []
      for (let index = 0; index < 6; index += 1) created.push(service.backup(root, dir))
      const files = readdirSync(dir).filter((name) => /^inkcube-.*\.db$/u.test(name))
      expect(files).toHaveLength(5)
      expect(existsSync(created[0] ?? '')).toBe(false)
      const latest = created.at(-1)
      expect(latest && existsSync(latest)).toBe(true)
      const backup = openDatabase({ path: latest ?? '' })
      try {
        const row = backup.db.prepare('SELECT title FROM chapter WHERE no = 1').get() as {
          title: string
        }
        expect(row.title).toBe('雾')
      } finally {
        backup.close()
      }
    } finally {
      service.closeAll()
    }
  })

  it('共享备份目录只按当前项目 label 轮转，不误删其他项目', () => {
    const base = tempProject()
    const service = new WorkspaceService(join(base, 'shelf.json'))
    const rootA = join(base, 'book-a')
    const rootB = join(base, 'book-b')
    const shared = join(base, 'shared-backups')
    try {
      const a = service.create({ ...input(rootA), title: '甲书' })
      const b = service.create({ ...input(rootB), title: '乙书' })
      for (let index = 0; index < 3; index += 1) {
        service.backup(rootA, shared, 2, a.id.slice(0, 8))
      }
      for (let index = 0; index < 2; index += 1) {
        service.backup(rootB, shared, 2, b.id.slice(0, 8))
      }
      const files = readdirSync(shared)
      expect(files.filter((name) => name.includes(`-${a.id.slice(0, 8)}-`))).toHaveLength(2)
      expect(files.filter((name) => name.includes(`-${b.id.slice(0, 8)}-`))).toHaveLength(2)
      expect(files.some((name) => name.endsWith('.tmp'))).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('按章汇总真实成本，失败调用也计入', () => {
    const { service, root } = workspace()
    try {
      const project = service.create(input(root))
      const failed = service.traceStart(root, {
        projectId: project.id,
        chapterNo: 1,
        agentId: 'drafter',
        stage: 'P3',
        model: 'fake',
      })
      service.traceFinish(root, failed.id, 'failed', {
        tokensIn: 10,
        tokensOut: 20,
        costCents: 3,
      })
      const ok = service.traceStart(root, {
        projectId: project.id,
        chapterNo: 1,
        agentId: 'reviewer',
        stage: 'P4',
        model: 'fake',
      })
      service.traceFinish(root, ok.id, 'ok', { tokensIn: 5, tokensOut: 10, costCents: 4 })
      expect(service.chapterCostCents(root, 1)).toBe(7)
      expect(service.chapterCostCents(root, 2)).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('数据库维护执行完整性与外键校验并压缩', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const result = service.maintain(root)
      expect(result.integrity).toBe('ok')
      expect(result.foreignKeys).toBe(0)
      expect(result.tables).toBe(26)
      expect(result.sizeBytes).toBeGreaterThan(0)
      expect(result.durationMs).toBeGreaterThanOrEqual(0)
    } finally {
      service.closeAll()
    }
  })

  it('默认备份目录、retain=0、成本服务与项目设置', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const target = service.backup(root)
      expect(dirname(target)).toBe(join(root, 'backups'))
      expect(service.backup(root, join(root, 'backups'), 0)).toContain('inkcube-')
      expect(service.backupIfDue(root)).toContain('inkcube-')
      expect(service.backupIfDue(root)).toBeNull()
      const cost = service.costService(root, {
        projectCents: 100,
        chapterCents: 50,
        dayCents: 100,
      })
      expect(cost.usage().remainingCents).toBe(100)
      expect(service.projectSettings(root)).toMatchObject({ minScore: 120, budgetCents: 3000 })
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      handle?.database.db.prepare('DELETE FROM project').run()
      expect(() => service.projectSettings(root)).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('创建项目可设置评分门槛，缺省 120，越界拒绝', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      expect(service.projectSettings(root).minScore).toBe(120)
    } finally {
      service.closeAll()
    }
    const { service: custom, root: customRoot } = workspace()
    try {
      custom.create({ ...input(customRoot), minScore: 132 })
      expect(custom.detail(customRoot).minScore).toBe(132)
      expect(custom.projectSettings(customRoot).minScore).toBe(132)
    } finally {
      custom.closeAll()
    }
    const { service: invalid, root: invalidRoot } = workspace()
    try {
      expect(() => invalid.create({ ...input(invalidRoot), minScore: 89 })).toThrow(InkError)
      expect(() => invalid.create({ ...input(invalidRoot), minScore: 141 })).toThrow(InkError)
    } finally {
      invalid.closeAll()
    }
  })

  it('review 缺 scores、缺 score、标量与损坏 YAML 都安全返回', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      mkdirSync(join(root, 'reviews'), { recursive: true })
      const path = join(root, 'reviews/ch001.review.yaml')
      writeFileSync(path, 'foo: bar\n', 'utf8')
      expect(service.reviewDetail(root, 1)).toBeNull()
      writeFileSync(path, 'scores:\n  R-W-01: {}\n', 'utf8')
      expect(service.reviewDetail(root, 1)?.total).toBe(0)
      expect(service.readReview(root, 2)).toBeNull()
      writeFileSync(path, '42\n', 'utf8')
      expect(service.readReview(root, 1)).toBeNull()
      writeFileSync(path, 'bad: [\n', 'utf8')
      expect(service.readReview(root, 1)).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('夜航日报写入 state/', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const path = service.saveNightRunReport(root, {
        chapters: 1,
        completed: 1,
        skipped: 0,
        paused: false,
        costCents: 7,
        records: [
          {
            chapterNo: 1,
            score: 130,
            words: 3000,
            rejected: 0,
            costCents: 7,
            status: 'done',
          },
        ],
      })
      expect(path).toContain(join('state', 'nightrun-'))
      expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ completed: 1, costCents: 7 })
    } finally {
      service.closeAll()
    }
  })

  it('章卡表读 plans，设定集读 ledger_entity 并容忍脏 JSON', () => {
    const { service, root } = workspace()
    try {
      const summary = service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n正文。')
      service.savePlan(root, 1, {
        title: '雾',
        beats: [
          { goal: '目标一', obstacle: '阻力', turn: '转折' },
          { goal: '目标二', obstacle: '阻力', turn: '转折' },
          { goal: '目标三', obstacle: '阻力', turn: '转折' },
          { goal: '目标四', obstacle: '阻力', turn: '转折' },
          { goal: '目标五', obstacle: '阻力', turn: '转折' },
          { goal: '目标六', obstacle: '阻力', turn: '转折' },
        ],
      })
      writeFileSync(join(root, 'plans/ch002.chapter.yaml'), 'bad: [', 'utf8')
      service.saveDraft(root, 2, '# 第2章 船\n\n正文。')
      service.saveDraft(root, 3, '# 第3章 岸\n\n正文。')
      writeFileSync(join(root, 'plans/ch003.chapter.yaml'), 'title: 空节拍\n', 'utf8')
      service.saveDraft(root, 4, '# 第4章 灯\n\n正文。')
      const outline = service.outline(root)
      expect(outline[0]).toMatchObject({ chapterNo: 1, beats: 6 })
      expect(outline[1]).toMatchObject({ chapterNo: 2, beats: 0 })
      expect(outline[2]).toMatchObject({ chapterNo: 3, beats: 0 })
      expect(outline[3]).toMatchObject({ chapterNo: 4, beats: 0 })

      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      const insert = handle?.database.db.prepare(
        `INSERT INTO ledger_entity
         (id, project_id, kind, name, aliases_json, fields_json, locked_json, first_chapter, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      insert?.run(
        'e1',
        summary.id,
        '人物',
        '沈砚',
        '["阿砚"]',
        '{"summary":"主角"}',
        '["左眼有疤"]',
        1,
        'alive',
      )
      insert?.run(
        'e2',
        summary.id,
        '地点',
        '码头',
        'bad-json',
        'not-json',
        '"常年浓雾"',
        null,
        null,
      )
      insert?.run('e3', summary.id, '设定', '潮汐', null, '{}', '{"radius":5}', 2, 'active')
      insert?.run('e4', summary.id, '设定', '旧约', null, '[]', '123', null, null)
      insert?.run('e5', summary.id, '设定', '空锁', null, '{}', null, null, null)
      const entities = service.entities(root)
      expect(entities.find((item) => item.name === '沈砚')).toMatchObject({
        aliases: ['阿砚'],
        summary: '主角',
        locked: '左眼有疤',
        firstChapter: 1,
      })
      expect(entities.find((item) => item.name === '码头')).toMatchObject({
        aliases: [],
        summary: '',
        locked: '常年浓雾',
      })
      expect(entities.find((item) => item.name === '潮汐')?.locked).toBe('{"radius":5}')
      expect(entities.find((item) => item.name === '潮汐')?.status).toBe('active')
      expect(entities.find((item) => item.name === '旧约')).toMatchObject({
        summary: '',
        locked: '123',
      })
      expect(entities.find((item) => item.name === '空锁')?.locked).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('设定实体新增 / 更新 / 非法输入', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const created = service.saveEntity(root, {
        kind: '人物',
        name: '沈砚',
        aliases: ['阿砚'],
        summary: '主角',
        locked: '左眼有疤',
        firstChapter: 1,
      })
      expect(created).toMatchObject({
        kind: '人物',
        name: '沈砚',
        aliases: ['阿砚'],
        locked: '左眼有疤',
        status: 'active',
      })
      expect(() =>
        service.saveEntity(root, {
          id: created.id,
          kind: '人物',
          name: '沈砚',
          aliases: ['阿砚'],
          summary: '主角',
          locked: null,
        }),
      ).toThrow(InkError)
      const updated = service.saveEntity(root, {
        id: created.id,
        kind: '人物',
        name: '沈砚',
        aliases: ['阿砚', '小沈'],
        summary: '主角，前巡夜人。',
        locked: null,
        status: 'alive',
        reason: '作者确认去疤',
      })
      expect(updated.id).toBe(created.id)
      expect(updated.summary).toContain('巡夜人')
      expect(updated.aliases).toContain('小沈')
      expect(updated.locked).toBeNull()
      const preserved = service.saveEntity(root, {
        kind: '人物',
        name: '沈砚',
        aliases: ['阿砚'],
        summary: '保留锁定字段',
        firstChapter: 3,
        status: 'alive',
        locked: '右眼有痣',
        reason: '作者确认锁定字段',
      })
      expect(preserved).toMatchObject({
        locked: '右眼有痣',
        firstChapter: 3,
        status: 'alive',
      })
      const byKey = service.saveEntity(root, {
        kind: '人物',
        name: '沈砚',
        aliases: [],
        summary: '按 kind + name 更新',
      })
      expect(byKey.id).toBe(created.id)
      expect(byKey.summary).toBe('按 kind + name 更新')
      expect(byKey).toMatchObject({
        locked: '右眼有痣',
        firstChapter: 3,
        status: 'alive',
      })
      expect(() =>
        service.saveEntity(root, { kind: ' ', name: 'x', aliases: [], summary: '' }),
      ).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('章卡读写与 5–8 节拍校验', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const plan = {
        title: '雾',
        pov: '沈砚',
        goal: '找到账本',
        obstacle: '管事阻拦',
        hook: '账本最后一页',
        beats: Array.from({ length: 6 }, (_, index) => ({
          goal: `目标${index + 1}`,
          obstacle: '阻力',
          turn: '转折',
        })),
      }
      service.saveChapterPlan(root, 1, plan)
      const read = service.readChapterPlan(root, 1)
      expect(read).toMatchObject({ title: '雾', pov: '沈砚' })
      expect(read?.beats).toHaveLength(6)
      expect(read?.wordTarget).toEqual({ min: 10, max: 2000 })
      expect(service.readChapterPlan(root, 2)).toBeNull()

      expect(() =>
        service.saveChapterPlan(root, 1, { ...plan, beats: plan.beats.slice(0, 4) }),
      ).toThrow(InkError)
      expect(() =>
        service.saveChapterPlan(root, 1, {
          ...plan,
          beats: plan.beats.map((beat) => ({ ...beat, goal: '' })),
        }),
      ).toThrow(InkError)
      expect(() => service.saveChapterPlan(root, 1, { ...plan, title: ' ' })).toThrow(InkError)
      writeFileSync(join(root, 'plans/ch003.chapter.yaml'), 'bad: [', 'utf8')
      expect(service.readChapterPlan(root, 3)).toBeNull()
      writeFileSync(
        join(root, 'plans/ch004.chapter.yaml'),
        'title: 极简\npov: null\nbeats: nope\nwordTarget: { min: 100 }\n',
        'utf8',
      )
      expect(service.readChapterPlan(root, 4)).toMatchObject({
        title: '极简',
        pov: '',
        beats: [],
        wordTarget: undefined,
      })
      writeFileSync(join(root, 'plans/ch005.chapter.yaml'), '', 'utf8')
      expect(service.readChapterPlan(root, 5)).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('章卡/评分的 YAML 写入保留 .bak，主文件损坏时可回退', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const plan = {
        title: '第一版',
        pov: '沈砚',
        goal: '找到账本',
        obstacle: '管事阻拦',
        hook: '账本最后一页',
        beats: Array.from({ length: 6 }, (_, index) => ({
          goal: `目标${index + 1}`,
          obstacle: '阻力',
          turn: '转折',
        })),
        wordTarget: { min: 2600, max: 3400 },
      }
      service.saveChapterPlan(root, 1, plan)
      service.saveChapterPlan(root, 1, { ...plan, title: '第二版' })
      const planPath = join(root, 'plans/ch001.chapter.yaml')
      expect(existsSync(`${planPath}.bak`)).toBe(true)
      writeFileSync(planPath, 'bad: [', 'utf8')
      expect(service.readChapterPlan(root, 1)?.title).toBe('第一版')

      service.saveReview(root, 1, { scores: {}, issues: [], reviewedAt: 'first-review' })
      service.saveReview(root, 1, { scores: {}, issues: [], reviewedAt: 'second-review' })
      const reviewPath = join(root, 'reviews/ch001.review.yaml')
      writeFileSync(reviewPath, 'bad: [', 'utf8')
      expect(service.readReview(root, 1)?.reviewedAt).toBe('first-review')
    } finally {
      service.closeAll()
    }
  })

  it('quality / reviewDetail 返回 P4 风格结论，损坏值安全忽略', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n沈砚站在码头。')
      const scores = Object.fromEntries(
        SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
      )
      service.saveReview(root, 1, {
        scores,
        issues: [
          {
            code: 'R-S-02',
            severity: 'advisory',
            message: '对峙段落缺少对白，读者听不到双方试探。',
            anchor: { quote: '沈砚站在码头。' },
          },
        ],
        proofs: [],
        styleReview: { verdict: 'deviates', summary: '对白密度不足，冲突被写成概述。' },
      })
      const row = service.quality(root)[0]
      expect(row?.styleVerdict).toBe('deviates')
      expect(row?.styleSummary).toContain('对白密度不足')
      expect(service.reviewDetail(root, 1)?.styleReview).toEqual({
        verdict: 'deviates',
        summary: '对白密度不足，冲突被写成概述。',
      })

      service.saveReview(root, 1, { scores, issues: [], proofs: [], styleReview: 'bad' })
      expect(service.quality(root)[0]?.styleVerdict).toBeUndefined()
      expect(service.reviewDetail(root, 1)?.styleReview).toBeUndefined()
    } finally {
      service.closeAll()
    }
  })

  it('批注合并各阶段最新门控，后写入的 P4 通过不会盖掉 P3 字数阻断', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n正文。')
      service.recordGateReport(root, 1, 'P3', {
        pass: false,
        blocking: [
          {
            gate: 'PG-03',
            code: 'R-W-14',
            severity: 'blocking',
            message: '字数 2500 不在 [2600,3400] ±170',
          },
        ],
        advisory: [],
        evaluatedAt: '2026-12-08T00:00:00.000Z',
        rulepackVersion: '1.0.0',
      })
      service.recordGateReport(root, 1, 'P4', {
        pass: true,
        blocking: [],
        advisory: [],
        evaluatedAt: '2026-12-08T00:00:01.000Z',
        rulepackVersion: '1.0.0',
      })
      const issues = service.issues(root, 1)
      expect(issues.map((issue) => issue.code)).toContain('R-W-14')
    } finally {
      service.closeAll()
    }
  })

  it('过期 review 的 blocking issue 不再混入当前批注', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n第一版正文。')
      service.saveDraft(root, 1, '# 第1章 雾\n\n第二版正文已经改过。')
      service.saveReview(root, 1, {
        subjectHash: 'old-subject',
        scores: {},
        issues: [{ code: 'R-P-03', severity: 'blocking', message: '旧版主线问题' }],
      })
      expect(service.issues(root, 1).some((issue) => issue.code === 'R-P-03')).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('人工 P6 提交会消费 review.machineOverrides', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const text = `# 第1章 雾

${Array.from({ length: 12 }, (_, index) => `第${index + 1}段没有任何目标词。`).join('\n\n')}

……

最后一段没有明显钩子。`
      service.saveDraft(root, 1, text)
      const hash = service.readChapter(root, 1).contentHash ?? ''
      const scores = Object.fromEntries(
        SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
      )
      service.saveReview(root, 1, {
        schema: 'inkcube/review@1',
        chapter: 1,
        subjectHash: hash,
        scores,
        issues: [{ code: 'R-P-01', severity: 'blocking', message: '机检误报：末段有钩子' }],
        proofs: [
          { kind: 'opening', quote: '第1段没有任何目标词。\n\n第2段没有任何目标词。' },
          { kind: 'turn', quote: '第4段没有任何目标词。\n\n第5段没有任何目标词。' },
          { kind: 'ending', quote: '第10段没有任何目标词。\n\n第11段没有任何目标词。' },
        ],
        machineOverrides: ['R-P-01', 'R-P-03', 'R-P-04', 'R-P-08'].map((code) => ({
          code,
          reason: '人工核对正文后确认机检误报',
          quote: '最后一段',
        })),
      })
      // 被复核为误报的 review issue 不应继续出现在批注区。
      expect(service.issues(root, 1).some((issue) => issue.code === 'R-P-01')).toBe(false)
      expect(service.submitStage(root, 1, 'P4', text).pass).toBe(true)
      service.saveCheck(root, 1, {
        schema: 'inkcube/check@1',
        chapter: 1,
        subjectHash: hash,
        machine: { total: 0, hits: [] },
        semantic: [],
        verdict: 'pass',
        checkedAt: new Date().toISOString(),
      })
      service.markStage(root, 1, 'P5')
      const report = service.submitStage(root, 1, 'P6', text)
      expect(report.pass).toBe(true)
      expect(
        report.advisory.some(
          (item) =>
            ['R-P-01', 'R-P-03', 'R-P-04', 'R-P-08'].includes(item.code) &&
            item.message.includes('复核为误报'),
        ),
      ).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('assertP6Passed 以最新 P6 gate_result 为准，豁免后可放行', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n沈砚走进雾里。')
      const hash = service.readChapter(root, 1).contentHash ?? ''
      service.saveCheck(root, 1, {
        schema: 'inkcube/check@1',
        chapter: 1,
        subjectHash: hash,
        machine: { total: 1, hits: [] },
        semantic: [{ id: 'SEM-01', pass: false }],
        verdict: 'fail',
        checkedAt: new Date().toISOString(),
      })
      expect(() => service.assertP6Passed(root, 1)).toThrow(/P6 一致性校验未通过/)

      service.recordGateReport(root, 1, 'P6', {
        pass: true,
        blocking: [],
        advisory: [],
        evaluatedAt: '2026-12-27T00:00:01.000Z',
        rulepackVersion: '1.1.1',
      })
      expect(() => service.assertP6Passed(root, 1)).not.toThrow()

      service.recordGateReport(root, 1, 'P6', {
        pass: false,
        blocking: [
          {
            gate: 'PG-06',
            code: 'SEM-01',
            severity: 'blocking',
            message: '语义校验未通过',
          },
        ],
        advisory: [],
        evaluatedAt: '2026-12-27T00:00:02.000Z',
        rulepackVersion: '1.1.1',
      })
      expect(() => service.assertP6Passed(root, 1)).toThrow(/P6 一致性校验未通过/)
    } finally {
      service.closeAll()
    }
  })

  it('正文改动后清空旧门控结果，避免批注显示上一版阻断', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n旧正文。')
      service.recordGateReport(root, 1, 'P3', {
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
      expect(service.issues(root, 1)).toHaveLength(1)
      service.saveDraft(root, 1, '# 第1章 雾\n\n新正文。')
      expect(service.issues(root, 1)).toHaveLength(0)
      expect(service.pipelineStatus(root, 1).blockingCount).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('阶段迁移校验合法边、必填 reason 与章节状态同步', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const text = '# 第1章 雾\n\n正文。'
      service.saveDraft(root, 1, text)
      expect(service.pipelineStatus(root, 1).stage).toBe('P3')
      service.transitionStage(root, 1, 'P4')
      expect(service.pipelineStatus(root, 1).stage).toBe('P4')
      expect(service.readChapter(root, 1).status).toBe('P4')
      expect(() => service.transitionStage(root, 1, 'P7')).toThrow(InkError)
      expect(service.transitionStage(root, 1, 'P3', '回到初稿重写').stage).toBe('P3')
      expect(() => service.transitionStage(root, 1, 'P5')).toThrow(InkError)

      service.saveDraft(root, 2, text)
      service.transitionStage(root, 2, 'P4')
      // 未完成 P4 评审前，手动推进 P6 必须被拒绝，不能靠“转到 P6”绕过评审。
      expect(() => service.transitionStage(root, 2, 'P6')).toThrow(/P4 评审/u)
      service.markStage(root, 2, 'P6')
      expect(() => service.transitionStage(root, 2, 'P3')).toThrow(InkError)
      expect(service.transitionStage(root, 2, 'P3', '结构重写').stage).toBe('P3')

      service.saveDraft(root, 3, text)
      service.transitionStage(root, 3, 'P4')
      // 未完成 P4 复审 / P6 校验 / P7 账本同步时，P6–P9 的前进迁移均被守卫拦住。
      expect(() => service.transitionStage(root, 3, 'P6')).toThrow(InkError)
      service.markStage(root, 3, 'P6')
      expect(() => service.transitionStage(root, 3, 'P7')).toThrow(InkError)
      service.markStage(root, 3, 'P7')
      expect(() => service.transitionStage(root, 3, 'P8')).toThrow(InkError)
      service.markStage(root, 3, 'P9')
      expect(() => service.transitionStage(root, 3, 'done')).toThrow(/归档事务/u)
      expect(service.pipelineStatus(root, 3).stage).toBe('P9')
      expect(() => service.transitionStage(root, 3, 'P3')).toThrow(InkError)
      expect(() => service.transitionStage(root, 3, 'idle')).toThrow(InkError)
      expect(service.transitionStage(root, 3, 'idle', '放弃').stage).toBe('idle')
    } finally {
      service.closeAll()
    }
  })

  it('transitionStage(idle) 同步 chapter.status', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n放弃的初稿。')
      expect(service.transitionStage(root, 1, 'idle', '放弃本章').stage).toBe('idle')
      expect(service.readChapter(root, 1).status).toBe('idle')
    } finally {
      service.closeAll()
    }
  })

  it('正文保存后旧阶段与旧评分必须失效并回到 P3', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n初稿。')
      service.transitionStage(root, 1, 'P4')
      service.markStage(root, 1, 'P6')
      service.saveDraft(root, 1, '# 第1章 雾\n\n改过的正文。')
      expect(service.pipelineStatus(root, 1)).toMatchObject({
        stage: 'P3',
        score: null,
        blockingCount: 0,
      })
      expect(service.readChapter(root, 1).status).toBe('P3')
    } finally {
      service.closeAll()
    }
  })

  it('正文改动后质量台与章卡表不再显示上一版评审分', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n第一版正文。')
      const hash = service.readChapter(root, 1).contentHash ?? ''
      const scores = Object.fromEntries(
        SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
      )
      service.saveReview(root, 1, {
        schema: 'inkcube/review@1',
        chapter: 1,
        subjectHash: hash,
        scores,
        issues: [],
        proofs: [],
      })
      expect(service.quality(root)[0]?.score).toBe(150)
      expect(service.outline(root)[0]?.score).toBe(150)

      service.saveDraft(root, 1, '# 第1章 雾\n\n第二版正文已经改过。')
      expect(service.readChapter(root, 1).score).toBeNull()
      expect(service.quality(root)[0]?.score).toBeNull()
      expect(service.outline(root)[0]?.score).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('后台门控快照写入 gate_result 并更新阻断计数', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n初稿。')
      service.markStage(root, 1, 'P4')
      service.recordGateReport(
        root,
        1,
        'P4',
        {
          pass: false,
          blocking: [
            {
              gate: 'PG-07',
              code: 'INK_SCORE_BELOW_THRESHOLD',
              severity: 'blocking',
              message: '总分不足',
            },
          ],
          advisory: [],
          evaluatedAt: '2026-12-06T00:00:00.000Z',
          rulepackVersion: '1.0.0',
        },
        { score: 108 },
      )
      expect(service.pipelineStatus(root, 1)).toMatchObject({
        stage: 'P4',
        score: 108,
        blockingCount: 1,
      })
      expect(
        service.issues(root, 1).some((issue) => issue.code === 'INK_SCORE_BELOW_THRESHOLD'),
      ).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('归档必须过 P9 门控，空章/缺摘要直接拒绝', async () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const quote = '雾把码头吃掉了，连灯都只剩一团黄。'
      const text = `# 第1章 雾

${[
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
].join('\n\n')}`
      service.saveDraft(root, 1, text)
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
        subjectHash: service.readChapter(root, 1).contentHash ?? '',
        scores,
        issues: [],
        proofs: [
          { kind: 'opening', quote },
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
        { pipelineStage: 'P8' },
      )
      mkdirSync(join(root, 'summary'), { recursive: true })
      mkdirSync(join(root, 'handoff'), { recursive: true })
      writeFileSync(
        join(root, 'summary/ch001.card.yaml'),
        [
          '主线推进: 拿到账本',
          '场景: 码头',
          'cast: [沈砚, 阿棠]',
          '道具变动: 账本转手',
          '时间跨度: 一夜',
          '伏笔动作: FS-004 advance',
          '情绪曲线: 紧张上升',
          '钩子: 名字',
          '风险: 无',
          '下章接口: 离开码头',
        ].join('\n'),
        'utf8',
      )
      writeFileSync(join(root, 'handoff/ch001.yaml'), 'nextChapter: 2\n', 'utf8')
      const current = service.readChapter(root, 1)
      mkdirSync(join(root, 'reviews'), { recursive: true })
      writeFileSync(
        join(root, 'reviews/ch001.final.yaml'),
        `schema: inkcube/final@1\nchapter: 1\nsubjectHash: ${current.contentHash ?? ''}\n`,
        'utf8',
      )
      service.saveCheck(root, 1, {
        schema: 'inkcube/check@1',
        subjectHash: current.contentHash ?? '',
        machine: { total: 0, hits: [] },
        semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
          id,
          pass: true,
        })),
        verdict: 'pass',
      })
      service.applyLedgerDelta(root, 1, [], current.contentHash ?? undefined)
      for (const gateStage of ['P7', 'P8'] as const) {
        service.recordGateReport(
          root,
          1,
          gateStage,
          {
            pass: true,
            blocking: [],
            advisory: [],
            evaluatedAt: new Date().toISOString(),
            rulepackVersion: '1.0.0',
          },
          { pipelineStage: 'P8' },
        )
      }
      service.markStage(root, 1, 'P8')
      const chapterPath = join(root, 'chapters/chapter-001.md')
      writeFileSync(chapterPath, `${text}\n\n外部改动`, 'utf8')
      await expect(service.archiveChapter(root, 1)).rejects.toThrow('磁盘')
      writeFileSync(chapterPath, text, 'utf8')
      const receipt = await service.archiveChapter(root, 1)
      expect(receipt.idempotent).toBe(false)
      expect(service.readChapter(root, 1).status).toBe('done')

      service.saveDraft(root, 2, text)
      await expect(service.archiveChapter(root, 2)).rejects.toThrow(InkError)
      await expect(service.archiveChapter(root, 3)).rejects.toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('G-B 蓝图未确认时阻断 P1/P2', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      expect(service.blueprintGate(root)).toMatchObject({ exists: false, pending: false })
      service.saveBlueprint(root, {
        schema: 'inkcube/blueprint@1',
        logline: '一个巡夜人看见自己的名字。',
        characters: [],
        factions: [],
        worldRules: [],
        volumes: [],
        foreshadows: [],
      })
      expect(service.blueprintGate(root)).toMatchObject({ exists: true, pending: true })
      expect(() => service.submitStage(root, 1, 'P1')).toThrow(InkError)
      expect(() => service.submitStage(root, 1, 'P2')).toThrow(InkError)
      expect(service.confirmBlueprint(root).pending).toBe(false)
      service.markStage(root, 1, 'P0')
      expect(() => service.submitStage(root, 1, 'P1')).not.toThrow()
      expect(() => service.confirmBlueprint(root)).not.toThrow()
    } finally {
      service.closeAll()
    }
  })

  it('P4 提交走真实门控、idempotent 去重与 pipeline_state', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const quote = '雾把码头吃掉了，连灯都只剩一团黄。'
      const text = `# 第1章 雾

${[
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
].join('\n\n')}`
      service.saveDraft(root, 1, text)
      mkdirSync(join(root, 'summary'), { recursive: true })
      mkdirSync(join(root, 'handoff'), { recursive: true })
      writeFileSync(join(root, 'summary/ch001.card.yaml'), '[]', 'utf8')
      writeFileSync(join(root, 'handoff/ch001.yaml'), 'bad: [', 'utf8')
      expect(service.pipelineStatus(root, 1).stage).toBe('P3')
      const noText = service.submitStage(root, 1, 'P4')
      expect(noText.pass).toBe(false)
      expect(service.pipelineStatus(root, 1).blockingCount).toBeGreaterThan(0)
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
      writeFileSync(
        join(root, 'summary/ch001.card.yaml'),
        '主线推进: 拿到账本\n场景: 码头\n',
        'utf8',
      )
      writeFileSync(join(root, 'handoff/ch001.yaml'), 'nextChapter: 2\n', 'utf8')
      const blocked = service.submitStage(root, 1, 'P4', text)
      expect(blocked.pass).toBe(false)
      expect(blocked.blocking.some((finding) => finding.gate === 'PG-07')).toBe(true)
      expect(service.pipelineStatus(root, 1).blockingCount).toBeGreaterThan(0)

      const scores = Object.fromEntries(
        SCORE_DIMENSIONS.map((dimension) => [dimension.id, dimension.max]),
      )
      service.saveReview(root, 1, {
        schema: 'inkcube/review@1',
        scores,
        issues: [],
        proofs: [
          { kind: 'opening', quote },
          { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
          { kind: 'ending', quote: '账本最后一页写着他自己的名字，竟然是他自己。' },
        ],
      })
      const brief = service.brief(root, 'P4')
      expect(brief.digest).toMatch(/^sha256:[0-9a-f]{64}$/)
      expect(brief.stage).toBe('P4')
      expect(() => service.submitStage(root, 1, 'P4', text, undefined, 'sha256:stale')).toThrow(
        InkError,
      )

      const passed = service.submitStage(root, 1, 'P4', text, 'idem-p4', brief.digest)
      expect(passed.pass).toBe(true)
      expect(passed.idempotent).toBe(false)
      const duplicate = service.submitStage(root, 1, 'P4', text, 'idem-p4')
      expect(duplicate.idempotent).toBe(true)
      expect(duplicate.evaluatedAt).toBe(passed.evaluatedAt)
      expect(service.pipelineStatus(root, 1)).toMatchObject({
        stage: 'P4',
        blockingCount: 0,
        score: 147,
      })
      service.saveDraft(root, 2, text)
      service.submitStage(root, 2, 'P4', text)
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      const rows = handle?.database.db
        .prepare('SELECT count(*) AS count FROM gate_result')
        .get() as {
        count: number
      }
      expect(rows.count).toBe(4)
      const cached = handle?.database.db
        .prepare('SELECT caller FROM idem_key WHERE key = ?')
        .get('idem-p4') as { caller: string } | undefined
      expect(cached?.caller).toContain('pipeline.submit:')
      expect(cached?.caller).toContain(service.detail(root).id)
      // 同一个 idemKey 被另一章复用时，caller 必须更新为新章；否则后续
      // 同章重放会被误判为 stale。
      service.submitStage(root, 2, 'P4', text, 'idem-p4')
      const refreshed = handle?.database.db
        .prepare('SELECT caller FROM idem_key WHERE key = ?')
        .get('idem-p4') as { caller: string } | undefined
      expect(refreshed?.caller).toContain(':P4:2:')
    } finally {
      service.closeAll()
    }
  })

  it('WorkspaceService 将插件 XG 门控注入真实提交', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'), {
      pluginGates: () => [
        {
          id: 'XG-integration',
          title: '集成插件门控',
          severity: 'blocking',
          order: 1,
          appliesTo: ['P3'],
          rules: [{ code: 'R-X-01', pattern: '雾', message: '插件命中' }],
        },
      ],
    })
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n雾。')
      const report = service.submitStage(root, 1, 'P3')
      expect(report.pass).toBe(false)
      expect(report.blocking.some((finding) => finding.gate === 'XG-integration')).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('产物缺失或评审快照过期时 PG-01 真实阻断', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n沈砚走进雾里。')
      const missing = service.submitStage(root, 1, 'P4')
      expect(missing.pass).toBe(false)
      expect(missing.blocking.some((finding) => finding.gate === 'PG-01')).toBe(true)

      service.saveReview(root, 1, {
        schema: 'inkcube/review@1',
        subjectHash: 'sha256:stale',
        scores: {},
        issues: [],
        proofs: [],
      })
      const stale = service.submitStage(root, 1, 'P4')
      expect(stale.pass).toBe(false)
      expect(
        stale.blocking.some(
          (finding) => finding.gate === 'PG-01' && finding.code === 'INK_SCHEMA_DIGEST_MISMATCH',
        ),
      ).toBe(true)
    } finally {
      service.closeAll()
    }
  })
})
