import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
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

const EXCLUDED = new Set(['backups', '.staging'])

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
  const database = openDatabase({ path: databasePath })
  try {
    await database.db.backup(snapshot)
  } finally {
    database.close()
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
    zip.file(file, readFileSync(join(root, file)))
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  mkdirSync(dirname(resolve(outputPath)), { recursive: true })
  writeFileSync(outputPath, buffer)
  rmSync(snapshot, { force: true })
  return manifest
}

/**
 * 还原 `.inkproject`：先解压到临时目录，改写 project.root_path，再原子改名。
 * 目标目录必须不存在，避免覆盖用户现有书稿。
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
      database.db.prepare('UPDATE project SET root_path = ?').run(target)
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

function normalizeEntry(name: string): string {
  const normalized = name.replaceAll('\\', '/')
  if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
    throw new InkError('INK_PATH_OUT_OF_SCOPE', `包内路径非法：${name}`)
  }
  return normalized
}
