import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { applyReasoningEffort, consumeSse } from '@inkcube/providers'

function streamed(frames: string[]): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const frame of frames) controller.enqueue(encoder.encode(frame))
        controller.close()
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  )
}

describe('SSE consumer', () => {
  it('parses events, multi-line data, comments and CRLF', async () => {
    const events: Array<{ event: string | null; data: string }> = []
    await consumeSse(
      streamed([
        ': keepalive\r\n\r\n',
        'event: delta\r\ndata: {"a":1}\r\n\r\n',
        'data: line1\ndata: line2\n\n',
        'data: tail',
      ]),
      (event) => events.push(event),
    )
    expect(events).toEqual([
      { event: 'delta', data: '{"a":1}' },
      { event: null, data: 'line1\nline2' },
      { event: null, data: 'tail' },
    ])
  })

  it('rejects a response without a body', async () => {
    await expect(consumeSse(new Response(null), () => undefined)).rejects.toBeInstanceOf(InkError)
  })

  it('支持裸 CR 分隔的 SSE 帧', async () => {
    const events: Array<{ event: string | null; data: string }> = []
    await consumeSse(streamed(['data: first\r\r', 'event: delta\rdata: second\r\r']), (event) =>
      events.push(event),
    )
    expect(events).toEqual([
      { event: null, data: 'first' },
      { event: 'delta', data: 'second' },
    ])
  })

  it('混合 CRLF/LF/CR 且跨 chunk 拆分时仍正确分帧', async () => {
    const events: Array<{ event: string | null; data: string }> = []
    const encoder = new TextEncoder()
    const chunks = ['data: {"a":1}\r\n\r', 'data: {"b":2}\r\n\r\n', 'event: c\r\ndata: 3\n\r\n']
    const response = new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
          controller.close()
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    )
    await consumeSse(response, (event) => events.push(event))
    expect(events).toEqual([
      { event: null, data: '{"a":1}' },
      { event: null, data: '{"b":2}' },
      { event: 'c', data: '3' },
    ])
  })

  it('消费者抛错时取消响应体，避免半开连接', async () => {
    let cancelled = false
    const encoder = new TextEncoder()
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('data: boom\n\n'))
        },
        cancel() {
          cancelled = true
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    )
    await expect(
      consumeSse(response, () => {
        throw new Error('consumer failed')
      }),
    ).rejects.toThrow('consumer failed')
    expect(cancelled).toBe(true)
  })

  it('resolves reasoning effort with provider fallback', () => {
    expect(
      applyReasoningEffort(
        { mode: 'on', effort: 'high', budgetTokens: null, display: 'summarized' },
        'low',
      ),
    ).toBe('high')
    expect(
      applyReasoningEffort(
        { mode: 'auto', effort: 'default', budgetTokens: null, display: 'summarized' },
        'medium',
      ),
    ).toBe('medium')
    expect(applyReasoningEffort(undefined, 'low')).toBe('low')
    expect(applyReasoningEffort(undefined)).toBeUndefined()
  })
})
