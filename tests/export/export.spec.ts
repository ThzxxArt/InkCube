import { describe, expect, it } from 'vitest'
import { toInkProjectManifest, toMarkdown, toPlainText } from '@inkcube/export'
import type { ProjectSummary } from '@inkcube/contract'

const project: ProjectSummary = {
  id: 'p1',
  title: '雾港档案',
  genre: '悬疑',
  platform: 'fanqie',
  stylePack: 'cold-suspense',
  archivedChapters: 2,
  totalChapters: 120,
  averageScore: 128,
  updatedAt: '2026-12-03T09:00:00+08:00',
  rootPath: '/tmp/wugang',
}

const chapters = [
  { no: 1, title: '雾港来信', content: '雾把码头吃掉了。' },
  { no: 2, title: '西区的空船', content: '船在雾里消失。' },
]

describe('导出器', () => {
  it('Markdown 含标题、目录与章节', () => {
    const markdown = toMarkdown(project, chapters)
    expect(markdown).toContain('# 雾港档案')
    expect(markdown).toContain('## 第1章 雾港来信')
    expect(markdown).toContain('## 第2章 西区的空船')
  })

  it('纯文本按章合并', () => {
    expect(toPlainText(chapters)).toContain('第2章 西区的空船')
  })

  it('可关闭目录', () => {
    const markdown = toMarkdown(project, chapters, { includeToc: false })
    expect(markdown).not.toContain('## 目录')
    expect(markdown).toContain('## 第1章 雾港来信')
  })

  it('项目清单带版本', () => {
    const manifest = JSON.parse(toInkProjectManifest(project)) as { format: string }
    expect(manifest.format).toBe('inkcube/inkproject@1')
  })
})
