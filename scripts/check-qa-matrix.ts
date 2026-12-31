#!/usr/bin/env node
/**
 * v0.1.50 真实模型 QA 矩阵：不同字数、流式/非流式、思考开/关、effort 低/高/最高、
 * 严格/非严格风格，以及两章连续生成。
 *
 * 只在显式提供 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY 时运行，默认不进入 CI。
 * 每个场景独立建项目，保留在 QA_ROOT 下便于失败后检查正文、轨迹与门控。
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { LlmReasoningEffort, LlmThinkingMode } from '@inkcube/contract'
import { inspectWordCount } from '@inkcube/domain'
import type { NightRunChapterRecord } from '@inkcube/engine'
import { defaultPrice, generateHeadless, initHeadlessProject } from '../apps/cli/src/headless.js'

const apiKey =
  process.env['OPENCODE_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
if (!apiKey) {
  process.stderr.write('缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过真实 QA 矩阵\n')
  process.exit(2)
}

const model = process.env['INKCUBE_QA_MODEL']?.trim() || 'deepseek-v4.1-flash'
const baseUrl =
  process.env['INKCUBE_QA_BASE']?.trim() || 'https://opencode.ai/inference/go/openai/v1'
const context = Number(process.env['INKCUBE_QA_CONTEXT'] ?? 1_000_000)
const maxOutput = Number(process.env['INKCUBE_QA_MAX_OUTPUT'] ?? 128_000)
const reviseRounds = Math.max(0, Math.min(5, Number(process.env['INKCUBE_QA_REVISE_ROUNDS'] ?? 0)))
const base = process.env['INKCUBE_QA_ROOT']?.trim() || '/tmp/opencode/inkcube-v0150-qa'
const filter = new Set(
  (process.env['INKCUBE_QA_SCENARIOS'] ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
)

interface QaScenario {
  id: string
  wordsMin: number
  wordsMax: number
  stream: boolean
  thinking: LlmThinkingMode
  effort: LlmReasoningEffort
  minScore: number
  strict: boolean
  chapters?: number
}

const scenarios: QaScenario[] = [
  {
    id: 'micro-300-off-nonstream',
    wordsMin: 300,
    wordsMax: 500,
    stream: false,
    thinking: 'off',
    effort: 'default',
    minScore: 90,
    strict: false,
  },
  {
    id: 'tiny-600-off-nonstream',
    wordsMin: 600,
    wordsMax: 800,
    stream: false,
    thinking: 'off',
    effort: 'default',
    minScore: 90,
    strict: false,
  },
  {
    id: 'tiny-600-low-stream',
    wordsMin: 600,
    wordsMax: 800,
    stream: true,
    thinking: 'on',
    effort: 'low',
    minScore: 90,
    strict: true,
  },
  {
    id: 'short-900-low-stream',
    wordsMin: 900,
    wordsMax: 1200,
    stream: true,
    thinking: 'on',
    effort: 'low',
    minScore: 90,
    strict: false,
  },
  {
    id: 'short-900-high-nonstream',
    wordsMin: 900,
    wordsMax: 1200,
    stream: false,
    thinking: 'on',
    effort: 'high',
    minScore: 90,
    strict: false,
  },
  {
    id: 'medium-1500-off-nonstream',
    wordsMin: 1500,
    wordsMax: 1800,
    stream: false,
    thinking: 'off',
    effort: 'default',
    minScore: 90,
    strict: false,
  },
  {
    id: 'medium-1500-high-stream',
    wordsMin: 1500,
    wordsMax: 1800,
    stream: true,
    thinking: 'on',
    effort: 'high',
    minScore: 120,
    strict: true,
  },
  {
    id: 'standard-2200-low-stream',
    wordsMin: 2200,
    wordsMax: 3200,
    stream: true,
    thinking: 'on',
    effort: 'low',
    minScore: 120,
    strict: true,
  },
  {
    id: 'standard-2200-max-stream',
    wordsMin: 2200,
    wordsMax: 3200,
    stream: true,
    thinking: 'on',
    effort: 'max',
    minScore: 90,
    strict: true,
  },
  {
    id: 'long-3500-low-stream',
    wordsMin: 3500,
    wordsMax: 4000,
    stream: true,
    thinking: 'on',
    effort: 'low',
    minScore: 90,
    strict: false,
  },
  {
    id: 'long-3500-high-nonstream',
    wordsMin: 3500,
    wordsMax: 4000,
    stream: false,
    thinking: 'on',
    effort: 'high',
    minScore: 90,
    strict: false,
  },
  {
    id: 'extralong-4800-off-nonstream',
    wordsMin: 4800,
    wordsMax: 5200,
    stream: false,
    thinking: 'off',
    effort: 'default',
    minScore: 90,
    strict: false,
  },
  {
    id: 'extralong-4800-high-stream',
    wordsMin: 4800,
    wordsMax: 5200,
    stream: true,
    thinking: 'on',
    effort: 'high',
    minScore: 90,
    strict: false,
  },
  {
    id: 'huge-8000-off-nonstream',
    wordsMin: 8000,
    wordsMax: 9000,
    stream: false,
    thinking: 'off',
    effort: 'default',
    minScore: 90,
    strict: false,
  },
  {
    id: 'continuity-900-low-stream-2ch',
    wordsMin: 900,
    wordsMax: 1200,
    stream: true,
    thinking: 'on',
    effort: 'low',
    minScore: 90,
    strict: true,
    chapters: 2,
  },
]

interface QaRecord extends NightRunChapterRecord {
  scorePassed?: boolean
  scoreAvailable?: boolean
  blockingCodes?: string[]
  attempts?: number
}

type QaOutcome = 'archived' | 'blocked' | 'failed'

interface QaResult {
  id: string
  ok: boolean
  outcome: QaOutcome
  scenario: Omit<QaScenario, 'id'>
  elapsedSec: number
  costCents: number
  tokensIn: number
  tokensOut: number
  cacheHitTokens: number
  cacheHitRate: number
  records: QaRecord[]
  chapters: Array<{
    chapterNo: number
    stage: string
    status: string
    score: number | null
    words: number
  }>
  error?: string
  failures: string[]
}

function scenarioSlug(id: string): string {
  return id.replaceAll(/[^a-z0-9-]+/giu, '-')
}

const selected = scenarios.filter((scenario) => filter.size === 0 || filter.has(scenario.id))
if (selected.length === 0) {
  process.stderr.write('INKCUBE_QA_SCENARIOS 没有匹配任何场景\n')
  process.exit(1)
}

rmSync(base, { recursive: true, force: true })
mkdirSync(base, { recursive: true })
const shelfPath = join(base, 'shelf.json')
const results: QaResult[] = []

for (const scenario of selected) {
  const slug = scenarioSlug(scenario.id)
  const rootPath = join(base, slug)
  const started = Date.now()
  const failures: string[] = []
  let progress: string[] = []
  try {
    initHeadlessProject({
      rootPath,
      title: `QA ${scenario.id}`,
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'cold-suspense',
      totalChapters: 12,
      wordsMin: scenario.wordsMin,
      wordsMax: scenario.wordsMax,
      minScore: scenario.minScore,
      budgetCents: 2000,
      author: 'QA',
      strict: scenario.strict,
      shelfPath,
    })
    const report = await generateHeadless(rootPath, {
      provider: 'opencode',
      baseUrl,
      opencodeFamily: 'openai',
      apiMode: 'chat',
      apiKey,
      model,
      reviewerModel: model,
      stream: scenario.stream,
      thinking: {
        mode: scenario.thinking,
        effort: scenario.effort,
        budgetTokens: null,
        display: 'summarized',
      },
      context,
      maxOutput,
      price: defaultPrice(model),
      shelfPath,
      chapters: scenario.chapters ?? 1,
      minScore: scenario.minScore,
      maxReviseRounds: reviseRounds,
      budgetCents: 1000,
      onProgress: (message) => {
        progress = [...progress.slice(-40), message]
      },
    })
    const records = report.records as QaRecord[]
    const expectedCount = scenario.chapters ?? 1
    let archived = 0
    let blocked = 0
    // 门控阻断不是引擎故障：只要有可行动 blocker/分数原因，就属于“正确拦截”。
    // 这里把归档、干净阻断与静默失败分开，避免把模型内容错误误报成流水线 bug。
    for (const record of records) {
      const inspection = inspectWordCount(record.words, {
        min: scenario.wordsMin,
        max: scenario.wordsMax,
      })
      if (record.status === 'done') {
        archived += 1
        // 归档章的字数必须在门控容差内；阻断章字数越界是门控应有的结果，
        // 不能把“模型没写够/写超，P3 正确拦截”误报成引擎故障。
        if (inspection.gateState !== 'ok') {
          failures.push(
            `ch${record.chapterNo} 已归档但 words ${record.words} outside ${inspection.allowedMin}-${inspection.allowedMax}`,
          )
        }
        if (record.scoreAvailable === false) {
          failures.push(`ch${record.chapterNo} 已归档但未进入 P4 评分`)
        }
        if (record.score < scenario.minScore) {
          failures.push(
            `ch${record.chapterNo} 已归档但 score ${record.score} < ${scenario.minScore}`,
          )
        }
        if (record.blockingCodes?.length) {
          failures.push(
            `ch${record.chapterNo} 已归档但仍有 blocking ${record.blockingCodes.join(',')}`,
          )
        }
        continue
      }
      if (record.status === 'paused') {
        const qualityPause = report.pauseReason === undefined || report.pauseReason === 'quality'
        const hasGateEvidence =
          (record.blockingCodes?.length ?? 0) > 0 ||
          record.scoreAvailable === false ||
          (record.score > 0 && record.score < scenario.minScore)
        if (!qualityPause || !hasGateEvidence) {
          failures.push(
            `ch${record.chapterNo} 异常挂起（pauseReason=${report.pauseReason ?? 'unknown'}）${
              report.error ? `：${report.error}` : '：缺少门控阻断证据'
            }`,
          )
          continue
        }
        blocked += 1
        continue
      }
      if (record.status === 'skipped') {
        failures.push(`ch${record.chapterNo} 被意外跳过`)
        continue
      }
      failures.push(`ch${record.chapterNo} 非法状态 ${String(record.status)}`)
    }
    if (records.length < expectedCount && blocked === 0 && failures.length === 0) {
      failures.push(`completed ${records.length}/${expectedCount} 但没有门控阻断`)
    }
    if (
      report.error &&
      blocked === 0 &&
      report.pauseReason !== 'checkpoint' &&
      report.pauseReason !== 'blueprint'
    ) {
      failures.push(`run error: ${report.error}`)
    }
    if (
      report.error &&
      report.pauseReason &&
      !['quality', 'checkpoint', 'blueprint'].includes(report.pauseReason)
    ) {
      failures.push(`run error (${report.pauseReason}): ${report.error}`)
    }
    const outcome: QaOutcome =
      failures.length > 0
        ? 'failed'
        : archived === expectedCount
          ? 'archived'
          : blocked > 0
            ? 'blocked'
            : 'failed'
    if (outcome === 'failed' && failures.length === 0) failures.push('未归档且无明确阻断原因')
    const result: QaResult = {
      id: scenario.id,
      ok: failures.length === 0,
      outcome,
      scenario: { ...scenario },
      elapsedSec: Math.round((Date.now() - started) / 1000),
      costCents: report.projectCostCents,
      tokensIn: report.tokensIn,
      tokensOut: report.tokensOut,
      cacheHitTokens: report.cacheHitTokens,
      cacheHitRate:
        report.tokensIn > 0 ? Math.round((report.cacheHitTokens / report.tokensIn) * 1000) / 10 : 0,
      records,
      chapters: report.chapters,
      ...(report.error ? { error: report.error } : {}),
      failures,
    }
    results.push(result)
    const label = result.ok ? (outcome === 'archived' ? 'OK' : 'GATED') : 'FAIL'
    process.stdout.write(
      `[${label}] ${scenario.id} · ${result.elapsedSec}s · ${report.projectCostCents}分 · ` +
        `缓存 ${result.cacheHitRate}% · ` +
        `${report.chapters.map((chapter) => `ch${chapter.chapterNo}:${chapter.words}字/${chapter.score ?? '—'}分`).join(' ')}` +
        `${blocked > 0 ? ` · 门控阻断 ${records.flatMap((record) => record.blockingCodes ?? []).join(',')}` : ''}\n`,
    )
    if (!result.ok) {
      process.stdout.write(`       ${failures.join(' | ')}\n`)
      process.stdout.write(`       progress: ${progress.slice(-6).join(' / ')}\n`)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    results.push({
      id: scenario.id,
      ok: false,
      outcome: 'failed',
      scenario: { ...scenario },
      elapsedSec: Math.round((Date.now() - started) / 1000),
      costCents: 0,
      tokensIn: 0,
      tokensOut: 0,
      cacheHitTokens: 0,
      cacheHitRate: 0,
      records: [],
      chapters: [],
      error: message,
      failures: [message],
    })
    process.stdout.write(`[FAIL] ${scenario.id} · ${message}\n`)
  }
}

const failed = results.filter((result) => !result.ok)
const archived = results.filter((result) => result.outcome === 'archived').length
const gated = results.filter((result) => result.outcome === 'blocked').length
process.stdout.write(
  `\nQA 矩阵：${results.length - failed.length}/${results.length} 流水线正确 · ${archived} 归档 · ${gated} 门控阻断\n`,
)
process.stdout.write(
  `${JSON.stringify(
    results.map((result) => ({
      id: result.id,
      ok: result.ok,
      outcome: result.outcome,
      reviseRounds,
      elapsedSec: result.elapsedSec,
      costCents: result.costCents,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      cacheHitTokens: result.cacheHitTokens,
      cacheHitRate: result.cacheHitRate,
      records: result.records.map((record) => ({
        chapterNo: record.chapterNo,
        score: record.score,
        words: record.words,
        status: record.status,
        attempts: record.attempts,
        blockingCodes: record.blockingCodes,
      })),
      error: result.error,
      failures: result.failures,
    })),
    null,
    2,
  )}\n`,
)
if (failed.length > 0) process.exitCode = 1
