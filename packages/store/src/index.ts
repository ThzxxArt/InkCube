import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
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

const SOURCE_MIGRATIONS_DIR = fileURLToPath(new URL('../../../migrations', import.meta.url))

/** 当前应用支持的 SQLite schema 版本；迁移与诊断信息共用这一个来源。 */
export const SCHEMA_VERSION = 2

function defaultMigrationsDir(): string {
  const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath
  const candidates = [
    process.env['INKCUBE_MIGRATIONS_DIR'],
    resourcesPath ? resolve(resourcesPath, 'migrations') : undefined,
    resourcesPath ? resolve(resourcesPath, '../../migrations') : undefined,
    resolve(process.cwd(), 'migrations'),
    SOURCE_MIGRATIONS_DIR,
  ].filter((value): value is string => Boolean(value))
  return (
    candidates.find((directory) => existsSync(`${directory}/0001_init.sql`)) ??
    SOURCE_MIGRATIONS_DIR
  )
}

export { defaultMigrationsDir }

/**
 * SQLite 访问层（架构书 §2 / §9）。
 *
 * 驱动：better-sqlite3 13.2.0。
 * - Node 单测 / CI 使用 Node ABI 的 prebuild；
 * - Electron 运行时需执行 `pnpm rebuild:electron` 重建原生 ABI。
 */
export class InkDatabase {
  readonly db: Database.Database
  readonly path: string

  constructor(options: OpenDatabaseOptions = {}) {
    this.path = options.path ?? ':memory:'
    this.db = new Database(this.path)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.db.pragma('synchronous = NORMAL')
    const version = Number(this.db.pragma('user_version', { simple: true }) ?? 0)
    if (version > SCHEMA_VERSION) {
      this.db.close()
      throw new InkError(
        'INK_SCHEMA_TOO_NEW',
        `数据库 schema v${version} 高于当前应用支持的 v${SCHEMA_VERSION}，请升级 InkCube`,
      )
    }
    if (version < SCHEMA_VERSION) {
      try {
        this.migrate(options.migrationsDir ?? defaultMigrationsDir())
      } catch (error) {
        // 迁移失败必须关闭句柄；否则 Windows 上文件仍被占用，用户无法重试/备份。
        this.db.close()
        throw error
      }
    }
  }

  private migrate(migrationsDir: string): void {
    const current = Number(this.db.pragma('user_version', { simple: true }) ?? 0)
    const files = (() => {
      try {
        return readdirSync(migrationsDir)
          .filter((name) => /^\d{4}_.+\.sql$/u.test(name))
          .sort()
      } catch (error) {
        throw new InkError('INK_SCHEMA_PARSE_FAILED', `无法读取迁移目录：${migrationsDir}`, error)
      }
    })()
    if (files.length === 0) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `迁移目录没有 SQL 文件：${migrationsDir}`)
    }
    for (let version = 1; version <= SCHEMA_VERSION; version += 1) {
      const prefix = String(version).padStart(4, '0')
      if (!files.some((name) => name.startsWith(`${prefix}_`))) {
        throw new InkError(
          'INK_SCHEMA_PARSE_FAILED',
          `迁移目录缺少 v${version} 迁移文件：${migrationsDir}`,
        )
      }
    }
    for (const name of files) {
      const version = Number(name.slice(0, 4))
      if (!Number.isInteger(version) || version <= current || version > SCHEMA_VERSION) continue
      const file = `${migrationsDir}/${name}`
      let sql: string
      try {
        sql = readFileSync(file, 'utf8')
      } catch (error) {
        throw new InkError('INK_SCHEMA_PARSE_FAILED', `无法读取迁移文件：${file}`, error)
      }
      // PRAGMA（journal_mode/synchronous/foreign_keys）是连接级设置，
      // SQLite 不允许在事务内修改；构造函数已经设置过，这里先把迁移文件里的
      // PRAGMA 在事务外执行，再只把 DDL 与 user_version 放进同一事务。
      const pragmaPattern = /^\s*PRAGMA\s+[^;]+;/gimu
      const pragmas = sql.match(pragmaPattern) ?? []
      const ddl = sql.replace(pragmaPattern, '')
      try {
        for (const pragma of pragmas) this.db.exec(pragma)
        // DDL 与 user_version 必须同一事务：否则中途失败会留下半套表，
        // 下次启动重跑同一迁移时撞“table already exists”，数据库永远打不开。
        this.transaction(() => {
          this.db.exec(ddl)
          this.db.pragma(`user_version = ${version}`)
        })
      } catch (error) {
        throw new InkError('INK_SCHEMA_PARSE_FAILED', `迁移失败：${name}`, error)
      }
    }
    const finalVersion = Number(this.db.pragma('user_version', { simple: true }) ?? 0)
    if (finalVersion !== SCHEMA_VERSION) {
      throw new InkError(
        'INK_SCHEMA_PARSE_FAILED',
        `迁移未达到目标 schema v${SCHEMA_VERSION}（当前 v${finalVersion}）`,
      )
    }
  }

  private names(type: 'table' | 'index'): string[] {
    const rows = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%'")
      .all(type)
    return rows.map((row) => String((row as { name: unknown }).name))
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
    if (stats.tables !== 26) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `应为 26 张表，实际 ${stats.tables}`)
    }
    if (stats.indexes !== 5) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `应有 5 个显式索引，实际 ${stats.indexes}`)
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
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(txid) DO UPDATE SET
           kind = excluded.kind,
           state = excluded.state,
           manifest_json = excluded.manifest_json,
           at = excluded.at,
           note = excluded.note`,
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
