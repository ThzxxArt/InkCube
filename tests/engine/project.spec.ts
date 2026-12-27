import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  ProjectLock,
  ProjectService,
  ROOT_ENTRIES,
  emptyProjectMeta,
  normalizeProjectMeta,
  parseProjectMeta,
} from '@inkcube/engine'
import { openDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

function input(rootPath: string) {
  return {
    title: '雾港档案',
    genre: '悬疑' as const,
    platform: 'fanqie' as const,
    stylePack: 'cold-suspense' as const,
    totalChapters: 120,
    wordsMin: 2600,
    wordsMax: 3400,
    budgetCents: 3000,
    rootPath,
  }
}

describe('project service (FR-PRJ-01/02)', () => {
  it('目标目录非空时拒绝创建，避免混入用户文件', () => {
    const root = join(tempProject(), 'occupied')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'note.txt'), '用户文件', 'utf8')
    expect(() => new ProjectService().create(input(root))).toThrow(InkError)
    expect(readdirSync(root)).toEqual(['note.txt'])
  })

  it('创建项目：9 个根条目 + project 行 + schema', () => {
    const root = join(tempProject(), 'book')
    const handle = new ProjectService().create(input(root))
    try {
      const entries = readdirSync(root)
        .filter((entry) => !entry.startsWith('inkcube.db-'))
        .sort()
      expect(entries).toHaveLength(9)
      expect(entries).toEqual([...ROOT_ENTRIES].sort())
      const row = handle.database.db
        .prepare('SELECT * FROM project WHERE id = ?')
        .get(handle.id) as {
        root_path: string
        schema_version: number
        meta_json: string
      }
      expect(row.root_path).toBe(root)
      expect(row.schema_version).toBe(1)
      expect(JSON.parse(row.meta_json)).toMatchObject({ author: '', tags: [] })
      expect(handle.database.stats().tables).toBe(26)
    } finally {
      handle.close()
    }
  })

  it('创作档案落库、去重与长度收敛', () => {
    const root = join(tempProject(), 'book')
    const handle = new ProjectService().create({
      ...input(root),
      meta: {
        author: '夜航员',
        tags: ['港口', '港口', '账本'],
        premise: '一句话前提',
        sellingPoint: '卖点',
        targetAudience: '男频悬疑读者',
        pov: '第三人称限制视角',
        mainline: '主线',
        rhythm: '稳健推进',
        referenceWorks: ['对标一', '对标二'],
        forbidden: ['不写系统流'],
        updateCadence: '日更 4000 字',
        notes: '所有反转都要有物证',
      },
    })
    try {
      const row = handle.database.db
        .prepare('SELECT meta_json FROM project WHERE id = ?')
        .get(handle.id) as { meta_json: string }
      expect(JSON.parse(row.meta_json)).toMatchObject({
        author: '夜航员',
        tags: ['港口', '账本'],
        targetAudience: '男频悬疑读者',
        pov: '第三人称限制视角',
        referenceWorks: ['对标一', '对标二'],
        forbidden: ['不写系统流'],
        updateCadence: '日更 4000 字',
        notes: '所有反转都要有物证',
      })
      const summary = new ProjectService().summary(root)
      expect(summary.author).toBe('夜航员')
      expect(summary.tags).toEqual(['港口', '账本'])
      expect(summary.health).toBe('green')
    } finally {
      handle.close()
    }
  })

  it('重复路径拒绝，锁冲突与释放', () => {
    const root = join(tempProject(), 'book')
    const service = new ProjectService()
    const handle = service.create(input(root))
    expect(() => service.create(input(root))).toThrow(InkError)
    handle.close()

    const lock = ProjectLock.acquire(root)
    expect(() => ProjectLock.acquire(root)).toThrow(InkError)
    lock.release()
    const reopened = ProjectLock.acquire(root)
    expect(reopened.isHeld).toBe(true)
    reopened.release()
  })

  it('open / summary / 不存在', () => {
    const root = join(tempProject(), 'book')
    const service = new ProjectService()
    const created = service.create(input(root))
    created.close()
    const opened = service.open(root)
    try {
      const summary = service.summary(root)
      expect(summary.title).toBe('雾港档案')
      expect(summary.archivedChapters).toBe(0)
      expect(opened.id).toBe(summary.id)
    } finally {
      opened.close()
    }
    expect(() => service.open(join(root, 'missing'))).toThrow(InkError)
  })

  it('字段校验', () => {
    const service = new ProjectService()
    const root = join(tempProject(), 'book')
    for (const patch of [
      { title: '' },
      { genre: 'unknown' },
      { platform: 'unknown' },
      { stylePack: 'unknown' },
      { totalChapters: 0 },
      { wordsMin: 3000, wordsMax: 3000 },
      { wordsMin: 1.5, wordsMax: 3000 },
      { wordsMax: 60_001 },
      { minScore: 89 },
      { minScore: 141 },
      { budgetCents: 0 },
      { title: '长'.repeat(81) },
      { rootPath: '' },
      { rootPath: 'a'.repeat(4097) },
    ]) {
      expect(() => service.create({ ...input(root), ...patch } as never)).toThrow(InkError)
    }
  })

  it('创作档案解析容忍损坏 JSON 与非对象输入', () => {
    expect(emptyProjectMeta()).toMatchObject({
      author: '',
      tags: [],
      premise: '',
      forbidden: [],
      notes: '',
    })
    expect(parseProjectMeta('{broken')).toEqual(emptyProjectMeta())
    expect(parseProjectMeta(null)).toEqual(emptyProjectMeta())
    expect(
      parseProjectMeta({
        author: '  作者  ',
        tags: ['标签', '标签', '  ', 1],
        referenceWorks: 'not-array',
      }),
    ).toMatchObject({ author: '作者', tags: ['标签'], referenceWorks: [] })
    expect(normalizeProjectMeta({ author: '长'.repeat(100) }).author).toHaveLength(80)
  })

  it('summary 计算完成状态、健康度与缺失行；costTotal 容忍缺失项目', () => {
    const root = join(tempProject(), 'book')
    const service = new ProjectService()
    const handle = service.create({ ...input(root), totalChapters: 1, minScore: 120 })
    try {
      const database = openDatabase({ path: join(root, 'inkcube.db') })
      database.db
        .prepare(
          `INSERT INTO chapter
           (project_id, no, title, status, word_count, score, content_hash, archived_at)
           VALUES (?, 1, '第1章', 'done', 100, 110, NULL, ?)`,
        )
        .run(handle.id, new Date().toISOString())
      database.close()
      const summary = service.summary(root)
      expect(summary.status).toBe('completed')
      expect(summary.archivedChapters).toBe(1)
      expect(summary.health).toBe('yellow')

      const costDatabase = openDatabase({ path: join(root, 'inkcube.db') })
      costDatabase.db
        .prepare(
          `INSERT INTO cost_ledger
           (id, project_id, day, agent_id, model, tokens_in, tokens_out, cache_hit_tokens, cost_cents, created_at)
           VALUES ('cost-1', ?, '2026-12-27', NULL, NULL, 0, 0, 0, 25, ?)`,
        )
        .run(handle.id, new Date().toISOString())
      costDatabase.close()
      expect(service.costTotal(root, '2026-12-27')).toBe(25)
      expect(service.costTotal(join(root, 'missing'), '2026-12-27')).toBe(0)

      const cleanup = openDatabase({ path: join(root, 'inkcube.db') })
      cleanup.db.prepare('DELETE FROM project WHERE id = ?').run(handle.id)
      cleanup.close()
      expect(() => service.summary(root)).toThrow(InkError)
    } finally {
      handle.close()
    }
  })

  it('项目锁：占用拒绝、陈旧锁恢复与重复释放', () => {
    const root = join(tempProject(), 'book')
    const service = new ProjectService()
    const handle = service.create(input(root))
    expect(() => ProjectLock.acquire(root)).toThrow(InkError)
    handle.close()

    const stale = join(root, '.staging', '.project.lock')
    writeFileSync(stale, JSON.stringify({ pid: 999_999_999 }), 'utf8')
    const recovered = ProjectLock.acquire(root)
    expect(recovered.isHeld).toBe(true)
    recovered.release()
    recovered.release()
    expect(recovered.isHeld).toBe(false)

    writeFileSync(stale, '{bad json', 'utf8')
    const invalid = ProjectLock.acquire(root)
    invalid.release()

    // O_EXCL 创建后、写入 pid 前的空锁窗口不能判成陈旧。
    writeFileSync(stale, '', 'utf8')
    expect(() => ProjectLock.acquire(root)).toThrow(InkError)
    const past = new Date(Date.now() - 10_000)
    utimesSync(stale, past, past)
    const recoveredEmpty = ProjectLock.acquire(root)
    expect(recoveredEmpty.isHeld).toBe(true)
    recoveredEmpty.release()

    // 锁被接管后，旧持有者 release 不能删除新 token 的锁。
    const held = ProjectLock.acquire(root)
    writeFileSync(held.path, JSON.stringify({ pid: process.pid, token: 'other-owner' }), 'utf8')
    held.release()
    expect(existsSync(held.path)).toBe(true)
    unlinkSync(held.path)

    // pid 字段非法/缺失时视为陈旧锁。
    writeFileSync(stale, JSON.stringify({ pid: 'unknown' }), 'utf8')
    const noPid = ProjectLock.acquire(root)
    noPid.release()
    writeFileSync(stale, '{}', 'utf8')
    const missingPid = ProjectLock.acquire(root)
    missingPid.release()

    // 锁路径无法 inspect（目录）时持续重试后明确报占用，不误删。
    mkdirSync(stale, { recursive: true })
    expect(() => ProjectLock.acquire(root)).toThrow(InkError)
    rmSync(stale, { recursive: true, force: true })
  })

  it('schema 太新导致打开失败时释放锁，重试仍报真实错误', () => {
    const root = join(tempProject(), 'book')
    const service = new ProjectService()
    const handle = service.create(input(root))
    handle.close()
    const database = openDatabase({ path: join(root, 'inkcube.db') })
    database.db.pragma('user_version = 99')
    database.close()
    const lockPath = join(root, '.staging', '.project.lock')
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(() => service.open(root)).toThrow(InkError)
      expect(existsSync(lockPath)).toBe(false)
    }
  })

  it('打开未登记项目数据库时拒绝并释放锁', () => {
    const root = join(tempProject(), 'book')
    const service = new ProjectService()
    const handle = service.create(input(root))
    handle.close()
    const database = openDatabase({ path: join(root, 'inkcube.db') })
    database.db.prepare('DELETE FROM project WHERE root_path = ?').run(root)
    database.close()
    mkdirSync(join(root, '.staging'), { recursive: true })
    expect(() => service.open(root)).toThrow(InkError)
    expect(() => service.open(join(root, 'nope'))).toThrow(InkError)
  })
})
