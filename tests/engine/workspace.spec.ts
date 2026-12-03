import { join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { TraceService, WorkspaceService } from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

function workspace(): { service: WorkspaceService; root: string; shelf: string } {
  const base = tempProject()
  const root = join(base, 'book')
  const shelf = join(base, 'shelf.json')
  return { service: new WorkspaceService(shelf), root, shelf }
}

const input = (root: string) => ({
  title: '雾港档案',
  genre: '悬疑' as const,
  platform: 'fanqie' as const,
  stylePack: 'cold-suspense' as const,
  totalChapters: 120,
  wordsMin: 10,
  wordsMax: 2000,
  budgetCents: 3000,
  rootPath: root,
})

describe('workspace service', () => {
  it('创建、书架列表、打开与关闭', () => {
    const { service, root } = workspace()
    try {
      const summary = service.create(input(root))
      expect(summary.title).toBe('雾港档案')
      expect(service.list()).toHaveLength(1)
      expect(service.open(root).id).toBe(summary.id)
      service.close(root)
      expect(service.open(root).id).toBe(summary.id)
    } finally {
      service.closeAll()
    }
  })

  it('章节读取、草稿保存、状态与质量台', async () => {
    const { service, root } = workspace()
    try {
      const summary = service.create(input(root))
      const empty = service.readChapter(root, 1)
      expect(empty.text).toBe('')
      expect(empty.status).toBe('idle')
      const saved = service.saveDraft(root, 1, '# 第1章 雾\n\n雾把码头吃掉了。')
      expect(saved.wordCount).toBeGreaterThan(0)
      expect(saved.status).toBe('P3')
      expect(saved.contentHash).toHaveLength(64)
      expect(service.status(root, 1).text).toContain('雾把码头')
      const quality = service.quality(root)
      expect(quality[0]?.chapterNo).toBe(1)
      expect(quality[0]?.wordCount).toBe(saved.wordCount)
      const archived = await service.archive(root, 1, '雾', saved.text, 128)
      expect(archived.idempotent).toBe(false)
      expect(service.readChapter(root, 1).status).toBe('done')
      expect(service.list()[0]?.id).toBe(summary.id)
    } finally {
      service.closeAll()
    }
  })

  it('轨迹列表 / 事件 / 回放 / 分叉', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      const summary = service.open(root)
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      if (!handle) throw new Error('handle missing')
      const trace = new TraceService(handle.database)
      const run = trace.startRun({ projectId: summary.id, agentId: 'drafter', model: 'flash' })
      trace.appendRequest(run.id, { messages: [{ role: 'user', content: 'hi' }] })
      expect(service.runs(root)).toHaveLength(1)
      expect(service.events(root, run.id).length).toBeGreaterThan(0)
      expect(service.replay(root, run.id)).not.toBe(run.id)
      expect(service.fork(root, run.id, 1)).not.toBe(run.id)
      expect(() => service.replay(root, 'missing')).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('reviewDetail 从 review.yaml 解析维度', () => {
    const { service, root } = workspace()
    try {
      service.create(input(root))
      mkdirSync(join(root, 'reviews'), { recursive: true })
      writeFileSync(
        join(root, 'reviews/ch001.review.yaml'),
        `scores:
  R-W-01: { score: 15 }
  R-W-02: { score: 15 }
  R-W-03: { score: 15 }
  R-W-04: { score: 15 }
  R-W-05: { score: 15 }
  R-W-06: { score: 15 }
  R-W-07: { score: 10 }
  R-W-08: { score: 8 }
  R-W-09: { score: 10 }
  R-W-10: { score: 6 }
  R-W-11: { score: 6 }
  R-W-12: { score: 5 }
  R-W-13: { score: 6 }
  R-W-14: { score: 5 }
  R-W-15: { score: 4 }
`,
        'utf8',
      )
      const detail = service.reviewDetail(root, 1)
      expect(detail?.total).toBe(150)
      expect(detail?.groupA).toBe(90)
      expect(service.reviewDetail(root, 2)).toBeNull()
      writeFileSync(join(root, 'reviews/ch002.review.yaml'), 'bad: [', 'utf8')
      expect(service.reviewDetail(root, 2)).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('非法书架 JSON / 不存在项目 / 未打开访问', () => {
    const { service, root, shelf } = workspace()
    writeFileSync(shelf, 'not-json', 'utf8')
    expect(service.list()).toEqual([])
    writeFileSync(shelf, '{}', 'utf8')
    expect(service.list()).toEqual([])
    expect(() => service.open(root)).toThrow(InkError)
    expect(() => service.readChapter(root, 1)).toThrow(InkError)
    expect(() => service.close(root)).not.toThrow()
  })

  it('书架损坏条目被跳过，rootFor/openByProjectId 可用', () => {
    const { service, root, shelf } = workspace()
    writeFileSync(shelf, JSON.stringify([join(root, 'missing')]), 'utf8')
    expect(service.list()).toEqual([])
    const summary = service.create(input(root))
    expect(service.rootFor(summary.id)).toBe(root)
    expect(service.openByProjectId(summary.id)).toBe(root)
    expect(() => service.openByProjectId('missing')).toThrow(InkError)
    const saved = service.saveDraft(root, 2, '没有标题的正文')
    expect(saved.title).toBe('第2章')
    service.closeAll()
  })
})
