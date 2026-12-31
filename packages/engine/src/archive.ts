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
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { InkError, type ArchiveReceipt } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import type { InkDatabase } from '@inkcube/store'

export interface ArchiveInput {
  projectId: string
  chapterNo: number
  /** 缺省时使用“第 N 章”；幂等重存可省略标题。 */
  title?: string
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
    const files: Record<string, string> = {
      ...(input.files ?? {}),
      [`chapters/chapter-${String(input.chapterNo).padStart(3, '0')}.md`]: input.content,
    }
    const chapterFile = `chapters/chapter-${String(input.chapterNo).padStart(3, '0')}.md`
    if (
      input.files &&
      Object.prototype.hasOwnProperty.call(input.files, chapterFile) &&
      input.files[chapterFile] !== input.content
    ) {
      throw new InkError(
        'INK_TXN_READBACK_MISMATCH',
        '归档 files 不得用不同内容覆盖章节正文；请通过 content 提交正文',
      )
    }
    const existing = this.database.db
      .prepare(
        'SELECT txid FROM archive_digest WHERE project_id = ? AND chapter_no = ? AND content_hash = ?',
      )
      .get(input.projectId, input.chapterNo, hash) as { txid: string } | undefined
    if (existing) {
      // 只有当前章节行仍是同一正文的 done 状态，且全部归档产物与本次提交一致时，
      // 才是真正幂等重存；否则（重开后同稿再归档、侧车摘要变化、文件缺失）必须走完整事务。
      const row = this.database.db
        .prepare(
          'SELECT status, content_hash, archived_at FROM chapter WHERE project_id = ? AND no = ?',
        )
        .get(input.projectId, input.chapterNo) as
        { status: string; content_hash: string | null; archived_at: string | null } | undefined
      const filesMatch = Object.entries(files).every(([path, content]) => {
        try {
          const target = this.safePath(path)
          return existsSync(target) && readFileSync(target, 'utf8') === content
        } catch {
          return false
        }
      })
      if (
        row?.status === 'done' &&
        row.content_hash === hash &&
        Boolean(row.archived_at) &&
        filesMatch
      ) {
        // 同正文重存是幂等的，但重评/补评可能带来新分数或标题。
        // 只更新元数据，不新增 revision、不重写正文、不改变 txid。
        if (input.title !== undefined || input.score !== undefined) {
          this.database.db
            .prepare(
              `UPDATE chapter
               SET title = COALESCE(?, title), score = COALESCE(?, score)
               WHERE project_id = ? AND no = ?`,
            )
            .run(input.title ?? null, input.score ?? null, input.projectId, input.chapterNo)
        }
        return { txid: existing.txid, idempotent: true, committedAt: new Date().toISOString() }
      }
    }

    const txid = randomUUID()
    const stagingDir = join(this.projectRoot, '.staging', txid)
    const manifest: ManifestFile[] = []
    const backupDir = join(this.projectRoot, 'backups', txid)
    let dbCommitted = false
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

      // 3. backup：先写入 .staging 临时目录，全部复制完成后再原子改名为正式备份；
      // 中途失败时 backupDir 不存在，rollback 不会用不完整备份覆盖项目目录。
      const backupStagingDir = join(this.projectRoot, '.staging', `${txid}-backup`)
      mkdirSync(backupStagingDir, { recursive: true })
      for (const dir of backupDirectories(manifest)) {
        const source = join(this.projectRoot, dir)
        if (existsSync(source)) {
          cpSync(source, join(backupStagingDir, dir), { recursive: true })
        }
      }
      writeFileSync(
        join(backupStagingDir, 'manifest.json'),
        JSON.stringify({ txid, files: manifest }, null, 2),
      )
      mkdirSync(dirname(backupDir), { recursive: true })
      renameSync(backupStagingDir, backupDir)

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
            input.title ?? `第${input.chapterNo}章`,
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
            `INSERT INTO archive_digest (project_id, chapter_no, content_hash, txid, created_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(project_id, chapter_no, content_hash) DO UPDATE SET
               txid = excluded.txid, created_at = excluded.created_at`,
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
      dbCommitted = true
    } catch (error) {
      // DB 未提交才回滚文件；提交后的 journal/清理失败绝不能把正文恢复成旧稿。
      if (!dbCommitted) this.rollback(txid)
      throw error
    }

    // 7. committed：DB 已是最终状态，以下均为 best-effort。
    // 文件 journal 丢了 pending 记录也没关系，下次 recover 会按文件 hash 补齐。
    try {
      this.appendJournal({
        type: 'tx.committed',
        txid,
        at: new Date().toISOString(),
        files: manifest,
      })
    } catch {
      // 磁盘满/权限问题时保留 DB 事实，恢复流程会重新对账。
    }
    try {
      this.database.appendJournal({
        txid,
        projectId: input.projectId,
        kind: 'archive',
        state: 'committed',
        manifest: { files: manifest, backupDir },
      })
    } catch {
      // 审计表写入失败不能否定已经提交的归档。
    }
    try {
      rmSync(stagingDir, { recursive: true, force: true })
    } catch {
      // staging 残留由 recover 清理。
    }
    try {
      this.pruneBackups()
    } catch {
      // 备份留存策略失败不影响本次归档。
    }
    return { txid, idempotent: false, committedAt: new Date().toISOString() }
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
        this.finishRecovered(pending, 'tx.committed', 'committed')
      } else if (matches === 0) {
        // 目标文件可能已被删除、但备份仍在。此时“0 个匹配”不是未开始，
        // 而是 rm 后 rename 前崩溃；必须先恢复备份，否则旧稿永久丢失。
        if (existsSync(backupDir) && !this.backupIntact(backupDir)) {
          report.partial.push(pending.txid)
          this.restoreBackup(backupDir, pending.txid)
          this.finishRecovered(pending, 'tx.rolled_back', 'rolled_back', 'needsHumanReview')
        } else {
          report.untouched.push(pending.txid)
          this.finishRecovered(pending, 'tx.rolled_back', 'rolled_back', 'untouched')
        }
      } else {
        report.partial.push(pending.txid)
        if (existsSync(backupDir)) this.restoreBackup(backupDir, pending.txid)
        this.finishRecovered(pending, 'tx.rolled_back', 'rolled_back', 'needsHumanReview')
      }
    }
    return report
  }

  private finishRecovered(
    record: JournalRecord,
    journalType: 'tx.committed' | 'tx.rolled_back',
    state: 'committed' | 'rolled_back',
    note?: 'untouched' | 'needsHumanReview',
  ): void {
    try {
      this.appendJournal({
        ...record,
        type: journalType,
        at: new Date().toISOString(),
        ...(note ? { note } : {}),
      })
    } catch {
      // 文件 journal 写不进去时保留 DB 状态；下次 recover 仍会看到 pending 并重试。
    }
    if (state === 'committed') {
      this.database.db
        .prepare("UPDATE journal SET state = 'committed' WHERE txid = ?")
        .run(record.txid)
    } else {
      this.resetPipelineState(record)
      this.database.db
        .prepare("UPDATE journal SET state = 'rolled_back', note = ? WHERE txid = ?")
        .run(note ?? null, record.txid)
    }
    try {
      rmSync(join(this.projectRoot, '.staging', record.txid), { recursive: true, force: true })
    } catch {
      // Windows 文件句柄释放滞后；残留由下次 recover 清理。
    }
  }

  /** 目标目录是否仍与备份逐文件一致；一致才算真正“未动过”。 */
  private backupIntact(backupDir: string): boolean {
    for (const dir of backupDirsIn(backupDir)) {
      const backup = join(backupDir, dir)
      const target = join(this.projectRoot, dir)
      if (!existsSync(target)) return false
      const backupFiles = listFiles(backup)
      const targetFiles = listFiles(target)
      if (backupFiles.length !== targetFiles.length) return false
      for (const file of backupFiles) {
        const left = join(backup, file)
        const right = join(target, file)
        if (!existsSync(right) || !readFileSync(left).equals(readFileSync(right))) return false
      }
    }
    return true
  }

  /** 先复制到 .staging，再原子替换；失败时把旧目录换回来。 */
  private restoreBackup(backupDir: string, txid: string): void {
    for (const dir of backupDirsIn(backupDir)) {
      const backup = join(backupDir, dir)
      if (!existsSync(backup)) continue
      const target = join(this.projectRoot, dir)
      const temporary = join(this.projectRoot, '.staging', `${txid}-restore-${dir}`)
      const previous = join(this.projectRoot, '.staging', `${txid}-previous-${dir}`)
      rmSync(temporary, { recursive: true, force: true })
      rmSync(previous, { recursive: true, force: true })
      cpSync(backup, temporary, { recursive: true })
      try {
        if (existsSync(target)) renameSync(target, previous)
        renameSync(temporary, target)
        rmSync(previous, { recursive: true, force: true })
      } catch (error) {
        if (!existsSync(target) && existsSync(previous)) renameSync(previous, target)
        rmSync(temporary, { recursive: true, force: true })
        throw error
      }
    }
  }

  /**
   * 崩溃回滚后，chapter / pipeline_state 可能仍停在归档前的 P9 或 done。
   * 必须同步回 P3 并清掉旧分数与门控证据，避免 UI 显示 P9 但正文实际已被回滚。
   */
  private resetPipelineState(record: JournalRecord): void {
    if (!record.projectId || record.chapterNo === undefined) return
    this.database.transaction(() => {
      this.database.db
        .prepare(`UPDATE chapter SET status = 'P3', score = NULL WHERE project_id = ? AND no = ?`)
        .run(record.projectId, record.chapterNo)
      this.database.db
        .prepare(
          `INSERT INTO pipeline_state
           (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, 'P3', NULL, 0, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = 'P3', score = NULL, blocking_count = 0, updated_at = excluded.updated_at`,
        )
        .run(record.projectId, record.chapterNo, Date.now())
      this.database.db
        .prepare('DELETE FROM gate_result WHERE project_id = ? AND chapter_no = ?')
        .run(record.projectId, record.chapterNo)
      this.database.db
        .prepare('DELETE FROM machine_score WHERE project_id = ? AND chapter_no = ?')
        .run(record.projectId, record.chapterNo)
    })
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
          `INSERT INTO archive_digest (project_id, chapter_no, content_hash, txid, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(project_id, chapter_no, content_hash) DO UPDATE SET
             txid = excluded.txid, created_at = excluded.created_at`,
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
    // 只有完整备份（manifest.json 已落盘）才允许覆盖项目目录；半备份会丢稿。
    if (existsSync(backupDir) && existsSync(join(backupDir, 'manifest.json'))) {
      for (const dir of backupDirsIn(backupDir)) {
        const backup = join(backupDir, dir)
        if (!existsSync(backup)) continue
        rmSync(join(this.projectRoot, dir), { recursive: true, force: true })
        cpSync(backup, join(this.projectRoot, dir), { recursive: true })
      }
    }
    rmSync(join(this.projectRoot, '.staging', txid), { recursive: true, force: true })
    rmSync(join(this.projectRoot, '.staging', `${txid}-backup`), {
      recursive: true,
      force: true,
    })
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
    const buffer = Buffer.from(`${JSON.stringify(record)}\n`)
    try {
      let offset = 0
      while (offset < buffer.length) {
        const written = writeSync(fd, buffer, offset)
        if (written <= 0) throw new Error('journal 写入未完成')
        offset += written
      }
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }

  private readJournal(): JournalRecord[] {
    if (!existsSync(this.journalPath)) return []
    const records: JournalRecord[] = []
    for (const line of readFileSync(this.journalPath, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        records.push(JSON.parse(line) as JournalRecord)
      } catch {
        // 崩溃可能留下截断的尾行；忽略单行坏数据，继续恢复其他事务。
      }
    }
    return records
  }

  private safePath(path: string): string {
    const normalized = path.replaceAll('\\', '/')
    if (isAbsolute(normalized) || /^[a-z]:/iu.test(normalized)) {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', `归档路径越界：${path}`)
    }
    const target = resolve(this.projectRoot, normalized)
    const rel = relative(this.projectRoot, target)
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', `归档路径越界：${path}`)
    }
    const head = rel.split(sep)[0]?.toLowerCase() ?? ''
    if (
      head === 'backups' ||
      head === '.staging' ||
      head === 'journal.jsonl' ||
      head.startsWith('inkcube.db')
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

function listFiles(root: string, base = root): string[] {
  const files: string[] = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name)
    if (entry.isDirectory()) {
      files.push(...listFiles(full, base))
    } else if (entry.isFile()) {
      files.push(relative(base, full).split(sep).join('/'))
    }
  }
  return files.sort()
}

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

export function fileSize(path: string): number {
  return statSync(path).size
}
