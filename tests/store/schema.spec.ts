import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { openDatabase } from '@inkcube/store'

describe('SQLite schema（架构书 §9.2）', () => {
  it('26 表 / 5 显式索引 / 8 账本表', () => {
    const database = openDatabase()
    try {
      const stats = database.assertSchema()
      expect(stats.tables).toBe(26)
      expect(stats.indexes).toBe(5)
      expect(stats.ledgerTables).toBe(8)
    } finally {
      database.close()
    }
  })

  it('迁移失败回滚整个文件，不留下半套表', () => {
    const root = mkdtempSync(join(tmpdir(), 'inkcube-migrate-'))
    const databasePath = join(root, 'inkcube.db')
    const broken = join(root, 'broken')
    mkdirSync(broken)
    writeFileSync(
      join(broken, '0001_partial.sql'),
      'CREATE TABLE good (id INTEGER);\nCREATE TABLE bad (',
      'utf8',
    )
    writeFileSync(join(broken, '0002_noop.sql'), 'SELECT 1;', 'utf8')
    expect(() => openDatabase({ path: databasePath, migrationsDir: broken })).toThrow(InkError)

    const valid = join(root, 'valid')
    mkdirSync(valid)
    writeFileSync(join(valid, '0001_ok.sql'), 'CREATE TABLE ok (id INTEGER);', 'utf8')
    writeFileSync(join(valid, '0002_noop.sql'), 'SELECT 1;', 'utf8')
    const database = openDatabase({ path: databasePath, migrationsDir: valid })
    try {
      const leaked = database.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'good'")
        .get()
      expect(leaked).toBeUndefined()
      expect(database.db.pragma('user_version', { simple: true })).toBe(2)
    } finally {
      database.close()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('journal 可追加并读回', () => {
    const database = openDatabase()
    try {
      database.appendJournal({
        txid: 'tx-test',
        projectId: 'p-test',
        kind: 'archive',
        state: 'pending',
        manifest: { files: [] },
      })
      const row = database.db.prepare('SELECT state FROM journal WHERE txid = ?').get('tx-test') as
        { state: string } | undefined
      expect(row?.state).toBe('pending')
    } finally {
      database.close()
    }
  })
})
