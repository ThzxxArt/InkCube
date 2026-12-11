import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { InkError, type GateSeverity, type Platform } from '@inkcube/contract'

const wordSpecSchema = z
  .object({
    file: z.string().min(1),
    maxLen: z.number().int().positive().max(256).optional(),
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

const rulepackSchema = z
  .object({
    schema: z.literal('inkcube/rulepack@1'),
    id: z.string().min(1),
    version: z.string().min(1),
    locale: z.string().min(1).optional(),
    words: z.record(z.string(), wordSpecSchema).optional(),
    thresholds: z
      .object({
        paragraphMax: z.number().int().min(80).max(600).optional(),
        avgSentenceLen: z
          .object({ min: z.number().positive(), max: z.number().positive() })
          .strict()
          .optional(),
        repeatNgram: z.number().min(0.01).max(0.2).optional(),
        minScore: z.number().int().min(90).max(140).optional(),
      })
      .strict()
      .optional(),
    scores: z.record(z.string(), scoreSpecSchema).optional(),
    codes: z
      .record(
        z.string(),
        z
          .object({
            severity: z.enum(['blocking', 'advisory', 'report']).optional(),
            owner: z.string().optional(),
            exempt: z.boolean().optional(),
          })
          .strict(),
      )
      .optional(),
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
    thresholds: rulepackSchema.shape.thresholds.optional(),
    scores: rulepackSchema.shape.scores.optional(),
    codes: rulepackSchema.shape.codes.optional(),
    overrides: z
      .record(z.string(), z.object({ severity: z.enum(['blocking', 'advisory', 'report']) }))
      .optional(),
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
  thresholds: RulepackThresholds
  /** 规则包声明的评分目标；未声明时由 scoring.ts 使用内置默认值。 */
  scores: Record<string, { max?: number; target?: [number, number] }>
  codes: Record<string, { severity?: GateSeverity; exempt?: boolean; owner?: string }>
  sourcePath: string
}

const DEFAULT_THRESHOLDS: RulepackThresholds = {
  paragraphMax: 260,
  avgSentenceMin: 18,
  avgSentenceMax: 34,
  repeatNgram: 0.06,
  minScore: 120,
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

  const words = {
    aiPhrases: readWords(rulepackRoot, base.words?.ai_phrases),
    cliche: readWords(rulepackRoot, base.words?.cliche),
    platform: readWords(rulepackRoot, extension?.words?.platform ?? base.words?.platform),
  }
  const thresholds: RulepackThresholds = {
    ...DEFAULT_THRESHOLDS,
    ...(base.thresholds?.paragraphMax !== undefined
      ? { paragraphMax: base.thresholds.paragraphMax }
      : {}),
    ...(base.thresholds?.avgSentenceLen
      ? {
          avgSentenceMin: base.thresholds.avgSentenceLen.min,
          avgSentenceMax: base.thresholds.avgSentenceLen.max,
        }
      : {}),
    ...(base.thresholds?.repeatNgram !== undefined
      ? { repeatNgram: base.thresholds.repeatNgram }
      : {}),
    ...(base.thresholds?.minScore !== undefined ? { minScore: base.thresholds.minScore } : {}),
  }
  const codes: RulepackRuntime['codes'] = {
    ...(base.codes ?? {}),
    ...(extension?.overrides ?? {}),
    ...(extension?.codes ?? {}),
  }
  const runtime: RulepackRuntime = {
    id: base.id,
    version: extension ? `${base.version}+${extension.version}` : base.version,
    locale: base.locale ?? 'zh-CN',
    ...(platform && platform !== 'none' ? { platform } : {}),
    words,
    thresholds,
    scores: {
      ...(base.scores ?? {}),
      ...(extension?.scores ?? {}),
    },
    codes,
    sourcePath: basePath,
  }
  cache.set(key, runtime)
  return runtime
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
  const words = readFileSync(path, 'utf8')
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
  for (const word of words) {
    if (word.length > maxLen) {
      throw new InkError('INK_RULEPACK_INVALID', `词表条目超过 ${maxLen} 字：${word.slice(0, 20)}`)
    }
    if (/[\u200B-\u200F\uFEFF]/u.test(word)) {
      throw new InkError('INK_RULEPACK_INVALID', '词表条目包含零宽字符')
    }
  }
  return [...new Set(words)]
}
