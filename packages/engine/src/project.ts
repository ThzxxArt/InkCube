import { randomUUID } from 'node:crypto'
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { InkError, GENRES, PLATFORMS, STYLE_PACKS } from '@inkcube/contract'
import type {
  CreateProjectInput,
  ProjectMeta,
  ProjectMetaInput,
  ProjectSummary,
} from '@inkcube/contract'
import { openDatabase, type InkDatabase } from '@inkcube/store'

const ROOT_ENTRIES = [
  'chapters',
  'outline',
  'materials',
  'ledger',
  'state',
  '.staging',
  'backups',
  'journal.jsonl',
  'inkcube.db',
] as const

export interface ProjectHandle {
  readonly id: string
  readonly rootPath: string
  readonly database: InkDatabase
  readonly lock: ProjectLock
  close(): void
}

export class ProjectLock {
  readonly path: string
  private readonly token = randomUUID()
  private held = false

  constructor(rootPath: string) {
    this.path = join(rootPath, '.staging', '.project.lock')
  }

  static acquire(rootPath: string): ProjectLock {
    const lock = new ProjectLock(rootPath)
    mkdirSync(join(rootPath, '.staging'), { recursive: true })
    // 用 O_EXCL 原子抢占，避免两个进程同时 existsSync=false 后都写入成功。
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const fd = openSync(lock.path, 'wx')
        try {
          writeFileSync(
            fd,
            JSON.stringify({ pid: process.pid, token: lock.token, at: new Date().toISOString() }),
          )
        } finally {
          closeSync(fd)
        }
        lock.held = true
        return lock
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        const snapshot = lock.inspect()
        if (!snapshot) continue
        if (!snapshot.stale) {
          throw new InkError('INK_LOCK_HELD', `项目已被占用：${rootPath}`, { lockPath: lock.path })
        }
        // 不能按路径盲删陈旧锁：先原子改名认领并核对内容仍是刚读到的陈旧锁，
        // 否则可能删掉另一个进程在 isStale 与 unlink 之间刚创建的新锁。
        const claim = `${lock.path}.stale-${process.pid}-${lock.token}-${attempt}`
        try {
          renameSync(lock.path, claim)
        } catch (renameError) {
          if ((renameError as NodeJS.ErrnoException).code === 'ENOENT') continue
          throw renameError
        }
        try {
          const claimedRaw = readFileSync(claim, 'utf8')
          if (claimedRaw !== snapshot.raw) {
            // 锁已被别的进程替换：尽量放回原位并让调用方按“已被占用”失败。
            try {
              if (!existsSync(lock.path)) renameSync(claim, lock.path)
              else unlinkSync(claim)
            } catch {
              // 恢复失败时保留 claim 文件供人工排查；绝不继续删除新锁。
            }
            throw new InkError('INK_LOCK_HELD', `项目已被占用：${rootPath}`, {
              lockPath: lock.path,
            })
          }
          unlinkSync(claim)
        } catch (claimError) {
          if (claimError instanceof InkError) throw claimError
          try {
            unlinkSync(claim)
          } catch {
            // 认领文件已清理或无法删除时继续重试获取。
          }
        }
      }
    }
    throw new InkError('INK_LOCK_HELD', `项目已被占用：${rootPath}`, { lockPath: lock.path })
  }

  private inspect(): { raw: string; stale: boolean } | null {
    try {
      const stat = statSync(this.path)
      const raw = readFileSync(this.path, 'utf8')
      // 另一个进程已 O_EXCL 创建但还没写入 pid；5 秒内视为仍持有。
      if (stat.size === 0) return { raw, stale: Date.now() - stat.mtimeMs > 5000 }
      let parsed: { pid?: unknown; at?: unknown }
      try {
        parsed = JSON.parse(raw) as { pid?: unknown; at?: unknown }
      } catch {
        return { raw, stale: true }
      }
      const pid = typeof parsed.pid === 'number' ? parsed.pid : null
      if (pid !== null) {
        try {
          process.kill(pid, 0)
          return { raw, stale: false }
        } catch (error) {
          return {
            raw,
            stale: (error as NodeJS.ErrnoException).code !== 'EPERM',
          }
        }
      }
      return { raw, stale: true }
    } catch {
      return null
    }
  }

  release(): void {
    if (!this.held) return
    this.held = false
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as { token?: unknown }
      // 锁可能已被判定陈旧并由另一个进程接管；不能删掉别人的锁。
      if (raw.token !== this.token) return
      unlinkSync(this.path)
    } catch {
      // 锁文件已被清理/损坏时视为释放成功
    }
  }

  get isHeld(): boolean {
    return this.held
  }
}

export class ProjectService {
  create(input: CreateProjectInput): ProjectHandle {
    validateInput(input)
    const rootPath = resolve(input.rootPath)
    const meta = normalizeProjectMeta(input.meta)
    if (existsSync(join(rootPath, 'inkcube.db'))) {
      throw new InkError('INK_PROJECT_EXISTS', `项目已存在：${rootPath}`)
    }
    if (existsSync(rootPath)) {
      const entries = (() => {
        try {
          return readdirSync(rootPath)
        } catch (error) {
          throw new InkError('INK_PATH_NOT_WRITABLE', `无法读取项目目录：${rootPath}`, error)
        }
      })()
      const userEntries = entries.filter(
        (name) => !['.DS_Store', 'Thumbs.db', 'desktop.ini'].includes(name),
      )
      if (userEntries.length > 0) {
        throw new InkError('INK_PROJECT_EXISTS', `目标目录非空，请选择空目录：${rootPath}`)
      }
    }
    mkdirSync(rootPath, { recursive: true })
    try {
      accessSync(rootPath, constants.W_OK)
    } catch (error) {
      throw new InkError('INK_PATH_NOT_WRITABLE', `项目目录不可写：${rootPath}`, error)
    }
    for (const entry of ROOT_ENTRIES) {
      if (entry === 'journal.jsonl') {
        if (!existsSync(join(rootPath, entry))) writeFileSync(join(rootPath, entry), '')
      } else if (entry !== 'inkcube.db') {
        mkdirSync(join(rootPath, entry), { recursive: true })
      }
    }
    const lock = ProjectLock.acquire(rootPath)
    const database = openDatabase({ path: join(rootPath, 'inkcube.db') })
    try {
      const id = randomUUID()
      database.db
        .prepare(
          `INSERT INTO project
           (id, title, genre, platform, style_pack, quotes, words_min, words_max,
            total_chapters, min_score, budget_cents, root_path, created_at, schema_version,
            meta_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.title,
          input.genre,
          input.platform,
          input.stylePack,
          'ascii',
          input.wordsMin,
          input.wordsMax,
          input.totalChapters,
          input.minScore ?? 120,
          input.budgetCents,
          rootPath,
          new Date().toISOString(),
          1,
          JSON.stringify(meta),
        )
      return {
        id,
        rootPath,
        database,
        lock,
        close: () => {
          database.close()
          lock.release()
        },
      }
    } catch (error) {
      database.close()
      lock.release()
      throw error
    }
  }

  open(rootPathInput: string): ProjectHandle {
    const rootPath = resolve(rootPathInput)
    const databasePath = join(rootPath, 'inkcube.db')
    if (!existsSync(databasePath)) {
      throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${rootPath}`)
    }
    const lock = ProjectLock.acquire(rootPath)
    let database: InkDatabase | undefined
    try {
      const opened = openDatabase({ path: databasePath })
      database = opened
      const row = opened.db.prepare('SELECT id FROM project WHERE root_path = ?').get(rootPath) as
        { id: string } | undefined
      if (!row) throw new InkError('INK_PROJECT_NOT_FOUND', `项目未登记：${rootPath}`)
      return {
        id: row.id,
        rootPath,
        database: opened,
        lock,
        close: () => {
          opened.close()
          lock.release()
        },
      }
    } catch (error) {
      // schema 太新/迁移失败时 openDatabase 会抛错；不释放锁会让同进程重试永远 INK_LOCK_HELD。
      database?.close()
      lock.release()
      throw error
    }
  }

  summary(rootPath: string): ProjectSummary {
    const databasePath = join(rootPath, 'inkcube.db')
    if (!existsSync(databasePath)) {
      throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${resolve(rootPath)}`)
    }
    const database = openDatabase({ path: databasePath })
    try {
      const row = database.db
        .prepare(
          `SELECT id, title, genre, platform, style_pack, total_chapters, min_score,
                  created_at, root_path, meta_json
           FROM project WHERE root_path = ?`,
        )
        .get(resolve(rootPath)) as
        | {
            id: string
            title: string
            genre: ProjectSummary['genre']
            platform: ProjectSummary['platform']
            style_pack: ProjectSummary['stylePack']
            total_chapters: number
            min_score: number
            created_at: string
            root_path: string
            meta_json: string | null
          }
        | undefined
      if (!row) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${rootPath}`)
      const chapters = database.db
        .prepare('SELECT count(*) AS count FROM chapter WHERE project_id = ? AND status = ?')
        .get(row.id, 'done') as { count: number }
      const average = database.db
        .prepare('SELECT avg(score) AS avg FROM chapter WHERE project_id = ? AND score IS NOT NULL')
        .get(row.id) as { avg: number | null }
      const activity = database.db
        .prepare(
          `SELECT MAX(value) AS value FROM (
             SELECT created_at AS value FROM revision WHERE project_id = ?
             UNION ALL SELECT archived_at FROM chapter WHERE project_id = ? AND archived_at IS NOT NULL
             UNION ALL SELECT started_at FROM run WHERE project_id = ?
           )`,
        )
        .get(row.id, row.id, row.id) as { value: string | null }
      const averageScore = average.avg === null ? null : Math.round(average.avg)
      const meta = parseProjectMeta(row.meta_json)
      const health =
        averageScore === null
          ? 'green'
          : averageScore >= row.min_score
            ? 'green'
            : averageScore >= row.min_score - 15
              ? 'yellow'
              : 'red'
      return {
        id: row.id,
        title: row.title,
        genre: row.genre,
        platform: row.platform,
        stylePack: row.style_pack,
        archivedChapters: chapters.count,
        totalChapters: row.total_chapters,
        averageScore,
        updatedAt: activity.value ?? row.created_at,
        createdAt: row.created_at,
        status: chapters.count >= row.total_chapters ? 'completed' : 'writing',
        rootPath: row.root_path,
        ...(meta.author ? { author: meta.author } : {}),
        ...(meta.tags.length ? { tags: meta.tags } : {}),
        health,
      }
    } finally {
      database.close()
    }
  }

  /**
   * 只读统计某项目某天的成本，用于跨项目每日预算。
   * 这里不获取项目锁：列表/预算聚合不应因为项目正在被当前实例使用而失败。
   */
  costTotal(rootPath: string, day: string): number {
    const databasePath = join(rootPath, 'inkcube.db')
    if (!existsSync(databasePath)) return 0
    const database = openDatabase({ path: databasePath })
    try {
      const row = database.db
        .prepare(
          `SELECT COALESCE(SUM(cost_cents), 0) AS total
           FROM cost_ledger WHERE day = ?`,
        )
        .get(day) as { total: number }
      return row.total
    } finally {
      database.close()
    }
  }
}

const META_LIMITS = {
  author: 80,
  premise: 2000,
  sellingPoint: 1000,
  targetAudience: 100,
  pov: 100,
  mainline: 2000,
  rhythm: 500,
  updateCadence: 100,
  notes: 4000,
} as const

export function emptyProjectMeta(): ProjectMeta {
  return {
    author: '',
    tags: [],
    premise: '',
    sellingPoint: '',
    targetAudience: '',
    pov: '',
    mainline: '',
    rhythm: '',
    referenceWorks: [],
    forbidden: [],
    updateCadence: '',
    notes: '',
  }
}

export function normalizeProjectMeta(input?: ProjectMetaInput | null): ProjectMeta {
  const raw = input && typeof input === 'object' ? input : {}
  return {
    author: text(raw.author, META_LIMITS.author),
    tags: textList(raw.tags, 12, 32),
    premise: text(raw.premise, META_LIMITS.premise),
    sellingPoint: text(raw.sellingPoint, META_LIMITS.sellingPoint),
    targetAudience: text(raw.targetAudience, META_LIMITS.targetAudience),
    pov: text(raw.pov, META_LIMITS.pov),
    mainline: text(raw.mainline, META_LIMITS.mainline),
    rhythm: text(raw.rhythm, META_LIMITS.rhythm),
    referenceWorks: textList(raw.referenceWorks, 12, 100),
    forbidden: textList(raw.forbidden, 20, 120),
    updateCadence: text(raw.updateCadence, META_LIMITS.updateCadence),
    notes: text(raw.notes, META_LIMITS.notes),
  }
}

export function parseProjectMeta(raw: unknown): ProjectMeta {
  if (typeof raw === 'string') {
    try {
      return normalizeProjectMeta(JSON.parse(raw) as ProjectMetaInput)
    } catch {
      return emptyProjectMeta()
    }
  }
  return normalizeProjectMeta(raw as ProjectMetaInput | null)
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function textList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((item) => text(item, maxLength)).filter(Boolean))].slice(0, maxItems)
}

function validateInput(input: CreateProjectInput): void {
  if (!input.title.trim()) throw invalid('title 不能为空')
  if (input.title.trim().length > 80) throw invalid('title 不能超过 80 字')
  if (!GENRES.includes(input.genre)) throw invalid(`未知题材：${input.genre}`)
  if (!PLATFORMS.includes(input.platform)) throw invalid(`未知平台：${input.platform}`)
  if (!STYLE_PACKS.includes(input.stylePack)) throw invalid(`未知风格包：${input.stylePack}`)
  if (
    !Number.isInteger(input.totalChapters) ||
    input.totalChapters < 1 ||
    input.totalChapters > 2000
  ) {
    throw invalid('totalChapters 必须在 [1,2000]')
  }
  if (
    !Number.isInteger(input.wordsMin) ||
    !Number.isInteger(input.wordsMax) ||
    input.wordsMin <= 0 ||
    input.wordsMax > 60_000
  ) {
    throw invalid('wordsMin/wordsMax 必须是 [1,60000] 的正整数')
  }
  if (input.wordsMin >= input.wordsMax) throw invalid('wordsMin 必须小于 wordsMax')
  if (
    input.minScore !== undefined &&
    (!Number.isInteger(input.minScore) || input.minScore < 90 || input.minScore > 140)
  ) {
    throw invalid('minScore 必须在 [90,140]')
  }
  if (
    !Number.isInteger(input.budgetCents) ||
    input.budgetCents <= 0 ||
    input.budgetCents > 100_000_000
  ) {
    throw invalid('budgetCents 必须在 [1,100000000]')
  }
  if (!input.rootPath.trim()) throw invalid('rootPath 不能为空')
  if (input.rootPath.length > 4096) throw invalid('rootPath 过长')
}

function invalid(message: string): InkError {
  return new InkError('INK_PROJECT_INVALID_FIELD', message)
}

export { ROOT_ENTRIES }
