import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { WorkspaceService } from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  service.create({
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 20,
    wordsMin: 10,
    wordsMax: 2000,
    budgetCents: 3000,
    rootPath: root,
  })
  return { service, root }
}

function draft(chapterNo: number): string {
  return `# 第${chapterNo}章 雾\n\n雾把码头吃掉了，连灯都只剩一团黄。`
}

async function archive(service: WorkspaceService, root: string, chapterNo: number): Promise<void> {
  service.saveDraft(root, chapterNo, draft(chapterNo))
  await service.archive(root, chapterNo, '雾', draft(chapterNo), 128)
}

describe('G-C archive checkpoint', () => {
  it('默认每 10 章挂起，通过后才允许继续', async () => {
    const { service, root } = setup()
    try {
      expect(service.checkpointSettings(root)).toEqual({ enabled: true, every: 10 })
      for (let chapterNo = 1; chapterNo <= 9; chapterNo += 1) {
        await archive(service, root, chapterNo)
      }
      expect(service.checkpointStatus(root).pending).toBe(false)

      await archive(service, root, 10)
      const pending = service.checkpointStatus(root)
      expect(pending).toMatchObject({
        pending: true,
        chapterNo: 10,
        archivedChapters: 10,
        enabled: true,
        every: 10,
      })
      expect(() => service.submitStage(root, 11, 'P4', draft(11))).toThrow(InkError)
      expect(() => service.transitionStage(root, 11, 'P0')).toThrow(InkError)
      await expect(archive(service, root, 11)).rejects.toThrow(InkError)

      service.saveSummary(
        root,
        10,
        { 主线推进: '沈砚拿到账本', 钩子: '最后一页写着自己的名字' },
        { nextChapter: 11, openThreads: ['账本名字'] },
      )
      const sample = service.checkpointSample(root, 10)
      expect(sample).toMatchObject({
        chapterNo: 10,
        status: 'done',
        score: 128,
        summary: { 主线推进: '沈砚拿到账本' },
        handoff: { nextChapter: 11 },
      })
      expect(sample.wordCount).toBeGreaterThan(0)
      expect(sample.gate).toBeNull()
      const bare = service.checkpointSample(root, 1)
      expect(bare.summary).toBeNull()
      expect(bare.handoff).toBeNull()

      const passed = service.passCheckpoint(root, '抽查第 10 章，摘要与账本一致')
      expect(passed.pending).toBe(false)
      expect(passed.passedAt).toBeTruthy()
      expect(passed.note).toContain('抽查')
      expect(service.passCheckpoint(root).pending).toBe(false)

      await archive(service, root, 11)
      expect(service.checkpointStatus(root).pending).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('关闭 G-C 后不挂起，非法间隔被拒绝', async () => {
    const { service, root } = setup()
    try {
      service.saveCheckpointSettings(root, { enabled: false, every: 2 })
      await archive(service, root, 1)
      await archive(service, root, 2)
      expect(service.checkpointStatus(root).pending).toBe(false)

      service.saveCheckpointSettings(root, { enabled: true, every: 2 })
      await archive(service, root, 3)
      expect(service.checkpointStatus(root).pending).toBe(false)
      await archive(service, root, 4)
      expect(service.checkpointStatus(root)).toMatchObject({
        pending: true,
        chapterNo: 4,
        archivedChapters: 4,
        every: 2,
      })

      expect(() => service.saveCheckpointSettings(root, { enabled: true, every: 0 })).toThrow(
        InkError,
      )
      expect(() => service.saveCheckpointSettings(root, { enabled: true, every: 101 })).toThrow(
        InkError,
      )
    } finally {
      service.closeAll()
    }
  })
})
