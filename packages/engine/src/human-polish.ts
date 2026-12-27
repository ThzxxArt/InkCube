import {
  HUMAN_POLISH_CATEGORIES,
  InkError,
  type HumanPolishAuditSummary,
  type HumanPolishCategory,
  type HumanPolishEdit,
  type HumanPolishRejected,
} from '@inkcube/contract'
import type { HumanTextureAudit } from '@inkcube/rules'
import { parseModelJson } from './model-json.js'

/** 单次定点精修最多接受的逐字修改对；避免模型把整章拆成几十处微改。 */
export const MAX_HUMAN_POLISH_EDITS = 12
const MAX_EDIT_CHARS = 4000
const MAX_PAYLOAD_EDITS = 50

export interface RawHumanPolishEdit {
  before?: unknown
  after?: unknown
  category?: unknown
  reason?: unknown
}

export interface ValidatedHumanPolishResult {
  edits: HumanPolishEdit[]
  rejected: HumanPolishRejected[]
}

export interface HumanPolishValidateOptions {
  maxEdits?: number
  /** 账本/章卡中的专有事实（人物、别称、物品、POV）；编辑删除其唯一出现时拒绝。 */
  protectedTokens?: readonly string[]
}

interface ResolvedEdit {
  edit: HumanPolishEdit
  start: number
  end: number
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function categoryOf(value: unknown): HumanPolishCategory {
  return typeof value === 'string' && (HUMAN_POLISH_CATEGORIES as readonly string[]).includes(value)
    ? (value as HumanPolishCategory)
    : 'other'
}

function clipReason(value: string, max = 80): string {
  const compact = value.replace(/\s+/gu, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max)}…`
}

/**
 * 解析模型返回的定点精修 JSON。只做结构校验；逐字定位、唯一性与重叠
 * 校验由 validateHumanPolishEdits 完成，结构损坏时交给上层 JSON 修复。
 */
export function parseHumanPolishPayload(raw: string): RawHumanPolishEdit[] {
  const parsed = parseModelJson(raw, '去 AI 味精修')
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '去 AI 味精修输出必须是对象')
  }
  const edits = (parsed as { edits?: unknown }).edits
  if (!Array.isArray(edits)) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '去 AI 味精修输出缺 edits 数组')
  }
  if (edits.length > MAX_PAYLOAD_EDITS) {
    throw new InkError(
      'INK_SCHEMA_FIELD_MISSING',
      `去 AI 味精修 edits 超过 ${MAX_PAYLOAD_EDITS} 条上限`,
    )
  }
  return edits.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `edits[${index}] 必须是对象`)
    }
    const record = item as Record<string, unknown>
    if (typeof record.before !== 'string' || typeof record.after !== 'string') {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `edits[${index}] 必须包含 before/after 字符串`)
    }
    return {
      before: record.before,
      after: record.after,
      category: record.category,
      reason: record.reason,
    }
  })
}

function headingEndOf(body: string): number {
  const match = /^#{1,6}[ \t][^\n]*/u.exec(body)
  return match ? match[0].length : 0
}

function hasHeadingInjection(after: string): boolean {
  return /(?:^|\n)[ \t]*#{1,6}(?:[ \t]|$)/u.test(after)
}

/**
 * 章节正文禁止 Markdown/HTML/零宽字符（R-F-01/02/12）；逐字修改对不能把
 * 本来干净的正文改回格式阻断状态。单星号/单下划线可能出现在普通文字中，
 * 只拦截明确的格式残留。
 */
function hasFormattingInjection(after: string): boolean {
  return (
    /\*\*|__|`/u.test(after) ||
    /(?:^|\n)[ \t]*(?:[-+*][ \t]|>[ \t]?)/u.test(after) ||
    /<\/?[a-zA-Z][^>]*>|&[a-zA-Z][a-zA-Z0-9]{1,31};/u.test(after) ||
    /[\u200B-\u200F\uFEFF]/u.test(after)
  )
}

function numericTokens(value: string): string[] {
  const matches = value.match(/[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*/gu) ?? []
  return [...new Set(matches.filter((token) => /\d/u.test(token)))]
}

function resolveHumanPolishEdits(
  body: string,
  rawEdits: ReadonlyArray<RawHumanPolishEdit>,
  maxEdits: number,
  protectedTokens: readonly string[] = [],
): { resolved: ResolvedEdit[]; rejected: HumanPolishRejected[] } {
  const headingEnd = headingEndOf(body)
  const rejected: HumanPolishRejected[] = []
  const accepted: Array<{
    raw: RawHumanPolishEdit
    before: string
    after: string
    start: number
    end: number
  }> = []
  const reject = (before: string, reason: string): void => {
    rejected.push({ before: clipReason(before), reason })
  }

  for (const raw of rawEdits) {
    const before = text(raw.before)
    const after = text(raw.after)
    if (!before || !after) {
      reject(before || '(空)', '修改前/后文本不能为空')
      continue
    }
    if (before === after) {
      reject(before, '修改前后相同，未产生变化')
      continue
    }
    if (before.length < 2) {
      reject(before, '定位文本过短，无法安全定位')
      continue
    }
    if (before.length > MAX_EDIT_CHARS || after.length > MAX_EDIT_CHARS) {
      reject(before, `单条修改超过 ${MAX_EDIT_CHARS} 字上限`)
      continue
    }
    if (hasHeadingInjection(after)) {
      reject(before, '定点修改不得新增或改写章节标题')
      continue
    }
    if (hasFormattingInjection(after)) {
      reject(before, '修改不得引入 Markdown/HTML 或零宽字符')
      continue
    }
    const start = body.indexOf(before)
    if (start < 0) {
      reject(before, '原文未在正文中逐字出现')
      continue
    }
    // 从 start+1 复查：能识别 "哈哈哈" 在 "哈哈哈哈" 中重叠出现两次，
    // 避免只搜完第一段后漏掉重叠匹配而误当唯一。
    if (body.indexOf(before, start + 1) >= 0) {
      reject(before, '原文出现多次，需要包含更长上下文才能唯一定位')
      continue
    }
    const end = start + before.length
    if (headingEnd > 0 && start < headingEnd) {
      reject(before, '定点修改不得改动章节标题')
      continue
    }
    if (accepted.some((item) => start < item.end && end > item.start)) {
      reject(before, '与前面的修改范围重叠')
      continue
    }
    // 替换不能把后文/前文已有句子再复制一遍（例如整段删改时把下一句
    // 当作 after 填进去，会造成相邻重复句）。
    const nextText = body.slice(end).replace(/^\s+/u, '')
    const previousText = body.slice(0, start).replace(/\s+$/u, '')
    if (after.length >= 2 && (nextText.startsWith(after) || previousText.endsWith(after))) {
      reject(before, '替换文本与相邻原文重复，可能造成重复句')
      continue
    }
    // 编号/数字与账本专名是最容易被“删掉 AI 腔句子”顺手抹掉的事实；
    // 若该 token 只在本次修改范围内出现，after 必须保留它，否则拒绝。
    // 标题行的章号/标题不参与“别处还出现过”的豁免，避免标题里的数字掩护正文事实被删。
    const beforeContext = body.slice(headingEnd, start)
    const afterContext = body.slice(end)
    const missingNumbers = numericTokens(before).filter(
      (token) =>
        !after.includes(token) && !beforeContext.includes(token) && !afterContext.includes(token),
    )
    if (missingNumbers.length > 0) {
      reject(before, `修改删除了不可丢失的数字/编号：${missingNumbers.join('、')}`)
      continue
    }
    const introducedNumbers = numericTokens(after).filter(
      (token) =>
        !before.includes(token) && !beforeContext.includes(token) && !afterContext.includes(token),
    )
    if (introducedNumbers.length > 0) {
      reject(before, `修改新增了原文没有的数字/编号：${introducedNumbers.join('、')}`)
      continue
    }
    // 受保护专名可能被修改区间的边界切成两半：不能只检查完整落在 before 内的 token，
    // 还要检查与 [start, end) 相交的 token；若该 token 在修改区间外没有其他出现，
    // 替换后的 after 必须仍保留它。
    const missingFacts = protectedTokens.filter((token) => {
      if (token.length < 2) return false
      let cursor = 0
      let overlaps = false
      let appearsOutside = false
      while (cursor <= body.length) {
        const index = body.indexOf(token, cursor)
        if (index < 0) break
        if (index < end && index + token.length > start) overlaps = true
        else appearsOutside = true
        cursor = index + 1
      }
      if (!overlaps || appearsOutside) return false
      return !after.includes(token)
    })
    if (missingFacts.length > 0) {
      reject(before, `修改删除了不可丢失的事实/专名：${missingFacts.join('、')}`)
      continue
    }
    if (accepted.length >= maxEdits) {
      reject(before, `超过单次最多 ${maxEdits} 处修改上限`)
      continue
    }
    accepted.push({ raw, before, after, start, end })
  }

  accepted.sort((left, right) => left.start - right.start)
  const resolved = accepted.map((item, index) => {
    const rawReason = text(item.raw.reason)
    const reason = rawReason
      ? rawReason.length > 500
        ? `${rawReason.slice(0, 500)}…`
        : rawReason
      : '调整表达，使语义更具体自然。'
    return {
      start: item.start,
      end: item.end,
      edit: {
        id: `edit-${index + 1}`,
        category: categoryOf(item.raw.category),
        before: item.before,
        after: item.after,
        reason,
      },
    }
  })
  return { resolved, rejected }
}

export function validateHumanPolishEdits(
  body: string,
  rawEdits: ReadonlyArray<RawHumanPolishEdit>,
  options: HumanPolishValidateOptions = {},
): ValidatedHumanPolishResult {
  const { resolved, rejected } = resolveHumanPolishEdits(
    body,
    rawEdits,
    options.maxEdits ?? MAX_HUMAN_POLISH_EDITS,
    options.protectedTokens,
  )
  return { edits: resolved.map((item) => item.edit), rejected }
}

export function applyHumanPolishEdits(
  body: string,
  edits: ReadonlyArray<RawHumanPolishEdit>,
  options: HumanPolishValidateOptions = {},
): { text: string; applied: number; rejected: HumanPolishRejected[]; edits: HumanPolishEdit[] } {
  const { resolved, rejected } = resolveHumanPolishEdits(
    body,
    edits,
    options.maxEdits ?? MAX_PAYLOAD_EDITS,
    options.protectedTokens,
  )
  if (resolved.length === 0) return { text: body, applied: 0, rejected, edits: [] }
  const chunks: string[] = []
  let cursor = 0
  for (const item of resolved) {
    chunks.push(body.slice(cursor, item.start), item.edit.after)
    cursor = item.end
  }
  chunks.push(body.slice(cursor))
  return {
    text: chunks.join(''),
    applied: resolved.length,
    rejected,
    edits: resolved.map((item) => item.edit),
  }
}

export function summarizeHumanTextureAudit(audit: HumanTextureAudit): HumanPolishAuditSummary {
  return {
    chars: audit.chars,
    sentenceCount: audit.sentenceCount,
    paragraphCount: audit.paragraphCount,
    translationese: audit.counts.translationese,
    aiCliche: audit.counts.aiCliche,
    abstractDensity: Math.round(audit.abstractDensity * 10) / 10,
    weakModifier: audit.counts.weakModifier,
    weakModifierDensity: Math.round(audit.weakModifierDensity * 10) / 10,
    omniscient: audit.counts.omniscient,
    parallel: audit.counts.parallel,
    metaphorDensity: Math.round(audit.metaphorDensity * 10) / 10,
    sentenceLengthCv: Math.round(audit.sentenceLengthCv * 100) / 100,
    shortSentenceRatio: Math.round(audit.shortSentenceRatio * 1000) / 1000,
    shortSentenceRun: audit.shortSentenceRun,
    paragraphLengthCv: Math.round(audit.paragraphLengthCv * 100) / 100,
    singleSentenceParagraphRatio: Math.round(audit.singleSentenceParagraphRatio * 1000) / 1000,
    dialogueRatio: Math.round(audit.dialogueRatio * 1000) / 1000,
    shortDialogueRatio: Math.round(audit.shortDialogueRatio * 1000) / 1000,
    signals: audit.signals,
  }
}
