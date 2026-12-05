import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  cpSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { InkError, type ArchiveReceipt } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import type { InkDatabase } from '@inkcube/store'

export interface ArchiveInput {
  projectId: string
  chapterNo: number
  title: string
  content: string
  score?: number
  files?: Record<string, string>
  expectedHash?: string
}

interface ManifestFile {
  path: string
  hash: string
  size: number
}

interface JournalRecord {
  type: 'tx.pending' | 'tx.committed' | 'tx.rolled_back'
  txid: string
  at: string
  projectId?: string
  chapterNo?: number
  title?: string
  score?: number
  files?: ManifestFile[]
  note?: string
}

export interface RecoveryReport {
  complete: string[]
  untouched: string[]
  partial: string[]
}

export class ArchiveService {
  private readonly journalPath: string

  constructor(
    private readonly projectRoot: string,
    private readonly database: InkDatabase,
  ) {
    this.journalPath = join(projectRoot, 'journal.jsonl')
  }

  async archive(input: ArchiveInput): Promise<ArchiveReceipt> {
    const hash = sha256(input.content)
    if (input.expectedHash && input.expectedHash !== hash) {
      throw new InkError('INK_TXN_READBACK_MISMATCH', '提交内容 hash 与 expectedHash 不一致')
    }
    const existing = this.database.db
      .prepare(
        'SELECT txid FROM archive_digest WHERE project_id = ? AND chapter_no = ? AND content_hash = ?',
      )
      .get(input.projectId, input.chapterNo, hash) as { txid: string } | undefined
    if (existing) {
      return { txid: existing.txid, idempotent: true, committedAt: new Date().toISOString() }
    }

    const txid = randomUUID()
    const stagingDir = join(this.projectRoot, '.staging', txid)
    const files: Record<string, string> = {
      [`chapters/chapter-${String(input.chapterNo).padStart(3, '0')}.md`]: input.content,
      ...(input.files ?? {}),
    }
    const manifest: ManifestFile[] = []
    try {
      // 1. staging
      for (const [path, content] of Object.entries(files)) {
        this.safePath(path)
        const target = join(stagingDir, path)
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, content, 'utf8')
        manifest.push({ path, hash: sha256(content), size: Buffer.byteLength(content) })
      }

      // 2. validate
      for (const file of manifest) {
        const staged = join(stagingDir, file.path)
        if (!existsSync(staged) || sha256(readFileSync(staged, 'utf8')) !== file.hash) {
          throw new InkError('INK_TXN_READBACK_MISMATCH', `staging 校验失败：${file.path}`)
        }
      }

      // 3. backup
      const backupDir = join(this.projectRoot, 'backups', txid)
      mkdirSync(backupDir, { recursive: true })
      for (const dir of backupDirectories(manifest)) {
        const source = join(this.projectRoot, dir)
        if (existsSync(source)) cpSync(source, join(backupDir, dir), { recursive: true })
      }
      writeFileSync(
        join(backupDir, 'manifest.json'),
        JSON.stringify({ txid, files: manifest }, null, 2),
      )

      // 4. pending
      this.appendJournal({
        type: 'tx.pending',
        txid,
        at: new Date().toISOString(),
        projectId: input.projectId,
        chapterNo: input.chapterNo,
        title: input.title,
        score: input.score,
        files: manifest,
      })
      this.database.appendJournal({
        txid,
        projectId: input.projectId,
        kind: 'archive',
        state: 'pending',
        manifest: { files: manifest, backupDir },
      })

      // 5. rename + DB
      for (const file of manifest) {
        const target = this.safePath(file.path)
        const staged = join(stagingDir, file.path)
        mkdirSync(dirname(target), { recursive: true })
        if (existsSync(target)) rmSync(target)
        renameSync(staged, target)
      }
      // 6. 文件 readback 放在 DB 提交之前：文件不一致时 DB 完全未被修改。
      for (const file of manifest) {
        const target = this.safePath(file.path)
        if (!existsSync(target) || sha256(readFileSync(target, 'utf8')) !== file.hash) {
          throw new InkError('INK_TXN_READBACK_MISMATCH', `readback 失败：${file.path}`)
        }
      }

      // 5b. DB 写入与 DB readback 在同一事务内；失败由 transaction 自动回滚。
      this.database.transaction(() => {
        const project = this.database.db
          .prepare('SELECT id FROM project WHERE id = ?')
          .get(input.projectId) as { id: string } | undefined
        if (!project) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${input.projectId}`)
        this.database.db
          .prepare(
            `INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at)
             VALUES (?, ?, ?, 'done', ?, ?, ?, ?)
             ON CONFLICT(project_id, no) DO UPDATE SET
               title = excluded.title, status = 'done', word_count = excluded.word_count,
               score = excluded.score, content_hash = excluded.content_hash, archived_at = excluded.archived_at`,
          )
          .run(
            input.projectId,
            input.chapterNo,
            input.title,
            countChars(input.content),
            input.score ?? null,
            hash,
            new Date().toISOString(),
          )
        this.database.db
          .prepare(
            `INSERT INTO revision (id, project_id, chapter_no, kind, content, content_hash, parent_hash, created_at, actor)
             VALUES (?, ?, ?, 'draft', ?, ?, NULL, ?, 'engine')`,
          )
          .run(
            randomUUID(),
            input.projectId,
            input.chapterNo,
            input.content,
            hash,
            new Date().toISOString(),
          )
        this.database.db
          .prepare(
            'INSERT INTO archive_digest (project_id, chapter_no, content_hash, txid, created_at) VALUES (?, ?, ?, ?, ?)',
          )
          .run(input.projectId, input.chapterNo, hash, txid, new Date().toISOString())
        const chapter = this.database.db
          .prepare('SELECT status, content_hash FROM chapter WHERE project_id = ? AND no = ?')
          .get(input.projectId, input.chapterNo) as
          { status: string; content_hash: string } | undefined
        if (!chapter || chapter.status !== 'done' || chapter.content_hash !== hash) {
          throw new InkError('INK_TXN_READBACK_MISMATCH', 'DB readback 不一致')
        }
      })

      // 7. committed
      this.appendJournal({
        type: 'tx.committed',
        txid,
        at: new Date().toISOString(),
        files: manifest,
      })
      this.database.appendJournal({
        txid,
        projectId: input.projectId,
        kind: 'archive',
        state: 'committed',
        manifest: { files: manifest, backupDir },
      })
      rmSync(stagingDir, { recursive: true, force: true })
      this.pruneBackups()
      return { txid, idempotent: false, committedAt: new Date().toISOString() }
    } catch (error) {
      this.rollback(txid)
      throw error
    }
  }

  recover(): RecoveryReport {
    const records = this.readJournal()
    const committed = new Set(
      records.filter((record) => record.type === 'tx.committed').map((record) => record.txid),
    )
    const rolledBack = new Set(
      records.filter((record) => record.type === 'tx.rolled_back').map((record) => record.txid),
    )
    const report: RecoveryReport = { complete: [], untouched: [], partial: [] }
    for (const pending of records.filter(
      (record) =>
        record.type === 'tx.pending' && !committed.has(record.txid) && !rolledBack.has(record.txid),
    )) {
      const backupDir = join(this.projectRoot, 'backups', pending.txid)
      const matches = (pending.files ?? []).filter((file) => {
        const target = this.safePath(file.path)
        return existsSync(target) && sha256(readFileSync(target, 'utf8')) === file.hash
      }).length
      const total = pending.files?.length ?? 0
      if (total > 0 && matches === total) {
        report.complete.push(pending.txid)
        this.completeDatabase(pending)
        this.appendJournal({ ...pending, type: 'tx.committed', at: new Date().toISOString() })
        this.database.db
          .prepare("UPDATE journal SET state = 'committed' WHERE txid = ?")
          .run(pending.txid)
        rmSync(join(this.projectRoot, '.staging', pending.txid), { recursive: true, force: true })
      } else if (matches === 0) {
        report.untouched.push(pending.txid)
        this.appendJournal({
          ...pending,
          type: 'tx.rolled_back',
          at: new Date().toISOString(),
          note: 'untouched',
        })
        this.database.db
          .prepare("UPDATE journal SET state = 'rolled_back', note = 'untouched' WHERE txid = ?")
          .run(pending.txid)
        this.resetPipelineState(pending)
        rmSync(join(this.projectRoot, '.staging', pending.txid), { recursive: true, force: true })
      } else {
        report.partial.push(pending.txid)
        if (existsSync(backupDir)) {
          for (const dir of backupDirsIn(backupDir)) {
            const backup = join(backupDir, dir)
            if (!existsSync(backup)) continue
            rmSync(join(this.projectRoot, dir), { recursive: true, force: true })
            cpSync(backup, join(this.projectRoot, dir), { recursive: true })
          }
        }
        this.appendJournal({
          ...pending,
          type: 'tx.rolled_back',
          at: new Date().toISOString(),
          note: 'needsHumanReview',
        })
        if (pending.projectId && pending.chapterNo !== undefined) {
          this.database.db
            .prepare("UPDATE chapter SET status = 'P3' WHERE project_id = ? AND no = ?")
            .run(pending.projectId, pending.chapterNo)
          this.resetPipelineState(pending)
        }
        this.database.db
          .prepare(
            "UPDATE journal SET state = 'rolled_back', note = 'needsHumanReview' WHERE txid = ?",
          )
          .run(pending.txid)
        rmSync(join(this.projectRoot, '.staging', pending.txid), { recursive: true, force: true })
      }
    }
    return report
  }

  /**
   * 崩溃回滚后，pipeline_state 可能仍停在归档前的 P9。
   * 必须同步回 P3，避免 UI 显示 P9 但正文实际已被回滚。
   */
  private resetPipelineState(record: JournalRecord): void {
    if (!record.projectId || record.chapterNo === undefined) return
    this.database.db
      .prepare(
        `INSERT INTO pipeline_state
         (project_id, chapter_no, stage, score, blocking_count, updated_at)
         VALUES (?, ?, 'P3', NULL, 0, ?)
         ON CONFLICT(project_id, chapter_no) DO UPDATE SET
           stage = 'P3', score = NULL, blocking_count = 0, updated_at = excluded.updated_at`,
      )
      .run(record.projectId, record.chapterNo, Date.now())
  }

  /**
   * 崩溃恢复 classified=complete 时，文件已经全部落地，但 DB 事务可能没提交。
   * 这里按 journal 中记录的真实文件 hash 补齐 chapter/archive_digest/revision，
   * 保证“文件已新、DB 仍旧”的半提交不会留下不可见章节。
   */
  private completeDatabase(record: JournalRecord): void {
    if (!record.projectId || record.chapterNo === undefined) return
    const chapterFile = (record.files ?? []).find((file) =>
      /^chapters\/chapter-\d+\.md$/u.test(file.path),
    )
    if (!chapterFile) return
    const target = this.safePath(chapterFile.path)
    if (!existsSync(target)) return
    const content = readFileSync(target, 'utf8')
    const hash = sha256(content)
    if (hash !== chapterFile.hash) return
    const title =
      record.title?.trim() ||
      content
        .split('\n')
        .find((line) => line.trim().startsWith('# '))
        ?.replace(/^#\s*/u, '')
        .trim() ||
      `第${record.chapterNo}章`
    const archivedAt = record.at
    this.database.transaction(() => {
      this.database.db
        .prepare(
          `INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at)
           VALUES (?, ?, ?, 'done', ?, ?, ?, ?)
           ON CONFLICT(project_id, no) DO UPDATE SET
             title = excluded.title, status = 'done', word_count = excluded.word_count,
             score = excluded.score, content_hash = excluded.content_hash,
             archived_at = excluded.archived_at`,
        )
        .run(
          record.projectId,
          record.chapterNo,
          title,
          countChars(content),
          record.score ?? null,
          hash,
          archivedAt,
        )
      this.database.db
        .prepare(
          `INSERT OR IGNORE INTO archive_digest
           (project_id, chapter_no, content_hash, txid, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(record.projectId, record.chapterNo, hash, record.txid, archivedAt)
      this.database.db
        .prepare(
          `INSERT INTO revision
           (id, project_id, chapter_no, kind, content, content_hash, parent_hash, created_at, actor)
           SELECT ?, ?, ?, 'draft', ?, ?, NULL, ?, 'engine'
           WHERE NOT EXISTS (
             SELECT 1 FROM revision
             WHERE project_id = ? AND chapter_no = ? AND content_hash = ? AND actor = 'engine'
           )`,
        )
        .run(
          randomUUID(),
          record.projectId,
          record.chapterNo,
          content,
          hash,
          archivedAt,
          record.projectId,
          record.chapterNo,
          hash,
        )
      this.database.db
        .prepare(
          `INSERT INTO pipeline_state
           (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, 'done', ?, 0, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = 'done', score = COALESCE(excluded.score, pipeline_state.score),
             blocking_count = 0, updated_at = excluded.updated_at`,
        )
        .run(record.projectId, record.chapterNo, record.score ?? null, Date.now())
    })
  }

  private rollback(txid: string): void {
    const backupDir = join(this.projectRoot, 'backups', txid)
    if (existsSync(backupDir)) {
      for (const dir of backupDirsIn(backupDir)) {
        const backup = join(backupDir, dir)
        if (!existsSync(backup)) continue
        rmSync(join(this.projectRoot, dir), { recursive: true, force: true })
        cpSync(backup, join(this.projectRoot, dir), { recursive: true })
      }
    }
    rmSync(join(this.projectRoot, '.staging', txid), { recursive: true, force: true })
    this.appendJournal({
      type: 'tx.rolled_back',
      txid,
      at: new Date().toISOString(),
      note: 'archive failed',
    })
    this.database.db
      .prepare("UPDATE journal SET state = 'rolled_back', note = 'archive failed' WHERE txid = ?")
      .run(txid)
  }

  private appendJournal(record: JournalRecord): void {
    const fd = openSync(this.journalPath, 'a')
    try {
      writeSync(fd, `${JSON.stringify(record)}\n`)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }

  private readJournal(): JournalRecord[] {
    if (!existsSync(this.journalPath)) return []
    return readFileSync(this.journalPath, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as JournalRecord)
  }

  private safePath(path: string): string {
    const target = resolve(this.projectRoot, path)
    const rel = relative(this.projectRoot, target)
    if (rel.startsWith(`..${sep}`) || rel === '..' || rel === '') {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', `归档路径越界：${path}`)
    }
    if (
      rel === 'inkcube.db' ||
      rel.startsWith('backups') ||
      rel.startsWith('.staging') ||
      rel === 'journal.jsonl'
    ) {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', `归档路径受保护：${path}`)
    }
    return target
  }

  private pruneBackups(retention = 5): void {
    const backupRoot = join(this.projectRoot, 'backups')
    if (!existsSync(backupRoot)) return
    const dirs = readdirSync(backupRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({
        name: entry.name,
        mtime: statSync(join(backupRoot, entry.name)).mtimeMs,
      }))
      .sort((left, right) => left.mtime - right.mtime || left.name.localeCompare(right.name))
    for (const dir of dirs.slice(0, Math.max(0, dirs.length - retention))) {
      rmSync(join(backupRoot, dir.name), { recursive: true, force: true })
    }
  }
}

function backupDirectories(files: readonly ManifestFile[]): string[] {
  const directories = new Set(['chapters', 'state'])
  for (const file of files) {
    const [head] = file.path.split('/')
    if (head && head !== 'journal.jsonl' && head !== 'inkcube.db') directories.add(head)
  }
  return [...directories]
}

function backupDirsIn(backupDir: string): string[] {
  return readdirSync(backupDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => name !== '.staging' && name !== 'backups')
}

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

export function fileSize(path: string): number {
  return statSync(path).size
}
