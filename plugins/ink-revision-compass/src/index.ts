import { definePlugin, defineTool, type PluginContext, type ToolResult } from '@inkcube/sdk'

/* ------------------------------------------------------------------ */
/* 配置与类型                                                          */
/* ------------------------------------------------------------------ */

export interface RevisionCompassConfig {
  /** 单侧文本上限；修订前后各算一次。 */
  maxChars: number
  /** 最多接收多少条 blocker/advisory 引文作为关注点。 */
  focusLimit: number
}

export interface RevisionCompassInput {
  before: string
  after: string
  focusQuotes?: string[]
}

export type RevisionFocusStatus = 'removed' | 'still-present' | 'introduced' | 'missing'

export interface RevisionFocusResult {
  quote: string
  status: RevisionFocusStatus
  message: string
}

export interface RevisionHunk {
  before: string[]
  after: string[]
}

export type RevisionVerdict = 'no-change' | 'targeted' | 'unrelated' | 'broad'

export interface RevisionImpactResult {
  beforeChars: number
  afterChars: number
  deltaChars: number
  beforeParagraphs: number
  afterParagraphs: number
  insertedChars: number
  deletedChars: number
  insertedParagraphs: number
  deletedParagraphs: number
  changedParagraphs: number
  equalParagraphs: number
  changedRatio: number
  longestUnchangedRun: number
  focus: RevisionFocusResult[]
  addressed: number
  stillPresent: number
  warnings: Array<{
    code: `RIV-${string}`
    severity: 'info' | 'warn' | 'risk'
    title: string
    message: string
  }>
  hunks: RevisionHunk[]
  verdict: RevisionVerdict
  label: string
  summary: string
}

const DEFAULT_CONFIG: RevisionCompassConfig = {
  maxChars: 100_000,
  focusLimit: 50,
}

export function readConfig(raw: unknown = {}): RevisionCompassConfig {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const maxChars =
    typeof value.maxChars === 'number' &&
    Number.isInteger(value.maxChars) &&
    value.maxChars >= 20_000 &&
    value.maxChars <= 500_000
      ? value.maxChars
      : DEFAULT_CONFIG.maxChars
  const focusLimit =
    typeof value.focusLimit === 'number' &&
    Number.isInteger(value.focusLimit) &&
    value.focusLimit >= 1 &&
    value.focusLimit <= 200
      ? value.focusLimit
      : DEFAULT_CONFIG.focusLimit
  return { maxChars, focusLimit }
}

/* ------------------------------------------------------------------ */
/* 文本与段落 diff                                                     */
/* ------------------------------------------------------------------ */

const graphemeSegmenter = new Intl.Segmenter('zh-Hans', { granularity: 'grapheme' })

export function countGraphemes(text: string): number {
  return [...graphemeSegmenter.segment(text.replace(/\s/gu, ''))].length
}

export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
}

function normalizeParagraph(paragraph: string): string {
  return paragraph.replace(/\s+/gu, ' ').trim()
}

function truncate(value: string, max = 160): string {
  const compact = value.replace(/\s+/gu, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max)}…`
}

/**
 * 段落级 LCS。章节通常 12–80 段，直接 DP 足够；超大文本退化为按段号配对，
 * 保证工具不会因为一次对比吃掉主进程内存。
 */
export function diffParagraphs(before: string[], after: string[]): RevisionHunk[] {
  const a = before.map(normalizeParagraph)
  const b = after.map(normalizeParagraph)
  if (a.length * b.length > 250_000) return diffByIndex(before, after)
  const width = b.length + 1
  const table = new Uint32Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0)
    }
  }
  const hunks: RevisionHunk[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      hunks.push({ before: [before[i] ?? ''], after: [after[j] ?? ''] })
      i += 1
      j += 1
      continue
    }
    const next: RevisionHunk = { before: [], after: [] }
    while (i < a.length && j < b.length && a[i] !== b[j]) {
      if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
        next.before.push(before[i] ?? '')
        i += 1
      } else {
        next.after.push(after[j] ?? '')
        j += 1
      }
    }
    // 同一段连续删/增合并为一个 hunk，避免表格里逐段断行。
    hunks.push(next)
  }
  while (i < a.length) {
    const last = hunks.at(-1)
    if (last && last.after.length === 0) last.before.push(before[i] ?? '')
    else hunks.push({ before: [before[i] ?? ''], after: [] })
    i += 1
  }
  while (j < b.length) {
    const last = hunks.at(-1)
    if (last && last.before.length === 0) last.after.push(after[j] ?? '')
    else hunks.push({ before: [], after: [after[j] ?? ''] })
    j += 1
  }
  return mergeEqualHunks(hunks)
}

function diffByIndex(before: string[], after: string[]): RevisionHunk[] {
  const hunks: RevisionHunk[] = []
  const length = Math.max(before.length, after.length)
  for (let index = 0; index < length; index += 1) {
    const left = before[index]
    const right = after[index]
    if (
      left !== undefined &&
      right !== undefined &&
      normalizeParagraph(left) === normalizeParagraph(right)
    ) {
      hunks.push({ before: [left], after: [right] })
      continue
    }
    const last = hunks.at(-1)
    if (last && last.before.length > 0 && last.after.length > 0) {
      hunks.push({
        before: left ? [left] : [],
        after: right ? [right] : [],
      })
      continue
    }
    hunks.push({ before: left ? [left] : [], after: right ? [right] : [] })
  }
  return mergeEqualHunks(hunks)
}

function mergeEqualHunks(hunks: RevisionHunk[]): RevisionHunk[] {
  const merged: RevisionHunk[] = []
  for (const hunk of hunks) {
    const equal =
      hunk.before.length === 1 &&
      hunk.after.length === 1 &&
      normalizeParagraph(hunk.before[0] ?? '') === normalizeParagraph(hunk.after[0] ?? '')
    const previous = merged.at(-1)
    const previousEqual =
      previous?.before.length === 1 &&
      previous.after.length === 1 &&
      normalizeParagraph(previous.before[0] ?? '') === normalizeParagraph(previous.after[0] ?? '')
    if (equal && previousEqual && previous) {
      previous.before.push(hunk.before[0] ?? '')
      previous.after.push(hunk.after[0] ?? '')
      continue
    }
    merged.push({ before: [...hunk.before], after: [...hunk.after] })
  }
  return merged
}

function isEqualHunk(hunk: RevisionHunk): boolean {
  return (
    hunk.before.length === hunk.after.length &&
    hunk.before.every(
      (paragraph, index) =>
        normalizeParagraph(paragraph) === normalizeParagraph(hunk.after[index] ?? ''),
    )
  )
}

/* ------------------------------------------------------------------ */
/* 分析                                                                */
/* ------------------------------------------------------------------ */

function focusMessage(status: RevisionFocusStatus): string {
  if (status === 'removed') return '引文已从当前正文移除；请确认对应问题确实修好，而不是整段删掉。'
  if (status === 'still-present') return '引文仍在当前正文中；该 blocker 可能尚未处理。'
  if (status === 'introduced') return '引文只在当前正文出现，可能是修订新增；请确认没有引入新问题。'
  return '引文在修订前后都不存在；锚点可能已失效，请人工确认。'
}

export function analyzeRevision(
  before: string,
  after: string,
  focusQuotes: string[],
  config: RevisionCompassConfig,
): RevisionImpactResult {
  const beforeParagraphs = splitParagraphs(before)
  const afterParagraphs = splitParagraphs(after)
  const rawHunks = diffParagraphs(beforeParagraphs, afterParagraphs)
  // LCS 在连续替换块尾部可能拆成“纯删除 + 纯插入”两个相邻 hunk；
  // 统计前先合并相邻非 equal hunk，避免把 3 段改写误计成 6 段。
  const hunks: RevisionHunk[] = []
  for (const hunk of rawHunks) {
    if (isEqualHunk(hunk)) {
      hunks.push(hunk)
      continue
    }
    const last = hunks.at(-1)
    if (last && !isEqualHunk(last)) {
      last.before.push(...hunk.before)
      last.after.push(...hunk.after)
    } else {
      hunks.push({ before: [...hunk.before], after: [...hunk.after] })
    }
  }
  let insertedParagraphs = 0
  let deletedParagraphs = 0
  let changedParagraphs = 0
  let insertedChars = 0
  let deletedChars = 0
  let equalParagraphs = 0
  let longestUnchangedRun = 0
  let currentRun = 0
  const changed: RevisionHunk[] = []
  for (const hunk of hunks) {
    if (isEqualHunk(hunk)) {
      equalParagraphs += hunk.before.length
      currentRun += hunk.before.length
      longestUnchangedRun = Math.max(longestUnchangedRun, currentRun)
      continue
    }
    currentRun = 0
    changed.push(hunk)
    insertedParagraphs += hunk.after.length
    deletedParagraphs += hunk.before.length
    // 1:1 改写只影响一个段落槽位，不能按删+增算成两段。
    changedParagraphs += Math.max(hunk.before.length, hunk.after.length)
    insertedChars += hunk.after.reduce((sum, paragraph) => sum + countGraphemes(paragraph), 0)
    deletedChars += hunk.before.reduce((sum, paragraph) => sum + countGraphemes(paragraph), 0)
  }
  const denominator = Math.max(1, beforeParagraphs.length, afterParagraphs.length)
  const changedRatio = Math.min(1, changedParagraphs / denominator)
  const quotes = [...new Set(focusQuotes.map((quote) => quote.trim()).filter(Boolean))].slice(
    0,
    config.focusLimit,
  )
  // Windows 项目可能混用 CRLF / LF；锚点匹配前统一换行，避免把同一段误判为新增/失效。
  const normalizedBefore = before.replace(/\r\n?/gu, '\n')
  const normalizedAfter = after.replace(/\r\n?/gu, '\n')
  const focus: RevisionFocusResult[] = quotes.map((quote) => {
    const needle = quote.replace(/\r\n?/gu, '\n')
    const beforeHas = normalizedBefore.includes(needle)
    const afterHas = normalizedAfter.includes(needle)
    const status: RevisionFocusStatus = beforeHas
      ? afterHas
        ? 'still-present'
        : 'removed'
      : afterHas
        ? 'introduced'
        : 'missing'
    return { quote, status, message: focusMessage(status) }
  })
  const addressed = focus.filter((item) => item.status === 'removed').length
  const stillPresent = focus.filter((item) => item.status === 'still-present').length
  const warnings: RevisionImpactResult['warnings'] = []
  if (changedParagraphs === 0) {
    warnings.push({
      code: 'RIV-01',
      severity: 'info',
      title: '没有改动',
      message: '当前正文与所选修订版本完全一致。',
    })
  }
  if (changedRatio >= 0.6 && changedParagraphs >= 6) {
    warnings.push({
      code: 'RIV-02',
      severity: 'warn',
      title: '大范围改写',
      message: `修订触及 ${Math.round(changedRatio * 100)}% 的段落；先确认主线、节拍和章末钩子没有被一起改掉。`,
    })
  }
  if (focus.length > 0 && addressed === 0 && changedParagraphs > 0) {
    warnings.push({
      code: 'RIV-03',
      severity: 'warn',
      title: '未命中关注引文',
      message: `修订改了 ${changedParagraphs} 段，但没有移除任何 blocker/advisory 引文；可能改在了无关段落。`,
    })
  }
  const missing = focus.filter((item) => item.status === 'missing').length
  if (missing > 0) {
    warnings.push({
      code: 'RIV-04',
      severity: 'info',
      title: '锚点失效',
      message: `${missing} 条关注引文在修订前后都不存在；请回看门控 issue 的原始上下文。`,
    })
  }
  if (insertedParagraphs > 0 && deletedParagraphs === 0) {
    warnings.push({
      code: 'RIV-05',
      severity: 'info',
      title: '只增不删',
      message: `本次修订新增 ${insertedParagraphs} 段、没有删除段落；确认不是用解释性文字掩盖原问题。`,
    })
  }
  const verdict: RevisionVerdict =
    changedParagraphs === 0
      ? 'no-change'
      : focus.length > 0 && addressed === 0
        ? 'unrelated'
        : changedRatio >= 0.6
          ? 'broad'
          : 'targeted'
  const label =
    verdict === 'no-change'
      ? '无改动'
      : verdict === 'unrelated'
        ? '未命中焦点'
        : verdict === 'broad'
          ? '大范围改写'
          : '针对修订'
  const summary =
    verdict === 'no-change'
      ? '当前正文与所选修订版本完全一致，没有可比较的改动。'
      : verdict === 'unrelated'
        ? `修订了 ${changedParagraphs} 段，但没有移除任何关注引文；优先检查是否改在无关段落。`
        : verdict === 'broad'
          ? `修订了 ${changedParagraphs} 段（约 ${Math.round(changedRatio * 100)}%），属于大范围改写；请复核主线与钩子。`
          : `修订了 ${changedParagraphs} 段，移除 ${addressed}/${focus.length} 条关注引文；改动范围集中。`
  return {
    beforeChars: countGraphemes(before),
    afterChars: countGraphemes(after),
    deltaChars: countGraphemes(after) - countGraphemes(before),
    beforeParagraphs: beforeParagraphs.length,
    afterParagraphs: afterParagraphs.length,
    insertedChars,
    deletedChars,
    insertedParagraphs,
    deletedParagraphs,
    changedParagraphs,
    equalParagraphs,
    changedRatio,
    longestUnchangedRun,
    focus,
    addressed,
    stillPresent,
    warnings,
    hunks: changed.slice(0, 20).map((hunk) => ({
      before: hunk.before.map((paragraph) => truncate(paragraph)),
      after: hunk.after.map((paragraph) => truncate(paragraph)),
    })),
    verdict,
    label,
    summary,
  }
}

/* ------------------------------------------------------------------ */
/* 插件贡献点                                                          */
/* ------------------------------------------------------------------ */

export function buildRevisionCompassTool(rawConfig: unknown = {}) {
  const config = readConfig(rawConfig)
  return defineTool({
    name: 'revision.impact',
    title: '修订影响报告',
    description:
      '对比修订前版本与当前正文的段落差异，统计改动范围，并检查 blocker/advisory 引文是否被移除、仍在或变为锚点失效。',
    scopes: ['text:read'],
    idempotent: true,
    validate(args: unknown): boolean {
      if (!args || typeof args !== 'object' || Array.isArray(args)) return false
      const value = args as Record<string, unknown>
      if (
        typeof value.before !== 'string' ||
        typeof value.after !== 'string' ||
        !value.before.trim() ||
        !value.after.trim()
      ) {
        return false
      }
      if (value.before.length > config.maxChars || value.after.length > config.maxChars)
        return false
      if (value.focusQuotes === undefined) return true
      return (
        Array.isArray(value.focusQuotes) &&
        value.focusQuotes.length <= config.focusLimit &&
        value.focusQuotes.every(
          (quote) => typeof quote === 'string' && quote.trim().length >= 2 && quote.length <= 2000,
        )
      )
    },
    async handler(args: unknown): Promise<ToolResult<RevisionImpactResult>> {
      const value = args as RevisionCompassInput
      const result = analyzeRevision(value.before, value.after, value.focusQuotes ?? [], config)
      return {
        ok: true,
        value: result,
        render: result.summary,
        meta: { total: result.hunks.length },
      }
    },
  })
}

export const revisionCompassTool = buildRevisionCompassTool()

export default definePlugin({
  id: 'ink-plugin-revision-compass',
  name: '修订罗盘',
  version: '0.1.0',
  kinds: ['tool', 'ui'],
  apply(ctx: PluginContext, rawConfig?: unknown) {
    const config = readConfig(rawConfig)
    ctx.registerTool(buildRevisionCompassTool(rawConfig))
    const scope = {
      panel: 'revision-compass',
      tool: 'revision.impact',
      maxChars: config.maxChars,
      focusLimit: config.focusLimit,
      mode: 'deterministic',
    }
    ctx.registerUi('manuscript.right.tab', {
      id: 'revision-compass-tab',
      title: '修订罗盘',
      description: '对比所选修订与当前正文，检查 blocker 引文是否被真正处理。',
      kind: 'panel',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'revision-compass-view',
      title: '修订罗盘',
      description: '选择修订版本，查看改动段落、字符数与关注引文的处理状态。',
      kind: 'page',
      data: scope,
    })
    ctx.log(
      `revision compass registered: tool=revision.impact focusLimit=${config.focusLimit} maxChars=${config.maxChars}`,
    )
  },
})
