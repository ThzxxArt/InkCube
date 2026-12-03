import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { WorkspaceService, readProjectExport } from '@inkcube/engine'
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

  it('正文文件缺失时返回空串；项目不存在时报错', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create(input(root))
      service.saveDraft(root, 1, '# 第1章 雾\n\n正文。')
      rmSync(join(root, 'chapters/chapter-001.md'))
      const data = readProjectExport(root)
      expect(data.chapters[0]?.content).toBe('')
      expect(() => readProjectExport(join(base, 'missing'))).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })
})
