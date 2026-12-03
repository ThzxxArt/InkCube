import type { AgentId } from '@inkcube/contract'
import type { ToolContext, ToolDefinition, ToolResult } from '@inkcube/sdk'

export interface AgentDefinition {
  id: AgentId | string
  title: string
  modelRole: string
  allowedTools: string[]
  temperature: number
  maxOutputTokens: number
  budget: {
    maxCallsPerChapter: number
    maxTokensPerChapter: number
  }
  outputSchema?: string
  onFailure?: string
}

export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
}

export interface AgentModelRequest {
  agent: AgentDefinition
  messages: AgentMessage[]
  maxOutputTokens: number
  temperature: number
  tools?: ToolDefinition[]
}

export interface AgentToolCall {
  id: string
  name: string
  args: unknown
}

export interface AgentModelResponse {
  text: string
  toolCalls?: AgentToolCall[]
  usage?: { inputTokens: number; outputTokens: number }
}

export interface AgentModel {
  complete(request: AgentModelRequest): Promise<AgentModelResponse>
}

export interface AgentRunOptions {
  maxSteps?: number
  budgetTokens?: number
  signal?: AbortSignal
  tools?: Record<string, ToolDefinition>
  toolContext?: ToolContext
}

export interface AgentRunResult {
  text: string
  steps: number
  usedTokens: number
  toolCalls: number
  stoppedBy: 'completed' | 'max-steps' | 'budget' | 'aborted'
}

/**
 * Agent Loop：产物满足契约 / maxSteps / 预算耗尽 / 用户中止。
 * 支持工具调用与子代理并行 dispatch；schema 重试由 provider/agent 层补足。
 */
export class AgentRuntime {
  constructor(private readonly model: AgentModel) {}

  async run(
    agent: AgentDefinition,
    messages: AgentMessage[],
    options: AgentRunOptions = {},
  ): Promise<AgentRunResult> {
    const maxSteps = options.maxSteps ?? 12
    const budget = options.budgetTokens ?? agent.budget.maxTokensPerChapter
    const history = [...messages]
    let usedTokens = 0
    let text = ''
    let toolCallCount = 0

    for (let step = 1; step <= maxSteps; step += 1) {
      if (options.signal?.aborted) {
        return { text, steps: step - 1, usedTokens, toolCalls: toolCallCount, stoppedBy: 'aborted' }
      }
      if (usedTokens >= budget) {
        return { text, steps: step - 1, usedTokens, toolCalls: toolCallCount, stoppedBy: 'budget' }
      }

      const response = await this.model.complete({
        agent,
        messages: history,
        maxOutputTokens: agent.maxOutputTokens,
        temperature: agent.temperature,
        tools: options.tools ? Object.values(options.tools) : undefined,
      })
      text = response.text
      usedTokens += (response.usage?.inputTokens ?? 0) + (response.usage?.outputTokens ?? 0)
      const toolCalls = response.toolCalls ?? []
      if (toolCalls.length > 0) {
        toolCallCount += toolCalls.length
        history.push({ role: 'assistant', content: text })
        for (const call of toolCalls) {
          const tool = options.tools?.[call.name]
          let result: ToolResult
          if (!tool) {
            result = {
              ok: false,
              error: {
                code: 'INK_TOOL_NOT_FOUND',
                message: `工具不存在：${call.name}`,
                hint: '检查权限',
              },
            }
          } else {
            try {
              result = await tool.handler(
                call.args,
                options.toolContext ?? { projectId: 'unknown', traceId: 'unknown' },
              )
            } catch (error) {
              result = {
                ok: false,
                error: {
                  code: 'INK_TOOL_NOT_FOUND',
                  message: error instanceof Error ? error.message : String(error),
                  hint: '查看工具日志',
                },
              }
            }
          }
          history.push({ role: 'tool', content: JSON.stringify({ name: call.name, result }) })
        }
        continue
      }

      if (text.trim().length > 0) {
        return { text, steps: step, usedTokens, toolCalls: toolCallCount, stoppedBy: 'completed' }
      }
    }

    return { text, steps: maxSteps, usedTokens, toolCalls: toolCallCount, stoppedBy: 'max-steps' }
  }

  async dispatch(
    agents: AgentDefinition[],
    messages: AgentMessage[],
    options: AgentRunOptions = {},
  ): Promise<AgentRunResult[]> {
    return Promise.all(agents.map((agent) => this.run(agent, messages, options)))
  }
}

export function createAgentRuntime(model: AgentModel): AgentRuntime {
  return new AgentRuntime(model)
}
