import { InkError, type LlmThinkingSettings } from '@inkcube/contract'

export interface EmptyOutputRetryPlan {
  attempt: number
  maxTokens: number
  thinking: LlmThinkingSettings
  stream: boolean
  reason: 'length' | 'reasoning_only' | 'empty'
}

export interface EmptyOutputRetryInput {
  error: unknown
  attempt: number
  maxAttempts?: number
  maxTokens: number
  maxOutputTokens: number
  thinking: LlmThinkingSettings
  aborted?: boolean
}

/** 只对“模型返回空内容”做恢复；鉴权、限流、取消等错误不在本层重试。 */
export function isRetryableEmptyOutput(error: unknown): boolean {
  return error instanceof InkError && error.code === 'INK_LLM_OUTPUT_TRUNCATED'
}

/**
 * finishReason 表示被输出上限截断。
 * OpenAI Chat 用 length，Anthropic 用 max_tokens，Responses 可能用
 * max_output_tokens；DeepSeek 兼容 length。
 */
export function isLengthFinish(reason: string | null | undefined): boolean {
  return reason === 'length' || reason === 'max_tokens' || reason === 'max_output_tokens'
}

/**
 * 空内容恢复策略：
 * - 严格保持用户配置的 thinking（不默认关闭、不在重试中篡改）；
 * - 只提高 max_tokens，给“思考 + 正文”留足空间；
 * - 第 1 次至少给 64k，之后继续翻倍，直到模型输出上限；
 * - 最多 3 次，仍为空才把错误交给上层。
 *
 * 这样 P4/P6 等结构化阶段不会因为思考占满 17k 输出预算就直接失败，
 * 同时完全尊重用户在设置里选择的思考模式。
 */
export function planEmptyOutputRetry(input: EmptyOutputRetryInput): EmptyOutputRetryPlan | null {
  const maxAttempts = input.maxAttempts ?? 3
  if (input.aborted === true || input.attempt >= maxAttempts) return null
  if (!isRetryableEmptyOutput(input.error)) return null
  const nextAttempt = input.attempt + 1
  const details = (input.error instanceof InkError ? input.error.details : undefined) as
    { finishReason?: string | null; reasoningChars?: number } | undefined
  const reason: EmptyOutputRetryPlan['reason'] =
    (details?.reasoningChars ?? 0) > 0
      ? 'reasoning_only'
      : details?.finishReason === 'length'
        ? 'length'
        : 'empty'
  const target = Math.max(64_000, Math.ceil(input.maxTokens * 2))
  return {
    attempt: nextAttempt,
    maxTokens: Math.min(input.maxOutputTokens, target),
    thinking: input.thinking,
    stream: false,
    reason,
  }
}
