import type { AgentId } from '@inkcube/contract'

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
}

export interface AgentModelResponse {
  text: string
  usage?: { inputTokens: number; outputTokens: number }
}

export interface AgentModel {
  complete(request: AgentModelRequest): Promise<AgentModelResponse>
}

export interface AgentRunOptions {
  maxSteps?: number
  budgetTokens?: number
  signal?: AbortSignal
}

export interface AgentRunResult {
  text: string
  steps: number
  usedTokens: number
  stoppedBy: 'completed' | 'max-steps' | 'budget' | 'aborted'
}

/**
 * Agent Loop 的最小骨架：终止条件固定为
 * 产物满足契约 / maxSteps / 预算耗尽 / 用户中止。
 * 工具调用、schema 重试与子代理在 M3 接入。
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
    let usedTokens = 0
    let text = ''

    for (let step = 1; step <= maxSteps; step += 1) {
      if (options.signal?.aborted) {
        return { text, steps: step - 1, usedTokens, stoppedBy: 'aborted' }
      }
      if (usedTokens >= budget) {
        return { text, steps: step - 1, usedTokens, stoppedBy: 'budget' }
      }

      const response = await this.model.complete({
        agent,
        messages,
        maxOutputTokens: agent.maxOutputTokens,
        temperature: agent.temperature,
      })
      text = response.text
      usedTokens += (response.usage?.inputTokens ?? 0) + (response.usage?.outputTokens ?? 0)

      if (text.trim().length > 0) {
        return { text, steps: step, usedTokens, stoppedBy: 'completed' }
      }
    }

    return { text, steps: maxSteps, usedTokens, stoppedBy: 'max-steps' }
  }
}

export function createAgentRuntime(model: AgentModel): AgentRuntime {
  return new AgentRuntime(model)
}
