#!/usr/bin/env node
/**
 * 真实模型定点去 AI 味精修探针。
 *
 * 只验证三件事：
 * 1. 模型返回的是逐字可定位的 search/replace 修改对，而不是整章重写；
 * 2. 人味体检指标在修改后改善，同时人物/物件/地点/编号/钩子等事实仍在；
 * 3. 逐条应用后草稿写入 revision 并推进 P5，全文与候选文本一致。
 *
 * 只在显式提供 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY 时运行，默认不进 CI。
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_LLM_CATALOG_TIMEOUT_MS,
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_REQUEST_TIMEOUT_MS,
  DEFAULT_LLM_RETRY_DELAY_MS,
  type LlmReasoningEffort,
  type LlmThinkingMode,
  type StylePackId,
  type Genre,
} from '@inkcube/contract'
import { auditHumanTexture } from '@inkcube/rules'
import {
  ChapterStageService,
  computeModelBudget,
  isRetryableEmptyOutput,
  WorkspaceService,
  type StageModel,
} from '@inkcube/engine'
import { createOpenCodeProvider } from '@inkcube/providers'
import { defaultPrice, defaultResourcesDir } from '../apps/cli/src/headless.js'

const apiKey =
  process.env['OPENCODE_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
if (!apiKey) {
  process.stderr.write('缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过真实去 AI 味精修探针\n')
  process.exit(2)
}

const model = process.env['INKCUBE_POLISH_MODEL']?.trim() || 'deepseek-v4.1-flash'
const baseUrl =
  process.env['INKCUBE_POLISH_BASE']?.trim() || 'https://opencode.ai/inference/go/openai/v1'
const maxOutput = Number(process.env['INKCUBE_POLISH_MAX_OUTPUT'] ?? 128_000)
const base = process.env['INKCUBE_POLISH_ROOT']?.trim() || '/tmp/opencode/inkcube-human-polish'

const AI_DRAFT = `# 第1章 雾港夜

雾把第七码头吃掉了，连灯都只剩一团黄。对于沈砚来说，这个决定使得他心中涌起一股难以言喻的情绪。与此同时，他缓缓抬头，淡淡看了一眼手里的旧船票。

他不知道的是，多年以后，沈砚会想起这只编号 0713 的旧船票。不是他不想说，而是他不能说。只见老刁站在门口，嘴角微扬，空气仿佛凝固。

“你必须把账本交出来。”老刁沉声道。

“账本不在我手里。”沈砚说。

阿棠从雾里走出来，把另一张旧船票塞进他手里。她缓缓开口：“东区入夜就断电，你今晚必须离开第七码头。”

沈砚不由自主地攥紧账本，心中暗道，这一切仿佛命中注定。命运的齿轮开始转动，时代的洪流把三个人推到同一盏灯下。他深吸一口气，心中一震，嘴角泛起一抹苦涩。

这意味着他再也没有退路。换句话说，账本已经成了他唯一的筹码。令人难以言喻的孤独像潮水一样涌来，岁月的长河无声地诉说着生活的重担。

“你妹妹走的时候，穿什么颜色的鞋？”老刁意味深长地问道。

“白色。”沈砚说。

“鞋底有东区的白灰吗？”

“有。”

老刁冷哼一声，目光如炬。他缓缓翻开账本，淡淡地说：“明晚这个时辰，你再来。带上你该带的东西。”

沈砚站在原地，看着账本最后一页写着他自己的名字。`

const FACT_TOKENS = ['沈砚', '阿棠', '老刁', '账本', '旧船票', '第七码头', '0713', '东区']

interface PolishScenario {
  id: string
  stream: boolean
  thinking: LlmThinkingMode
  effort: LlmReasoningEffort
}

const scenarios: PolishScenario[] = [
  { id: 'stream/on/low', stream: true, thinking: 'on', effort: 'low' },
  { id: 'non-stream/on/high', stream: false, thinking: 'on', effort: 'high' },
  { id: 'stream/on/max', stream: true, thinking: 'on', effort: 'max' },
  { id: 'stream/off', stream: true, thinking: 'off', effort: 'none' },
  { id: 'non-stream/off', stream: false, thinking: 'off', effort: 'none' },
]

interface PolishResult {
  id: string
  edits: number
  rejected: number
  rejectedReasons: string[]
  applied: boolean
  costCents: number
  before: {
    translationese: number
    aiCliche: number
    abstractDensity: number
    weakModifierDensity: number
    omniscient: number
    parallel: number
    signals: string[]
  }
  after: {
    translationese: number
    aiCliche: number
    abstractDensity: number
    weakModifierDensity: number
    omniscient: number
    parallel: number
    signals: string[]
  }
  categories: string[]
  factsMissing: string[]
  failures: string[]
}

rmSync(base, { recursive: true, force: true })
mkdirSync(base, { recursive: true })
const shelfPath = join(base, 'shelf.json')
const results: PolishResult[] = []

for (const scenario of scenarios) {
  const rootPath = join(base, scenario.id.replace(/[/]/gu, '-'))
  const failures: string[] = []
  try {
    const service = new WorkspaceService(shelfPath, { resourcesDir: defaultResourcesDir() })
    try {
      const project = service.create({
        title: `去 AI 味精修 ${scenario.id}`,
        genre: '悬疑' as Genre,
        platform: 'fanqie',
        stylePack: 'cold-suspense' as StylePackId,
        totalChapters: 8,
        wordsMin: 900,
        wordsMax: 1800,
        budgetCents: 5000,
        rootPath: rootPath,
      })
      service.confirmStyle(rootPath)
      service.saveChapterPlan(rootPath, 1, {
        title: '雾港夜',
        pov: '沈砚',
        goal: '保住账本并查清旧船票',
        obstacle: '老刁拦路',
        hook: '账本最后一页写着他自己的名字',
        beats: [
          { goal: '雾中遭遇', obstacle: '老刁盘查', turn: '阿棠出现' },
          { goal: '核对船票', obstacle: '编号不符', turn: '旧票线索' },
          { goal: '保住账本', obstacle: '老刁逼迫', turn: '转移视线' },
          { goal: '确认白灰', obstacle: '老刁试探', turn: '妹妹下落' },
          { goal: '约定再来', obstacle: '章末钩子', turn: '账本名字' },
        ],
      })
      service.saveDraft(rootPath, 1, AI_DRAFT)
      service.applyLedgerDelta(rootPath, 1, [
        {
          op: 'entity.upsert',
          kind: '人物',
          name: '沈砚',
          aliases: ['阿砚'],
          summary: '主角',
          locked: '左眼有疤',
          status: 'active',
        },
        {
          op: 'entity.upsert',
          kind: '人物',
          name: '阿棠',
          aliases: [],
          summary: '引路人',
          status: 'active',
        },
        {
          op: 'entity.upsert',
          kind: '人物',
          name: '老刁',
          aliases: [],
          summary: '码头管事',
          status: 'active',
        },
        {
          op: 'entity.upsert',
          kind: '地点',
          name: '第七码头',
          aliases: [],
          summary: '常年浓雾的旧码头',
          status: 'active',
        },
        { op: 'item.upsert', name: '账本', owner: '沈砚', state: 'holding', evidence: '账本一页' },
        {
          op: 'item.upsert',
          name: '旧船票',
          owner: '沈砚',
          state: 'holding',
          evidence: '编号 0713',
        },
      ])

      const provider = createOpenCodeProvider({
        apiKey,
        baseUrl,
        family: 'openai',
        sessionId: `ses_polish_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        requestPolicy: {
          timeoutMs: DEFAULT_LLM_REQUEST_TIMEOUT_MS,
          catalogTimeoutMs: DEFAULT_LLM_CATALOG_TIMEOUT_MS,
          maxRetries: DEFAULT_LLM_MAX_RETRIES,
          retryDelayMs: DEFAULT_LLM_RETRY_DELAY_MS,
        },
      })
      const thinkingBase = {
        mode: scenario.thinking,
        effort: scenario.effort,
        budgetTokens: null,
        display: 'summarized' as const,
      }
      const stageModel: StageModel = {
        async complete(request) {
          const thinking = request.thinking ?? thinkingBase
          const budget = computeModelBudget({
            purpose: request.purpose,
            ...(request.budget ?? {}),
            requestedTokens: request.maxTokens,
            modelMaxOutput: maxOutput,
            thinkingMode: thinking.mode,
            reasoningEffort: thinking.effort,
            supportsThinking: thinking.mode !== 'off',
          })
          let attemptStream = scenario.stream
          let attemptMaxTokens = Math.min(maxOutput, Math.max(budget.totalTokens, 16_000))
          let response: Awaited<ReturnType<typeof provider.complete>> | null = null
          let lastError: unknown
          for (let attempt = 1; attempt <= 3; attempt += 1) {
            try {
              response = await provider.complete({
                model,
                messages: [
                  { role: 'system', content: request.system },
                  { role: 'user', content: request.prompt },
                ],
                maxTokens: attemptMaxTokens,
                temperature: request.temperature,
                stream: attemptStream,
                thinking,
                includeEffort: true,
                jsonMode: true,
              })
              break
            } catch (error) {
              lastError = error
              if (!isRetryableEmptyOutput(error)) throw error
              attemptMaxTokens = Math.min(maxOutput, attemptMaxTokens * 2)
              attemptStream = false
            }
          }
          if (!response) {
            throw lastError instanceof Error ? lastError : new Error('模型未返回正文')
          }
          const input = response.usage?.promptTokens ?? 0
          const cached = Math.min(input, response.usage?.cachedTokens ?? 0)
          const uncached = Math.max(0, input - cached)
          const output = response.usage?.completionTokens ?? 0
          const price = defaultPrice(model)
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
      }

      const stages = new ChapterStageService(service)
      const report = await stages.suggestHumanPolish(rootPath, project, 1, stageModel)
      const before = auditHumanTexture(AI_DRAFT)
      const after = auditHumanTexture(report.text)
      if (!report.text.startsWith('# 第1章 雾港夜')) failures.push('章节标题被改动')
      if (report.edits.length === 0) failures.push('未返回任何逐字修改对')
      if (report.edits.length > 12) failures.push(`修改对超过 12 条：${report.edits.length}`)
      const factsMissing = FACT_TOKENS.filter((token) => !report.text.includes(token))
      if (factsMissing.length > 0) failures.push(`修改后丢失事实：${factsMissing.join('、')}`)
      const improved =
        after.counts.translationese < before.counts.translationese ||
        after.counts.aiCliche < before.counts.aiCliche ||
        after.counts.omniscient < before.counts.omniscient ||
        after.weakModifierDensity < before.weakModifierDensity
      if (!improved) failures.push('修改后核心人味指标没有改善')
      if (after.counts.aiCliche > before.counts.aiCliche + 2) {
        failures.push('修改后套话反而增加')
      }
      for (const edit of report.edits) {
        if (!edit.reason.trim()) failures.push(`修改 ${edit.id} 缺少理由`)
        if (!AI_DRAFT.includes(edit.before)) failures.push(`修改 ${edit.id} before 不在原文中`)
      }
      const applied = await stages.applyHumanPolish(rootPath, 1, report.edits)
      if (report.edits.length > 0 && applied.applied !== report.edits.length) {
        failures.push(`应用数量不符：${applied.applied}/${report.edits.length}`)
      }
      if (applied.text !== report.text) failures.push('应用后全文与候选文本不一致')
      const saved = service.readChapter(rootPath, 1)
      if (saved.text !== report.text) failures.push('草稿未按候选文本落盘')

      const result: PolishResult = {
        id: scenario.id,
        edits: report.edits.length,
        rejected: report.rejected.length,
        rejectedReasons: report.rejected.map((item) => item.reason),
        applied: applied.applied > 0,
        costCents: report.costCents,
        before: {
          translationese: before.counts.translationese,
          aiCliche: before.counts.aiCliche,
          abstractDensity: Math.round(before.abstractDensity * 10) / 10,
          weakModifierDensity: Math.round(before.weakModifierDensity * 10) / 10,
          omniscient: before.counts.omniscient,
          parallel: before.counts.parallel,
          signals: before.signals,
        },
        after: {
          translationese: after.counts.translationese,
          aiCliche: after.counts.aiCliche,
          abstractDensity: Math.round(after.abstractDensity * 10) / 10,
          weakModifierDensity: Math.round(after.weakModifierDensity * 10) / 10,
          omniscient: after.counts.omniscient,
          parallel: after.counts.parallel,
          signals: after.signals,
        },
        categories: [...new Set(report.edits.map((edit) => edit.category))],
        factsMissing,
        failures,
      }
      results.push(result)
      process.stdout.write(
        `[${failures.length === 0 ? 'OK' : 'FAIL'}] ${scenario.id} · ${report.edits.length} 处修改 · 套话 ${before.counts.aiCliche}→${after.counts.aiCliche} · 翻译腔 ${before.counts.translationese}→${after.counts.translationese} · 神视 ${before.counts.omniscient}→${after.counts.omniscient} · 排比 ${before.counts.parallel}→${after.counts.parallel} · 弱化 ${before.weakModifierDensity.toFixed(1)}→${after.weakModifierDensity.toFixed(1)}/千字 · 成本 ${report.costCents} 分\n`,
      )
      if (failures.length > 0) process.stdout.write(`       ${failures.join(' | ')}\n`)
    } finally {
      service.closeAll()
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    failures.push(message)
    results.push({
      id: scenario.id,
      edits: 0,
      rejected: 0,
      rejectedReasons: [],
      applied: false,
      costCents: 0,
      before: {
        translationese: 0,
        aiCliche: 0,
        abstractDensity: 0,
        weakModifierDensity: 0,
        omniscient: 0,
        parallel: 0,
        signals: [],
      },
      after: {
        translationese: 0,
        aiCliche: 0,
        abstractDensity: 0,
        weakModifierDensity: 0,
        omniscient: 0,
        parallel: 0,
        signals: [],
      },
      categories: [],
      factsMissing: [],
      failures,
    })
    process.stdout.write(`[FAIL] ${scenario.id} · ${message}\n`)
  }
}

process.stdout.write(`\n去 AI 味精修探针：${JSON.stringify(results, null, 2)}\n`)
if (results.some((result) => result.failures.length > 0)) process.exitCode = 1
