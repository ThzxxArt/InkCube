import { InkError } from '@inkcube/contract'
import { parseModelJson } from './model-json.js'
import type { LedgerDeltaOperation } from './workspace.js'

export const LEDGER_ITEM_STATES = ['holding', 'destroyed', 'transferred', 'missing'] as const
const LEDGER_FORESHADOW_STATES = ['planted', 'advanced', 'paid', 'abandoned'] as const
const ITEM_STATE_ALIASES: Record<string, string> = {
  held: 'holding',
  hold: 'holding',
  持有: 'holding',
  保管: 'holding',
  lost: 'missing',
  遗失: 'missing',
  失踪: 'missing',
  下落不明: 'missing',
  destroyed: 'destroyed',
  销毁: 'destroyed',
  损毁: 'destroyed',
  transferred: 'transferred',
  转移: 'transferred',
  转交: 'transferred',
}

export function normalizeLedgerItemState(value: unknown): string | undefined {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return undefined
  const normalized = ITEM_STATE_ALIASES[raw] ?? raw
  return (LEDGER_ITEM_STATES as readonly string[]).includes(normalized) ? normalized : undefined
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function requireFields(
  operation: Record<string, unknown>,
  index: number,
  op: string,
  fields: readonly string[],
): void {
  const missing = fields.filter((field) => !textOf(operation[field]))
  if (missing.length > 0) {
    throw new InkError(
      'INK_DELTA_LEDGER_INCONSISTENT',
      `账本 delta 第 ${index + 1} 项 ${op} 缺 ${missing.join('/')}`,
    )
  }
}

/**
 * 校验单条账本 delta 的必填字段与枚举。
 *
 * 关键点：timeline.add 的 summary/storyTime 等字段必须在解析阶段就校验，
 * 这样 parseWithRepair 才能带着明确错误触发一次模型修复；如果等到
 * applyLedgerDelta 才抛错，整章生成会在 P7 直接崩溃，DB 事务虽回滚但
 * 用户看到的是不可恢复的失败。
 */
export interface LedgerDeltaValidationOptions {
  /** 已存在伏笔编号（大写）；用于在解析期拦截“新伏笔直接 paid/abandoned”。 */
  existingForeshadowCodes?: ReadonlySet<string>
}

export function validateLedgerDeltaOperations(
  rawOperations: readonly unknown[],
  options: LedgerDeltaValidationOptions = {},
): LedgerDeltaOperation[] {
  if (rawOperations.length > 100) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '账本 delta 必须是 ≤100 的数组')
  }
  return rawOperations.map((raw, index) => {
    const position = `第 ${index + 1} 项`
    if (!isRecord(raw)) {
      throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', `账本 delta ${position}必须是对象`)
    }
    const op = textOf(raw['op'])
    if (!op) {
      throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', `账本 delta ${position}缺 op`)
    }
    const operation: Record<string, unknown> = { ...raw, op }
    switch (op) {
      case 'entity.upsert':
        requireFields(operation, index, op, ['kind', 'name'])
        break
      case 'item.upsert': {
        requireFields(operation, index, op, ['name'])
        const state = raw['state']
        if (state !== undefined && !normalizeLedgerItemState(state)) {
          throw new InkError(
            'INK_DELTA_LEDGER_INCONSISTENT',
            state === ''
              ? `账本 delta ${position} item.upsert state 不能为空`
              : `账本 delta ${position} item.upsert state 非法：${String(state)}`,
          )
        }
        break
      }
      case 'foreshadow.upsert': {
        requireFields(operation, index, op, ['code', 'title'])
        const rawState = raw['state']
        if (rawState !== undefined && rawState !== null) {
          const state = typeof rawState === 'string' ? rawState.trim() : String(rawState)
          if (!state) {
            throw new InkError(
              'INK_DELTA_LEDGER_INCONSISTENT',
              `账本 delta ${position} foreshadow.upsert state 不能为空`,
            )
          }
          if (!(LEDGER_FORESHADOW_STATES as readonly string[]).includes(state)) {
            throw new InkError(
              'INK_DELTA_LEDGER_INCONSISTENT',
              `账本 delta ${position} foreshadow.upsert state 非法：${String(state)}`,
            )
          }
          operation['state'] = state
          const code = textOf(operation['code']).trim().toUpperCase()
          if (
            options.existingForeshadowCodes &&
            (state === 'paid' || state === 'abandoned') &&
            !options.existingForeshadowCodes.has(code)
          ) {
            throw new InkError(
              'INK_DELTA_LEDGER_INCONSISTENT',
              `账本 delta ${position} 新伏笔 ${code} 只能从 planted 或 advanced 开始`,
            )
          }
        }
        break
      }
      case 'timeline.add': {
        if (operation['storyTime'] === undefined && raw['story_time'] !== undefined) {
          operation['storyTime'] = raw['story_time']
        }
        requireFields(operation, index, op, ['storyTime', 'summary'])
        break
      }
      case 'faction.upsert':
        requireFields(operation, index, op, ['a', 'b', 'relation'])
        break
      case 'power.upsert':
        requireFields(operation, index, op, ['owner', 'name'])
        break
      case 'address.upsert':
        requireFields(operation, index, op, ['from', 'to', 'term'])
        break
      default:
        throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', `账本 delta ${position}未知操作：${op}`)
    }
    return operation as LedgerDeltaOperation
  })
}

export function parseLedgerDeltaPayload(
  text: string,
  options: LedgerDeltaValidationOptions = {},
): LedgerDeltaOperation[] {
  const raw = parseModelJson(text, '账本 delta')
  if (!isRecord(raw) || !Array.isArray(raw['delta'])) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '账本 delta 必须是 ≤100 的数组')
  }
  return validateLedgerDeltaOperations(raw['delta'], options)
}
