import { describe, expect, it } from 'vitest'
import { openDatabase } from '@inkcube/store'

describe('SQLite schema（架构书 §9.2）', () => {
  it('24 表 / 4 显式索引 / 8 账本表', () => {
    const database = openDatabase()
    try {
      const stats = database.assertSchema()
      expect(stats.tables).toBe(24)
      expect(stats.indexes).toBe(4)
      expect(stats.ledgerTables).toBe(8)
    } finally {
      database.close()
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
