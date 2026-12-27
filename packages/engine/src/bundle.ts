import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Transform, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import JSZip from 'jszip'
import { Open } from 'unzipper'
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
// exports 是导出产物，且整包默认输出在 exports/ 下，带进包会让旧包套新包、体积不断膨胀。
// snapshots 是用户显式保存的快照，属于项目数据，随整包保留。
const EXCLUDED = new Set(['backups', '.staging', 'exports', 'journal.jsonl', '.DS_Store'])
const RESTORE_MAX_ENTRIES = 20_000
const RESTORE_MAX_MANIFEST_BYTES = 1_000_000
const RESTORE_MAX_ENTRY_BYTES = 128 * 1024 * 1024
const RESTORE_MAX_TOTAL_BYTES = 512 * 1024 * 1024

function readStreamBufferLimited(
  stream: NodeJS.ReadableStream,
  maxBytes: number,
  message: string,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let settled = false
    const fail = (error: unknown): void => {
      if (settled) return
      settled = true
      try {
        ;(stream as Readable).destroy?.()
      } catch {
        // 忽略销毁失败，保留原始错误。
      }
      reject(error)
    }
    stream.on('data', (chunk: Buffer | string) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buffer.length
      if (total > maxBytes) {
        fail(new InkError('INK_PROJECT_INVALID_FIELD', message))
        return
      }
      chunks.push(buffer)
    })
    stream.on('error', (error) => {
      if (!settled) {
        settled = true
        reject(new InkError('INK_SCHEMA_PARSE_FAILED', '解压包内文件失败', error))
      }
    })
    stream.on('end', () => {
      if (settled) return
      settled = true
      resolve(Buffer.concat(chunks))
    })
  })
}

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
  const bundleRoot = join(root, '.staging', `bundle-${randomUUID()}`)
  const filesDir = join(bundleRoot, 'files')
  const snapshot = join(bundleRoot, 'inkcube.db')
  mkdirSync(filesDir, { recursive: true })
  try {
    // 先把所有发布文件流式复制到 staging；hash 与 size 是对 staging 字节计算的，
    // 后续 zip 只读 staging，内存占用与项目大小解耦。
    const files = await stageFiles(root, filesDir)
    const database = openDatabase({ path: databasePath })
    try {
      await database.db.backup(snapshot)
    } finally {
      database.close()
    }
    const databaseHash = await sha256File(snapshot)

    // 快照 DB 与 staging 文件必须同一版本：逐章校验 content_hash。
    const snapshotDb = openDatabase({ path: snapshot })
    try {
      const rows = snapshotDb.db
        .prepare('SELECT no, content_hash FROM chapter WHERE project_id = ?')
        .all(summary.id) as Array<{ no: number; content_hash: string | null }>
      const hashes = new Map(files.map((file) => [file.path, file.hash]))
      for (const row of rows) {
        if (!row.content_hash) continue
        const file = `chapters/chapter-${String(row.no).padStart(3, '0')}.md`
        const digest = hashes.get(file)
        if (!digest) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `打包时正文文件缺失：${file}`)
        }
        if (digest !== row.content_hash) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `打包时正文与数据库快照不一致：${file}`)
        }
      }
    } finally {
      snapshotDb.close()
    }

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
      databaseHash,
      files,
    }
    const zip = new JSZip()
    zip.file('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`)
    zip.file('inkcube.db', createReadStream(snapshot))
    for (const file of files) {
      zip.file(file.path, createReadStream(join(filesDir, file.path)))
    }

    const target = resolve(outputPath)
    mkdirSync(dirname(target), { recursive: true })
    const temporary = `${target}.${randomUUID()}.tmp`
    try {
      await pipeline(
        zip.generateNodeStream({ streamFiles: true, compression: 'DEFLATE' }),
        createWriteStream(temporary),
      )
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
    rmSync(bundleRoot, { recursive: true, force: true })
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
  // unzipper 只读中央目录，entry 数据按需流式解压；不再把整包读入内存。
  const directory = await Open.file(bundlePath)
  if (directory.files.length > RESTORE_MAX_ENTRIES) {
    throw new InkError(
      'INK_PROJECT_INVALID_FIELD',
      `包内文件数 ${directory.files.length} 超过 ${RESTORE_MAX_ENTRIES} 上限`,
    )
  }
  const manifestEntry = directory.files.find(
    (entry) => entry.type === 'File' && entry.path === 'manifest.json',
  )
  if (!manifestEntry) throw new InkError('INK_SCHEMA_FIELD_MISSING', '包缺少 manifest.json')
  if (
    typeof manifestEntry.uncompressedSize === 'number' &&
    manifestEntry.uncompressedSize > RESTORE_MAX_MANIFEST_BYTES
  ) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '包清单 manifest.json 超过大小上限')
  }
  const manifestText = (
    await readStreamBufferLimited(
      manifestEntry.stream(),
      RESTORE_MAX_MANIFEST_BYTES,
      '包清单 manifest.json 超过大小上限',
    )
  ).toString('utf8')
  let manifest: ProjectBundleManifest
  try {
    manifest = JSON.parse(manifestText) as ProjectBundleManifest
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'manifest.json 解析失败', error)
  }
  if (manifest.format !== 'inkcube/inkproject@1') {
    throw new InkError('INK_SCHEMA_VERSION_UNSUPPORTED', `不支持的包格式：${manifest.format}`)
  }
  if (!directory.files.some((entry) => entry.type === 'File' && entry.path === 'inkcube.db')) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '包缺少 inkcube.db')
  }

  mkdirSync(dirname(target), { recursive: true })
  const staging = join(dirname(target), `.${randomUUID()}.restore`)
  mkdirSync(staging, { recursive: true })
  try {
    // 解压同时计算 hash/size；不在内存里保留整包或整文件。
    const extracted = new Map<string, { hash: string; size: number }>()
    let totalExtractedBytes = 0
    for (const entry of directory.files) {
      if (entry.type === 'Directory' || entry.path === 'manifest.json') continue
      if (entry.path === '__MACOSX' || entry.path.startsWith('__MACOSX/')) continue
      if (basename(entry.path) === '.DS_Store') continue
      if (
        typeof entry.uncompressedSize === 'number' &&
        (entry.uncompressedSize > RESTORE_MAX_ENTRY_BYTES ||
          totalExtractedBytes + entry.uncompressedSize > RESTORE_MAX_TOTAL_BYTES)
      ) {
        throw new InkError('INK_PROJECT_INVALID_FIELD', `包内文件解压后体积超过上限：${entry.path}`)
      }
      const safe = normalizeEntry(entry.path)
      const path = join(staging, safe)
      mkdirSync(dirname(path), { recursive: true })
      const hash = createHash('sha256')
      let size = 0
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          hash.update(chunk)
          size += chunk.length
          totalExtractedBytes += chunk.length
          if (size > RESTORE_MAX_ENTRY_BYTES || totalExtractedBytes > RESTORE_MAX_TOTAL_BYTES) {
            callback(
              new InkError(
                'INK_PROJECT_INVALID_FIELD',
                `包内文件解压后体积超过上限：${entry.path}`,
              ),
            )
            return
          }
          callback(null, chunk)
        },
      })
      await pipeline(entry.stream(), meter, createWriteStream(path))
      extracted.set(safe, { hash: hash.digest('hex'), size })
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
        const actual = extracted.get(safe)
        if (!actual) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `包内文件缺失：${safe}`)
        }
        if (actual.hash !== file.hash) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `包内文件 hash 不一致：${safe}`)
        }
        if (typeof file.size === 'number' && actual.size !== file.size) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `包内文件大小不一致：${safe}`)
        }
        expectedFiles.add(safe)
      }
    }
    if (manifest.databaseHash) {
      const actual = extracted.get('inkcube.db')?.hash
      if (actual !== manifest.databaseHash) {
        throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', '包内数据库 hash 不一致')
      }
    }
    if (Array.isArray(manifest.files)) {
      for (const safe of extracted.keys()) {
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

async function stageFiles(root: string, filesDir: string): Promise<ProjectBundleFile[]> {
  const files: ProjectBundleFile[] = []
  const visit = async (directory: string, isRoot: boolean): Promise<void> => {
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
        await visit(full, false)
        continue
      }
      if (!entry.isFile()) continue
      const path = relative(root, full).split(sep).join('/')
      const target = join(filesDir, path)
      mkdirSync(dirname(target), { recursive: true })
      const hash = createHash('sha256')
      let size = 0
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          hash.update(chunk)
          size += chunk.length
          callback(null, chunk)
        },
      })
      try {
        await pipeline(createReadStream(full), meter, createWriteStream(target))
      } catch (error) {
        throw new InkError('INK_SCHEMA_PARSE_FAILED', `打包时无法读取文件：${path}`, error)
      }
      files.push({ path, hash: hash.digest('hex'), size })
    }
  }
  await visit(root, true)
  return files.sort((left, right) => left.path.localeCompare(right.path))
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk as Buffer)
  }
  return hash.digest('hex')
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
