import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { InkError, GENRES, PLATFORMS, STYLE_PACKS } from '@inkcube/contract'
import type { CreateProjectInput, ProjectSummary } from '@inkcube/contract'
import { openDatabase, type InkDatabase } from '@inkcube/store'

const ROOT_ENTRIES = [
  'chapters',
  'outline',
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
  private held = false

  constructor(rootPath: string) {
    this.path = join(rootPath, '.staging', '.project.lock')
  }

  static acquire(rootPath: string): ProjectLock {
    const lock = new ProjectLock(rootPath)
    mkdirSync(join(rootPath, '.staging'), { recursive: true })
    if (existsSync(lock.path)) {
      throw new InkError('INK_LOCK_HELD', `项目已被占用：${rootPath}`)
    }
    writeFileSync(lock.path, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }))
    lock.held = true
    return lock
  }

  release(): void {
    if (!this.held) return
    this.held = false
    try {
      unlinkSync(this.path)
    } catch {
      // 锁文件已被清理时视为释放成功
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
    if (existsSync(join(rootPath, 'inkcube.db'))) {
      throw new InkError('INK_PROJECT_EXISTS', `项目已存在：${rootPath}`)
    }
    mkdirSync(rootPath, { recursive: true })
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
            total_chapters, min_score, budget_cents, root_path, created_at, schema_version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          120,
          input.budgetCents,
          rootPath,
          new Date().toISOString(),
          1,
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
    const database = openDatabase({ path: databasePath })
    const row = database.db.prepare('SELECT id FROM project WHERE root_path = ?').get(rootPath) as
      { id: string } | undefined
    if (!row) {
      database.close()
      lock.release()
      throw new InkError('INK_PROJECT_NOT_FOUND', `项目未登记：${rootPath}`)
    }
    return {
      id: row.id,
      rootPath,
      database,
      lock,
      close: () => {
        database.close()
        lock.release()
      },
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
          `SELECT id, title, genre, platform, style_pack, total_chapters, created_at, root_path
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
            created_at: string
            root_path: string
          }
        | undefined
      if (!row) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${rootPath}`)
      const chapters = database.db
        .prepare('SELECT count(*) AS count FROM chapter WHERE project_id = ? AND status = ?')
        .get(row.id, 'done') as { count: number }
      const average = database.db
        .prepare('SELECT avg(score) AS avg FROM chapter WHERE project_id = ? AND score IS NOT NULL')
        .get(row.id) as { avg: number | null }
      return {
        id: row.id,
        title: row.title,
        genre: row.genre,
        platform: row.platform,
        stylePack: row.style_pack,
        archivedChapters: chapters.count,
        totalChapters: row.total_chapters,
        averageScore: average.avg === null ? null : Math.round(average.avg),
        updatedAt: row.created_at,
        rootPath: row.root_path,
      }
    } finally {
      database.close()
    }
  }
}

function validateInput(input: CreateProjectInput): void {
  if (!input.title.trim()) throw invalid('title 不能为空')
  if (!GENRES.includes(input.genre)) throw invalid(`未知题材：${input.genre}`)
  if (!PLATFORMS.includes(input.platform)) throw invalid(`未知平台：${input.platform}`)
  if (!STYLE_PACKS.includes(input.stylePack)) throw invalid(`未知风格包：${input.stylePack}`)
  if (!Number.isInteger(input.totalChapters) || input.totalChapters < 1) {
    throw invalid('totalChapters 必须 ≥ 1')
  }
  if (
    !Number.isInteger(input.wordsMin) ||
    !Number.isInteger(input.wordsMax) ||
    input.wordsMin <= 0
  ) {
    throw invalid('wordsMin/wordsMax 必须是正整数')
  }
  if (input.wordsMin >= input.wordsMax) throw invalid('wordsMin 必须小于 wordsMax')
  if (!Number.isInteger(input.budgetCents) || input.budgetCents <= 0) {
    throw invalid('budgetCents 必须 > 0')
  }
  if (!input.rootPath.trim()) throw invalid('rootPath 不能为空')
}

function invalid(message: string): InkError {
  return new InkError('INK_PROJECT_INVALID_FIELD', message)
}

export { ROOT_ENTRIES }
