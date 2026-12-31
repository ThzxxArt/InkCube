import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  ChapterStageService,
  TraceService,
  WorkspaceService,
  estimateTokens,
  splitManuscript,
  type StageModel,
} from '@inkcube/engine'
import { openDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

const quote = '雾把码头吃掉了，连灯都只剩一团黄。'
const draft = `# 第1章 雾\n\n${quote}\n\n沈砚想要找到账本，却听见身后有人喊他。\n\n账本最后一页写着他自己的名字，竟然是他自己。`

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  const project = service.create({
    title: '审查回归',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 10,
    wordsMin: 10,
    wordsMax: 2000,
    budgetCents: 3000,
    rootPath: root,
  })
  return { base, root, service, project }
}

describe('engine v0.1.73 hardening', () => {
  it('submitStage 不能绕过 done 重开与回退原因校验', async () => {
    const { root, service } = setup()
    try {
      service.saveDraft(root, 1, draft)
      service.saveReview(root, 1, {
        subjectHash: service.readChapter(root, 1).contentHash ?? '',
        scores: {},
        issues: [],
        proofs: [],
      })
      service.markStage(root, 1, 'P4')
      service.markStage(root, 1, 'done')
      await expect(
        Promise.resolve().then(() => service.submitStage(root, 1, 'P3', draft)),
      ).rejects.toThrow(InkError)
      service.saveDraft(root, 2, draft)
      service.markStage(root, 2, 'P4')
      expect(() => service.submitStage(root, 2, 'P0', draft)).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('revise 轮次清理同时删除 .bak，手工 saveDraft 清空旧轮次而不丢 P5 累计', () => {
    const { root, service } = setup()
    try {
      service.saveDraft(root, 1, draft)
      service.incrementManualRevisionRound(root, 1)
      service.incrementManualRevisionRound(root, 1)
      expect(service.revisionRoundStats(root, 1).manual).toBe(2)
      // kind=revise 保留累计轮次。
      service.saveDraft(root, 1, `${draft}\n\n修订。`, 'agent:drafter', 'revise')
      expect(service.revisionRoundStats(root, 1).manual).toBe(2)
      // 手工改稿清空轮次与 .bak。
      service.saveDraft(root, 1, `${draft}\n\n手工改稿。`)
      expect(service.revisionRoundStats(root, 1)).toEqual({ manual: 0, auto: 0, total: 0 })
      service.incrementManualRevisionRound(root, 1)
      service.incrementManualRevisionRound(root, 1)
      expect(readFileSync(join(root, 'state', 'revise-001.json.bak'), 'utf8')).toContain(
        'manualRounds',
      )
      service.markStage(root, 1, 'P4')
      service.transitionStage(root, 1, 'P3', '重开')
      expect(service.revisionRoundStats(root, 1)).toEqual({ manual: 0, auto: 0, total: 0 })
    } finally {
      service.closeAll()
    }
  })

  it('qualityReport 逾期判断按下一待写章而非已归档数量', async () => {
    const { root, service } = setup()
    try {
      for (const chapterNo of [1, 2, 3]) service.saveDraft(root, chapterNo, draft)
      await service.archive(root, 1, '雾一', draft, 120)
      await service.archive(root, 3, '雾三', draft, 120)
      service.saveForeshadow(root, {
        code: 'FS-001',
        title: '到期伏笔',
        state: 'planted',
        plantedChapter: 1,
        plannedPayoff: 2,
      })
      expect(service.nextChapterNo(root)).toBe(2)
      expect(service.qualityReport(root)).not.toContain('FS-001')
    } finally {
      service.closeAll()
    }
  })

  it('G-C / G-B 挂起时人工阶段入口在模型调用前拒绝', async () => {
    const { root, service, project } = setup()
    try {
      service.saveDraft(root, 1, draft)
      service.markStage(root, 1, 'P4')
      mkdirSync(join(root, 'state'), { recursive: true })
      writeFileSync(
        join(root, 'state', 'checkpoint.yaml'),
        'schema: inkcube/checkpoint@1\nchapterNo: 1\narchivedChapters: 1\ncreatedAt: "2026-12-27T00:00:00.000Z"\n',
        'utf8',
      )
      let calls = 0
      const model: StageModel = {
        async complete() {
          calls += 1
          return { text: '{}', costCents: 1 }
        },
      }
      const stages = new ChapterStageService(service)
      await expect(stages.review(root, project, 1, model)).rejects.toThrow(/G-C/)
      expect(calls).toBe(0)
      service.passCheckpoint(root, '测试通过')
      service.markStage(root, 2, 'P0')
      writeFileSync(
        join(root, 'outline', 'blueprint.yaml'),
        'schema: inkcube/blueprint@1\nprojectId: test\n',
        'utf8',
      )
      await expect(stages.worldPlan(root, project, 2, model)).rejects.toThrow(/G-B/)
      expect(calls).toBe(0)
    } finally {
      service.closeAll()
    }
  })

  it('Trace 请求 hash 不依赖 JSON 键顺序', () => {
    const database = openDatabase()
    try {
      const trace = new TraceService(database)
      const run = trace.startRun({ agentId: 'drafter', model: 'm' })
      trace.appendRequest(run.id, {
        messages: [{ role: 'user', content: 'hi' }],
        model: 'm',
        purpose: 'draft',
        context_meta: {},
      })
      expect(() => trace.assertInvariant(run.id)).not.toThrow()
    } finally {
      database.close()
    }
  })

  it('导入切分统一标题截断/章数/正文长度上限', () => {
    expect(
      splitManuscript(`# 第1章 ${'标'.repeat(300)}\n\n正文`, { headingPattern: /^# .+$/u })[0]
        ?.title,
    ).toHaveLength(200)
    const many = Array.from({ length: 2001 }, (_, index) => `# 第${index + 1}章 标题\n正文`).join(
      '\n',
    )
    expect(() => splitManuscript(many)).toThrow(InkError)
    expect(() => splitManuscript('字'.repeat(5_000_001))).toThrow(InkError)
  })

  it('规则包 codes.exempt 覆盖豁免策略，静态默认不再写死', () => {
    const base = tempProject()
    const resources = join(base, 'resources')
    mkdirSync(join(resources, 'rulepacks'), { recursive: true })
    writeFileSync(
      join(resources, 'rulepacks', 'zh-base.rulepack.yaml'),
      [
        'schema: inkcube/rulepack@1',
        'id: custom-exempt',
        'version: 1.0.0',
        'codes:',
        '  R-C-02: { owner: continuity, exempt: true }',
        '  R-X-04: { owner: compliance, exempt: false }',
        '',
      ].join('\n'),
      'utf8',
    )
    const root = join(base, 'book')
    const service = new WorkspaceService(join(base, 'shelf.json'), { resourcesDir: resources })
    try {
      service.create({
        title: '豁免策略',
        genre: '悬疑',
        platform: 'fanqie',
        stylePack: 'cold-suspense',
        totalChapters: 5,
        wordsMin: 10,
        wordsMax: 2000,
        budgetCents: 1000,
        rootPath: root,
      })
      expect(
        service.saveExemption(root, {
          chapterNo: 1,
          code: 'R-C-02',
          reason: '剧情需要回忆中的角色出场',
        }).code,
      ).toBe('R-C-02')
      expect(() =>
        service.saveExemption(root, {
          chapterNo: 1,
          code: 'R-X-04',
          reason: '剧情需要的联系方式展示',
        }),
      ).toThrow(/不允许豁免/)
    } finally {
      service.closeAll()
    }
  })

  it('estimateTokens 将中文标点/全角符号按保守 token 计', () => {
    expect(estimateTokens('，，，，')).toBe(4)
    expect(estimateTokens('“你好。”')).toBe(5)
  })
})
