import { createHash } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { WorkspaceService, readProjectExport } from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

const input = (root: string) => ({
  title: '导出样书',
  genre: '悬疑' as const,
  platform: 'fanqie' as const,
  stylePack: 'cold-suspense' as const,
  totalChapters: 10,
  wordsMin: 10,
  wordsMax: 2000,
  budgetCents: 3000,
  rootPath: root,
})

describe('project export snapshot', () => {
  it('读取项目元信息与按章排序的正文', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create(input(root))
      service.saveDraft(root, 2, '# 第2章 回声\n\n第二段。')
      service.saveDraft(root, 1, '# 第1章 雾\n\n第一段。')
      const data = readProjectExport(root)
      expect(data.project.title).toBe('导出样书')
      expect(data.settings).toMatchObject({ wordsMin: 10, wordsMax: 2000, minScore: 120 })
      expect(data.chapters.map((chapter) => chapter.no)).toEqual([1, 2])
      expect(data.chapters[0]?.content).toContain('第一段')
      expect(data.chapters[1]?.title).toBe('回声')
    } finally {
      service.closeAll()
    }
  })

  it('content_hash 为空时导出已有正文，缺文件章节仍为空', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      const project = service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n正文。')
      const database = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)?.database
      database?.db
        .prepare('UPDATE chapter SET content_hash = NULL WHERE project_id = ? AND no = 1')
        .run(project.id)
      expect(readProjectExport(root).chapters[0]?.content).toContain('正文')

      database?.db
        .prepare(
          `INSERT INTO chapter
           (project_id, no, title, status, word_count, score, content_hash, archived_at)
           VALUES (?, 2, '空章', 'idle', 0, NULL, NULL, NULL)`,
        )
        .run(project.id)
      expect(readProjectExport(root).chapters.map((chapter) => chapter.no)).toEqual([1])

      // 文件存在但只有标题、没有正文时也不进入导出（无 content_hash 分支）。
      writeFileSync(join(root, 'chapters/chapter-002.md'), '# 第2章 空章\n\n', 'utf8')
      expect(readProjectExport(root).chapters.map((chapter) => chapter.no)).toEqual([1])

      // 有 content_hash 但正文只有标题时同样跳过。
      const raw = '# 第1章 雾\n\n'
      writeFileSync(join(root, 'chapters/chapter-001.md'), raw, 'utf8')
      database?.db
        .prepare('UPDATE chapter SET content_hash = ? WHERE project_id = ? AND no = 1')
        .run(createHash('sha256').update(raw).digest('hex'), project.id)
      expect(readProjectExport(root).chapters).toEqual([])
    } finally {
      service.closeAll()
    }
  })

  it('正文文件缺失或 hash 不一致时明确失败；项目不存在时报错', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n正文。')
      const chapterPath = join(root, 'chapters/chapter-001.md')
      writeFileSync(chapterPath, '# 第1章 雾\n\n被篡改。', 'utf8')
      expect(() => readProjectExport(root)).toThrow(InkError)
      rmSync(chapterPath)
      expect(() => readProjectExport(root)).toThrow(InkError)
      expect(() => readProjectExport(join(base, 'missing'))).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })
})
