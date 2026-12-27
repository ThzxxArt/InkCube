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

  it('run 详情暴露请求、响应、用量与上下文', () => {
    const { trace, close } = setup()
    try {
      const run = trace.startRun({
        agentId: 'drafter',
        model: 'deepseek-flash',
        projectId: 'p1',
        chapterNo: 4,
        stage: 'P3',
      })
      trace.appendRequest(run.id, {
        messages: [
          { role: 'system', content: '你是执笔' },
          { role: 'user', content: '写第 4 章，目标 2000 字' },
        ],
        model: 'deepseek-flash',
        temperature: 1.4,
        maxOutputTokens: 2600,
        stream: true,
        thinking: { mode: 'auto', effort: 'default' },
        purpose: 'draft',
        context_meta: {
          version: 2,
          budget: { total: 64_000, used: 1234, reservedOut: 2600 },
          included: [{ block: 'brief', kind: 'brief', tokens: 42 }],
          dropped: [],
          truncated: [],
        },
      })
      trace.append(run.id, 'assistant', {
        content: '# 第4章\n雾把码头吃掉了。',
        reasoning: '先确认钩子。',
        finishReason: 'stop',
        usage: {
          promptTokens: 1240,
          completionTokens: 860,
          totalTokens: 2100,
          reasoningTokens: 400,
          cachedTokens: 320,
        },
      })
      trace.finishRun(run.id, 'ok', {
        tokensIn: 1240,
        tokensOut: 860,
        cacheHitTokens: 320,
        costCents: 3,
      })
      const detail = trace.detail(run.id)
      expect(detail.run).toMatchObject({
        id: run.id,
        tokensIn: 1240,
        tokensOut: 860,
        cacheHitTokens: 320,
        costCents: 3,
        durationMs: expect.any(Number),
      })
      expect(detail.request?.purpose).toBe('draft')
      expect(detail.request?.messages).toHaveLength(2)
      expect(detail.request?.messages[1]?.chars).toBeGreaterThan(0)
      expect(detail.request?.messages[1]?.estimatedTokens).toBeGreaterThan(0)
      expect(detail.request?.requestHash).toHaveLength(64)
      expect(detail.request?.contextMeta).toMatchObject({ version: 2 })
      expect(detail.response).toMatchObject({
        text: '# 第4章\n雾把码头吃掉了。',
        reasoning: '先确认钩子。',
        finishReason: 'stop',
        usage: { promptTokens: 1240, cachedTokens: 320 },
      })
      expect(detail.response?.outputChars).toBeGreaterThan(0)
      expect(detail.response?.responseHash).toHaveLength(64)
      expect(detail.events).toHaveLength(4)
      const report = trace.report(run.id)
      expect(report).toContain('### 上下文装配')
      expect(report).toContain('included：1')
    } finally {
      close()
    }
  })

  it('detail / report 覆盖非模型 run、空消息与部分字段', () => {
    const { trace, close } = setup()
    try {
      const gate = trace.startRun({ agentId: 'engine', model: 'machine', stage: 'P9' })
      trace.append(gate.id, 'gate', { pass: true })
      const gateDetail = trace.detail(gate.id)
      expect(gateDetail.request).toBeNull()
      expect(gateDetail.response).toBeNull()
      expect(() => trace.assertInvariant(gate.id)).not.toThrow()
      expect(trace.report(gate.id)).not.toContain('## 模型调用')

      const partial = trace.startRun({
        agentId: 'drafter',
        model: 'flash',
        projectId: 'p1',
        chapterNo: 1,
      })
      trace.appendRequest(partial.id, {
        messages: [
          { role: 'system', content: '' },
          { role: 'user', content: '只写一句' },
        ],
        context_meta: {},
      })
      trace.append(partial.id, 'assistant', { content: '好的', usage: { promptTokens: 1 } })
      trace.finishRun(partial.id, 'aborted')
      const partialDetail = trace.detail(partial.id)
      expect(partialDetail.request?.messages).toEqual([
        {
          role: 'user',
          content: '只写一句',
          chars: 4,
          estimatedTokens: expect.any(Number),
        },
      ])
      expect(partialDetail.request?.model).toBeUndefined()
      expect(partialDetail.request?.contextMeta).toEqual({})
      expect(partialDetail.response?.usage).toEqual({ promptTokens: 1 })
      expect(partialDetail.response?.text).toBe('好的')
      const partialReport = trace.report(partial.id)
      expect(partialReport).toContain('## 模型调用')
      expect(partialReport).toContain('purpose：—')
      expect(partialReport).toContain('included：0')

      const failed = trace.startRun({ agentId: 'reviewer', model: 'pro' })
      trace.append(failed.id, 'error', {
        details: { status: 429 },
      })
      const failedDetail = trace.detail(failed.id)
      expect(failedDetail.response?.error).toMatchObject({
        message: '模型调用失败',
        details: { status: 429 },
      })
      expect(failedDetail.response?.error?.code).toBeUndefined()
      expect(failedDetail.response?.outputChars).toBe(0)
      const failedReport = trace.report(failed.id)
      expect(failedReport).toContain('模型调用失败')
      expect(failedReport).toContain('（空）')

      const empty = trace.startRun({ agentId: 'drafter', model: 'flash' })
      trace.appendRequest(empty.id, { messages: [] })
      trace.append(empty.id, 'assistant', { content: 'ok', usage: {} })
      const emptyDetail = trace.detail(empty.id)
      expect(emptyDetail.request?.messages).toEqual([])
      expect(emptyDetail.response?.usage).toBeUndefined()
      expect(emptyDetail.response?.finishReason).toBeUndefined()
      expect(emptyDetail.response?.reasoning).toBe('')
      expect(trace.report(empty.id)).toContain('### 输出')

      expect(() => trace.append('missing', 'user', { content: 'x' })).toThrow(InkError)
      expect(() => trace.detail('missing')).toThrow(InkError)
      expect(trace.listRuns()).toHaveLength(4)
      trace.retargetModel(partial.id, 'flash-retarget')
      expect(trace.getRun(partial.id)?.model).toBe('flash-retarget')
    } finally {
      close()
    }
  })

  it('空输出重试 inject 与空内容消息不破坏请求重建不变量', () => {
    const { trace, close } = setup()
    try {
      const run = trace.startRun({ agentId: 'drafter', model: 'flash' })
      trace.appendRequest(run.id, {
        messages: [
          { role: 'system', content: '' },
          { role: 'user', content: '写第 1 章' },
        ],
        model: 'flash',
      })
      trace.append(run.id, 'inject', {
        kind: 'empty_output_retry_success',
        attempt: 2,
        maxOutputTokens: 1000,
      })
      expect(() => trace.assertInvariant(run.id)).not.toThrow()
      expect(trace.rebuildRequest(run.id).messages).toEqual([
        { role: 'system', content: '' },
        { role: 'user', content: '写第 1 章' },
      ])
    } finally {
      close()
    }
  })

  it('assertInvariant 捕获缺失请求快照与 hash 不一致', () => {
    const { trace, close } = setup()
    try {
      const nohash = trace.startRun({ agentId: 'drafter', model: 'flash' })
      trace.append(nohash.id, 'user', { content: 'hi' })
      expect(() => trace.assertInvariant(nohash.id)).toThrow(/缺少请求快照/u)

      const tampered = trace.startRun({ agentId: 'drafter', model: 'flash' })
      trace.appendRequest(tampered.id, {
        messages: [{ role: 'user', content: 'hi' }],
        model: 'flash',
        purpose: 'draft',
      })
      trace.append(tampered.id, 'inject', { kind: 'request', requestHash: 'bad-hash' })
      expect(() => trace.assertInvariant(tampered.id)).toThrow(/重建请求不一致/u)
    } finally {
      close()
    }
  })

  it('导出 run 报告：元数据、事件表、缺失 run 报错', () => {
    const { trace, close } = setup()
    try {
      const run = trace.startRun({ agentId: 'reviewer', model: 'pro', stage: 'P4' })
      trace.appendRequest(run.id, {
        messages: [
          { role: 'system', content: '你是评审官' },
          { role: 'user', content: '评审第 4 章' },
        ],
        model: 'pro',
        purpose: 'review',
      })
      trace.append(run.id, 'assistant', { content: 'a|b', message: '带管道' })
      trace.finishRun(run.id, 'ok', { tokensIn: 10, tokensOut: 20, costCents: 1 })
      const report = trace.report(run.id)
      expect(report).toContain(`runId：${run.id}`)
      expect(report).toContain('agent：reviewer')
      expect(report).toContain('stage：P4')
      expect(report).toContain('## 模型调用')
      expect(report).toContain('### 输入消息')
      expect(report).toContain('### 输出')
      expect(report).toContain('assistant')
      expect(report).toContain('a\\|b')
      expect(() => trace.report('missing')).toThrow(InkError)
    } finally {
      close()
    }
  })
})
