import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { ArchiveService, ProjectService, fileSize, sha256 } from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

function project(): {
  root: string
  projectId: string
  handle: ReturnType<ProjectService['create']>
} {
  const root = join(tempProject(), 'book')
  const handle = new ProjectService().create({
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 120,
    wordsMin: 2600,
    wordsMax: 3400,
    budgetCents: 3000,
    rootPath: root,
  })
  return { root, projectId: handle.id, handle }
}

describe('seven-step archive', () => {
  it('归档写入正文 / revision / digest / journal 并 readback 成功', async () => {
    const { root, projectId, handle } = project()
    try {
      const service = new ArchiveService(root, handle.database)
      const content = '# 第1章 雾\n\n雾把码头吃掉了。'
      const receipt = await service.archive({
        projectId,
        chapterNo: 1,
        title: '雾',
        content,
        score: 128,
        files: { 'summary/ch001.card.yaml': 'schema: inkcube/summary@1\n' },
      })
      expect(receipt.idempotent).toBe(false)
      expect(readFileSync(join(root, 'chapters/chapter-001.md'), 'utf8')).toBe(content)
      expect(readFileSync(join(root, 'summary/ch001.card.yaml'), 'utf8')).toContain('schema')
      const chapter = handle.database.db
        .prepare('SELECT status, score, content_hash FROM chapter WHERE project_id = ? AND no = 1')
        .get(projectId) as { status: string; score: number; content_hash: string }
      expect(chapter.status).toBe('done')
      expect(chapter.score).toBe(128)
      expect(chapter.content_hash).toBe(sha256(content))
      const digest = handle.database.db
        .prepare('SELECT txid FROM archive_digest WHERE project_id = ? AND chapter_no = 1')
        .get(projectId) as { txid: string }
      expect(digest.txid).toBe(receipt.txid)
      const journal = readFileSync(join(root, 'journal.jsonl'), 'utf8').trim().split('\n')
      expect(journal.some((line) => JSON.parse(line).type === 'tx.pending')).toBe(true)
      expect(journal.some((line) => JSON.parse(line).type === 'tx.committed')).toBe(true)
      expect(
        handle.database.db
          .prepare('SELECT count(*) c FROM revision WHERE project_id = ?')
          .get(projectId),
      ).toEqual({ c: 1 })
    } finally {
      handle.close()
    }
  })

  it('归档 files 不得用不同内容覆盖章节正文', async () => {
    const { root, projectId, handle } = project()
    try {
      const service = new ArchiveService(root, handle.database)
      await expect(
        service.archive({
          projectId,
          chapterNo: 1,
          title: '雾',
          content: '真实正文',
          files: { 'chapters/chapter-001.md': '伪造正文' },
        }),
      ).rejects.toThrow(/不得用不同内容覆盖章节正文/)
    } finally {
      handle.close()
    }
  })

  it('untouched 恢复同时把 chapter 与 pipeline_state 退回 P3 并清旧门控', async () => {
    const { root, projectId, handle } = project()
    try {
      const txid = 'tx-untouched-reset'
      handle.database.db
        .prepare(
          "INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at) VALUES (?, 21, '旧', 'P9', 1, 120, 'hash', NULL)",
        )
        .run(projectId)
      handle.database.db
        .prepare(
          "INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at) VALUES (?, 21, 'P9', 120, 0, ?)",
        )
        .run(projectId, Date.now())
      handle.database.db
        .prepare(
          "INSERT INTO gate_result (id, project_id, chapter_no, stage, rulepack_version, pass, blocking_json, advisory_json, evaluated_at) VALUES ('g-old', ?, 21, 'P6', '1.0.0', 0, '[]', '[]', ?)",
        )
        .run(projectId, new Date().toISOString())
      handle.database.db
        .prepare(
          "INSERT INTO machine_score (id, project_id, chapter_no, dimension, max, deduction, effective, hits_json) VALUES ('m-old', ?, 21, 'R-W-13', 6, 0, 6, '[]')",
        )
        .run(projectId)
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({
          type: 'tx.pending',
          txid,
          at: new Date().toISOString(),
          projectId,
          chapterNo: 21,
          files: [{ path: 'chapters/chapter-021.md', hash: 'x', size: 1 }],
        })}\n`,
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.untouched).toContain(txid)
      expect(
        handle.database.db
          .prepare('SELECT status FROM chapter WHERE project_id = ? AND no = 21')
          .get(projectId),
      ).toEqual({ status: 'P3' })
      expect(
        handle.database.db
          .prepare(
            'SELECT stage, score FROM pipeline_state WHERE project_id = ? AND chapter_no = 21',
          )
          .get(projectId),
      ).toEqual({ stage: 'P3', score: null })
      expect(
        handle.database.db
          .prepare('SELECT count(*) c FROM gate_result WHERE project_id = ? AND chapter_no = 21')
          .get(projectId),
      ).toEqual({ c: 0 })
      expect(
        handle.database.db
          .prepare('SELECT count(*) c FROM machine_score WHERE project_id = ? AND chapter_no = 21')
          .get(projectId),
      ).toEqual({ c: 0 })
    } finally {
      handle.close()
    }
  })

  it('同内容幂等，expectedHash 不匹配拒绝，受保护路径拒绝', async () => {
    const { root, projectId, handle } = project()
    try {
      const service = new ArchiveService(root, handle.database)
      const content = '# 第1章 雾\n\n正文。'
      const first = await service.archive({ projectId, chapterNo: 1, title: '雾', content })
      const second = await service.archive({ projectId, chapterNo: 1, title: '雾', content })
      expect(second.idempotent).toBe(true)
      // 同正文重评只更新元数据，不新增 revision、不换 txid。
      const rescored = await service.archive({
        projectId,
        chapterNo: 1,
        title: '雾·改',
        content,
        score: 140,
      })
      expect(rescored.idempotent).toBe(true)
      expect(rescored.txid).toBe(first.txid)
      expect(
        handle.database.db
          .prepare('SELECT title, score FROM chapter WHERE project_id = ? AND no = 1')
          .get(projectId),
      ).toEqual({ title: '雾·改', score: 140 })
      expect(
        handle.database.db
          .prepare('SELECT count(*) c FROM revision WHERE project_id = ?')
          .get(projectId),
      ).toEqual({ c: 1 })
      const titleOnly = await service.archive({
        projectId,
        chapterNo: 1,
        title: '雾·再改',
        content,
      })
      expect(titleOnly.idempotent).toBe(true)
      expect(
        handle.database.db
          .prepare('SELECT title, score FROM chapter WHERE project_id = ? AND no = 1')
          .get(projectId),
      ).toEqual({ title: '雾·再改', score: 140 })
      await service.archive({ projectId, chapterNo: 1, title: '雾·再改', content, score: 145 })
      expect(
        handle.database.db
          .prepare('SELECT title, score FROM chapter WHERE project_id = ? AND no = 1')
          .get(projectId),
      ).toEqual({ title: '雾·再改', score: 145 })
      const noMeta = await service.archive({ projectId, chapterNo: 1, content })
      expect(noMeta.idempotent).toBe(true)
      expect(second.txid).toBe(first.txid)
      await expect(
        service.archive({
          projectId,
          chapterNo: 2,
          title: '二',
          content: 'x',
          expectedHash: 'bad',
        }),
      ).rejects.toThrow(InkError)
      const protectedFiles: Array<Record<string, string>> = [
        { 'journal.jsonl': 'bad' },
        { 'inkcube.db-wal': 'bad' },
        { '../escape': 'bad' },
        { 'Backups/escape': 'bad' },
        { '/abs.txt': 'bad' },
        { 'C:/abs.txt': 'bad' },
        { '': 'bad' },
      ]
      for (const files of protectedFiles) {
        await expect(
          service.archive({ projectId, chapterNo: 3, title: '三', content: 'x', files }),
        ).rejects.toThrow(InkError)
      }
    } finally {
      handle.close()
    }
  })

  it('recover 分类 complete / untouched / partial 并恢复备份', () => {
    const { root, projectId, handle } = project()
    try {
      const service = new ArchiveService(root, handle.database)
      const completeTx = 'tx-complete'
      const completeContent = 'complete'
      const completeFile = {
        path: 'chapters/chapter-010.md',
        hash: sha256(completeContent),
        size: 8,
      }
      mkdirSync(join(root, 'chapters'), { recursive: true })
      writeFileSync(join(root, 'chapters/chapter-010.md'), completeContent)
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({ type: 'tx.pending', txid: completeTx, at: new Date().toISOString(), files: [completeFile] })}\n`,
      )

      const untouchedTx = 'tx-untouched'
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({ type: 'tx.pending', txid: untouchedTx, at: new Date().toISOString(), files: [{ path: 'chapters/chapter-011.md', hash: 'x', size: 1 }] })}\n`,
        { flag: 'a' },
      )

      const partialTx = 'tx-partial'
      handle.database.db
        .prepare(
          "INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at) VALUES (?, 12, '旧', 'new', 1, NULL, 'new', NULL)",
        )
        .run(projectId)
      handle.database.db
        .prepare(
          "INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at) VALUES (?, 12, 'P9', 120, 0, ?)",
        )
        .run(projectId, Date.now())
      mkdirSync(join(root, 'backups', partialTx, 'chapters'), { recursive: true })
      writeFileSync(join(root, 'backups', partialTx, 'chapters/chapter-012.md'), 'old')
      writeFileSync(join(root, 'chapters/chapter-012.md'), 'new')
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({
          type: 'tx.pending',
          txid: partialTx,
          at: new Date().toISOString(),
          projectId,
          chapterNo: 12,
          files: [
            { path: 'chapters/chapter-012.md', hash: sha256('new'), size: 3 },
            { path: 'summary/ch012.card.yaml', hash: 'missing', size: 1 },
          ],
        })}\n`,
        { flag: 'a' },
      )

      const report = service.recover()
      expect(report.complete).toContain(completeTx)
      expect(report.untouched).toContain(untouchedTx)
      expect(report.partial).toContain(partialTx)
      expect(readFileSync(join(root, 'chapters/chapter-012.md'), 'utf8')).toBe('old')
      const chapter = handle.database.db
        .prepare('SELECT status FROM chapter WHERE project_id = ? AND no = 12')
        .get(projectId) as { status: string }
      expect(chapter.status).toBe('P3')
      const pipeline = handle.database.db
        .prepare('SELECT stage, score FROM pipeline_state WHERE project_id = ? AND chapter_no = 12')
        .get(projectId) as { stage: string; score: number | null }
      expect(pipeline).toEqual({ stage: 'P3', score: null })
      expect(existsSync(join(root, 'journal.jsonl'))).toBe(true)
    } finally {
      handle.close()
    }
  })

  it('matches=0 但备份仍在时恢复旧稿，不把 rm 后未 rename 当成 untouched', () => {
    const { root, projectId, handle } = project()
    try {
      const txid = 'tx-deleted-target'
      mkdirSync(join(root, 'chapters'), { recursive: true })
      mkdirSync(join(root, 'backups', txid, 'chapters'), { recursive: true })
      writeFileSync(join(root, 'backups', txid, 'chapters/chapter-013.md'), '旧稿', 'utf8')
      // 目标文件不存在：模拟 rmSync(target) 后、rename(staged,target) 前崩溃。
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({
          type: 'tx.pending',
          txid,
          at: new Date().toISOString(),
          projectId,
          chapterNo: 13,
          files: [{ path: 'chapters/chapter-013.md', hash: sha256('新稿'), size: 6 }],
        })}\n`,
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.partial).toContain(txid)
      expect(readFileSync(join(root, 'chapters/chapter-013.md'), 'utf8')).toBe('旧稿')
    } finally {
      handle.close()
    }
  })

  it('备份与目标同名文件内容冲突时用备份覆盖', () => {
    const { root, handle } = project()
    try {
      const txid = 'tx-conflict'
      mkdirSync(join(root, 'chapters'), { recursive: true })
      mkdirSync(join(root, 'backups', txid, 'chapters'), { recursive: true })
      writeFileSync(join(root, 'backups', txid, 'chapters/chapter-016.md'), '旧稿', 'utf8')
      writeFileSync(join(root, 'chapters/chapter-016.md'), '冲突稿', 'utf8')
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({
          type: 'tx.pending',
          txid,
          at: new Date().toISOString(),
          files: [{ path: 'chapters/chapter-016.md', hash: sha256('新稿'), size: 6 }],
        })}\n`,
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.partial).toContain(txid)
      expect(readFileSync(join(root, 'chapters/chapter-016.md'), 'utf8')).toBe('旧稿')
    } finally {
      handle.close()
    }
  })

  it('备份含项目不存在的目录时也能恢复', () => {
    const { root, handle } = project()
    try {
      const txid = 'tx-missing-dir'
      mkdirSync(join(root, 'backups', txid, 'summary'), { recursive: true })
      writeFileSync(join(root, 'backups', txid, 'summary/old.yaml'), 'old', 'utf8')
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({
          type: 'tx.pending',
          txid,
          at: new Date().toISOString(),
          files: [{ path: 'chapters/chapter-017.md', hash: sha256('新稿'), size: 6 }],
        })}\n`,
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.partial).toContain(txid)
      expect(readFileSync(join(root, 'summary/old.yaml'), 'utf8')).toBe('old')
    } finally {
      handle.close()
    }
  })

  it('complete 记录缺 projectId 或章节文件时安全返回', () => {
    const { root, projectId, handle } = project()
    try {
      mkdirSync(join(root, 'state'), { recursive: true })
      writeFileSync(join(root, 'state/no-project.yaml'), 'x', 'utf8')
      writeFileSync(join(root, 'state/aux.yaml'), 'aux', 'utf8')
      writeFileSync(
        join(root, 'journal.jsonl'),
        [
          JSON.stringify({
            type: 'tx.pending',
            txid: 'tx-no-project',
            at: new Date().toISOString(),
            files: [{ path: 'state/no-project.yaml', hash: sha256('x'), size: 1 }],
          }),
          JSON.stringify({
            type: 'tx.pending',
            txid: 'tx-no-chapter',
            at: new Date().toISOString(),
            projectId,
            chapterNo: 1,
            files: [{ path: 'state/aux.yaml', hash: sha256('aux'), size: 3 }],
          }),
        ].join('\n'),
        'utf8',
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.complete).toEqual(expect.arrayContaining(['tx-no-project', 'tx-no-chapter']))
    } finally {
      handle.close()
    }
  })

  it('journal 尾行截断时仍恢复前面有效事务', () => {
    const { root, projectId, handle } = project()
    try {
      const content = '# 第14章 尾行\n\n正文。'
      mkdirSync(join(root, 'chapters'), { recursive: true })
      writeFileSync(join(root, 'chapters/chapter-014.md'), content, 'utf8')
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({
          type: 'tx.pending',
          txid: 'tx-valid-tail',
          at: new Date().toISOString(),
          projectId,
          chapterNo: 14,
          files: [{ path: 'chapters/chapter-014.md', hash: sha256(content), size: 1 }],
        })}\n{"type":"tx.pending","txid":"truncated`,
        'utf8',
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.complete).toContain('tx-valid-tail')
    } finally {
      handle.close()
    }
  })

  it('DB 提交后 journal 收尾失败不回滚已归档正文', async () => {
    const { root, projectId, handle } = project()
    try {
      const service = new ArchiveService(root, handle.database)
      const patched = service as unknown as {
        appendJournal: (record: { type: string }) => void
      }
      const original = patched.appendJournal.bind(service)
      patched.appendJournal = (record) => {
        if (record.type === 'tx.committed') throw new Error('journal disk full')
        original(record)
      }
      const content = '# 第1章 提交后\n\n正文。'
      const receipt = await service.archive({ projectId, chapterNo: 1, title: '提交后', content })
      expect(receipt.idempotent).toBe(false)
      expect(readFileSync(join(root, 'chapters/chapter-001.md'), 'utf8')).toBe(content)
      const chapter = handle.database.db
        .prepare('SELECT status, content_hash FROM chapter WHERE project_id = ? AND no = 1')
        .get(projectId) as { status: string; content_hash: string }
      expect(chapter).toEqual({ status: 'done', content_hash: sha256(content) })
    } finally {
      handle.close()
    }
  })

  it('complete 恢复补齐未提交的 chapter / archive_digest / revision', () => {
    const { root, projectId, handle } = project()
    try {
      const content = '# 第9章 归位\n\n正文。'
      const contentHash = sha256(content)
      mkdirSync(join(root, 'chapters'), { recursive: true })
      writeFileSync(join(root, 'chapters/chapter-009.md'), content)
      writeFileSync(
        join(root, 'journal.jsonl'),
        `${JSON.stringify({
          type: 'tx.pending',
          txid: 'tx-complete-db',
          at: new Date().toISOString(),
          projectId,
          chapterNo: 9,
          title: '归位',
          score: 130,
          files: [{ path: 'chapters/chapter-009.md', hash: contentHash, size: content.length }],
        })}\n`,
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.complete).toContain('tx-complete-db')
      const chapter = handle.database.db
        .prepare(
          'SELECT status, title, score, content_hash FROM chapter WHERE project_id = ? AND no = 9',
        )
        .get(projectId) as {
        status: string
        title: string
        score: number
        content_hash: string
      }
      expect(chapter).toMatchObject({
        status: 'done',
        title: '归位',
        score: 130,
        content_hash: contentHash,
      })
      const digest = handle.database.db
        .prepare(
          'SELECT count(*) AS count FROM archive_digest WHERE project_id = ? AND chapter_no = 9',
        )
        .get(projectId) as { count: number }
      expect(digest.count).toBe(1)
      const revisions = handle.database.db
        .prepare('SELECT count(*) AS count FROM revision WHERE project_id = ? AND chapter_no = 9')
        .get(projectId) as { count: number }
      expect(revisions.count).toBe(1)
    } finally {
      handle.close()
    }
  })

  it('无 journal 恢复为空；缺项目 / 越界路径归档失败', async () => {
    const { root, handle } = project()
    try {
      const service = new ArchiveService(root, handle.database)
      expect(service.recover()).toEqual({ complete: [], untouched: [], partial: [] })
      await expect(
        service.archive({ projectId: 'missing', chapterNo: 1, title: 'x', content: 'x' }),
      ).rejects.toThrow(InkError)
      await expect(
        service.archive({
          projectId: handle.id,
          chapterNo: 1,
          title: 'x',
          content: 'x',
          files: { '../escape.txt': 'x' },
        }),
      ).rejects.toThrow(InkError)
    } finally {
      handle.close()
    }
  })

  it('保留策略只保留最近 5 份备份', async () => {
    const { root, projectId, handle } = project()
    try {
      for (let index = 0; index < 7; index += 1) {
        mkdirSync(join(root, 'backups', `old-${index}`), { recursive: true })
      }
      const service = new ArchiveService(root, handle.database)
      await service.archive({ projectId, chapterNo: 1, title: '一', content: '# 第1章\n\n正文。' })
      const backups = readdirSync(join(root, 'backups')).filter((name) => !name.startsWith('.'))
      expect(backups.length).toBeLessThanOrEqual(5)
    } finally {
      handle.close()
    }
  })

  it('覆盖已有章节、空路径/受保护路径与工具函数', async () => {
    const { root, projectId, handle } = project()
    try {
      const service = new ArchiveService(root, handle.database)
      await service.archive({ projectId, chapterNo: 1, title: '一', content: 'old' })
      const second = await service.archive({ projectId, chapterNo: 1, title: '一', content: 'new' })
      expect(second.idempotent).toBe(false)
      expect(readFileSync(join(root, 'chapters/chapter-001.md'), 'utf8')).toBe('new')
      await expect(
        service.archive({ projectId, chapterNo: 2, title: '二', content: 'x', files: { '': 'x' } }),
      ).rejects.toThrow(InkError)
      await expect(
        service.archive({
          projectId,
          chapterNo: 2,
          title: '二',
          content: 'x',
          files: { 'backups/x': 'x' },
        }),
      ).rejects.toThrow(InkError)
      expect(sha256('x')).toHaveLength(64)
      expect(fileSize(join(root, 'chapters/chapter-001.md'))).toBe(3)
    } finally {
      handle.close()
    }
  })

  it('partial 无备份目录时仍标记 P3；pending 空文件归 untouched', () => {
    const { root, projectId, handle } = project()
    try {
      handle.database.db
        .prepare(
          "INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at) VALUES (?, 20, '旧', 'new', 1, NULL, 'new', NULL)",
        )
        .run(projectId)
      mkdirSync(join(root, 'chapters'), { recursive: true })
      writeFileSync(join(root, 'chapters/chapter-020.md'), 'new')
      const records = [
        { type: 'tx.pending', txid: 'empty', at: new Date().toISOString(), files: [] },
        {
          type: 'tx.pending',
          txid: 'partial',
          at: new Date().toISOString(),
          projectId,
          chapterNo: 20,
          files: [
            { path: 'chapters/chapter-020.md', hash: sha256('new'), size: 3 },
            { path: 'summary/missing.yaml', hash: 'x', size: 1 },
          ],
        },
      ]
      writeFileSync(
        join(root, 'journal.jsonl'),
        records.map((record) => JSON.stringify(record)).join('\n'),
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.untouched).toContain('empty')
      expect(report.partial).toContain('partial')
      expect(
        (
          handle.database.db
            .prepare('SELECT status FROM chapter WHERE project_id = ? AND no = 20')
            .get(projectId) as { status: string }
        ).status,
      ).toBe('P3')
    } finally {
      handle.close()
    }
  })

  it('recover 处理无 files / 无 projectId / 无章节文件 / 标题回退', () => {
    const { root, projectId, handle } = project()
    try {
      const summaryOnly = 'summary/ch009.card.yaml'
      mkdirSync(join(root, 'summary'), { recursive: true })
      writeFileSync(join(root, summaryOnly), 'x')
      const noHeading = '正文没有标题。'
      mkdirSync(join(root, 'chapters'), { recursive: true })
      writeFileSync(join(root, 'chapters/chapter-010.md'), noHeading)
      const records = [
        { type: 'tx.pending', txid: 'no-files', at: new Date().toISOString() },
        {
          type: 'tx.pending',
          txid: 'summary-only',
          at: new Date().toISOString(),
          projectId,
          chapterNo: 9,
          files: [{ path: summaryOnly, hash: sha256('x'), size: 1 }],
        },
        {
          type: 'tx.pending',
          txid: 'no-heading',
          at: new Date().toISOString(),
          projectId,
          chapterNo: 10,
          files: [{ path: 'chapters/chapter-010.md', hash: sha256(noHeading), size: 8 }],
        },
        {
          type: 'tx.pending',
          txid: 'partial-no-project',
          at: new Date().toISOString(),
          chapterNo: 11,
          files: [{ path: 'chapters/chapter-011.md', hash: 'missing', size: 1 }],
        },
      ]
      writeFileSync(
        join(root, 'journal.jsonl'),
        records.map((record) => JSON.stringify(record)).join('\n'),
      )
      const report = new ArchiveService(root, handle.database).recover()
      expect(report.untouched).toContain('no-files')
      expect(report.complete).toContain('summary-only')
      expect(report.complete).toContain('no-heading')
      expect(report.untouched).toContain('partial-no-project')
      const chapter = handle.database.db
        .prepare('SELECT title, score FROM chapter WHERE project_id = ? AND no = 10')
        .get(projectId) as { title: string; score: number | null }
      expect(chapter.title).toBe('第10章')
      expect(chapter.score).toBeNull()
    } finally {
      handle.close()
    }
  })

  it('无 journal 文件时恢复为空', () => {
    const { root, handle } = project()
    try {
      rmSync(join(root, 'journal.jsonl'), { force: true })
      expect(new ArchiveService(root, handle.database).recover()).toEqual({
        complete: [],
        untouched: [],
        partial: [],
      })
    } finally {
      handle.close()
    }
  })
})
