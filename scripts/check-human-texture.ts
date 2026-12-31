#!/usr/bin/env node
/**
 * 真实模型人味探针。
 *
 * 不替代 P4 评分，只回答一个问题：去掉规则词表后，正文是否仍像具体的人写的？
 * 每个场景独立建项目，生成一章后用 auditHumanTexture 做人味体检，并打印
 * 翻译腔、AI 套话、空泛大词、句长变异、对白毛边等可复核指标。
 *
 * 只在显式提供 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY 时运行，默认不进 CI。
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Genre, LlmReasoningEffort, LlmThinkingMode, StylePackId } from '@inkcube/contract'
import { inspectWordCount } from '@inkcube/domain'
import { WorkspaceService } from '@inkcube/engine'
import { auditHumanTexture, detectAll } from '@inkcube/rules'
import {
  defaultPrice,
  defaultResourcesDir,
  generateHeadless,
  initHeadlessProject,
} from '../apps/cli/src/headless.js'

const apiKey =
  process.env['OPENCODE_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
if (!apiKey) {
  process.stderr.write('缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过真实人味探针\n')
  process.exit(2)
}

const model = process.env['INKCUBE_HUMAN_MODEL']?.trim() || 'deepseek-v4.1-flash'
const baseUrl =
  process.env['INKCUBE_HUMAN_BASE']?.trim() || 'https://opencode.ai/inference/go/openai/v1'
const context = Number(process.env['INKCUBE_HUMAN_CONTEXT'] ?? 1_000_000)
const maxOutput = Number(process.env['INKCUBE_HUMAN_MAX_OUTPUT'] ?? 128_000)
const base = process.env['INKCUBE_HUMAN_ROOT']?.trim() || '/tmp/opencode/inkcube-human'

interface HumanScenario {
  id: string
  genre: Genre
  stylePack: StylePackId
  wordsMin: number
  wordsMax: number
  stream: boolean
  thinking: LlmThinkingMode
  effort: LlmReasoningEffort
}

const scenarios: HumanScenario[] = [
  {
    id: 'cold-suspense-1500-low-stream',
    genre: '悬疑',
    stylePack: 'cold-suspense',
    wordsMin: 1500,
    wordsMax: 1800,
    stream: true,
    thinking: 'on',
    effort: 'low',
  },
  {
    id: 'urban-realist-1500-high-nonstream',
    genre: '都市',
    stylePack: 'urban-realist',
    wordsMin: 1500,
    wordsMax: 1800,
    stream: false,
    thinking: 'on',
    effort: 'high',
  },
  {
    id: 'sweet-romance-900-max-stream',
    genre: '言情',
    stylePack: 'sweet-romance',
    wordsMin: 900,
    wordsMax: 1200,
    stream: true,
    thinking: 'on',
    effort: 'max',
  },
  {
    id: 'cold-suspense-900-off-nonstream',
    genre: '悬疑',
    stylePack: 'cold-suspense',
    wordsMin: 900,
    wordsMax: 1200,
    stream: false,
    thinking: 'off',
    effort: 'none',
  },
]

interface HumanResult {
  id: string
  stylePack: string
  score: number | null
  words: number
  status: string
  blockingCodes: string[]
  severe: boolean
  audit: {
    translationese: number
    aiCliche: number
    abstractDensity: number
    weakModifierDensity: number
    metaphorDensity: number
    sentenceLengthCv: number
    shortSentenceRatio: number
    shortSentenceRun: number
    paragraphLengthCv: number
    singleSentenceParagraphRatio: number
    omniscient: number
    parallel: number
    dialogueRatio: number
    shortDialogueRatio: number
    signals: string[]
    machineCodes: string[]
  }
  preview: string
  failures: string[]
}

rmSync(base, { recursive: true, force: true })
mkdirSync(base, { recursive: true })
const shelfPath = join(base, 'shelf.json')
const results: HumanResult[] = []

for (const scenario of scenarios) {
  const rootPath = join(base, scenario.id)
  const failures: string[] = []
  try {
    initHeadlessProject({
      rootPath,
      title: `人味 ${scenario.id}`,
      genre: scenario.genre,
      platform: 'fanqie',
      stylePack: scenario.stylePack,
      totalChapters: 8,
      wordsMin: scenario.wordsMin,
      wordsMax: scenario.wordsMax,
      minScore: 100,
      budgetCents: 2000,
      author: '人味探针',
      strict: false,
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
      chapters: 1,
      minScore: 100,
      maxReviseRounds: 0,
      budgetCents: 1000,
    })
    const record = report.records[0]
    if (!record) {
      failures.push('没有生成任何章节记录')
      results.push({
        id: scenario.id,
        stylePack: scenario.stylePack,
        score: null,
        words: 0,
        status: 'failed',
        blockingCodes: [],
        severe: true,
        audit: {
          translationese: 0,
          aiCliche: 0,
          abstractDensity: 0,
          weakModifierDensity: 0,
          metaphorDensity: 0,
          sentenceLengthCv: 0,
          shortSentenceRatio: 0,
          shortSentenceRun: 0,
          paragraphLengthCv: 0,
          singleSentenceParagraphRatio: 0,
          omniscient: 0,
          parallel: 0,
          dialogueRatio: 0,
          shortDialogueRatio: 0,
          signals: [],
          machineCodes: [],
        },
        preview: '',
        failures,
      })
      continue
    }
    const service = new WorkspaceService(shelfPath, { resourcesDir: defaultResourcesDir() })
    let text = ''
    try {
      text = service.readChapter(rootPath, 1).text
    } finally {
      service.closeAll()
    }
    const audit = auditHumanTexture(text)
    const machineCodes = [...new Set(detectAll(text).map((finding) => finding.code))].sort()
    const severe =
      audit.counts.translationese > 3 ||
      audit.counts.aiCliche > 8 ||
      audit.counts.omniscient > 3 ||
      audit.counts.parallel > 3 ||
      audit.weakModifierDensity > 12 ||
      audit.abstractDensity > 15 ||
      (audit.sentenceCount >= 10 && audit.sentenceLengthCv > 0 && audit.sentenceLengthCv < 0.15) ||
      (audit.narrationSentenceCount >= 10 &&
        (audit.shortSentenceRatio >= 0.8 || audit.shortSentenceRun >= 10))
    const inspection = inspectWordCount(record.words, {
      min: scenario.wordsMin,
      max: scenario.wordsMax,
    })
    if (!text.trim()) failures.push('正文为空')
    if (machineCodes.includes('R-L-01')) failures.push('正文出现 AI 自述语 R-L-01')
    if (severe) failures.push('人味体检出现严重风险信号')
    if (record.status !== 'done') {
      failures.push(
        `章节未归档（${record.status}）${
          record.blockingCodes?.length ? `：${record.blockingCodes.join('、')}` : ''
        }`,
      )
    }
    if (record.status === 'done' && inspection.gateState !== 'ok') {
      failures.push(`已归档但字数 ${record.words} 不在门控区间`)
    }
    results.push({
      id: scenario.id,
      stylePack: scenario.stylePack,
      score: record.score ?? null,
      words: record.words,
      status: record.status,
      blockingCodes: record.blockingCodes ?? [],
      severe,
      audit: {
        translationese: audit.counts.translationese,
        aiCliche: audit.counts.aiCliche,
        abstractDensity: Math.round(audit.abstractDensity * 10) / 10,
        weakModifierDensity: Math.round(audit.weakModifierDensity * 10) / 10,
        metaphorDensity: Math.round(audit.metaphorDensity * 10) / 10,
        sentenceLengthCv: Math.round(audit.sentenceLengthCv * 100) / 100,
        shortSentenceRatio: Math.round(audit.shortSentenceRatio * 1000) / 10,
        shortSentenceRun: audit.shortSentenceRun,
        paragraphLengthCv: Math.round(audit.paragraphLengthCv * 100) / 100,
        singleSentenceParagraphRatio: Math.round(audit.singleSentenceParagraphRatio * 1000) / 10,
        omniscient: audit.counts.omniscient,
        parallel: audit.counts.parallel,
        dialogueRatio: Math.round(audit.dialogueRatio * 1000) / 10,
        shortDialogueRatio: Math.round(audit.shortDialogueRatio * 1000) / 10,
        signals: audit.signals,
        machineCodes,
      },
      preview: text.slice(0, 260).replace(/\s+/gu, ' '),
      failures,
    })
    process.stdout.write(
      `[${failures.length === 0 ? 'OK' : 'FAIL'}] ${scenario.id} · ${record.words}字 · ${
        record.score ?? '—'
      }分 · ${record.status} · 翻译腔 ${audit.counts.translationese} · 套话 ${
        audit.counts.aiCliche
      } · 大词 ${audit.abstractDensity.toFixed(1)}/千字 · 弱化 ${audit.weakModifierDensity.toFixed(
        1,
      )}/千字 · 神视 ${audit.counts.omniscient} · 电报 ${(audit.shortSentenceRatio * 100).toFixed(
        0,
      )}% · 句长CV ${audit.sentenceLengthCv.toFixed(2)} · 对话 ${(
        audit.dialogueRatio * 100
      ).toFixed(1)}%\n`,
    )
    if (failures.length > 0) process.stdout.write(`       ${failures.join(' | ')}\n`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    failures.push(message)
    results.push({
      id: scenario.id,
      stylePack: scenario.stylePack,
      score: null,
      words: 0,
      status: 'failed',
      blockingCodes: [],
      severe: true,
      audit: {
        translationese: 0,
        aiCliche: 0,
        abstractDensity: 0,
        weakModifierDensity: 0,
        metaphorDensity: 0,
        sentenceLengthCv: 0,
        shortSentenceRatio: 0,
        shortSentenceRun: 0,
        paragraphLengthCv: 0,
        singleSentenceParagraphRatio: 0,
        omniscient: 0,
        parallel: 0,
        dialogueRatio: 0,
        shortDialogueRatio: 0,
        signals: [],
        machineCodes: [],
      },
      preview: '',
      failures,
    })
    process.stdout.write(`[FAIL] ${scenario.id} · ${message}\n`)
  }
}

process.stdout.write(`\n人味探针：${JSON.stringify(results, null, 2)}\n`)
if (results.some((result) => result.failures.length > 0)) process.exitCode = 1
