import { existsSync, readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { InkError, type GateSeverity, type Platform } from '@inkcube/contract'
import {
  DEFAULT_RULE_SEVERITIES,
  defaultRuleSeverity,
  isKnownRuleCode,
} from './rulepack-defaults.js'

const severitySchema = z.enum(['blocking', 'advisory', 'report'])
const ownerSchema = z.enum(['format', 'language', 'plot', 'continuity', 'compliance', 'style'])
const wordSpecSchema = z
  .object({
    file: z.string().min(1),
    maxLen: z.number().int().positive().max(64).optional(),
  })
  .strict()

const scoreSpecSchema = z
  .object({
    max: z.number().int().positive().max(1000).optional(),
    target: z
      .tuple([z.number().nonnegative(), z.number().nonnegative()])
      .refine(([min, max]) => min <= max, { message: 'scores.target 必须 min ≤ max' })
      .optional(),
  })
  .strict()

const thresholdsSchema = z
  .object({
    paragraphMax: z.number().int().min(80).max(600).optional(),
    avgSentenceLen: z
      .object({ min: z.number().positive(), max: z.number().positive() })
      .strict()
      .refine(({ min, max }) => min <= max, { message: 'thresholds.avgSentenceLen 必须 min ≤ max' })
      .optional(),
    repeatNgram: z.number().min(0.01).max(0.2).optional(),
    minScore: z.number().int().min(90).max(140).optional(),
  })
  .strict()

const baseCodeSchema = z
  .object({
    severity: severitySchema.optional(),
    owner: ownerSchema,
    exempt: z.boolean().optional(),
    downgrade: z.boolean().optional(),
  })
  .strict()

const extensionCodeSchema = z
  .object({
    severity: severitySchema.optional(),
    owner: ownerSchema.optional(),
    exempt: z.boolean().optional(),
    downgrade: z.boolean().optional(),
  })
  .strict()

const ruleCodeKey = z.string().regex(/^R-[FLPCXS]-\d{2}$/u)
const exemptionsSchema = z.object({ allow: z.array(ruleCodeKey).max(200) }).strict()
const mutexSchema = z.array(z.tuple([ruleCodeKey, ruleCodeKey])).max(200)

const rulepackSchema = z
  .object({
    schema: z.literal('inkcube/rulepack@1'),
    id: z.string().min(1),
    version: z.string().min(1),
    locale: z.string().min(1).optional(),
    words: z.record(z.string(), wordSpecSchema).optional(),
    regex: z.record(z.string().min(1), z.string().min(1).max(2000)).optional(),
    thresholds: thresholdsSchema.optional(),
    scores: z.record(z.string(), scoreSpecSchema).optional(),
    codes: z.record(ruleCodeKey, baseCodeSchema).optional(),
    exemptions: exemptionsSchema.optional(),
    mutex: mutexSchema.optional(),
  })
  .passthrough()

const extensionSchema = z
  .object({
    schema: z.literal('inkcube/rulepack-ext@1'),
    id: z.string().min(1),
    version: z.string().min(1),
    extends: z.string().min(1).optional(),
    platform: z.string().min(1).optional(),
    words: z.record(z.string(), wordSpecSchema).optional(),
    thresholds: thresholdsSchema.optional(),
    scores: rulepackSchema.shape.scores.optional(),
    codes: z.record(ruleCodeKey, extensionCodeSchema).optional(),
    overrides: z
      .record(
        ruleCodeKey,
        z.object({ severity: severitySchema, downgrade: z.boolean().optional() }).strict(),
      )
      .optional(),
    exemptions: exemptionsSchema.optional(),
    mutex: mutexSchema.optional(),
  })
  .passthrough()

export interface RulepackThresholds {
  paragraphMax: number
  avgSentenceMin: number
  avgSentenceMax: number
  repeatNgram: number
  minScore: number
}

export interface RulepackRuntime {
  id: string
  version: string
  locale: string
  platform?: Platform
  words: {
    aiPhrases: string[]
    cliche: string[]
    platform: string[]
  }
  /** 词表是否由规则包显式声明；声明为空数组时不得回退内置常量。 */
  wordLists?: {
    aiPhrases: boolean
    cliche: boolean
    platform: boolean
  }
  thresholds: RulepackThresholds
  /** 规则包声明的评分目标；未声明时由 scoring.ts 使用内置默认值。 */
  scores: Record<string, { max?: number; target?: [number, number] }>
  codes: Record<string, { severity?: GateSeverity; exempt?: boolean; owner?: string }>
  /** 允许豁免的规则码白名单（规则包 exemptions.allow）。 */
  exemptions: string[]
  /** 互斥规则码：同时命中时保留更严重/更靠前的一条，抑制另一条。 */
  mutex: Array<[string, string]>
  sourcePath: string
}

const DEFAULT_THRESHOLDS: RulepackThresholds = {
  paragraphMax: 260,
  avgSentenceMin: 18,
  avgSentenceMax: 34,
  repeatNgram: 0.06,
  minScore: 120,
}

const SEVERITY_RANK: Record<GateSeverity, number> = {
  report: 0,
  advisory: 1,
  blocking: 2,
}

/** 嵌套量词是灾难性回溯的典型来源，例如 `(a+)+`、`((a+))*`、`(a+){1,}` 或反向引用。 */
export function hasUnsafeRegexPattern(pattern: string): boolean {
  const stack: boolean[] = [false]
  let inClass = false
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index] ?? ''
    if (char === '\\') {
      const next = pattern[index + 1] ?? ''
      if (/[1-9]/u.test(next)) return true
      index += 1
      continue
    }
    if (inClass) {
      if (char === ']') inClass = false
      continue
    }
    if (char === '[') {
      inClass = true
      continue
    }
    if (char === '(') {
      // 跳过非捕获组/断言前缀，不把其中的 `?` 误当成量词。
      let cursor = index + 1
      if (pattern[cursor] === '?') {
        const next = pattern[cursor + 1] ?? ''
        if (next === ':' || next === '=' || next === '!') {
          cursor += 2
        } else if (next === '<' && ['=', '!'].includes(pattern[cursor + 2] ?? '')) {
          cursor += 3
        } else if (next === '<') {
          const end = pattern.indexOf('>', cursor + 2)
          cursor = end >= 0 ? end + 1 : cursor + 2
        }
      }
      index = cursor - 1
      stack.push(false)
      continue
    }
    if (char === ')') {
      const inner = stack.pop() ?? false
      if (stack.length === 0) stack.push(false)
      const next = pattern[index + 1] ?? ''
      let quantified = false
      if (next === '*' || next === '+' || next === '?') quantified = true
      else if (next === '{') {
        const match = /^\{\d+(?:,\d*)?\}/u.exec(pattern.slice(index + 1))
        if (match) quantified = true
      }
      if (inner && quantified) return true
      if (inner || quantified) stack[stack.length - 1] = true
      continue
    }
    if (char === '*' || char === '+' || char === '?') {
      stack[stack.length - 1] = true
      continue
    }
    if (char === '{') {
      const match = /^\{\d+(?:,\d*)?\}/u.exec(pattern.slice(index))
      if (match) {
        stack[stack.length - 1] = true
        index += match[0].length - 1
      }
    }
  }
  return false
}

let configuredRoot: string | undefined
const cache = new Map<string, RulepackRuntime>()

/**
 * 桌面/引擎启动时配置一次资源根；detectAll/lintText 在未显式传入
 * rulepack 时使用该根下的 zh-base + 平台扩展。
 */
export function configureRulepackRoot(rulepackRoot: string): void {
  configuredRoot = rulepackRoot
  cache.clear()
}

export function getConfiguredRulepackRoot(): string | undefined {
  return configuredRoot
}

export function loadRulepackRuntime(
  rulepackRoot: string,
  platform?: Platform,
): RulepackRuntime | null {
  const basePath = join(rulepackRoot, 'zh-base.rulepack.yaml')
  if (!existsSync(basePath)) return null
  const key = `${rulepackRoot}::${platform ?? 'none'}`
  const cached = cache.get(key)
  if (cached) return cached

  const base = parseRulepack(basePath)
  const extPath =
    platform && platform !== 'none'
      ? join(rulepackRoot, `platform-${platform}.ext.yaml`)
      : undefined
  const extension = extPath && existsSync(extPath) ? parseExtension(extPath) : null
  if (extension && extension.extends && extension.extends !== base.id) {
    throw new InkError(
      'INK_RULEPACK_INVALID',
      `扩展包 ${extension.id} 的 extends ${extension.extends} 与主包 ${base.id} 不匹配`,
    )
  }

  const codes = compileRulepackCodes(base, extension, extPath ?? basePath)
  const aiSpecs = [base.words?.ai_phrases, extension?.words?.ai_phrases].filter(
    (spec): spec is NonNullable<typeof spec> => Boolean(spec),
  )
  const clicheSpecs = [base.words?.cliche, extension?.words?.cliche].filter(
    (spec): spec is NonNullable<typeof spec> => Boolean(spec),
  )
  const platformSpecs = [base.words?.platform, extension?.words?.platform].filter(
    (spec): spec is NonNullable<typeof spec> => Boolean(spec),
  )
  const words = {
    aiPhrases: readMergedWords(rulepackRoot, aiSpecs),
    cliche: readMergedWords(rulepackRoot, clicheSpecs),
    platform: readMergedWords(rulepackRoot, platformSpecs),
  }
  const wordLists = {
    aiPhrases: aiSpecs.length > 0,
    cliche: clicheSpecs.length > 0,
    platform: platformSpecs.length > 0,
  }
  const thresholds: RulepackThresholds = {
    ...DEFAULT_THRESHOLDS,
    ...runtimeThresholdPatch(base.thresholds),
    ...runtimeThresholdPatch(extension?.thresholds),
  }
  const runtime: RulepackRuntime = {
    id: base.id,
    version: extension ? `${base.version}+${extension.version}` : base.version,
    locale: base.locale ?? 'zh-CN',
    ...(platform && platform !== 'none' ? { platform } : {}),
    words,
    wordLists,
    thresholds,
    scores: {
      ...(base.scores ?? {}),
      ...(extension?.scores ?? {}),
    },
    codes,
    exemptions: [
      ...new Set([...(base.exemptions?.allow ?? []), ...(extension?.exemptions?.allow ?? [])]),
    ],
    mutex: [...(base.mutex ?? []), ...(extension?.mutex ?? [])].map(
      ([left, right]) => [left, right] as [string, string],
    ),
    sourcePath: basePath,
  }
  cache.set(key, runtime)
  return runtime
}

function runtimeThresholdPatch(
  raw: z.infer<typeof thresholdsSchema> | undefined,
): Partial<RulepackThresholds> {
  if (!raw) return {}
  const patch: Partial<RulepackThresholds> = {}
  if (raw.paragraphMax !== undefined) patch.paragraphMax = raw.paragraphMax
  if (raw.avgSentenceLen) {
    patch.avgSentenceMin = raw.avgSentenceLen.min
    patch.avgSentenceMax = raw.avgSentenceLen.max
  }
  if (raw.repeatNgram !== undefined) patch.repeatNgram = raw.repeatNgram
  if (raw.minScore !== undefined) patch.minScore = raw.minScore
  return patch
}

/**
 * 规则包 mutex 生效：每对互斥码若同时命中，保留严重度更高者；
 * 严重度相同保留互斥表中靠前的一者，抑制另一条，避免同一现象双重计数。
 */
export function filterRulepackMutex<T extends { code: string; severity: GateSeverity }>(
  findings: readonly T[],
  runtime: RulepackRuntime | null,
): T[] {
  if (!runtime || runtime.mutex.length === 0) return [...findings]
  const severityByCode = new Map<string, GateSeverity>()
  for (const item of findings) {
    if (!severityByCode.has(item.code)) severityByCode.set(item.code, item.severity)
  }
  const suppressed = new Set<string>()
  for (const [left, right] of runtime.mutex) {
    const leftSeverity = severityByCode.get(left)
    const rightSeverity = severityByCode.get(right)
    if (!leftSeverity || !rightSeverity) continue
    if (SEVERITY_RANK[leftSeverity] >= SEVERITY_RANK[rightSeverity]) suppressed.add(right)
    else suppressed.add(left)
  }
  if (suppressed.size === 0) return [...findings]
  return findings.filter((item) => !suppressed.has(item.code))
}

export function activeRulepack(platform?: Platform): RulepackRuntime | null {
  if (!configuredRoot) return null
  try {
    return loadRulepackRuntime(configuredRoot, platform)
  } catch {
    // 运行时规则包损坏不能悄悄改变判定；由调用方显式传入或回退内置常量。
    return null
  }
}

/**
 * 规则书 §9.2 编译期断言：owner 唯一、引用完整、阈值合法、
 * 正则安全与 severity 只升不降（降级必须显式 downgrade: true）。
 */
function compileRulepackCodes(
  base: z.infer<typeof rulepackSchema>,
  extension: z.infer<typeof extensionSchema> | null,
  path: string,
): RulepackRuntime['codes'] {
  const invalid = (message: string): never => {
    throw new InkError('INK_RULEPACK_INVALID', `规则包编译断言失败：${message}`, { path })
  }
  const merged: RulepackRuntime['codes'] = {}
  for (const [code, entry] of Object.entries(base.codes ?? {})) {
    if (!isKnownRuleCode(code)) invalid(`未知规则码：${code}`)
    const fallback = defaultRuleSeverity(code)
    if (!fallback) return invalid(`规则码不在默认表：${code}`)
    if (entry.severity && SEVERITY_RANK[entry.severity] < SEVERITY_RANK[fallback]) {
      if (!entry.downgrade) {
        invalid(`规则码 ${code} 不允许静默降级：${fallback} → ${entry.severity}`)
      }
    }
    merged[code] = {
      ...(entry.severity ? { severity: entry.severity } : {}),
      owner: entry.owner,
      ...(entry.exempt !== undefined ? { exempt: entry.exempt } : {}),
    }
  }

  const validateExemptionsAndMutex = (
    source: '主包' | '扩展包',
    exemptions: { allow?: string[] } | undefined,
    mutex: Array<[string, string]> | undefined,
  ): void => {
    for (const code of exemptions?.allow ?? []) {
      if (!isKnownRuleCode(code)) invalid(`${source} exemptions.allow 引用了未知规则码：${code}`)
    }
    for (const pair of mutex ?? []) {
      const [left, right] = pair
      if (!isKnownRuleCode(left) || !isKnownRuleCode(right)) {
        invalid(`${source} mutex 引用了未知规则码：${left} / ${right}`)
      }
      if (left === right) invalid(`${source} mutex 不能引用同一个规则码：${left}`)
    }
  }
  validateExemptionsAndMutex('主包', base.exemptions, base.mutex)
  for (const [name, pattern] of Object.entries(base.regex ?? {})) {
    assertSafeRegex(name, pattern, invalid)
  }

  if (!extension) return merged
  validateExemptionsAndMutex('扩展包', extension.exemptions, extension.mutex)

  const applyPatch = (
    source: 'overrides' | 'codes',
    code: string,
    patch: { severity?: GateSeverity; owner?: string; exempt?: boolean; downgrade?: boolean },
  ): void => {
    if (!isKnownRuleCode(code)) invalid(`扩展包 ${source} 引用了未知规则码：${code}`)
    const current: RulepackRuntime['codes'][string] = { ...(merged[code] ?? {}) }
    const baseline = current.severity ?? defaultRuleSeverity(code)
    if (!baseline) return invalid(`规则码不在默认表：${code}`)
    if (patch.owner !== undefined) {
      if (current.owner !== undefined && current.owner !== patch.owner) {
        invalid(`规则码 ${code} 的 owner 冲突：${current.owner} / ${patch.owner}`)
      }
      current.owner = patch.owner
    }
    if (patch.severity !== undefined) {
      if (SEVERITY_RANK[patch.severity] < SEVERITY_RANK[baseline] && patch.downgrade !== true) {
        invalid(`规则码 ${code} 不允许静默降级：${baseline} → ${patch.severity}`)
      }
      current.severity = patch.severity
    }
    if (patch.exempt !== undefined) current.exempt = patch.exempt
    merged[code] = current
  }

  for (const [code, patch] of Object.entries(extension.overrides ?? {})) {
    applyPatch('overrides', code, patch)
  }
  for (const [code, patch] of Object.entries(extension.codes ?? {})) {
    applyPatch('codes', code, patch)
  }
  return merged
}

function assertSafeRegex(name: string, pattern: string, invalid: (message: string) => never): void {
  let compiled: RegExp
  try {
    compiled = new RegExp(pattern, 'u')
  } catch (error) {
    invalid(`正则 ${name} 无法编译：${error instanceof Error ? error.message : String(error)}`)
  }
  if (hasUnsafeRegexPattern(pattern)) {
    invalid(`正则 ${name} 含嵌套量词/反向引用，存在灾难性回溯风险`)
  }
  const started = performance.now()
  compiled.test('a'.repeat(1000))
  const probe = `${'a'.repeat(256)}!`
  compiled.test(probe)
  const elapsed = performance.now() - started
  if (elapsed >= 5) {
    invalid(`正则 ${name} 在 1000 字符压测耗时 ${elapsed.toFixed(2)}ms，超过 5ms 上限`)
  }
}

function parseRulepack(path: string): z.infer<typeof rulepackSchema> {
  const raw = readYaml(path)
  const parsed = rulepackSchema.safeParse(raw)
  if (!parsed.success) {
    throw new InkError('INK_RULEPACK_INVALID', `规则包校验失败：${path}`, parsed.error.issues)
  }
  return parsed.data
}

function parseExtension(path: string): z.infer<typeof extensionSchema> {
  const raw = readYaml(path)
  const parsed = extensionSchema.safeParse(raw)
  if (!parsed.success) {
    throw new InkError('INK_RULEPACK_INVALID', `规则包扩展校验失败：${path}`, parsed.error.issues)
  }
  return parsed.data
}

function readYaml(path: string): unknown {
  try {
    return parseYaml(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new InkError('INK_RULEPACK_INVALID', `规则包 YAML 解析失败：${path}`, error)
  }
}

function readMergedWords(
  rulepackRoot: string,
  specs: Array<{ file: string; maxLen?: number }>,
): string[] {
  if (specs.length <= 1) return readWords(rulepackRoot, specs[0])
  const seen = new Set<string>()
  const merged: string[] = []
  for (const spec of specs) {
    for (const word of readWords(rulepackRoot, spec)) {
      if (seen.has(word)) continue
      seen.add(word)
      merged.push(word)
    }
  }
  if (merged.length > 5000) {
    throw new InkError('INK_RULEPACK_INVALID', `合并后的词表超过 5000 条上限（${specs[0]?.file}）`)
  }
  return merged
}

function readWords(
  rulepackRoot: string,
  spec: { file: string; maxLen?: number } | undefined,
): string[] {
  if (!spec) return []
  const path = join(rulepackRoot, spec.file)
  if (!existsSync(path)) {
    throw new InkError('INK_RULEPACK_INVALID', `规则包词表缺失：${path}`)
  }
  const maxLen = spec.maxLen ?? 64
  const words: string[] = []
  const seen = new Set<string>()
  for (const rawLine of readFileSync(path, 'utf8').split(/\r?\n/u)) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (rawLine !== trimmed) {
      throw new InkError('INK_RULEPACK_INVALID', `词表条目前后含空白：${trimmed.slice(0, 20)}`)
    }
    const word = trimmed
    if ([...word].length > maxLen) {
      throw new InkError('INK_RULEPACK_INVALID', `词表条目超过 ${maxLen} 字：${word.slice(0, 20)}`)
    }
    if (word.normalize('NFC') !== word) {
      throw new InkError('INK_RULEPACK_INVALID', `词表条目未做 NFC 归一化：${word.slice(0, 20)}`)
    }
    if (/[\u200B-\u200F\uFEFF]/u.test(word)) {
      throw new InkError('INK_RULEPACK_INVALID', '词表条目包含零宽字符')
    }
    if (seen.has(word)) {
      throw new InkError('INK_RULEPACK_INVALID', `词表条目重复：${word.slice(0, 20)}`)
    }
    seen.add(word)
    words.push(word)
  }
  return words
}

// 供测试和诊断引用默认码表镜像，避免复制 67 条 blocking 列表时漂移。
export { DEFAULT_RULE_SEVERITIES }
