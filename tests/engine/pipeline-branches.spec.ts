import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { PipelineEngine, createPipelineEngine, isLegalTransition } from '@inkcube/engine'

const clean = '# 第1章 标题\n\n雾把码头吃掉了。'

describe('pipeline engine branches', () => {
  it('初始状态、canGo 与自定义时钟', () => {
    const engine = createPipelineEngine(
      [{ projectId: 'p1', chapterNo: 1, stage: 'P2', blockingCount: 0, updatedAt: 'x' }],
      { now: () => 'fixed' },
    )
    expect(engine.status('p1', 1).stage).toBe('P2')
    expect(engine.canGo('p1', 1)).toContain('P1')
    expect(engine.status('p2', 1).updatedAt).toBe('fixed')
    expect(engine.transition('p2', 1, 'P0').updatedAt).toBe('fixed')
  })

  it('回退 / idle / 重开必须填 reason', () => {
    const engine = new PipelineEngine()
    engine.transition('p1', 1, 'P0')
    engine.transition('p1', 1, 'P1')
    engine.transition('p1', 1, 'P2')
    engine.transition('p1', 1, 'P3')
    expect(() => engine.transition('p1', 1, 'P0')).toThrow(InkError)
    expect(engine.transition('p1', 1, 'P2', 'rollback').stage).toBe('P2')
    expect(() => engine.transition('p1', 1, 'idle')).toThrow(InkError)
    expect(engine.transition('p1', 1, 'idle', 'abort').stage).toBe('idle')
  })

  it('evaluate 更新 blockingCount，submit 校验阶段', () => {
    const engine = new PipelineEngine()
    engine.transition('p1', 1, 'P0')
    engine.transition('p1', 1, 'P1')
    const report = engine.evaluate('p1', 1, '没有标题')
    expect(report.pass).toBe(false)
    expect(engine.status('p1', 1).blockingCount).toBeGreaterThan(0)
    expect(engine.submit('p1', 1, 'P1', clean).pass).toBe(true)
    expect(() => engine.submit('p1', 1, 'P2', clean)).toThrow(InkError)
  })

  it('不能通过普通 transition 绕过归档事务直接进入 done', () => {
    const engine = new PipelineEngine([
      { projectId: 'p1', chapterNo: 3, stage: 'P9', blockingCount: 0, updatedAt: 'x' },
    ])
    expect(() => engine.transition('p1', 3, 'done')).toThrow(/归档事务/u)
    expect(engine.status('p1', 3).stage).toBe('P9')
  })

  it('archive 未配置归档服务时拒绝、isLegalTransition 导出', async () => {
    await expect(
      new PipelineEngine().archive({ projectId: 'p1', chapterNo: 1, title: 't', content: 'x' }),
    ).rejects.toThrow(InkError)
    expect(isLegalTransition('P4', 'P6')).toBe(true)
  })

  it('done→P3 与 P6→P3 必须 reason', () => {
    const done = new PipelineEngine([
      { projectId: 'p1', chapterNo: 1, stage: 'done', blockingCount: 0, updatedAt: 'x' },
    ])
    expect(() => done.transition('p1', 1, 'P3')).toThrow(InkError)
    expect(done.transition('p1', 1, 'P3', 'reopen').stage).toBe('P3')

    const check = new PipelineEngine([
      { projectId: 'p1', chapterNo: 2, stage: 'P6', blockingCount: 0, updatedAt: 'x' },
    ])
    expect(() => check.transition('p1', 2, 'P3')).toThrow(InkError)
    expect(check.transition('p1', 2, 'P3', 'structural').stage).toBe('P3')
  })
})
