import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ArchiveService, PipelineEngine, ProjectService } from '@inkcube/engine'
import type { GateContext } from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

describe('pipeline integration', () => {
  it('evaluateChapter 更新 blockingCount', () => {
    const engine = new PipelineEngine()
    const context: GateContext = {
      stage: 'P3',
      chapterNo: 1,
      projectId: 'p1',
      text: '# 第1章 标题\n\n**粗体**',
    }
    const report = engine.evaluateChapter(context)
    expect(report.pass).toBe(false)
    expect(engine.status('p1', 1).blockingCount).toBeGreaterThan(0)
  })

  it('archive 委托七步事务并更新 done', async () => {
    const root = join(tempProject(), 'book')
    const project = new ProjectService().create({
      title: '书',
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'cold-suspense',
      totalChapters: 10,
      wordsMin: 10,
      wordsMax: 100,
      budgetCents: 100,
      rootPath: root,
    })
    try {
      const service = new ArchiveService(root, project.database)
      const engine = new PipelineEngine([], { archive: service })
      const receipt = await engine.archive({
        projectId: project.id,
        chapterNo: 1,
        title: '一',
        content: '# 第1章\n\n正文。',
      })
      expect(receipt.idempotent).toBe(false)
      expect(engine.status(project.id, 1).stage).toBe('done')
    } finally {
      project.close()
    }
  })
})
