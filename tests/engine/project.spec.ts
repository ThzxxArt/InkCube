import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { ProjectLock, ProjectService, ROOT_ENTRIES } from '@inkcube/engine'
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
  it('创建项目：8 个根条目 + project 行 + schema', () => {
    const root = join(tempProject(), 'book')
    const handle = new ProjectService().create(input(root))
    try {
      const entries = readdirSync(root)
        .filter((entry) => !entry.startsWith('inkcube.db-'))
        .sort()
      expect(entries).toHaveLength(8)
      expect(entries).toEqual([...ROOT_ENTRIES].sort())
      const row = handle.database.db
        .prepare('SELECT * FROM project WHERE id = ?')
        .get(handle.id) as {
        root_path: string
        schema_version: number
      }
      expect(row.root_path).toBe(root)
      expect(row.schema_version).toBe(1)
      expect(handle.database.stats().tables).toBe(25)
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
      { budgetCents: 0 },
      { rootPath: '' },
    ]) {
      expect(() => service.create({ ...input(root), ...patch } as never)).toThrow(InkError)
    }
  })
})
