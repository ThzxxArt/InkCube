import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { TraceService } from '@inkcube/engine'
import { openDatabase } from '@inkcube/store'

function setup(): { trace: TraceService; close: () => void } {
  const database = openDatabase()
  return { trace: new TraceService(database), close: () => database.close() }
}

describe('trace service (INV-TRACE / INV-SEQ)', () => {
  it('append-only 事件、请求重建与不变量', () => {
    const { trace, close } = setup()
    try {
      const run = trace.startRun({
        agentId: 'drafter',
        model: 'deepseek-v4-flash',
        projectId: 'p1',
        chapterNo: 1,
      })
      trace.appendRequest(run.id, {
        messages: [
          { role: 'system', content: '你是执笔' },
          { role: 'user', content: '写第 1 章' },
        ],
        model: 'deepseek-v4-flash',
        temperature: 1.2,
        maxOutputTokens: 1000,
      })
      const rebuilt = trace.rebuildRequest(run.id)
      expect(rebuilt.messages).toEqual([
        { role: 'system', content: '你是执笔' },
        { role: 'user', content: '写第 1 章' },
      ])
      expect(() => trace.assertInvariant(run.id)).not.toThrow()
      const since = trace.since(0)
      expect(since.length).toBeGreaterThan(0)
      trace.assertSequence()
      trace.finishRun(run.id, 'ok')
      expect(trace.getRun(run.id)?.status).toBe('ok')
      expect(trace.getRun(run.id)?.endedAt).not.toBeNull()
    } finally {
      close()
    }
  })

  it('replay / fork 生成新 run，缺失 run 报错', () => {
    const { trace, close } = setup()
    try {
      const run = trace.startRun({ agentId: 'drafter', model: 'flash' })
      trace.appendRequest(run.id, { messages: [{ role: 'user', content: 'hi' }] })
      const replay = trace.replay(run.id)
      expect(replay).not.toBe(run.id)
      expect(trace.rebuildRequest(replay).messages).toHaveLength(1)
      const fork = trace.fork(run.id, trace.since(0)[0]?.seq ?? 0)
      expect(fork).not.toBe(run.id)
      expect(() => trace.replay('missing')).toThrow(InkError)
      expect(() => trace.fork('missing', 0)).toThrow(InkError)
    } finally {
      close()
    }
  })

  it('导出 run 报告：元数据、事件表、缺失 run 报错', () => {
    const { trace, close } = setup()
    try {
      const run = trace.startRun({ agentId: 'reviewer', model: 'pro', stage: 'P4' })
      trace.append(run.id, 'assistant', { content: 'a|b', message: '带管道' })
      const report = trace.report(run.id)
      expect(report).toContain(`runId：${run.id}`)
      expect(report).toContain('agent：reviewer')
      expect(report).toContain('stage：P4')
      expect(report).toContain('assistant')
      expect(report).toContain('a\\|b')
      expect(() => trace.report('missing')).toThrow(InkError)
    } finally {
      close()
    }
  })
})
