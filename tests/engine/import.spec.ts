import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { WorkspaceService, splitManuscript } from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

const input = (root: string) => ({
  title: '导入样书',
  genre: '悬疑' as const,
  platform: 'fanqie' as const,
  stylePack: 'cold-suspense' as const,
  totalChapters: 10,
  wordsMin: 10,
  wordsMax: 2000,
  budgetCents: 3000,
  rootPath: root,
})

describe('existing manuscript import', () => {
  it('混合章标题切分并保留前言', () => {
    const text = [
      '这是一段前言。',
      '',
      '第一章 雾',
      '第一章正文。',
      '',
      '第2章 船',
      '第二章正文。',
      '',
      '楔子',
      '楔子正文。',
      '',
      '番外 后日谈',
      '番外正文。',
    ].join('\n')
    const chapters = splitManuscript(text)
    expect(chapters.map((chapter) => chapter.title)).toEqual([
      '前言',
      '第一章 雾',
      '第2章 船',
      '楔子',
      '番外 后日谈',
    ])
    expect(chapters[1]?.content).toBe('第一章正文。')
    expect(chapters[2]?.startLine).toBe(6)
    expect(chapters[1]?.chars).toBeGreaterThan(0)
  })

  it('无标题、空稿、关闭前言与自定义正则', () => {
    expect(splitManuscript('   ')).toEqual([])
    expect(splitManuscript('只有正文').map((chapter) => chapter.title)).toEqual(['正文'])
    expect(
      splitManuscript('序言\n\n第一章 雾\n正文', { includePreamble: false }).map(
        (chapter) => chapter.title,
      ),
    ).toEqual(['第一章 雾'])
    expect(
      splitManuscript('Chapter 1\nA\n\nChapter 2\nB', {
        headingPattern: /^Chapter\s+\d+$/u,
      }).map((chapter) => chapter.title),
    ).toEqual(['Chapter 1', 'Chapter 2'])
  })

  it('Markdown 一级标题可被识别，字数使用统一口径', () => {
    const chapters = splitManuscript('# 第1章 雾\n\n**正文**一。\n\n## 第2章 船\n\n正文二。')
    expect(chapters.map((chapter) => chapter.title)).toEqual(['第1章 雾', '第2章 船'])
    expect(chapters[0]?.chars).toBe(4)
    expect(chapters[1]?.chars).toBe(4)
  })

  it('CRLF 归一化', () => {
    const chapters = splitManuscript('第一章 雾\r\n甲\r\n\r\n第二章 船\r\n乙')
    expect(chapters).toHaveLength(2)
    expect(chapters[0]?.content).toBe('甲')
  })

  it('导入正文清洗 Markdown 标签与分割线', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create(input(root))
      service.importChapters(
        root,
        [
          {
            title: '第一章 雾',
            content: '**粗体**第一场。\n\n***\n\n## 小标题\n\n第二场。',
            startLine: 1,
            chars: 20,
          },
        ],
        'legacy.md',
      )
      const text = service.readChapter(root, 1).text
      expect(text).toContain('粗体')
      expect(text).toContain('……')
      expect(text).not.toContain('***')
      expect(text).not.toContain('**')
      expect(text).not.toContain('##')
    } finally {
      service.closeAll()
    }
  })

  it('导入落盘为 P3、human:import，并写待复核账本', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create(input(root))
      const snapshots = service.importChapters(
        root,
        [
          { title: '第一章 雾', content: '导入正文一。', startLine: 1, chars: 5 },
          { title: '第2章 船', content: '导入正文二。', startLine: 3, chars: 5 },
          { title: '正文', content: '无章号标题。', startLine: 5, chars: 5 },
          { title: '', content: '空标题。', startLine: 7, chars: 4 },
        ],
        'legacy.txt',
      )
      expect(snapshots).toHaveLength(4)
      expect(snapshots[2]?.title).toBe('正文')
      expect(snapshots[3]?.title).toBe('第4章')
      expect(snapshots[0]?.status).toBe('P3')
      expect(service.readChapter(root, 1).title).toBe('雾')
      expect(service.readChapter(root, 1).text).toContain('# 第1章 雾')
      expect(service.readChapter(root, 1).text).not.toContain('# 第一章')
      expect(service.readChapter(root, 3).text).toContain('# 第3章 正文')
      expect(service.readChapter(root, 2).text).toContain('导入正文二')
      expect(readFileSync(join(root, 'ledger/entities.yaml'), 'utf8')).toContain(
        'inkcube/ledger-entities@1',
      )
      expect(readFileSync(join(root, 'state/ledger.yaml'), 'utf8')).toContain(
        'inkcube/ledger-mirror@1',
      )
      const report = service.submitStage(root, 1, 'P3')
      expect(report.blocking.some((finding) => finding.code === 'R-F-08')).toBe(false)
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      const actors = handle?.database.db
        .prepare('SELECT actor FROM revision ORDER BY rowid')
        .all() as Array<{ actor: string }>
      expect(actors.every((row) => row.actor === 'human:import')).toBe(true)
      const state = JSON.parse(readFileSync(join(root, 'state/import.json'), 'utf8')) as {
        needsReview: boolean
        source: string
      }
      expect(state.needsReview).toBe(true)
      expect(state.source).toBe('legacy.txt')
      expect(readFileSync(join(root, 'ledger/import-pending.yaml'), 'utf8')).toContain(
        'needsReview: true',
      )
    } finally {
      service.closeAll()
    }
  })

  it('导入中途失败后重试续传，不重复已有章节', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create(input(root))
      const chapters = [
        { title: '第一章 雾', content: '第一段。', startLine: 1, chars: 4 },
        { title: '第二章 灯', content: '第二段。', startLine: 3, chars: 4 },
      ]
      const original = service.saveDraft.bind(service)
      let calls = 0
      const patch = service as unknown as { saveDraft: typeof service.saveDraft }
      patch.saveDraft = (...args) => {
        calls += 1
        if (calls === 2) throw new Error('模拟磁盘写入失败')
        return original(...args)
      }
      expect(() => service.importChapters(root, chapters)).toThrow('模拟磁盘写入失败')
      patch.saveDraft = original

      const imported = service.importChapters(root, chapters)
      expect(imported.map((chapter) => chapter.chapterNo)).toEqual([1, 2])
      expect(service.readChapter(root, 1).text).toContain('第一段')
      expect(service.readChapter(root, 2).text).toContain('第二段')
      expect(service.readChapter(root, 3).text).toBe('')
      const state = JSON.parse(readFileSync(join(root, 'state/import.json'), 'utf8')) as {
        status: string
        imported: number
      }
      expect(state).toMatchObject({ status: 'complete', imported: 2 })
    } finally {
      service.closeAll()
    }
  })

  it('导入到已有项目时追加在最后一章之后，不覆盖旧稿', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create(input(root))
      service.importChapters(root, [
        { title: '第一章 雾', content: '旧稿一。', startLine: 1, chars: 4 },
        { title: '第二章 灯', content: '旧稿二。', startLine: 3, chars: 4 },
      ])
      const added = service.importChapters(root, [
        { title: '第三章 船', content: '新稿三。', startLine: 1, chars: 4 },
      ])
      expect(added).toHaveLength(1)
      expect(added[0]?.chapterNo).toBe(3)
      expect(service.readChapter(root, 1).text).toContain('旧稿一')
      expect(service.readChapter(root, 3).text).toContain('新稿三')
    } finally {
      service.closeAll()
    }
  })

  it('空章节列表拒绝导入', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create(input(root))
      expect(() => service.importChapters(root, [])).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })
})
