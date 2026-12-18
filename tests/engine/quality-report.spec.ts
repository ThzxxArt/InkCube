import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WorkspaceService, buildQualityReport } from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

const project = { title: '审稿样书', genre: '悬疑', platform: 'fanqie' }

describe('quality report', () => {
  it('汇总逐章得分、issue 与伏笔逾期', () => {
    const markdown = buildQualityReport({
      project,
      generatedAt: '2026-12-03T00:00:00.000Z',
      minScore: 120,
      rows: [
        {
          chapterNo: 1,
          title: '雾',
          status: 'done',
          wordCount: 3000,
          score: 130,
          blockingCount: 0,
          manualRounds: 2,
          autoRounds: 1,
          costCents: 37,
        },
        {
          chapterNo: 2,
          title: '船',
          status: 'P3',
          wordCount: 2800,
          score: 110,
          blockingCount: 2,
          costCents: 5,
        },
      ],
      details: {
        1: {
          chapterNo: 1,
          total: 130,
          groupA: 78,
          groupB: 38,
          groupC: 14,
          machineTotal: 26,
          dimensions: {},
        },
        2: null,
      },
      issues: [{ chapterNo: 2, code: 'R-P-01', severity: 'blocking', message: '章末钩子不足' }],
      overdue: [{ id: 'FS-004', title: '账本名字', dueChapter: 4, currentChapter: 6 }],
    })
    expect(markdown).toContain('# 《审稿样书》审稿报告')
    expect(markdown).toContain('| 1 | 雾 | done | 3000 | 130 | 78 | 38 | 14 | 0 | 2/1 | 37 |')
    expect(markdown).toContain('修订轮次：人工 2 / 自动 1')
    expect(markdown).toContain('累计成本：42 分（约 ¥0.42）')
    expect(markdown).toContain('R-P-01')
    expect(markdown).toContain('FS-004')
    expect(markdown).toContain('低于 120 分的章节：第 2 章')
    expect(markdown).toContain('1 条 issue')
  })

  it('空章节与无 issue 时输出“无”', () => {
    const markdown = buildQualityReport({ project, rows: [], details: {} })
    expect(markdown).toContain('平均分：—')
    expect(markdown).toContain('无。')
    expect(markdown).toContain('全部已评分章节达到 120 分')
  })

  it('仅有逾期伏笔时结论必须提示逾期，不能宣称全部通过', () => {
    const markdown = buildQualityReport({
      project,
      rows: [
        {
          chapterNo: 1,
          title: '雾',
          status: 'done',
          wordCount: 2000,
          score: 130,
          blockingCount: 0,
        },
      ],
      details: { 1: null },
      overdue: [{ id: 'FS-001', title: '船票', dueChapter: 1, currentChapter: 2 }],
    })
    expect(markdown).toContain('仍有 1 条逾期伏笔待回收、推进或明确放弃。')
    expect(markdown).not.toContain('且无未解决 issue。')
  })

  it('workspace 读取 review YAML 中的 issue 生成报告', () => {
    const base = tempProject()
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'))
    try {
      service.create({
        title: '审稿样书',
        genre: '悬疑',
        platform: 'fanqie',
        stylePack: 'cold-suspense',
        totalChapters: 10,
        wordsMin: 10,
        wordsMax: 2000,
        budgetCents: 3000,
        rootPath: root,
      })
      service.saveDraft(root, 1, '# 第1章 雾\n\n正文。')
      service.saveReview(root, 1, {
        schema: 'inkcube/review@1',
        scores: { 'R-W-01': 12 },
        issues: [{ code: 'R-P-01', severity: 'blocking', message: '钩子不足' }],
      })
      service.saveDraft(root, 2, '# 第2章 船\n\n正文。')
      service.saveDraft(root, 3, '# 第3章 岸\n\n正文。')
      service.saveReview(root, 3, {
        schema: 'inkcube/review@1',
        scores: { 'R-W-01': 10 },
        issues: [null, {}],
      })
      const markdown = service.qualityReport(root)
      expect(markdown).toContain('钩子不足')
      expect(markdown).toContain('R-X-00')
      expect(markdown).toContain('| 1 | 雾 |')
    } finally {
      service.closeAll()
    }
  })
})
