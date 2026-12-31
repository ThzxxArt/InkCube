#!/usr/bin/env node
/**
 * 真实模型夜航 G-C 人工闸门探针。
 *
 * 只在显式提供 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY 时运行，默认不进入 CI。
 * 验证三件事：
 * 1) 夜航第 1 章归档触发 G-C 后立即挂起，不继续第 2 章；
 * 2) G-C 未通过前再次启动夜航，在模型调用前停止且不增加成本 / 轨迹；
 * 3) 人工通过 G-C 后恢复夜航，从第 2 章继续归档，并再次按 every=1 挂起等待 G-C。
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { LlmReasoningEffort, LlmThinkingMode } from '@inkcube/contract'
import { WorkspaceService } from '@inkcube/engine'
import {
  defaultPrice,
  defaultResourcesDir,
  generateHeadless,
  initHeadlessProject,
} from '../apps/cli/src/headless.js'

const apiKey =
  process.env['OPENCODE_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
if (!apiKey) {
  process.stderr.write('缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过夜航 G-C 闸门探针\n')
  process.exit(2)
}

const model = process.env['INKCUBE_GATE_MODEL']?.trim() || 'deepseek-v4.1-flash'
const baseUrl =
  process.env['INKCUBE_GATE_BASE']?.trim() || 'https://opencode.ai/inference/go/openai/v1'
const stream = process.env['INKCUBE_GATE_STREAM'] !== '0'
const thinkingMode: LlmThinkingMode = process.env['INKCUBE_GATE_THINKING'] === 'off' ? 'off' : 'on'
const effort: LlmReasoningEffort =
  process.env['INKCUBE_GATE_EFFORT']?.trim() === 'low'
    ? 'low'
    : process.env['INKCUBE_GATE_EFFORT']?.trim() === 'high'
      ? 'high'
      : process.env['INKCUBE_GATE_EFFORT']?.trim() === 'max'
        ? 'max'
        : 'low'
const context = Number(process.env['INKCUBE_GATE_CONTEXT'] ?? 1_000_000)
const maxOutput = Number(process.env['INKCUBE_GATE_MAX_OUTPUT'] ?? 128_000)
const base = process.env['INKCUBE_GATE_ROOT']?.trim() || '/tmp/opencode/inkcube-nightrun-gate'
rmSync(base, { recursive: true, force: true })
mkdirSync(base, { recursive: true })
const shelfPath = join(base, 'shelf.json')
const rootPath = join(base, 'book')
initHeadlessProject({
  rootPath,
  title: '夜航闸门回归',
  genre: '悬疑',
  platform: 'fanqie',
  stylePack: 'cold-suspense',
  totalChapters: 4,
  wordsMin: 600,
  wordsMax: 800,
  minScore: 90,
  budgetCents: 2000,
  author: '闸门探针',
  strict: false,
  shelfPath,
})
{
  const service = new WorkspaceService(shelfPath, { resourcesDir: defaultResourcesDir() })
  try {
    service.saveCheckpointSettings(rootPath, { enabled: true, every: 1 })
  } finally {
    service.closeAll()
  }
}

const common = {
  provider: 'opencode' as const,
  baseUrl,
  opencodeFamily: 'openai' as const,
  apiMode: 'chat' as const,
  apiKey,
  model,
  reviewerModel: model,
  stream,
  thinking: {
    mode: thinkingMode,
    effort,
    budgetTokens: null,
    display: 'summarized' as const,
  },
  context,
  maxOutput,
  price: defaultPrice(model),
  shelfPath,
  minScore: 90,
  maxReviseRounds: 0,
  budgetCents: 1000,
}

interface SummaryResult {
  completed: number
  skipped: number
  paused: boolean
  pauseReason?: string
  costCents: number
  error?: string
  records: Array<{
    chapterNo: number
    status: string
    score: number
    costCents: number
    blockingCodes?: string[]
  }>
}

function summarize(report: {
  completed: number
  skipped: number
  paused: boolean
  pauseReason?: string
  costCents: number
  error?: string
  records: Array<{
    chapterNo: number
    status: string
    score: number
    costCents: number
    blockingCodes?: string[]
  }>
}): SummaryResult {
  return {
    completed: report.completed,
    skipped: report.skipped,
    paused: report.paused,
    ...(report.pauseReason ? { pauseReason: report.pauseReason } : {}),
    costCents: report.costCents,
    ...(report.error ? { error: report.error } : {}),
    records: report.records.map((record) => ({
      chapterNo: record.chapterNo,
      status: record.status,
      score: record.score,
      costCents: record.costCents,
      ...(record.blockingCodes?.length ? { blockingCodes: record.blockingCodes } : {}),
    })),
  }
}

const started = Date.now()
const failures: string[] = []
const result: Record<string, unknown> = {
  scenario: `${stream ? 'stream' : 'non-stream'}/${thinkingMode}/${effort}`,
  model,
  context,
  maxOutput,
  first: null,
  blocked: null,
  resumed: null,
  checkpoint: null,
  failures,
}

try {
  const first = await generateHeadless(rootPath, { ...common, chapters: 2 })
  result['first'] = summarize(first)
  if (!first.paused || first.pauseReason !== 'checkpoint') {
    failures.push(`首次夜航未按 G-C 挂起：paused=${first.paused}, reason=${first.pauseReason}`)
  }
  if (first.completed !== 1 || first.records.length !== 1) {
    failures.push(
      `首次夜航应只归档 1 章：completed=${first.completed}, records=${first.records.length}`,
    )
  }
  if (first.records[0]?.chapterNo !== 1 || first.records[0]?.status !== 'done') {
    failures.push(`首次夜航记录异常：${JSON.stringify(first.records[0] ?? null)}`)
  }

  const before = new WorkspaceService(shelfPath, { resourcesDir: defaultResourcesDir() })
  let beforeCost = 0
  let beforeRuns = 0
  try {
    beforeCost = before.costSummary(rootPath).projectCents
    beforeRuns = before.runs(rootPath).length
    const chapter1 = before.readChapter(rootPath, 1)
    const chapter2 = before.readChapter(rootPath, 2)
    const gate = before.checkpointStatus(rootPath)
    if (chapter1.status !== 'done') failures.push(`第 1 章未归档：${chapter1.status}`)
    if (chapter2.status === 'done') failures.push('第 2 章在 G-C 未通过时已被归档')
    if (!gate.pending || gate.chapterNo !== 1) {
      failures.push(`G-C 未挂起在第 1 章：${JSON.stringify(gate)}`)
    }
  } finally {
    before.closeAll()
  }

  const blocked = await generateHeadless(rootPath, { ...common, chapters: 1 })
  result['blocked'] = summarize(blocked)
  if (!blocked.paused || blocked.pauseReason !== 'checkpoint') {
    failures.push(`G-C 未通过时夜航未挂起：paused=${blocked.paused}, reason=${blocked.pauseReason}`)
  }
  // 引擎在循环入口就因 G-C 挂起时不会产生 error（这是期望的无调用暂停）；
  // 若携带错误信息则必须明确指向 G-C，不能是其他异常。
  if (blocked.error && !/G-C/u.test(blocked.error)) {
    failures.push(`G-C 未通过时错误信息缺少 G-C：${blocked.error}`)
  }
  if (blocked.completed !== 0 || blocked.records.some((record) => record.status === 'done')) {
    failures.push(`G-C 未通过时不应归档任何章节：${JSON.stringify(blocked.records)}`)
  }

  const afterBlocked = new WorkspaceService(shelfPath, { resourcesDir: defaultResourcesDir() })
  try {
    const afterCost = afterBlocked.costSummary(rootPath).projectCents
    const afterRuns = afterBlocked.runs(rootPath).length
    const chapter2 = afterBlocked.readChapter(rootPath, 2)
    if (afterCost !== beforeCost) {
      failures.push(`G-C 未通过时产生了额外成本：${beforeCost} -> ${afterCost}`)
    }
    if (afterRuns !== beforeRuns) {
      failures.push(`G-C 未通过时产生了额外模型轨迹：${beforeRuns} -> ${afterRuns}`)
    }
    if (chapter2.status === 'done') failures.push('G-C 未通过时第 2 章被归档')
    afterBlocked.passCheckpoint(rootPath, '真实模型探针：抽查第 1 章摘要与交接')
    const passed = afterBlocked.checkpointStatus(rootPath)
    if (passed.pending) failures.push('人工通过 G-C 后仍处于挂起状态')
  } finally {
    afterBlocked.closeAll()
  }

  const resumed = await generateHeadless(rootPath, { ...common, chapters: 1 })
  result['resumed'] = summarize(resumed)
  if (resumed.records.length === 0 || resumed.records[0]?.chapterNo !== 2) {
    failures.push(`通过 G-C 后未从第 2 章续跑：${JSON.stringify(resumed.records)}`)
  }
  if ((resumed.records[0]?.costCents ?? 0) <= 0) {
    failures.push('通过 G-C 后第 2 章没有产生真实模型调用成本')
  }
  const resumedArchived = resumed.records[0]?.status === 'done'
  const resumedQualityGated =
    resumed.paused && resumed.pauseReason === 'quality' && resumed.records[0]?.status === 'paused'
  result['resumedArchived'] = resumedArchived
  if (!resumedArchived && !resumedQualityGated) {
    failures.push(
      `通过 G-C 后续跑结果异常：status=${resumed.records[0]?.status ?? 'missing'}, paused=${resumed.paused}, reason=${resumed.pauseReason}`,
    )
  }
  if (resumedArchived && (!resumed.paused || resumed.pauseReason !== 'checkpoint')) {
    failures.push(
      `第 2 章归档后未再次按 G-C 挂起：paused=${resumed.paused}, reason=${resumed.pauseReason}`,
    )
  }
  if (resumedQualityGated) {
    result['resumedQualityGate'] = {
      error: resumed.error,
      blockingCodes: resumed.records[0]?.blockingCodes ?? [],
    }
  }

  const finalService = new WorkspaceService(shelfPath, { resourcesDir: defaultResourcesDir() })
  try {
    const chapter2 = finalService.readChapter(rootPath, 2)
    const gate = finalService.checkpointStatus(rootPath)
    const sample = finalService.checkpointSample(rootPath, 2)
    result['checkpoint'] = {
      pending: gate.pending,
      chapterNo: gate.chapterNo,
      chapter2Status: chapter2.status,
      summaryFields: Object.keys(sample.summary ?? {}).length,
      handoffFields: Object.keys(sample.handoff ?? {}).length,
      handoff: sample.handoff,
    }
    if (resumedArchived) {
      if (chapter2.status !== 'done') failures.push(`第 2 章未归档：${chapter2.status}`)
      if (!gate.pending || gate.chapterNo !== 2) {
        failures.push(`第 2 章归档后 G-C 未挂起在第 2 章：${JSON.stringify(gate)}`)
      }
      if (Object.keys(sample.summary ?? {}).length < 11) {
        failures.push('第 2 章摘要卡字段不足 11 个')
      }
      const handoffKeys = ['nextChapter', 'openThreads', 'notes', 'subjectHash'] as const
      const handoff = (sample.handoff ?? {}) as Record<string, unknown>
      const missingHandoff = handoffKeys.filter((key) => handoff[key] === undefined)
      if (missingHandoff.length > 0) {
        failures.push(`第 2 章交接卡缺少字段：${missingHandoff.join('、')}`)
      }
    } else if (chapter2.status === 'done') {
      // 防御：报告未归档但库里已经 done 属于状态不一致。
      failures.push('续跑章节报告与落盘状态不一致：报告未归档但 chapter2=done')
    }
  } finally {
    finalService.closeAll()
  }
} catch (error) {
  failures.push(error instanceof Error ? error.message : String(error))
}

result['elapsedSec'] = Math.round((Date.now() - started) / 1000)
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
if (failures.length > 0) process.exitCode = 1
