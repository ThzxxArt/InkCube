import { describe, expect, it } from 'vitest'
import { AgentRuntime, createAgentRuntime } from '@inkcube/agent'
import type { AgentDefinition, AgentMessage, AgentModel } from '@inkcube/agent'

const agent: AgentDefinition = {
  id: 'drafter',
  title: '执笔',
  modelRole: 'drafter',
  allowedTools: [],
  temperature: 1.2,
  maxOutputTokens: 100,
  budget: { maxCallsPerChapter: 2, maxTokensPerChapter: 100 },
}

function model(
  responses: Array<{ text: string; usage?: { inputTokens: number; outputTokens: number } }>,
): AgentModel & { calls: number } {
  let index = 0
  const fake = {
    calls: 0,
    async complete() {
      fake.calls += 1
      return responses[Math.min(index++, responses.length - 1)] ?? { text: '' }
    },
  }
  return fake
}

describe('agent runtime', () => {
  it('首个非空产物即完成', async () => {
    const fake = model([{ text: '正文', usage: { inputTokens: 10, outputTokens: 5 } }])
    const result = await new AgentRuntime(fake).run(agent, [{ role: 'user', content: '写' }])
    expect(result).toMatchObject({ text: '正文', steps: 1, usedTokens: 15, stoppedBy: 'completed' })
  })

  it('空输出达到 maxSteps 终止', async () => {
    const fake = model([{ text: '' }])
    const result = await new AgentRuntime(fake).run(agent, [], { maxSteps: 3 })
    expect(result.stoppedBy).toBe('max-steps')
    expect(result.steps).toBe(3)
    expect(fake.calls).toBe(3)
  })

  it('预算耗尽终止', async () => {
    const fake = model([{ text: '', usage: { inputTokens: 80, outputTokens: 30 } }])
    const result = await new AgentRuntime(fake).run(agent, [], { budgetTokens: 50 })
    expect(result.stoppedBy).toBe('budget')
    expect(result.steps).toBe(1)
  })

  it('中止信号终止', async () => {
    const controller = new AbortController()
    controller.abort()
    const result = await new AgentRuntime(model([{ text: 'x' }])).run(agent, [], {
      signal: controller.signal,
    })
    expect(result.stoppedBy).toBe('aborted')
    expect(result.steps).toBe(0)
  })

  it('默认预算取 agent 配置', async () => {
    const result = await createAgentRuntime(model([{ text: 'ok' }])).run(agent, [])
    expect(result.stoppedBy).toBe('completed')
  })

  it('工具调用后继续，缺失工具与抛错都回灌', async () => {
    let calls = 0
    const fake: AgentModel = {
      async complete() {
        calls += 1
        if (calls === 1) {
          return {
            text: '',
            toolCalls: [
              { id: '1', name: 'echo', args: { value: 'x' } },
              { id: '2', name: 'missing', args: {} },
            ],
          }
        }
        return { text: 'done' }
      },
    }
    const tool = {
      name: 'echo',
      title: 'Echo',
      description: 'echo',
      scopes: [],
      async handler(args: unknown) {
        return { ok: true, value: args }
      },
    }
    const result = await new AgentRuntime(fake).run({ ...agent, allowedTools: ['echo'] }, [], {
      tools: { echo: tool },
      toolContext: { projectId: 'p', traceId: 't' },
    })
    expect(result.text).toBe('done')
    expect(result.toolCalls).toBe(2)
    expect(result.steps).toBe(2)
  })

  it('工具结果回灌时标记为 untrusted 外部素材', async () => {
    let seen: AgentMessage[] = []
    let calls = 0
    const fake: AgentModel = {
      async complete(request) {
        seen = request.messages
        calls += 1
        if (calls === 1) {
          return { text: '', toolCalls: [{ id: '1', name: 'echo', args: { value: 'x' } }] }
        }
        return { text: 'done' }
      },
    }
    await new AgentRuntime(fake).run({ ...agent, allowedTools: ['echo'] }, [], {
      tools: {
        echo: {
          name: 'echo',
          title: 'Echo',
          description: 'echo',
          scopes: [],
          async handler() {
            return { ok: true, value: '外部结果' }
          },
        },
      },
    })
    const toolMessage = seen.find((message) => message.role === 'tool')
    expect(toolMessage?.content).toContain('【不可信外部素材')
    expect(toolMessage?.content).toContain('外部结果')
    expect(toolMessage?.content).toContain('【不可信外部素材结束】')
  })

  it('工具参数校验失败与未授权工具回灌错误', async () => {
    const messages: string[] = []
    let calls = 0
    const fake: AgentModel = {
      async complete(request) {
        calls += 1
        messages.push(...request.messages.map((message) => message.content))
        if (calls === 1) {
          return {
            text: '',
            toolCalls: [
              { id: '1', name: 'echo', args: { value: 42 } },
              { id: '2', name: 'forbidden', args: {} },
            ],
          }
        }
        return { text: 'done' }
      },
    }
    await new AgentRuntime(fake).run({ ...agent, allowedTools: ['echo'] }, [], {
      tools: {
        echo: {
          name: 'echo',
          title: 'Echo',
          description: 'echo',
          scopes: [],
          validate: (args) =>
            Boolean(args) &&
            typeof args === 'object' &&
            typeof (args as { value?: unknown }).value === 'string',
          async handler() {
            return { ok: true }
          },
        },
        forbidden: {
          name: 'forbidden',
          title: 'Forbidden',
          description: 'forbidden',
          scopes: [],
          async handler() {
            return { ok: true }
          },
        },
      },
    })
    expect(messages.join('\n')).toContain('INK_SCHEMA_FIELD_MISSING')
    expect(messages.join('\n')).toContain('INK_PERMISSION_DENIED')
  })

  it('allowedTools 白名单过滤与 handler 异常回灌', async () => {
    let calls = 0
    let receivedTools: string[] = []
    const fake: AgentModel = {
      async complete(request) {
        calls += 1
        receivedTools = (request.tools ?? []).map((tool) => tool.name)
        return calls === 1
          ? { text: '', toolCalls: [{ id: '1', name: 'boom', args: {} }] }
          : { text: 'ok' }
      },
    }
    const result = await new AgentRuntime(fake).run({ ...agent, allowedTools: ['boom'] }, [], {
      tools: {
        boom: {
          name: 'boom',
          title: 'Boom',
          description: 'boom',
          scopes: [],
          async handler() {
            throw new Error('tool boom')
          },
        },
        other: {
          name: 'other',
          title: 'Other',
          description: 'other',
          scopes: [],
          async handler() {
            return { ok: true }
          },
        },
      },
    })
    expect(receivedTools).toEqual(['boom'])
    expect(result.stoppedBy).toBe('completed')
    expect(result.toolCalls).toBe(1)
  })

  it('dispatch 并行子代理', async () => {
    const results = await new AgentRuntime(model([{ text: 'child' }])).dispatch(
      [agent, { ...agent, id: 'reviewer' }],
      [],
    )
    expect(results).toHaveLength(2)
    expect(results.every((result) => result.text === 'child')).toBe(true)
  })
})
