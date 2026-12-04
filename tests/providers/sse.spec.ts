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
