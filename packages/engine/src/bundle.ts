import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import JSZip from 'jszip'
import { InkError } from '@inkcube/contract'
import type { ProjectSummary } from '@inkcube/contract'
import { openDatabase } from '@inkcube/store'
import { ProjectService } from './project.js'

export interface ProjectBundleManifest {
  format: 'inkcube/inkproject@1'
  createdAt: string
  project: Omit<ProjectSummary, 'rootPath'>
}

// journal/backups 属于源项目的恢复状态；带进包后 old projectId 会在恢复项目里触发外键错误。
const EXCLUDED = new Set(['backups', '.staging', 'journal.jsonl'])

/**
 * 整项目打包：文件 + SQLite 一致性快照 + manifest。
 * 使用 better-sqlite3 backup，项目在桌面端打开时也能得到一致快照。
 */
export async function createProjectBundle(
  rootPathInput: string,
  outputPath: string,
): Promise<ProjectBundleManifest> {
  const root = resolve(rootPathInput)
  const summary = new ProjectService().summary(root)
  const databasePath = join(root, 'inkcube.db')
  const snapshot = join(root, '.staging', `bundle-${randomUUID()}.db`)
  mkdirSync(dirname(snapshot), { recursive: true })
  try {
    const database = openDatabase({ path: databasePath })
    try {
      await database.db.backup(snapshot)
    } finally {
      database.close()
    }

    // 快照 DB 与文件必须同一版本：逐章校验 content_hash，并锁定同一次读到的 buffer。
    const chapterBuffers = new Map<string, Buffer>()
    const snapshotDb = openDatabase({ path: snapshot })
    try {
      const rows = snapshotDb.db
        .prepare('SELECT no, content_hash FROM chapter WHERE project_id = ?')
        .all(summary.id) as Array<{ no: number; content_hash: string | null }>
      for (const row of rows) {
        if (!row.content_hash) continue
        const file = `chapters/chapter-${String(row.no).padStart(3, '0')}.md`
        let buffer: Buffer
        try {
          buffer = readFileSync(join(root, file))
        } catch (error) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `打包时正文文件缺失：${file}`, error)
        }
        if (sha256(buffer) !== row.content_hash) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `打包时正文与数据库快照不一致：${file}`)
        }
        chapterBuffers.set(file, buffer)
      }
    } finally {
      snapshotDb.close()
    }

    const zip = new JSZip()
    const manifest: ProjectBundleManifest = {
      format: 'inkcube/inkproject@1',
      createdAt: new Date().toISOString(),
      project: {
        id: summary.id,
        title: summary.title,
        genre: summary.genre,
        platform: summary.platform,
        stylePack: summary.stylePack,
        archivedChapters: summary.archivedChapters,
        totalChapters: summary.totalChapters,
        averageScore: summary.averageScore,
        updatedAt: summary.updatedAt,
      },
    }
    zip.file('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`)
    zip.file('inkcube.db', readFileSync(snapshot))
    for (const file of walk(root)) {
      zip.file(file, chapterBuffers.get(file) ?? readFileSync(join(root, file)))
    }
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    const target = resolve(outputPath)
    mkdirSync(dirname(target), { recursive: true })
    const temporary = `${target}.${randomUUID()}.tmp`
    try {
      writeFileSync(temporary, buffer)
      try {
        renameSync(temporary, target)
      } catch {
        copyFileSync(temporary, target)
        rmSync(temporary, { force: true })
      }
    } finally {
      if (existsSync(temporary)) rmSync(temporary, { force: true })
    }
    return manifest
  } finally {
    rmSync(snapshot, { force: true })
  }
}

/**
 * 还原 `.inkproject`：先解压到临时目录，为项目换发新 ID、改写 project.root_path，
 * 再原子改名。目标目录必须不存在，避免覆盖用户现有书稿。
 */
export async function restoreProjectBundle(
  bundlePath: string,
  targetPathInput: string,
): Promise<ProjectSummary> {
  if (!existsSync(bundlePath)) {
    throw new InkError('INK_PROJECT_NOT_FOUND', `包不存在：${bundlePath}`)
  }
  const target = resolve(targetPathInput)
  if (existsSync(target) && readdirSync(target).length > 0) {
    throw new InkError('INK_PROJECT_EXISTS', `目标目录非空：${target}`)
  }
  const zip = await JSZip.loadAsync(readFileSync(bundlePath))
  const manifestText = await zip.file('manifest.json')?.async('string')
  if (!manifestText) throw new InkError('INK_SCHEMA_FIELD_MISSING', '包缺少 manifest.json')
  let manifest: ProjectBundleManifest
  try {
    manifest = JSON.parse(manifestText) as ProjectBundleManifest
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'manifest.json 解析失败', error)
  }
  if (manifest.format !== 'inkcube/inkproject@1') {
    throw new InkError('INK_SCHEMA_VERSION_UNSUPPORTED', `不支持的包格式：${manifest.format}`)
  }
  if (!zip.file('inkcube.db')) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '包缺少 inkcube.db')
  }

  mkdirSync(dirname(target), { recursive: true })
  const staging = join(dirname(target), `.${randomUUID()}.restore`)
  mkdirSync(staging, { recursive: true })
  try {
    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir || name === 'manifest.json') continue
      normalizeEntry(name)
    }
    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir || name === 'manifest.json') continue
      const safe = normalizeEntry(name)
      const path = join(staging, safe)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, await entry.async('nodebuffer'))
    }
    const database = (() => {
      try {
        return openDatabase({ path: join(staging, 'inkcube.db') })
      } catch (error) {
        throw new InkError('INK_SCHEMA_PARSE_FAILED', '包内数据库损坏', error)
      }
    })()
    for (const directory of ['chapters', 'outline', 'ledger', 'state', '.staging', 'backups']) {
      mkdirSync(join(staging, directory), { recursive: true })
    }
    try {
      reassignRestoredProject(database, target)
    } finally {
      database.close()
    }
    if (existsSync(target)) rmSync(target, { recursive: true, force: true })
    renameSync(staging, target)
  } catch (error) {
    try {
      rmSync(staging, { recursive: true, force: true })
    } catch {
      // Windows 下文件句柄释放可能滞后；清理失败不应覆盖原始错误
    }
    throw error
  }
  return new ProjectService().summary(target)
}

/**
 * 还原后的项目必须拥有新的项目 ID。
 *
 * `.inkproject` 保留源项目 ID；如果直接注册到同一书架，会出现两个同 ID 项目，
 * 所有按 projectId 路由的 IPC 都会命中先注册的原项目，删除恢复项目时也会误删原项目。
 * 这里在 staging 数据库里一次性为项目及其所有 project_id 引用换发新 ID。
 */
function reassignRestoredProject(
  database: ReturnType<typeof openDatabase>,
  rootPath: string,
): void {
  const project = database.db.prepare('SELECT id FROM project LIMIT 1').get() as
    { id: string } | undefined
  if (!project) throw new InkError('INK_SCHEMA_FIELD_MISSING', '包内数据库缺少 project 行')
  const nextId = randomUUID()
  const tables = database.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>
  const enforceForeignKeys = Number(database.db.pragma('foreign_keys', { simple: true })) === 1
  if (enforceForeignKeys) database.db.pragma('foreign_keys = OFF')
  try {
    database.transaction(() => {
      for (const table of tables) {
        if (table.name === 'project') continue
        const identifier = `"${table.name.replaceAll('"', '""')}"`
        const columns = database.db.pragma(`table_info(${identifier})`) as Array<{ name: string }>
        if (!columns.some((column) => column.name === 'project_id')) continue
        database.db
          .prepare(`UPDATE ${identifier} SET project_id = ? WHERE project_id = ?`)
          .run(nextId, project.id)
      }
      database.db
        .prepare('UPDATE project SET id = ?, root_path = ? WHERE id = ?')
        .run(nextId, rootPath, project.id)
    })
  } finally {
    if (enforceForeignKeys) database.db.pragma('foreign_keys = ON')
  }
  const violations = database.db.pragma('foreign_key_check') as unknown[]
  if (violations.length > 0) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '还原后数据库外键校验失败')
  }
}

function walk(root: string): string[] {
  const result: string[] = []
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (EXCLUDED.has(entry.name)) continue
      if (entry.name === 'inkcube.db' || entry.name.startsWith('inkcube.db-')) continue
      const full = join(directory, entry.name)
      if (entry.isDirectory()) {
        visit(full)
      } else if (entry.isFile()) {
        result.push(relative(root, full).split(sep).join('/'))
      }
    }
  }
  visit(root)
  return result
}

function sha256(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

function normalizeEntry(name: string): string {
  const normalized = name.replaceAll('\\', '/')
  if (
    isAbsolute(normalized) ||
    /^[a-z]:\//iu.test(normalized) ||
    normalized.startsWith('/') ||
    normalized.split('/').includes('..')
  ) {
    throw new InkError('INK_PATH_OUT_OF_SCOPE', `包内路径非法：${name}`)
  }
  return normalized
}
