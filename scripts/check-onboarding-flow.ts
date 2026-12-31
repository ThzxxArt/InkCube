#!/usr/bin/env node
/**
 * 真实开书链路回归：P1 蓝图 + P2 批量章卡。
 *
 * 只在显式提供 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY 时运行，默认不进入 CI。
 * 覆盖 v0.1.42 修复的批量章卡契约、少给/多给补生成、8 个作品标签与严格模式。
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  DEFAULT_LLM_CATALOG_TIMEOUT_MS,
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_REQUEST_TIMEOUT_MS,
  DEFAULT_LLM_RETRY_DELAY_MS,
  type LlmReasoningEffort,
  type LlmThinkingMode,
} from '@inkcube/contract'
import {
  computeModelBudget,
  BlueprintPipeline,
  WorkspaceService,
  inspectMaterialFile,
} from '@inkcube/engine'
import { createOpenCodeProvider } from '@inkcube/providers'
import { defaultPrice, defaultResourcesDir } from '../apps/cli/src/headless.js'

const apiKey =
  process.env['OPENCODE_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
if (!apiKey) {
  process.stderr.write('缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过真实开书回归\n')
  process.exit(2)
}

const model = process.env['INKCUBE_ONBOARDING_MODEL']?.trim() || 'deepseek-v4.1-flash'
const baseUrl =
  process.env['INKCUBE_ONBOARDING_BASE']?.trim() || 'https://opencode.ai/inference/go/openai/v1'
const thinkingMode: LlmThinkingMode =
  process.env['INKCUBE_ONBOARDING_THINKING'] === 'off' ? 'off' : 'on'
const effort: LlmReasoningEffort =
  process.env['INKCUBE_ONBOARDING_EFFORT']?.trim() === 'low'
    ? 'low'
    : process.env['INKCUBE_ONBOARDING_EFFORT']?.trim() === 'high'
      ? 'high'
      : 'max'
const stream = process.env['INKCUBE_ONBOARDING_STREAM'] !== '0'
const contextTokens = Number(process.env['INKCUBE_ONBOARDING_CONTEXT'] ?? 1_000_000)
const maxOutputTokens = Number(process.env['INKCUBE_ONBOARDING_MAX_OUTPUT'] ?? 128_000)
const materialPaths = (process.env['INKCUBE_ONBOARDING_MATERIALS'] ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
const expectedMaterialFacts = (process.env['INKCUBE_ONBOARDING_EXPECT'] ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
const minScore = Number(process.env['INKCUBE_ONBOARDING_MIN_SCORE'] ?? 120)
const chapterCards = Number(process.env['INKCUBE_ONBOARDING_CHAPTERS'] ?? 3)
const volumeCount = Number(process.env['INKCUBE_ONBOARDING_VOLUMES'] ?? 6)
const wordsMin = Number(process.env['INKCUBE_ONBOARDING_WORDS_MIN'] ?? 2200)
const wordsMax = Number(process.env['INKCUBE_ONBOARDING_WORDS_MAX'] ?? 3200)
if (!Number.isInteger(minScore) || minScore < 90 || minScore > 140) {
  process.stderr.write('INKCUBE_ONBOARDING_MIN_SCORE 必须在 [90,140]\n')
  process.exit(1)
}
if (!Number.isInteger(chapterCards) || chapterCards < 1 || chapterCards > 50) {
  process.stderr.write('INKCUBE_ONBOARDING_CHAPTERS 必须在 [1,50]\n')
  process.exit(1)
}
if (!Number.isInteger(volumeCount) || volumeCount < 1 || volumeCount > 20) {
  process.stderr.write('INKCUBE_ONBOARDING_VOLUMES 必须在 [1,20]\n')
  process.exit(1)
}
if (
  !Number.isInteger(wordsMin) ||
  !Number.isInteger(wordsMax) ||
  wordsMin < 1 ||
  wordsMax > 60_000 ||
  wordsMin >= wordsMax
) {
  process.stderr.write('INKCUBE_ONBOARDING_WORDS_MIN/MAX 必须是合法字数区间\n')
  process.exit(1)
}
const base =
  process.env['INKCUBE_ONBOARDING_ROOT']?.trim() || '/tmp/opencode/inkcube-onboarding-flow'
rmSync(base, { recursive: true, force: true })
mkdirSync(base, { recursive: true })
const root = join(base, 'book')
const tags = [
  '类维多利亚时代',
  '灵异',
  '克苏鲁元素',
  '收容物',
  '快节奏',
  '穿越',
  '金手指',
  '规则怪谈',
]
const provider = createOpenCodeProvider({
  apiKey,
  baseUrl,
  family: 'openai',
  sessionId: `ses_onboarding_${Date.now()}`,
  requestPolicy: {
    timeoutMs: DEFAULT_LLM_REQUEST_TIMEOUT_MS,
    catalogTimeoutMs: DEFAULT_LLM_CATALOG_TIMEOUT_MS,
    maxRetries: DEFAULT_LLM_MAX_RETRIES,
    retryDelayMs: DEFAULT_LLM_RETRY_DELAY_MS,
  },
})
const thinking = {
  mode: thinkingMode,
  effort,
  budgetTokens: null,
  display: 'summarized' as const,
}
const service = new WorkspaceService(join(base, 'shelf.json'), {
  resourcesDir: defaultResourcesDir(),
})
const price = defaultPrice(model)
const progress: Array<{ at: string; message: string }> = []
try {
  const project = service.create({
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 600,
    wordsMin,
    wordsMax,
    minScore,
    budgetCents: 10_000,
    rootPath: root,
    meta: {
      author: '苏浅玥Cynthia',
      tags,
      targetAudience: '男频悬疑读者',
      premise:
        '穿越成雾港最底层的夜巡人，他手里那本会自动收录怪物的《雾港档案》，是这座终年不散浓雾的城市里唯一能把“它们”关进纸页的东西。',
      sellingPoint: '金手指自带倒计时；一个怪谈一桩案；城市即谜题。',
      mainline: '从夜巡人做到有资格翻阅密档的人，最终决定雾港的命运。',
      rhythm: '快—稳—炸三档变速',
      pov: '第三人称限制视角',
      notes: '克苏鲁质感＋收容物图鉴＋维多利亚风城市悬疑。',
    },
  })
  service.confirmStyle(root, true)
  if (materialPaths.length > 0) {
    const drafts = await Promise.all(
      materialPaths.map(async (path) => inspectMaterialFile(basename(path), readFileSync(path))),
    )
    const saved = service.saveMaterials(root, drafts)
    progress.push({
      at: new Date().toISOString(),
      message: `materials: ${saved.files.length} files / ${saved.totalChars} chars / ${saved.totalTokens} tokens`,
    })
  }
  const started = Date.now()
  const report = await new BlueprintPipeline(service).generate(
    root,
    project,
    service.projectSettings(root),
    {
      async complete(request) {
        const activeThinking = request.thinking ?? thinking
        const budget = computeModelBudget({
          purpose: request.purpose,
          ...(request.budget ?? {}),
          requestedTokens: request.maxTokens,
          modelMaxOutput: maxOutputTokens,
          thinkingMode: activeThinking.mode,
          reasoningEffort: activeThinking.effort,
          supportsThinking: true,
        })
        const response = await provider.complete({
          model,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.prompt },
          ],
          maxTokens: budget.totalTokens,
          temperature: request.temperature,
          stream,
          thinking: activeThinking,
        })
        progress.push({
          at: new Date().toISOString(),
          message: `${request.purpose}: ${response.text.length} chars / ${response.finishReason ?? '—'}`,
        })
        const input = response.usage?.promptTokens ?? 0
        const cached = Math.min(input, response.usage?.cachedTokens ?? 0)
        const uncached = Math.max(0, input - cached)
        const output = response.usage?.completionTokens ?? 0
        return {
          text: response.text,
          costCents: Math.max(
            1,
            Math.ceil(
              ((uncached * price.inputPerMTok +
                cached * price.cacheHitPerMTok +
                output * price.outputPerMTok) /
                1_000_000) *
                100,
            ),
          ),
          ...(response.finishReason !== undefined ? { finishReason: response.finishReason } : {}),
        }
      },
    },
    {
      chapterCount: chapterCards,
      volumeCount,
      premise:
        '穿越成雾港最底层的夜巡人，他手里那本会自动收录怪物的《雾港档案》，是这座终年不散浓雾的城市里唯一能把“它们”关进纸页的东西。',
      sellingPoint: '金手指自带倒计时；一个怪谈一桩案；城市即谜题。',
      mainline: '从夜巡人做到有资格翻阅密档的人，最终决定雾港的命运。',
      rhythm: '快—稳—炸三档变速',
      targetAudience: '男频悬疑读者',
      pov: '第三人称限制视角',
      tags,
      notes: '克苏鲁质感＋收容物图鉴＋维多利亚风城市悬疑。',
      contextTokens,
      maxOutputTokens,
      onProgress: (message) => progress.push({ at: new Date().toISOString(), message }),
    },
  )
  const plans = service.outline(root)
  const detail = service.detail(root)
  const blueprint = service.blueprintDetail(root)
  const blueprintText = JSON.stringify(blueprint)
  const missingFacts = expectedMaterialFacts.filter((fact) => !blueprintText.includes(fact))
  const materials = service.materials(root)
  process.stdout.write(
    `${JSON.stringify(
      {
        scenario: `${stream ? 'stream' : 'non-stream'}/${thinkingMode}/${effort}`,
        minScore: detail.minScore,
        chapterCards,
        volumeCount,
        wordsMin,
        wordsMax,
        elapsedSec: Math.round((Date.now() - started) / 1000),
        contextTokens,
        maxOutputTokens,
        report,
        materials: materials.map((material) => ({
          id: material.id,
          name: material.name,
          kind: material.kind,
          chars: material.chars,
          tokens: material.tokens,
        })),
        expectedMaterialFacts,
        missingFacts,
        planCount: plans.length,
        plans: plans.map((plan) => ({
          no: plan.chapterNo,
          title: plan.title,
          beats: plan.beats,
        })),
        tags: detail.meta?.tags ?? [],
        styleStrict: service.styleStrict(root),
        blueprintGate: service.blueprintGate(root),
        progress,
      },
      null,
      2,
    )}\n`,
  )
  if (plans.length !== chapterCards) process.exitCode = 1
  if (missingFacts.length > 0) process.exitCode = 1
  if (materials.length !== materialPaths.length) {
    process.stderr.write(`素材数不符：期望 ${materialPaths.length}，实际 ${materials.length}\n`)
    process.exitCode = 1
  }
  if (service.styleStrict(root) !== true) {
    process.stderr.write('严格模式未生效\n')
    process.exitCode = 1
  }
  const savedTags = detail.meta?.tags ?? []
  if (savedTags.length !== tags.length || tags.some((tag) => !savedTags.includes(tag))) {
    process.stderr.write(`作品标签未完整保存：${savedTags.join('、')}\n`)
    process.exitCode = 1
  }
  if (!blueprint || blueprint.volumes.length !== volumeCount) {
    process.stderr.write(`卷数不符：期望 ${volumeCount}，实际 ${blueprint?.volumes.length ?? 0}\n`)
    process.exitCode = 1
  }
  if (report.chapters !== chapterCards || report.volumes !== volumeCount) {
    process.stderr.write(
      `蓝图报告计数不符：chapters=${report.chapters}, volumes=${report.volumes}\n`,
    )
    process.exitCode = 1
  }
  if (plans.some((plan) => plan.beats !== 5)) {
    process.stderr.write('存在节拍数不为 5 的章卡\n')
    process.exitCode = 1
  }
  const gate = service.blueprintGate(root)
  if (!gate.exists || !gate.pending) {
    process.stderr.write('G-B 蓝图门控未停在待确认状态\n')
    process.exitCode = 1
  }
} finally {
  service.closeAll()
}
