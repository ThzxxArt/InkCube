import { InkError } from '@inkcube/contract'

/**
 * 结构化输出修复。
 *
 * 模型在 P2/P4/P6/P7/P8 返回的 JSON 偶尔会缺字段、字段类型错误或尾部截断。
 * 直接让整章失败既浪费已经完成的生成，也让作者看不到可行动的修复路径。
 * 这里只做一次“带校验错误的定向修复”：把失败原因和上一次输出回灌给模型，
 * 要求只返回修正后的完整 JSON；再次失败立即抛错，绝不无限重试或伪造字段。
 */
export type StructuredParser<T> = (text: string) => T

export interface StructuredRepairResponse {
  text: string
  costCents: number
}

export interface StructuredRepairOptions {
  /** 修复请求最多携带的上一次输出字符数，避免把超长正文原样再发一遍。 */
  maxPreviousChars?: number
  /** 错误信息中的产物名称，用于诊断。 */
  label?: string
}

export interface StructuredRepairResult<T> {
  value: T
  text: string
  costCents: number
  repaired: boolean
  attempts: number
}

const REPAIRABLE_CODES = new Set([
  'INK_SCHEMA_PARSE_FAILED',
  'INK_SCHEMA_FIELD_MISSING',
  'INK_DELTA_LEDGER_INCONSISTENT',
])

export function isRepairableSchemaError(error: unknown): error is InkError {
  return error instanceof InkError && REPAIRABLE_CODES.has(error.code)
}

export function buildJsonRepairPrompt(
  originalPrompt: string,
  previousOutput: string,
  error: unknown,
  options: StructuredRepairOptions = {},
): string {
  const message = error instanceof Error ? error.message : String(error)
  const maxChars = Math.max(1000, options.maxPreviousChars ?? 24_000)
  const previous = previousOutput.trim()
  const excerpt =
    previous.length > maxChars
      ? `${previous.slice(0, maxChars)}\n…（上一次输出过长，已截断；请按原任务补齐全部必填字段）`
      : previous
  return [
    originalPrompt.trim(),
    '',
    '## 结构化输出修复（只输出 JSON）',
    `上一次输出未通过结构校验：${message}`,
    '上一次输出：',
    excerpt,
    '请返回修正后的完整 JSON：保留已经正确的字段，补齐缺失字段或修正类型；不要解释，不要 Markdown 代码围栏，不要省略任何必填字段。',
  ].join('\n')
}

/**
 * 解析模型 JSON；仅在可修复的 schema 错误上执行一次 repair。
 *
 * `initial.costCents` 会与修复调用成本相加，调用方只需累加返回值。
 */
export async function parseWithRepair<T>(
  initial: { text: string; costCents: number },
  parse: StructuredParser<T>,
  repair: (error: InkError, previous: string) => Promise<StructuredRepairResponse>,
  options: StructuredRepairOptions = {},
): Promise<StructuredRepairResult<T>> {
  try {
    return {
      value: parse(initial.text),
      text: initial.text,
      costCents: initial.costCents,
      repaired: false,
      attempts: 1,
    }
  } catch (error) {
    if (!isRepairableSchemaError(error)) throw error
    const repaired = await repair(error, initial.text)
    try {
      return {
        value: parse(repaired.text),
        text: repaired.text,
        costCents: initial.costCents + repaired.costCents,
        repaired: true,
        attempts: 2,
      }
    } catch (second) {
      throw new InkError(
        'INK_SCHEMA_PARSE_FAILED',
        `${options.label ?? '结构化输出'}修复后仍未通过校验：${
          second instanceof Error ? second.message : String(second)
        }`,
        {
          firstError: error.message,
          repairError: second instanceof Error ? second.message : String(second),
          attempts: 2,
          costCents: initial.costCents + repaired.costCents,
        },
      )
    }
  }
}
