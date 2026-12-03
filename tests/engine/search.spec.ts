import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WorkspaceService, searchProject } from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  service.create({
    title: '检索样书',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 10,
    wordsMin: 10,
    wordsMax: 2000,
    budgetCents: 3000,
    rootPath: root,
  })
  service.saveDraft(root, 1, '# 第1章 雾\n\n雾把码头吃掉了。')
  service.saveDraft(root, 2, '# 第2章 船\n\n沈砚找到账本。')
  mkdirSync(join(root, 'outline'), { recursive: true })
  writeFileSync(join(root, 'outline/ch1.yaml'), 'plan: 沈砚前往码头\n', 'utf8')
  writeFileSync(join(root, 'outline/raw.txt'), '没有标题的设定文件\n', 'utf8')
  writeFileSync(join(root, 'outline/skip.bin'), '码头', 'utf8')
  writeFileSync(join(root, 'outline/README'), '无扩展名关键词\n', 'utf8')
  mkdirSync(join(root, 'outline/.staging'), { recursive: true })
  writeFileSync(join(root, 'outline/.staging/hidden.md'), '隐藏关键词', 'utf8')
  mkdirSync(join(root, 'outline/backups'), { recursive: true })
  writeFileSync(join(root, 'outline/backups/hidden.md'), '隐藏关键词', 'utf8')
  return { service, root }
}

describe('unified project search', () => {
  it('跨正文/设定检索，返回来源、标题、片段与排序', () => {
    const { service, root } = setup()
    try {
      const hits = searchProject(root, '码头')
      expect(hits.length).toBeGreaterThanOrEqual(2)
      expect(hits[0]?.source).toBe('chapters')
      expect(hits[0]?.title).toBe('第1章 雾')
      expect(hits[0]?.snippet).toContain('码头')
      expect(hits.some((hit) => hit.source === 'outline')).toBe(true)
      expect(hits.some((hit) => hit.path.endsWith('skip.bin'))).toBe(false)
      expect(hits[0]?.score).toBeGreaterThanOrEqual(hits[1]?.score ?? 0)
    } finally {
      service.closeAll()
    }
  })

  it('中文 bigram 近似、单字查询与无标题文件', () => {
    const { service, root } = setup()
    try {
      const fuzzy = searchProject(root, '沈砚账本')
      expect(fuzzy.some((hit) => hit.source === 'chapters')).toBe(true)
      const single = searchProject(root, '码')
      expect(single.length).toBeGreaterThan(0)
      const raw = searchProject(root, '设定文件')
      expect(raw.some((hit) => hit.path === 'outline/raw.txt')).toBe(true)
      expect(WorkspaceService.prototype.search).toBeTypeOf('function')
      expect(service.search(root, '沈砚', 1)).toHaveLength(1)
    } finally {
      service.closeAll()
    }
  })

  it('空查询、无结果、低覆盖、文件大小与缺失目录', () => {
    const { service, root } = setup()
    try {
      expect(searchProject(root, '   ')).toEqual([])
      expect(searchProject(root, '完全不存在的词')).toEqual([])
      expect(searchProject(root, '沈砚账本码头雾船')).toEqual([])
      expect(searchProject(root, '码头', { maxFileBytes: 5 })).toEqual([])
      expect(searchProject(root, '码头', { limit: 1 })).toHaveLength(1)
      expect(searchProject(join(root, 'missing'), '码头')).toEqual([])
    } finally {
      service.closeAll()
    }
  })

  it('标题命中、长片段省略、隐藏目录与无扩展名文件', () => {
    const { service, root } = setup()
    try {
      service.saveDraft(root, 3, `# 雾港\n\n${'前'.repeat(60)}码头${'后'.repeat(160)}`)
      const titleHit = searchProject(root, '雾').find(
        (hit) => hit.path === 'chapters/chapter-003.md',
      )
      expect(titleHit?.title).toBe('雾港')
      const snippetHit = searchProject(root, '码头').find(
        (hit) => hit.path === 'chapters/chapter-003.md',
      )
      expect(snippetHit?.snippet.startsWith('…')).toBe(true)
      expect(snippetHit?.snippet.endsWith('…')).toBe(true)
      expect(searchProject(root, '隐藏')).toEqual([])
      expect(searchProject(root, '无扩展名关键词')[0]?.path).toBe('outline/README')
    } finally {
      service.closeAll()
    }
  })
})
