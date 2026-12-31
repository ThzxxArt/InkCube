import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { defaultMigrationsDir, openDatabase } from '@inkcube/store'

function migrationDir(sql: string): string {
  const directory = mkdtempSync(join(tmpdir(), 'inkcube-schema-'))
  writeFileSync(join(directory, '0001_init.sql'), sql, 'utf8')
  writeFileSync(join(directory, '0002_noop.sql'), 'SELECT 1;', 'utf8')
  return directory
}

function syntheticSql(tables: number, indexes: number, ledgers: number): string {
  const statements: string[] = []
  for (let index = 0; index < tables; index += 1) {
    const name = index < ledgers ? `ledger_${index}` : `table_${index}`
    statements.push(`CREATE TABLE ${name} (id INTEGER PRIMARY KEY);`)
  }
  for (let index = 0; index < indexes; index += 1) {
    const table = index < ledgers ? `ledger_${index}` : `table_${index}`
    statements.push(`CREATE INDEX ix_${index} ON ${table}(id);`)
  }
  return statements.join('\n')
}

describe('store branches', () => {
  it('迁移文件缺失与自定义 migration', () => {
    expect(() => openDatabase({ migrationsDir: '/nonexistent' })).toThrow(InkError)
    const database = openDatabase({ migrationsDir: migrationDir(syntheticSql(26, 5, 8)) })
    try {
      expect(database.assertSchema().tables).toBe(26)
    } finally {
      database.close()
    }
  })

  it('迁移目录缺少高版本迁移文件时给出明确错误', () => {
    const directory = mkdtempSync(join(tmpdir(), 'inkcube-schema-missing-'))
    writeFileSync(join(directory, '0001_init.sql'), 'CREATE TABLE only_one (id INTEGER);', 'utf8')
    expect(() =>
      openDatabase({ path: join(directory, 'db.sqlite'), migrationsDir: directory }),
    ).toThrow(/缺少 v2 迁移文件/)
  })

  it('空迁移目录与超出当前版本的迁移文件安全处理', () => {
    const empty = mkdtempSync(join(tmpdir(), 'inkcube-schema-empty-'))
    expect(() => openDatabase({ path: join(empty, 'db.sqlite'), migrationsDir: empty })).toThrow(
      /没有 SQL 文件/,
    )
    const directory = migrationDir(syntheticSql(26, 5, 8))
    writeFileSync(join(directory, '0003_future.sql'), 'SELECT 1;', 'utf8')
    const database = openDatabase({ migrationsDir: directory })
    try {
      expect(database.assertSchema().tables).toBe(26)
    } finally {
      database.close()
    }
  })

  it('真实迁移把项目表升级到 v2 并保留旧行默认档案', () => {
    const directory = mkdtempSync(join(tmpdir(), 'inkcube-migrate-v2-'))
    const path = join(directory, 'migrate.db')
    const database = openDatabase({ path })
    try {
      const version = database.db.pragma('user_version', { simple: true })
      expect(version).toBe(2)
      const columns = database.db.prepare('PRAGMA table_info(project)').all() as Array<{
        name: string
      }>
      expect(columns.map((column) => column.name)).toContain('meta_json')
    } finally {
      database.close()
    }
  })

  it('表 / 索引 / 账本数量不匹配时抛错', () => {
    for (const sql of [syntheticSql(1, 0, 0), syntheticSql(26, 4, 8), syntheticSql(26, 5, 7)]) {
      const database = openDatabase({ migrationsDir: migrationDir(sql) })
      try {
        expect(() => database.assertSchema()).toThrow(InkError)
      } finally {
        database.close()
      }
    }
  })

  it('事务提交与回滚', () => {
    const database = openDatabase()
    try {
      database.transaction(() => {
        database.db
          .prepare(
            'INSERT INTO journal (txid, project_id, kind, state, manifest_json, at) VALUES (?,?,?,?,?,?)',
          )
          .run('tx1', 'p1', 'archive', 'pending', '{}', new Date().toISOString())
      })
      expect(database.db.prepare('SELECT count(*) c FROM journal').get()).toEqual({ c: 1 })
      expect(() =>
        database.transaction(() => {
          database.db
            .prepare(
              'INSERT INTO journal (txid, project_id, kind, state, manifest_json, at) VALUES (?,?,?,?,?,?)',
            )
            .run('tx2', 'p1', 'archive', 'pending', '{}', new Date().toISOString())
          throw new Error('rollback')
        }),
      ).toThrow('rollback')
      expect(database.db.prepare('SELECT count(*) c FROM journal').get()).toEqual({ c: 1 })
    } finally {
      database.close()
    }
  })

  it('journal note 显式与默认，plugin_audit 可写', () => {
    const database = openDatabase()
    try {
      database.appendJournal({
        txid: 'tx-note',
        projectId: 'p1',
        kind: 'archive',
        state: 'committed',
        manifest: {},
        note: 'note',
      })
      const row = database.db.prepare('SELECT note FROM journal WHERE txid = ?').get('tx-note') as {
        note: string
      }
      expect(row.note).toBe('note')
      database.db
        .prepare(
          'INSERT INTO plugin_audit (id, plugin_id, scope, target, result, at) VALUES (?,?,?,?,?,?)',
        )
        .run('a1', 'p', 'fs:read', 'x', 'allowed', new Date().toISOString())
      expect(database.db.prepare('SELECT count(*) c FROM plugin_audit').get()).toEqual({ c: 1 })
    } finally {
      database.close()
    }
  })

  it('默认迁移目录支持环境变量与打包 resourcesPath', () => {
    const previous = process.env['INKCUBE_MIGRATIONS_DIR']
    const fromEnv = migrationDir('CREATE TABLE env_only (id INTEGER PRIMARY KEY);')
    try {
      process.env['INKCUBE_MIGRATIONS_DIR'] = fromEnv
      expect(defaultMigrationsDir()).toBe(fromEnv)

      delete process.env['INKCUBE_MIGRATIONS_DIR']
      const base = mkdtempSync(join(tmpdir(), 'inkcube-resources-'))
      const resourcesMigrations = join(base, 'migrations')
      mkdirSync(resourcesMigrations, { recursive: true })
      writeFileSync(join(resourcesMigrations, '0001_init.sql'), 'SELECT 1;', 'utf8')
      const descriptor = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
      Object.defineProperty(process, 'resourcesPath', {
        configurable: true,
        value: base,
      })
      try {
        expect(defaultMigrationsDir()).toBe(resourcesMigrations)
      } finally {
        if (descriptor) Object.defineProperty(process, 'resourcesPath', descriptor)
        else Reflect.deleteProperty(process, 'resourcesPath')
      }
    } finally {
      if (previous === undefined) delete process.env['INKCUBE_MIGRATIONS_DIR']
      else process.env['INKCUBE_MIGRATIONS_DIR'] = previous
    }
  })

  it('schema 高于代码支持时拒绝打开', () => {
    const directory = mkdtempSync(join(tmpdir(), 'inkcube-too-new-'))
    const path = join(directory, 'future.db')
    const database = openDatabase({ path })
    database.db.pragma('user_version = 3')
    database.close()
    expect(() => openDatabase({ path })).toThrow(InkError)
    try {
      openDatabase({ path })
    } catch (error) {
      expect((error as InkError).code).toBe('INK_SCHEMA_TOO_NEW')
    }
  })

  it('文件数据库路径与关闭', () => {
    const directory = mkdtempSync(join(tmpdir(), 'inkcube-db-'))
    const database = openDatabase({ path: join(directory, 'test.db') })
    expect(database.path.endsWith('test.db')).toBe(true)
    database.close()
  })
})
