import type { LlmReasoningEffort, LlmThinkingMode, LlmThinkingSettings } from '@inkcube/contract'

/**
 * 修复调用只补字段/改类型或做机械删补，不需要重新推理剧情。
 * 关闭思考可以显著缩短修复延迟；提供商忽略 off 时也不会影响正文。
 */
export function repairThinking(): LlmThinkingSettings {
  return { mode: 'off', effort: 'none', budgetTokens: null, display: 'omitted' }
}

export type ModelBudgetPurpose =
  | 'draft'
  | 'revise'
  | 'plan'
  | 'blueprint'
  | 'plans'
  | 'review'
  | 'semantic'
  | 'ledger'
  | 'summary'
  | 'world'

export interface ModelBudgetHint {
  /** 本章目标字数上限；用于正文/章卡预算。 */
  wordTargetMax?: number
  /** 蓝图或章卡数量；用于按规模放大预算。 */
  chapterCount?: number
  /** 待评审/校验/摘要的正文长度（字符）。 */
  textChars?: number
  /** 当前账本实体数量；用于账本抽取预算。 */
  entityCount?: number
}

export interface ModelBudgetInput extends ModelBudgetHint {
  purpose: ModelBudgetPurpose
  /** 调用方给出的预算提示；作为下限保留，避免旧调用点被新公式饿死。 */
  requestedTokens?: number
  /** 模型能力上限（context 之外的 maxOutput）。 */
  modelMaxOutput: number
  /** Agent YAML 的硬上限；只做天花板，不参与常规预算计算。 */
  agentMaxOutput?: number
  thinkingMode?: LlmThinkingMode
  reasoningEffort?: LlmReasoningEffort
  supportsThinking?: boolean
}

export interface ModelBudget {
  /** 可见正文/JSON 的预算。 */
  visibleTokens: number
  /** 预留给 reasoning 的预算。 */
  reasoningTokens: number
  /** 实际发送给模型的 max_tokens。 */
  totalTokens: number
}

// 思考长度可能达到十几万字；上限必须给足，避免 reasoning 吃满后正文为空。
const MAX_REASONING_TOKENS = 192_000

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

/**
 * 按产物规模计算可见输出预算。
 *
 * 这里不追求“把模型上限用满”，而是让预算跟真实产物走：
 * - 正文按目标字数；
 * - 章卡按章数；
 * - 评审/语义/摘要按正文长度；
 * - 账本按实体数量；
 * - 蓝图按章数与实体规模。
 */
export function visibleOutputBudget(input: ModelBudgetInput): number {
  const wordTarget = clamp(positive(input.wordTargetMax, 3000), 200, 60_000)
  const chapterCount = clamp(positive(input.chapterCount, 1), 1, 500)
  const textChars = positive(input.textChars, wordTarget * 1.6)
  // 中文按 1 token ≈ 1.5 字粗略折算；这里只用于预算，不参与计费。
  const textTokens = Math.ceil(textChars / 1.5)
  const entityCount = clamp(positive(input.entityCount, 0), 0, 500)
  const requested = positive(input.requestedTokens, 0)

  let visible: number
  switch (input.purpose) {
    case 'draft':
    case 'revise':
      // 正文按目标字数走；给 5% 余量吸收标题/段落换行。
      visible = Math.ceil(wordTarget * 1.05)
      break
    case 'plan':
      visible = Math.ceil(wordTarget * 0.4)
      break
    case 'blueprint':
      visible = 2500 + chapterCount * 300 + Math.min(entityCount, 60) * 30
      break
    case 'plans':
      visible = 2000 + chapterCount * 900
      break
    case 'review':
      visible = 1500 + textTokens * 0.35
      break
    case 'semantic':
      visible = 800 + textTokens * 0.15
      break
    case 'ledger':
      visible = 1200 + entityCount * 50 + textTokens * 0.2
      break
    case 'summary':
      visible = 800 + textTokens * 0.15
      break
    case 'world':
      visible = 1200 + entityCount * 60
      break
    default:
      visible = 1200 + textTokens * 0.3
      break
  }

  // 正文预算的下限必须跟目标字数走：固定 600 会让 300–500 字微章拿到
  // 600 token 的可见预算，模型稳定超写到 600 字以上，P3 门控反复失败。
  const draftFloor = Math.min(600, Math.max(120, Math.ceil(wordTarget * 0.9)))
  const dynamic = clamp(
    Math.ceil(visible),
    input.purpose === 'draft' || input.purpose === 'revise' ? draftFloor : 1200,
    52_000,
  )
  // 调用方的 maxTokens 作为下限，避免旧调用点传了更大的值却被新公式压低。
  return Math.max(dynamic, Math.ceil(requested))
}

/**
 * 推理预算按强度给固定地板。
 *
 * 推理 token 与正文共享 max_tokens，且长度主要由任务复杂度决定，
 * 不随可见正文大小线性变化。给足地板比按倍率乘更稳。
 */
export function reasoningOutputBudget(input: ModelBudgetInput): number {
  if (input.thinkingMode === 'off') return 0
  if (input.supportsThinking === false) return 0
  const effort = input.reasoningEffort ?? 'default'
  const floor =
    effort === 'max'
      ? 192_000
      : effort === 'xhigh'
        ? 128_000
        : effort === 'high' || effort === 'medium' || effort === 'default'
          ? 128_000
          : effort === 'low'
            ? 32_000
            : effort === 'minimal'
              ? 16_000
              : 0
  if (floor === 0) return 0
  // 大规模产物（如 50 章章卡）允许推理随规模略增，但设硬上限。
  const factor = effort === 'max' ? 0.5 : effort === 'xhigh' ? 0.4 : effort === 'low' ? 0.25 : 0.35
  return Math.min(
    MAX_REASONING_TOKENS,
    Math.max(floor, Math.ceil(visibleOutputBudget(input) * factor)),
  )
}

export function computeModelBudget(input: ModelBudgetInput): ModelBudget {
  const visible = visibleOutputBudget(input)
  const reasoning = reasoningOutputBudget(input)
  const modelCap = Math.max(1, Math.floor(input.modelMaxOutput))
  const agentCap =
    input.agentMaxOutput && Number.isFinite(input.agentMaxOutput) && input.agentMaxOutput > 0
      ? Math.floor(input.agentMaxOutput)
      : Number.MAX_SAFE_INTEGER
  const cap = Math.min(modelCap, agentCap)
  const total = Math.min(cap, visible + reasoning)
  const visibleTokens = Math.min(visible, total)
  return {
    visibleTokens,
    reasoningTokens: Math.max(0, total - visibleTokens),
    totalTokens: total,
  }
}
