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

export interface ProjectBundleFile {
  path: string
  hash: string
  size: number
}

export interface ProjectBundleManifest {
  format: 'inkcube/inkproject@1'
  createdAt: string
  project: Omit<ProjectSummary, 'rootPath'>
  /** 整包文件快照；老包没有该字段时跳过逐文件校验。 */
  files?: ProjectBundleFile[]
  /** 包内 SQLite 快照的 SHA256。 */
  databaseHash?: string
}

// journal/backups 属于源项目的恢复状态；带进包后 old projectId 会在恢复项目里触发外键错误。
const EXCLUDED = new Set(['backups', '.staging', 'journal.jsonl', '.DS_Store'])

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
    // 先一次性捕获所有发布文件，后续只使用这份 buffer，避免 zip 阶段再读到新内容。
    const files = captureFiles(root)
    const database = openDatabase({ path: databasePath })
    try {
      await database.db.backup(snapshot)
    } finally {
      database.close()
    }
    const databaseBuffer = readFileSync(snapshot)

    // 快照 DB 与文件必须同一版本：逐章校验 content_hash，并锁定同一次读到的 buffer。
    const snapshotDb = openDatabase({ path: snapshot })
    try {
      const rows = snapshotDb.db
        .prepare('SELECT no, content_hash FROM chapter WHERE project_id = ?')
        .all(summary.id) as Array<{ no: number; content_hash: string | null }>
      for (const row of rows) {
        if (!row.content_hash) continue
        const file = `chapters/chapter-${String(row.no).padStart(3, '0')}.md`
        const buffer = files.get(file)
        if (!buffer) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `打包时正文文件缺失：${file}`)
        }
        if (sha256(buffer) !== row.content_hash) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `打包时正文与数据库快照不一致：${file}`)
        }
      }
    } finally {
      snapshotDb.close()
    }

    const entries = [...files.entries()].sort(([left], [right]) => left.localeCompare(right))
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
      databaseHash: sha256(databaseBuffer),
      files: entries.map(([path, buffer]) => ({
        path,
        hash: sha256(buffer),
        size: buffer.byteLength,
      })),
    }
    zip.file('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`)
    zip.file('inkcube.db', databaseBuffer)
    for (const [path, buffer] of entries) zip.file(path, buffer)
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

    // 新包逐文件校验；老包没有 files/databaseHash 时保持兼容。
    if (Array.isArray(manifest.files) && !manifest.databaseHash) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', 'manifest.files 存在但缺少 databaseHash')
    }
    const expectedFiles = new Set<string>()
    if (Array.isArray(manifest.files)) {
      for (const file of manifest.files) {
        if (!file || typeof file.path !== 'string' || typeof file.hash !== 'string') {
          throw new InkError('INK_SCHEMA_PARSE_FAILED', 'manifest.files 条目非法')
        }
        const safe = normalizeEntry(file.path)
        const path = join(staging, safe)
        if (!existsSync(path)) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `包内文件缺失：${safe}`)
        }
        const buffer = readFileSync(path)
        if (sha256(buffer) !== file.hash) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `包内文件 hash 不一致：${safe}`)
        }
        if (typeof file.size === 'number' && buffer.byteLength !== file.size) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `包内文件大小不一致：${safe}`)
        }
        expectedFiles.add(safe)
      }
    }
    if (manifest.databaseHash) {
      const databasePath = join(staging, 'inkcube.db')
      const actual = existsSync(databasePath) ? sha256(readFileSync(databasePath)) : 'missing'
      if (actual !== manifest.databaseHash) {
        throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', '包内数据库 hash 不一致')
      }
    }
    if (Array.isArray(manifest.files)) {
      for (const [name, entry] of Object.entries(zip.files)) {
        if (entry.dir || name === 'manifest.json') continue
        const safe = normalizeEntry(name)
        if (safe === 'inkcube.db') continue
        if (!expectedFiles.has(safe)) {
          throw new InkError('INK_SCHEMA_FIELD_MISSING', `包内存在未登记文件：${safe}`)
        }
      }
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

function captureFiles(root: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  const visit = (directory: string, isRoot: boolean): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      if (EXCLUDED.has(entry.name)) continue
      if (entry.name.endsWith('.tmp')) continue
      if (entry.name === 'inkcube.db' || entry.name.startsWith('inkcube.db-')) continue
      if (isRoot && entry.name === 'manifest.json') {
        throw new InkError(
          'INK_PROJECT_INVALID_FIELD',
          '项目根目录的 manifest.json 与包清单冲突，请先改名',
        )
      }
      const full = join(directory, entry.name)
      if (entry.isDirectory()) {
        visit(full, false)
        continue
      }
      if (!entry.isFile()) continue
      const path = relative(root, full).split(sep).join('/')
      try {
        files.set(path, readFileSync(full))
      } catch (error) {
        throw new InkError('INK_SCHEMA_PARSE_FAILED', `打包时无法读取文件：${path}`, error)
      }
    }
  }
  visit(root, true)
  return files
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
