import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { InkError } from '@inkcube/contract'

export interface SchemaStats {
  tables: number
  indexes: number
  ledgerTables: number
}

export interface JournalEntry {
  txid: string
  projectId: string
  kind: string
  state: 'pending' | 'committed' | 'rolled_back'
  manifest: unknown
  note?: string
}

export interface OpenDatabaseOptions {
  path?: string
  migrationsDir?: string
}

const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('../../../migrations', import.meta.url))
const SCHEMA_VERSION = 1

/**
 * 轻量 SQLite 访问层。
 *
 * 开发 / 测试默认使用 Node 内置 `node:sqlite`，避免原生模块编译门槛；
 * `better-sqlite3` 适配器按架构书 §9 在 M0 接入，接口保持不变。
 */
export class InkDatabase {
  readonly db: DatabaseSync
  readonly path: string

  constructor(options: OpenDatabaseOptions = {}) {
    this.path = options.path ?? ':memory:'
    this.db = new DatabaseSync(this.path)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.db.exec('PRAGMA foreign_keys = ON')
    this.db.exec('PRAGMA synchronous = NORMAL')
    this.migrate(options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR)
  }

  private migrate(migrationsDir: string): void {
    const file = `${migrationsDir}/0001_init.sql`
    let sql: string
    try {
      sql = readFileSync(file, 'utf8')
    } catch (error) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `无法读取迁移文件：${file}`, error)
    }
    this.db.exec(sql)
    this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }

  private names(type: 'table' | 'index'): string[] {
    const rows = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%'")
      .all(type)
    return rows.map((row) => String((row as unknown as { name: unknown }).name))
  }

  stats(): SchemaStats {
    const tables = this.names('table')
    return {
      tables: tables.length,
      indexes: this.names('index').length,
      ledgerTables: tables.filter((table) => table.startsWith('ledger_')).length,
    }
  }

  assertSchema(): SchemaStats {
    const stats = this.stats()
    if (stats.tables !== 24) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `应为 24 张表，实际 ${stats.tables}`)
    }
    if (stats.indexes !== 4) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `应有 4 个显式索引，实际 ${stats.indexes}`)
    }
    if (stats.ledgerTables !== 8) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `应有 8 张账本表，实际 ${stats.ledgerTables}`)
    }
    return stats
  }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  appendJournal(entry: JournalEntry): void {
    this.db
      .prepare(
        `INSERT INTO journal (txid, project_id, kind, state, manifest_json, at, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.txid,
        entry.projectId,
        entry.kind,
        entry.state,
        JSON.stringify(entry.manifest),
        new Date().toISOString(),
        entry.note ?? null,
      )
  }

  close(): void {
    this.db.close()
  }
}

export function openDatabase(options: OpenDatabaseOptions = {}): InkDatabase {
  return new InkDatabase(options)
}
