/**
 * 上下文装配器（规则书 §13.2）。
 *
 * 只做确定性裁剪：按优先级选块、按整块丢弃，绝不在句子中间截断。
 * 装配结果同时产出 context_meta.v2，写入轨迹的 request 快照。
 */

export type ContextBlockKind =
  | 'brief'
  | 'chapter_plan'
  | 'prev_summary'
  | 'handoff'
  | 'ledger'
  | 'world_plan'
  | 'style_pack'
  | 'prev_text'
  | 'chapter_text'
  | 'issues'
  | 'extra'

export interface ContextBlock {
  /** 轨迹里展示的块名，例如 chapter_plan / prev_summary */
  id: string
  kind: ContextBlockKind
  /** 块内容；为空时会被忽略 */
  content: string
  /** 数字越小越先进入预算 */
  priority: number
  /** required 块即使超预算也保留，但会在 meta 中记录 over_budget */
  required?: boolean
  source?: string
  /** 可选：只保留这些字段（用于摘要卡按字段裁剪） */
  fields?: string[]
}

export interface ContextMetaV2 {
  version: 2
  budget: { total: number; used: number; reservedOut: number }
  included: Array<{
    block: string
    kind: ContextBlockKind
    tokens: number
    source?: string
    overBudget?: boolean
  }>
  dropped: Array<{
    block: string
    kind: ContextBlockKind
    reason: 'over_budget' | 'empty'
    tokens: number
    where?: string
  }>
  truncated: Array<{
    block: string
    fieldsDropped: string[]
    reason: 'over_budget'
  }>
}

export interface ContextAssembly {
  prompt: string
  meta: ContextMetaV2
}

export interface AssembleContextOptions {
  /** 模型上下文总预算，默认 64000 token */
  totalTokens?: number
  /** 预留给输出的 token，默认 12000 */
  reservedOut?: number
}

const DEFAULT_TOTAL_TOKENS = 64_000
const DEFAULT_RESERVED_OUT = 12_000

/**
 * 保守估算：中文按 1 字 ≈ 1 token，英文按 4 字符 ≈ 1 token。
 * 宁可低估预算，也不让请求越过模型上下文。
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/gu) ?? []).length
  const rest = text.length - cjk
  return Math.max(1, cjk + Math.ceil(rest / 4))
}

export function assembleContext(
  blocks: ContextBlock[],
  options: AssembleContextOptions = {},
): ContextAssembly {
  const total = Math.max(1000, Math.round(options.totalTokens ?? DEFAULT_TOTAL_TOKENS))
  const reservedOut = Math.max(
    0,
    Math.min(total - 1, Math.round(options.reservedOut ?? DEFAULT_RESERVED_OUT)),
  )
  const budget = total - reservedOut
  const included: ContextMetaV2['included'] = []
  const dropped: ContextMetaV2['dropped'] = []
  const truncated: ContextMetaV2['truncated'] = []
  const accepted: Array<{ block: ContextBlock; content: string; tokens: number }> = []
  let used = 0

  const ordered = [...blocks].sort((left, right) => {
    if (left.required !== right.required) return left.required ? -1 : 1
    if (left.priority !== right.priority) return left.priority - right.priority
    return left.id.localeCompare(right.id)
  })

  for (const block of ordered) {
    const content = renderBlock(block)
    if (!content.trim()) {
      dropped.push({
        block: block.id,
        kind: block.kind,
        reason: 'empty',
        tokens: 0,
        where: block.source,
      })
      continue
    }
    const tokens = estimateTokens(content)
    const overBudget = used + tokens > budget
    if (overBudget && !block.required) {
      dropped.push({
        block: block.id,
        kind: block.kind,
        reason: 'over_budget',
        tokens,
        where: block.source,
      })
      continue
    }
    if (block.fields?.length && block.kind === 'prev_summary') {
      try {
        const original = JSON.parse(block.content) as Record<string, unknown>
        const fieldsDropped = Object.keys(original).filter(
          (field) => !block.fields!.includes(field),
        )
        if (fieldsDropped.length > 0) {
          truncated.push({ block: block.id, fieldsDropped, reason: 'over_budget' })
        }
      } catch {
        // 非 JSON 摘要保持原文，不伪造 truncated 记录
      }
    }
    used += tokens
    accepted.push({ block, content, tokens })
    included.push({
      block: block.id,
      kind: block.kind,
      tokens,
      ...(block.source ? { source: block.source } : {}),
      ...(overBudget ? { overBudget: true } : {}),
    })
  }

  const prompt = accepted
    .map((entry) => `### ${entry.block.id}\n${entry.content.trim()}`)
    .join('\n\n')
  return {
    prompt,
    meta: {
      version: 2,
      budget: { total, used, reservedOut },
      included,
      dropped,
      truncated,
    },
  }
}

export function jsonBlock(id: string, kind: ContextBlockKind, value: unknown): string {
  if (value === undefined || value === null) return ''
  return `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``
}

function renderBlock(block: ContextBlock): string {
  if (block.fields?.length && block.kind === 'prev_summary') {
    try {
      const parsed = JSON.parse(block.content) as Record<string, unknown>
      const kept = Object.fromEntries(block.fields.map((field) => [field, parsed[field]]))
      return JSON.stringify(kept, null, 2)
    } catch {
      return block.content
    }
  }
  return block.content
}
