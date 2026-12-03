import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { PipelineEngine } from '@inkcube/engine'

const clean = '# 第1章 雾\n\n雾把码头吃掉了，连灯都只剩一团黄。'

describe('PipelineEngine（骨架）', () => {
  it('从 idle 走到 P1，并拒绝跳跃', () => {
    const engine = new PipelineEngine()
    expect(engine.status('p1', 1).stage).toBe('idle')
    expect(engine.transition('p1', 1, 'P0').stage).toBe('P0')
    expect(engine.transition('p1', 1, 'P1').stage).toBe('P1')
    expect(() => engine.transition('p1', 1, 'P3')).toThrow(InkError)
  })

  it('提交必须匹配当前阶段', () => {
    const engine = new PipelineEngine()
    engine.transition('p1', 1, 'P0')
    engine.transition('p1', 1, 'P1')
    const report = engine.submit('p1', 1, 'P1', clean)
    expect(report.pass).toBe(true)
    expect(() => engine.submit('p1', 1, 'P2', clean)).toThrow(InkError)
  })

  it('archive 未配置归档服务时拒绝', async () => {
    const engine = new PipelineEngine()
    await expect(
      engine.archive({ projectId: 'p1', chapterNo: 1, title: 't', content: 'x' }),
    ).rejects.toThrow(InkError)
  })
})
