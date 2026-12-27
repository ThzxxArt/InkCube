import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { CostService, NightRunService } from '@inkcube/engine'
import { openDatabase } from '@inkcube/store'

function setup(projectCents = 100): {
  night: NightRunService
  cost: CostService
  close: () => void
} {
  const database = openDatabase()
  const cost = new CostService(database, { projectCents, chapterCents: 100, dayCents: 100 })
  return { night: new NightRunService(cost), cost, close: () => database.close() }
}

const options = {
  chapters: 3,
  budgetCents: 30,
  minScore: 120,
  autoRevise: false,
  onError: 'pause' as const,
}

describe('night run', () => {
  it('按章跑完并记录成本', async () => {
    const { night, cost, close } = setup()
    try {
      const report = await night.run(options, async () => ({
        score: 130,
        words: 3000,
        rejected: 0,
        costCents: 5,
      }))
      expect(report.completed).toBe(3)
      expect(report.costCents).toBe(15)
      expect(report.records).toHaveLength(3)
      expect(cost.usage().spentCents).toBe(15)
    } finally {
      close()
    }
  })

  it('低分按策略暂停 / 跳过，自动修订最多一次', async () => {
    const { night, close } = setup()
    try {
      const paused = await night.run({ ...options, chapters: 2 }, async () => ({
        score: 100,
        words: 100,
        rejected: 1,
        costCents: 1,
      }))
      expect(paused.paused).toBe(true)
      expect(paused.error).toContain('第 1 章未通过质量/门控')
      expect(paused.records.at(-1)?.status).toBe('paused')

      const attempts: number[] = []
      const skipped = await night.run(
        { ...options, chapters: 2, autoRevise: true, onError: 'skip' },
        async (_no, attempt) => {
          attempts.push(attempt)
          return { score: attempt === 1 ? 100 : 130, words: 100, rejected: 0, costCents: 1 }
        },
      )
      expect(attempts).toContain(2)
      expect(skipped.skipped).toBe(0)
    } finally {
      close()
    }
  })

  it('自动修订轮数可配置：0 轮只跑一次，1 轮允许第二次尝试', async () => {
    const { night, close } = setup()
    try {
      const zero: number[] = []
      await night.run(
        { ...options, chapters: 1, autoRevise: true, maxReviseRounds: 0, onError: 'skip' },
        async (_no, attempt) => {
          zero.push(attempt)
          return { score: 100, words: 100, rejected: 1, costCents: 1 }
        },
      )
      expect(zero).toEqual([1])

      const one: number[] = []
      await night.run(
        { ...options, chapters: 1, autoRevise: true, maxReviseRounds: 1, onError: 'skip' },
        async (_no, attempt) => {
          one.push(attempt)
          return { score: attempt === 1 ? 100 : 130, words: 100, rejected: 0, costCents: 1 }
        },
      )
      expect(one).toEqual([1, 2])
    } finally {
      close()
    }
  })

  it('分数达标但同一组阻断连续出现时停止空转，并记录诊断', async () => {
    const { night, close } = setup()
    try {
      const attempts: number[] = []
      const report = await night.run(
        { ...options, chapters: 1, autoRevise: true, maxReviseRounds: 4, onError: 'skip' },
        async (_no, attempt) => {
          attempts.push(attempt)
          return {
            score: 132,
            words: 2600,
            rejected: 1,
            costCents: 1,
            scorePassed: true,
            gatePass: false,
            blockingCodes: ['R-W-14'],
          }
        },
      )
      expect(attempts).toEqual([1, 2])
      expect(report.records[0]).toMatchObject({
        status: 'skipped',
        score: 132,
        scorePassed: true,
        blockingCodes: ['R-W-14'],
        attempts: 2,
      })
    } finally {
      close()
    }
  })

  it('前置门控连续同一组阻断时停止空转', async () => {
    const { night, close } = setup()
    try {
      const attempts: number[] = []
      const report = await night.run(
        { ...options, chapters: 1, autoRevise: true, maxReviseRounds: 4, onError: 'skip' },
        async (_no, attempt) => {
          attempts.push(attempt)
          return {
            score: 0,
            words: 900,
            rejected: 1,
            costCents: 1,
            scorePassed: false,
            scoreAvailable: false,
            gatePass: false,
            blockingCodes: ['R-W-14'],
          }
        },
      )
      expect(attempts).toEqual([1, 2])
      expect(report.records[0]).toMatchObject({
        status: 'skipped',
        scoreAvailable: false,
        blockingCodes: ['R-W-14'],
        attempts: 2,
      })
    } finally {
      close()
    }
  })

  it('异常章节按实际累计成本结算，而不是固定 0', async () => {
    const { night, cost, close } = setup()
    try {
      let spent = 0
      const report = await night.run(
        { ...options, chapters: 1, onError: 'skip', costForChapter: () => spent },
        async () => {
          spent = 7
          throw new Error('boom')
        },
      )
      expect(report.costCents).toBe(7)
      expect(report.records[0]?.costCents).toBe(7)
      expect(cost.usage().spentCents).toBe(7)
    } finally {
      close()
    }
  })

  it('成功章节取流水结果与实测成本的较大者', async () => {
    const { night, cost, close } = setup()
    try {
      let spent = 0
      const report = await night.run(
        { ...options, chapters: 1, costForChapter: () => spent },
        async () => {
          spent = 9
          return { score: 130, words: 100, rejected: 0, costCents: 5 }
        },
      )
      expect(report.costCents).toBe(9)
      expect(report.records[0]?.costCents).toBe(9)
      expect(cost.usage().spentCents).toBe(9)
    } finally {
      close()
    }
  })

  it('外部暂停条件在章节完成后生效并记录原因', async () => {
    const { night, close } = setup()
    try {
      let completed = 0
      const report = await night.run(
        {
          ...options,
          shouldPause: () => completed >= 1,
          externalPauseReason: () => (completed >= 1 ? 'checkpoint' : undefined),
        },
        async () => {
          completed += 1
          return { score: 130, words: 100, rejected: 0, costCents: 5 }
        },
      )
      expect(report.completed).toBe(1)
      expect(report.paused).toBe(true)
      expect(report.pauseReason).toBe('checkpoint')
      expect(report.records).toHaveLength(1)

      let secondCompleted = 0
      const generic = await night.run(
        { ...options, shouldPause: () => secondCompleted >= 1 },
        async () => {
          secondCompleted += 1
          return { score: 130, words: 100, rejected: 0, costCents: 5 }
        },
      )
      expect(generic.paused).toBe(true)
      expect(generic.pauseReason).toBe('external')
    } finally {
      close()
    }
  })

  it('人工闸门 / 预算耗尽 / 中止即使 onError=skip 也立即挂起', async () => {
    const { night, close } = setup()
    try {
      const runFailing = async (error: unknown) => {
        const calls: number[] = []
        const report = await night.run({ ...options, chapters: 3, onError: 'skip' }, async (no) => {
          calls.push(no)
          throw error
        })
        return { report, calls }
      }
      const gate = await runFailing(
        new InkError('INK_GATE_BLOCKED', 'G-C 待确认：第 10 章归档抽查未通过'),
      )
      expect(gate.calls).toEqual([1])
      expect(gate.report).toMatchObject({
        paused: true,
        skipped: 0,
        pauseReason: 'checkpoint',
        error: 'G-C 待确认：第 10 章归档抽查未通过',
      })
      expect(gate.report.records.map((record) => record.status)).toEqual(['paused'])

      const blueprint = await runFailing(
        new InkError('INK_GATE_BLOCKED', 'G-B 蓝图待确认，请先在指挥台接受蓝图'),
      )
      expect(blueprint.calls).toEqual([1])
      expect(blueprint.report).toMatchObject({ paused: true, pauseReason: 'blueprint' })

      const budget = await runFailing(new InkError('INK_COST_BUDGET_EXCEEDED', '今日预算用尽'))
      expect(budget.calls).toEqual([1])
      expect(budget.report).toMatchObject({
        paused: true,
        pauseReason: 'budget',
        error: '今日预算用尽',
      })

      const aborted = await runFailing(new DOMException('The operation was aborted.', 'AbortError'))
      expect(aborted.calls).toEqual([1])
      expect(aborted.report).toMatchObject({
        paused: true,
        skipped: 0,
        pauseReason: 'cancelled',
      })
      expect(aborted.report.error).toContain('已中止')
      expect(aborted.report.records[0]?.status).toBe('paused')

      const cancelled = await runFailing(new InkError('INK_RUN_CANCELLED', '已请求中止'))
      expect(cancelled.calls).toEqual([1])
      expect(cancelled.report).toMatchObject({ paused: true, pauseReason: 'cancelled' })

      // 普通章节异常仍遵循 skip 策略，不被误判为全局停止。
      const generic = await runFailing(new Error('单章解析失败'))
      expect(generic.calls).toEqual([1, 2, 3])
      expect(generic.report).toMatchObject({ paused: false, skipped: 3 })
    } finally {
      close()
    }
  })

  it('质量未达标 / 预算预占失败标记对应挂起原因', async () => {
    const { night, close } = setup(10)
    try {
      const quality = await night.run(options, async () => ({
        score: 100,
        words: 100,
        rejected: 1,
        costCents: 1,
      }))
      expect(quality).toMatchObject({ paused: true, pauseReason: 'quality' })

      let calls = 0
      const budget = await night.run({ ...options, chapters: 2, budgetCents: 10 }, async () => {
        calls += 1
        return { score: 130, words: 100, rejected: 0, costCents: 10 }
      })
      expect(calls).toBe(1)
      expect(budget).toMatchObject({ paused: true, pauseReason: 'budget' })
    } finally {
      close()
    }
  })

  it('预算耗尽立即挂起', async () => {
    const { night, close } = setup(10)
    try {
      let calls = 0
      const report = await night.run({ ...options, chapters: 2, budgetCents: 10 }, async () => {
        calls += 1
        return { score: 130, words: 100, rejected: 0, costCents: 10 }
      })
      expect(report.paused).toBe(true)
      expect(report.error).toContain('预算不足')
      expect(calls).toBe(1)
    } finally {
      close()
    }
  })

  it('异常策略与非法参数', async () => {
    const { night, close } = setup()
    try {
      const skipped = await night.run({ ...options, chapters: 2, onError: 'skip' }, async () => {
        throw new Error('boom')
      })
      expect(skipped.skipped).toBe(2)
      const paused = await night.run({ ...options, chapters: 2, onError: 'pause' }, async () => {
        throw new Error('boom')
      })
      expect(paused.paused).toBe(true)
      const lowSkip = await night.run({ ...options, chapters: 1, onError: 'skip' }, async () => ({
        score: 100,
        words: 100,
        rejected: 0,
        costCents: 1,
      }))
      expect(lowSkip.skipped).toBe(1)
      await expect(
        night.run({ ...options, chapters: 0 }, async () => ({
          score: 1,
          words: 1,
          rejected: 0,
          costCents: 0,
        })),
      ).rejects.toThrow(InkError)
      await expect(
        night.run({ ...options, budgetCents: 0 }, async () => ({
          score: 1,
          words: 1,
          rejected: 0,
          costCents: 0,
        })),
      ).rejects.toThrow(InkError)
    } finally {
      close()
    }
  })

  it('跳过中间已归档章不会越过 maxChapter 生成后续章', async () => {
    const { night, close } = setup()
    try {
      const seen: number[] = []
      const report = await night.run(
        {
          ...options,
          chapters: 2,
          startChapter: 2,
          maxChapter: 3,
          isChapterDone: (chapterNo) => chapterNo === 3,
        },
        async (chapterNo) => {
          seen.push(chapterNo)
          return { score: 130, words: 100, rejected: 0, costCents: 1 }
        },
      )
      expect(seen).toEqual([2])
      expect(report.completed).toBe(1)
    } finally {
      close()
    }
  })

  it('异常跳过/质量跳过分支同样检查外部暂停与预算', async () => {
    const { night, close } = setup()
    try {
      let calls = 0
      const paused = await night.run(
        {
          ...options,
          chapters: 2,
          onError: 'skip',
          shouldPause: () => calls === 1,
        },
        async () => {
          calls += 1
          throw new Error('boom')
        },
      )
      expect(calls).toBe(1)
      expect(paused).toMatchObject({ paused: true, pauseReason: 'external' })

      let budgetSpent = 0
      const budget = await night.run(
        {
          ...options,
          chapters: 1,
          budgetCents: 5,
          onError: 'skip',
          costForChapter: () => budgetSpent,
        },
        async () => {
          budgetSpent = 9
          throw new Error('boom')
        },
      )
      expect(budget).toMatchObject({ paused: true, pauseReason: 'budget' })

      let qualitySpent = 0
      const quality = await night.run(
        {
          ...options,
          chapters: 1,
          budgetCents: 5,
          onError: 'skip',
          costForChapter: () => qualitySpent,
        },
        async () => {
          qualitySpent = 9
          return { score: 100, words: 100, rejected: 1, costCents: 0 }
        },
      )
      expect(quality).toMatchObject({ paused: true, pauseReason: 'budget' })
    } finally {
      close()
    }
  })

  it('非 InkError 的预算异常直接抛出', async () => {
    const broken = {
      reserve() {
        throw new Error('reserve boom')
      },
      settle() {},
    } as unknown as CostService
    const night = new NightRunService(broken)
    await expect(
      night.run(options, async () => ({ score: 1, words: 1, rejected: 0, costCents: 0 })),
    ).rejects.toThrow('reserve boom')
  })
})
