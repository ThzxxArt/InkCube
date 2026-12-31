#!/usr/bin/env node
/**
 * 真实模型伏笔焦点探针。
 *
 * 只在显式提供 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY 时运行，默认不进入 CI。
 * 第 1 章归档后，人工种下 1 条已逾期伏笔（FS-001）与 1 条本章到期伏笔（FS-002）；
 * 第 2 章必须由真实模型在 P2–P8 上下文中看到焦点清单，并在 P8 摘要/交接中按
 * FS 编号点名，不能漏记或伪造回收。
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
  process.stderr.write('缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过伏笔焦点探针\n')
  process.exit(2)
}

const model = process.env['INKCUBE_FOCUS_MODEL']?.trim() || 'deepseek-v4.1-flash'
const baseUrl =
  process.env['INKCUBE_FOCUS_BASE']?.trim() || 'https://opencode.ai/inference/go/openai/v1'
const stream = process.env['INKCUBE_FOCUS_STREAM'] !== '0'
const thinkingMode: LlmThinkingMode = process.env['INKCUBE_FOCUS_THINKING'] === 'off' ? 'off' : 'on'
const effort: LlmReasoningEffort =
  process.env['INKCUBE_FOCUS_EFFORT']?.trim() === 'low'
    ? 'low'
    : process.env['INKCUBE_FOCUS_EFFORT']?.trim() === 'high'
      ? 'high'
      : process.env['INKCUBE_FOCUS_EFFORT']?.trim() === 'max'
        ? 'max'
        : 'low'
const context = Number(process.env['INKCUBE_FOCUS_CONTEXT'] ?? 1_000_000)
const maxOutput = Number(process.env['INKCUBE_FOCUS_MAX_OUTPUT'] ?? 128_000)
const base = process.env['INKCUBE_FOCUS_ROOT']?.trim() || '/tmp/opencode/inkcube-foreshadow-focus'
rmSync(base, { recursive: true, force: true })
mkdirSync(base, { recursive: true })
const shelfPath = join(base, 'shelf.json')
const rootPath = join(base, 'book')
initHeadlessProject({
  rootPath,
  title: '伏笔焦点回归',
  genre: '悬疑',
  platform: 'fanqie',
  stylePack: 'cold-suspense',
  totalChapters: 4,
  wordsMin: 900,
  wordsMax: 1200,
  minScore: 90,
  budgetCents: 2000,
  author: '伏笔探针',
  strict: false,
  shelfPath,
})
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
const started = Date.now()
try {
  const first = await generateHeadless(rootPath, { ...common, chapters: 1 })
  if (first.records[0]?.status !== 'done') {
    throw new Error(`第 1 章未归档：${first.error ?? first.records[0]?.status ?? 'unknown'}`)
  }
  const seed = new WorkspaceService(shelfPath, { resourcesDir: defaultResourcesDir() })
  try {
    seed.saveForeshadow(rootPath, {
      code: 'FS-001',
      title: '逾期船票',
      state: 'advanced',
      plantedChapter: 1,
      plannedPayoff: 1,
    })
    seed.saveForeshadow(rootPath, {
      code: 'FS-002',
      title: '到期账本名字',
      state: 'planted',
      plantedChapter: 1,
      plannedPayoff: 2,
    })
  } finally {
    seed.closeAll()
  }
  const second = await generateHeadless(rootPath, { ...common, chapters: 1 })
  const service = new WorkspaceService(shelfPath, { resourcesDir: defaultResourcesDir() })
  try {
    const summary = service.readSummary(rootPath, 2)
    const actionText = String(summary?.summary?.['伏笔动作'] ?? '')
    const handoffText = JSON.stringify(summary?.handoff ?? {})
    const combined = `${actionText}\n${handoffText}`
    const containsCode = (text: string, code: string): boolean =>
      new RegExp(`(^|[^A-Za-z0-9])${code}(?![0-9])`, 'iu').test(text)
    const mentionedOverdue = containsCode(combined, 'FS-001')
    const mentionedDue = containsCode(combined, 'FS-002')
    const foreshadows = service.foreshadows(rootPath).map((item) => ({
      code: item.code,
      state: item.state,
      plannedPayoff: item.plannedPayoff,
      paidChapter: item.paidChapter,
    }))
    const result = {
      scenario: `${stream ? 'stream' : 'non-stream'}/${thinkingMode}/${effort}`,
      model,
      context,
      maxOutput,
      elapsedSec: Math.round((Date.now() - started) / 1000),
      first: first.records[0],
      second: second.records[0],
      actionText,
      handoff: summary?.handoff ?? null,
      mentionedOverdue,
      mentionedDue,
      actionMentionsOverdue: containsCode(actionText, 'FS-001'),
      actionMentionsDue: containsCode(actionText, 'FS-002'),
      handoffMentionsOverdue: containsCode(handoffText, 'FS-001'),
      handoffMentionsDue: containsCode(handoffText, 'FS-002'),
      foreshadows,
      failures: [
        ...(second.records[0]?.status === 'done'
          ? []
          : [`第 2 章未归档：${second.error ?? second.records[0]?.status ?? 'unknown'}`]),
        ...(mentionedOverdue ? [] : ['摘要/交接未点名逾期伏笔 FS-001']),
        ...(mentionedDue ? [] : ['摘要/交接未点名到期伏笔 FS-002']),
      ],
    }
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    if (result.failures.length > 0) process.exitCode = 1
  } finally {
    service.closeAll()
  }
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  )
  process.exitCode = 1
}
