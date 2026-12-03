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
      for (const dir of ['chapters', 'state']) {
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
      })

      // 6. readback
      for (const file of manifest) {
        const target = this.safePath(file.path)
        if (!existsSync(target) || sha256(readFileSync(target, 'utf8')) !== file.hash) {
          throw new InkError('INK_TXN_READBACK_MISMATCH', `readback 失败：${file.path}`)
        }
      }
      const chapter = this.database.db
        .prepare('SELECT status, content_hash FROM chapter WHERE project_id = ? AND no = ?')
        .get(input.projectId, input.chapterNo) as
        { status: string; content_hash: string } | undefined
      if (!chapter || chapter.status !== 'done' || chapter.content_hash !== hash) {
        throw new InkError('INK_TXN_READBACK_MISMATCH', 'DB readback 不一致')
      }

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
    const report: RecoveryReport = { complete: [], untouched: [], partial: [] }
    for (const pending of records.filter(
      (record) => record.type === 'tx.pending' && !committed.has(record.txid),
    )) {
      const backupDir = join(this.projectRoot, 'backups', pending.txid)
      const matches = (pending.files ?? []).filter((file) => {
        const target = this.safePath(file.path)
        return existsSync(target) && sha256(readFileSync(target, 'utf8')) === file.hash
      }).length
      const total = pending.files?.length ?? 0
      if (total > 0 && matches === total) {
        report.complete.push(pending.txid)
        this.appendJournal({ ...pending, type: 'tx.committed', at: new Date().toISOString() })
        this.database.db
          .prepare("UPDATE journal SET state = 'committed' WHERE txid = ?")
          .run(pending.txid)
      } else if (matches === 0) {
        report.untouched.push(pending.txid)
        rmSync(join(this.projectRoot, '.staging', pending.txid), { recursive: true, force: true })
      } else {
        report.partial.push(pending.txid)
        if (existsSync(backupDir)) {
          for (const dir of ['chapters', 'state']) {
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
        }
        this.database.db
          .prepare(
            "UPDATE journal SET state = 'rolled_back', note = 'needsHumanReview' WHERE txid = ?",
          )
          .run(pending.txid)
      }
    }
    return report
  }

  private rollback(txid: string): void {
    const backupDir = join(this.projectRoot, 'backups', txid)
    if (existsSync(backupDir)) {
      for (const dir of ['chapters', 'state']) {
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
      .map((entry) => entry.name)
      .sort()
    for (const dir of dirs.slice(0, Math.max(0, dirs.length - retention))) {
      rmSync(join(backupRoot, dir), { recursive: true, force: true })
    }
  }
}

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

export function fileSize(path: string): number {
  return statSync(path).size
}
