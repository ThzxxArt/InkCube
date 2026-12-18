import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  DEFAULT_LLM_CATALOG_TIMEOUT_MS,
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_REQUEST_TIMEOUT_MS,
  DEFAULT_LLM_RETRY_DELAY_MS,
  InkError,
} from '@inkcube/contract'
import type {
  ChapterHumanPolishReport,
  Genre,
  HumanPolishAuditSummary,
  HumanPolishEdit,
  HumanPolishRejected,
  LlmThinkingSettings,
  NightRunChapterRecord,
  NightRunPauseReason,
  PipelineStage,
  Platform,
  StylePackId,
} from '@inkcube/contract'
import {
  ChapterStageService,
  computeModelBudget,
  NightChapterPipeline,
  NightRunService,
  planEmptyOutputRetry,
  cacheRoleForPurpose,
  promptCacheKey,
  purposeUsesJson,
  WorkspaceService,
  type NightModel,
  type NightModelRequest,
  type NightModelResponse,
  type StageModel,
} from '@inkcube/engine'
import {
  createAnthropicCompatibleProvider,
  createDeepSeekProvider,
  createOpenAICompatibleProvider,
  createOpenCodeProvider,
  type OpenCodeFamily,
  type ProviderAuthOptions,
  type ProviderTransport,
} from '@inkcube/providers'

export type HeadlessProviderId = 'deepseek' | 'openai' | 'anthropic' | 'opencode'
export type HeadlessAuth = 'bearer' | 'api-key' | 'x-api-key' | 'none'

export interface HeadlessPrice {
  inputPerMTok: number
  outputPerMTok: number
  cacheHitPerMTok: number
}

export interface HeadlessModelOptions {
  provider: HeadlessProviderId
  baseUrl: string
  modelsUrl?: string
  apiKey: string
  /** OpenAI / DeepSeek 的接口族；Anthropic 固定 Messages */
  apiMode?: 'chat' | 'responses'
  /** OpenCode Go 的接口族；缺省 openai */
  opencodeFamily?: OpenCodeFamily
  /** OpenCode Go 稳定会话头；缺省由 provider 实例生成 */
  sessionId?: string
  apiVersion?: string
  auth?: HeadlessAuth
  maxTokensField?: 'max_tokens' | 'max_completion_tokens'
  model: string
  reviewerModel: string
  stream: boolean
  thinking: LlmThinkingSettings
  context: number
  maxOutput: number
  price: HeadlessPrice
  timeoutMs?: number
  maxRetries?: number
  retryDelayMs?: number
}

export interface HeadlessGenerateOptions extends HeadlessModelOptions {
  /** 书架索引路径；缺省 ~/.inkcube/cli-shelf.json 或 INKCUBE_CLI_SHELF */
  shelfPath?: string
  /** 缺省从第一个未完成章开始 */
  chapter?: number
  chapters?: number
  /** 夜航/本次运行预算（分）；缺省使用项目剩余预算 */
  budgetCents?: number
  minScore?: number
  maxReviseRounds?: number
  onProgress?: (message: string) => void
}

export interface HeadlessChapterStatus {
  chapterNo: number
  stage: PipelineStage | string
  status: string
  score: number | null
  words: number
  title: string
}

export interface HeadlessGenerateReport {
  projectId: string
  projectTitle: string
  rootPath: string
  provider: HeadlessProviderId
  model: string
  reviewerModel: string
  transport: 'stream' | 'non-stream'
  thinking: LlmThinkingSettings
  minScore: number
  startChapter: number
  chaptersRequested: number
  completed: number
  skipped: number
  paused: boolean
  pauseReason?: NightRunPauseReason
  costCents: number
  projectCostCents: number
  tokensIn: number
  tokensOut: number
  cacheHitTokens: number
  records: NightRunChapterRecord[]
  chapters: HeadlessChapterStatus[]
  error?: string
}

export interface HeadlessPolishOptions extends HeadlessModelOptions {
  /** 书架索引路径；缺省 ~/.inkcube/cli-shelf.json 或 INKCUBE_CLI_SHELF */
  shelfPath?: string
  /** 缺省使用下一个未完成章 */
  chapter?: number
  /** 本次运行预算（分）；缺省项目剩余预算 */
  budgetCents?: number
  /** 生成修改对后直接应用到草稿（写入 revision 并推进 P5） */
  apply?: boolean
  onProgress?: (message: string) => void
}

export interface HeadlessPolishReport {
  projectId: string
  projectTitle: string
  rootPath: string
  chapterNo: number
  applied: boolean
  edits: HumanPolishEdit[]
  rejected: HumanPolishRejected[]
  costCents: number
  before: HumanPolishAuditSummary
  after: HumanPolishAuditSummary
  /** 应用全部有效修改后的候选正文（apply=false 时未落盘）。 */
  text: string
}

export interface HeadlessInitOptions {
  rootPath: string
  title: string
  genre: Genre
  platform: Platform
  stylePack: StylePackId
  totalChapters: number
  wordsMin: number
  wordsMax: number
  /** P4 评分门槛；缺省 120。 */
  minScore?: number
  budgetCents: number
  author?: string
  strict?: boolean
  shelfPath?: string
}

export interface HeadlessInitResult {
  projectId: string
  rootPath: string
  title: string
  stylePack: StylePackId
  strict: boolean
  shelfPath: string
}

const DEFAULT_PRICE: HeadlessPrice = {
  inputPerMTok: 2,
  outputPerMTok: 8,
  cacheHitPerMTok: 0.04,
}

const KNOWN_PRICES: Record<string, HeadlessPrice> = {
  'deepseek-flash': DEFAULT_PRICE,
  'deepseek-v4-pro': { inputPerMTok: 9, outputPerMTok: 27, cacheHitPerMTok: 0.3 },
}

export function defaultShelfPath(): string {
  return process.env['INKCUBE_CLI_SHELF']?.trim() || join(homedir(), '.inkcube', 'cli-shelf.json')
}

export function defaultPrice(model: string): HeadlessPrice {
  return KNOWN_PRICES[model] ?? DEFAULT_PRICE
}

export function createHeadlessProvider(options: HeadlessModelOptions): ProviderTransport {
  const auth = providerAuth(options.auth ?? defaultAuth(options.provider))
  const requestPolicy = {
    // 与桌面默认一致：max effort 的长推理可能超过 20 分钟。
    timeoutMs: options.timeoutMs ?? DEFAULT_LLM_REQUEST_TIMEOUT_MS,
    catalogTimeoutMs: DEFAULT_LLM_CATALOG_TIMEOUT_MS,
    maxRetries: options.maxRetries ?? DEFAULT_LLM_MAX_RETRIES,
    retryDelayMs: options.retryDelayMs ?? DEFAULT_LLM_RETRY_DELAY_MS,
  }
  const common = {
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    ...(options.modelsUrl?.trim() ? { modelsUrl: options.modelsUrl.trim() } : {}),
    auth,
    requestPolicy,
  }
  switch (options.provider) {
    case 'deepseek':
      return createDeepSeekProvider({
        ...common,
        mode: options.apiMode ?? 'chat',
      })
    case 'openai':
      return createOpenAICompatibleProvider({
        ...common,
        mode: options.apiMode ?? 'chat',
        style: 'openai',
        maxTokensField:
          options.maxTokensField ??
          (options.apiMode === 'responses' ? 'max_completion_tokens' : 'max_tokens'),
      })
    case 'anthropic':
      return createAnthropicCompatibleProvider({
        ...common,
        apiVersion: options.apiVersion ?? '2026-10-21',
      })
    case 'opencode':
      return createOpenCodeProvider({
        ...common,
        family: options.opencodeFamily ?? 'openai',
        ...(options.sessionId?.trim() ? { sessionId: options.sessionId.trim() } : {}),
        apiVersion: options.apiVersion ?? '2026-10-21',
        maxTokensField: options.maxTokensField ?? 'max_tokens',
      })
  }
}

/** 初始化一个可供 headless 生成的项目。 */
export function initHeadlessProject(options: HeadlessInitOptions): HeadlessInitResult {
  const shelfPath = resolve(options.shelfPath?.trim() || defaultShelfPath())
  const workspace = new WorkspaceService(shelfPath)
  try {
    const project = workspace.create({
      title: options.title,
      genre: options.genre,
      platform: options.platform,
      stylePack: options.stylePack,
      totalChapters: options.totalChapters,
      wordsMin: options.wordsMin,
      wordsMax: options.wordsMax,
      ...(options.minScore !== undefined ? { minScore: options.minScore } : {}),
      budgetCents: options.budgetCents,
      rootPath: options.rootPath,
      ...(options.author?.trim() ? { meta: { author: options.author.trim() } } : {}),
    })
    workspace.confirmStyle(project.rootPath, options.strict === true)
    return {
      projectId: project.id,
      rootPath: project.rootPath,
      title: project.title,
      stylePack: project.stylePack,
      strict: options.strict === true,
      shelfPath,
    }
  } finally {
    workspace.closeAll()
  }
}

export async function generateHeadless(
  rootPath: string,
  options: HeadlessGenerateOptions,
): Promise<HeadlessGenerateReport> {
  validateGenerateOptions(options)
  const shelfPath = resolve(options.shelfPath?.trim() || defaultShelfPath())
  const workspace = new WorkspaceService(shelfPath)
  try {
    const root = resolve(rootPath)
    const project = workspace.open(root)
    const settings = workspace.projectSettings(root)
    const minScore = options.minScore ?? settings.minScore
    if (!Number.isInteger(minScore) || minScore < 90 || minScore > 140) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '评分门槛必须在 [90,140]')
    }
    const costSummary = workspace.costSummary(root)
    const remaining = Math.max(0, settings.budgetCents - costSummary.projectCents)
    if (remaining <= 0) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '项目预算已耗尽，请追加预算后继续')
    }
    const startChapter = options.chapter ?? workspace.nextChapterNo(root)
    const remainingChapters = Math.max(0, project.totalChapters - startChapter + 1)
    if (remainingChapters === 0) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `目标章数 ${project.totalChapters} 章已全部完成；如需继续请先提高目标章数`,
      )
    }
    const chaptersRequested = Math.max(1, options.chapters ?? 1)
    const chaptersToRun = Math.min(chaptersRequested, remainingChapters)
    const runBudget = Math.max(1, Math.min(options.budgetCents ?? remaining, remaining))
    const maxReviseRounds = Math.max(0, Math.min(5, options.maxReviseRounds ?? 0))
    const provider = createHeadlessProvider(options)
    const model = createHeadlessModel(workspace, root, project.id, provider, options)
    const cost = workspace.costService(
      root,
      {
        projectCents: remaining,
        chapterCents: runBudget,
        dayCents: runBudget,
        nightCents: runBudget,
      },
      false,
    )
    const pipeline = new NightChapterPipeline(workspace)
    const night = new NightRunService(cost)
    const onProgress = options.onProgress ?? (() => undefined)
    const report = await night.run(
      {
        chapters: chaptersToRun,
        startChapter,
        budgetCents: runBudget,
        minScore,
        autoRevise: maxReviseRounds > 0,
        maxReviseRounds,
        onError: 'pause',
        shouldPause: () => workspace.checkpointStatus(root).pending,
        externalPauseReason: () =>
          workspace.checkpointStatus(root).pending ? 'checkpoint' : undefined,
        costForChapter: (chapterNo) => workspace.chapterCostCents(root, chapterNo),
      },
      async (chapterNo, attempt) => {
        onProgress(`第 ${chapterNo} 章：第 ${attempt} 次尝试`)
        return pipeline.run(
          root,
          {
            project,
            chapterNo,
            attempt,
            model,
            contextTokens: options.context,
            maxOutputTokens: options.maxOutput,
            semanticCheck: true,
            syncLedger: true,
            thinking: options.thinking,
            onProgress,
          },
          { ...settings, minScore },
        )
      },
    )
    workspace.saveNightRunReport(root, report)
    const totalCost = workspace.costSummary(root)
    return {
      projectId: project.id,
      projectTitle: project.title,
      rootPath: root,
      provider: options.provider,
      model: options.model,
      reviewerModel: options.reviewerModel,
      transport: options.stream ? 'stream' : 'non-stream',
      thinking: options.thinking,
      minScore,
      startChapter,
      chaptersRequested: chaptersToRun,
      completed: report.completed,
      skipped: report.skipped,
      paused: report.paused,
      ...(report.pauseReason ? { pauseReason: report.pauseReason } : {}),
      costCents: report.costCents,
      projectCostCents: totalCost.projectCents,
      tokensIn: totalCost.tokensIn,
      tokensOut: totalCost.tokensOut,
      cacheHitTokens: totalCost.cacheHitTokens ?? 0,
      records: report.records,
      chapters: report.records.map((record) => {
        const chapter = workspace.readChapter(root, record.chapterNo)
        const status = workspace.pipelineStatus(root, record.chapterNo)
        return {
          chapterNo: record.chapterNo,
          stage: status.stage,
          status: chapter.status,
          score: status.score ?? null,
          words: chapter.wordCount,
          title: chapter.title,
        }
      }),
      ...(report.error ? { error: report.error } : {}),
    }
  } finally {
    workspace.closeAll()
  }
}

export async function polishHeadless(
  rootPath: string,
  options: HeadlessPolishOptions,
): Promise<HeadlessPolishReport> {
  validateGenerateOptions({ ...options, reviewerModel: options.reviewerModel || options.model })
  const shelfPath = resolve(options.shelfPath?.trim() || defaultShelfPath())
  const workspace = new WorkspaceService(shelfPath)
  try {
    const root = resolve(rootPath)
    const project = workspace.open(root)
    const settings = workspace.projectSettings(root)
    const currentCost = workspace.costSummary(root)
    const remaining = Math.max(0, settings.budgetCents - currentCost.projectCents)
    if (remaining <= 0) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '项目预算已耗尽，请追加预算后继续')
    }
    const requestedBudget = options.budgetCents ?? remaining
    if (!Number.isFinite(requestedBudget) || requestedBudget < 1) {
      throw new InkError('INK_COST_BUDGET_EXCEEDED', '本次运行预算必须 ≥ 1 分')
    }
    const runBudget = Math.max(1, Math.min(Math.floor(requestedBudget), remaining))
    const cost = workspace.costService(
      root,
      { projectCents: remaining, chapterCents: runBudget, dayCents: runBudget },
      false,
    )
    const reservation = cost.reserve(1, { agentId: 'drafter', projectId: project.id })
    let settled = false
    const settle = (actualCents: number): void => {
      if (settled) return
      settled = true
      cost.settle(reservation, actualCents, { agentId: 'drafter', projectId: project.id })
    }
    try {
      const chapterNo = options.chapter ?? workspace.nextChapterNo(root)
      const provider = createHeadlessProvider(options)
      const nightModel = createHeadlessModel(workspace, root, project.id, provider, options)
      const stageModel: StageModel = {
        async complete(request) {
          const response = await nightModel.complete({
            purpose: request.purpose,
            chapterNo,
            modelRole: 'drafter',
            system: request.system,
            prompt: request.prompt,
            maxTokens: request.maxTokens,
            temperature: request.temperature,
            ...(request.contextMeta ? { contextMeta: request.contextMeta } : {}),
            ...(request.budget ? { budget: request.budget } : {}),
            ...(request.thinking ? { thinking: request.thinking } : {}),
          })
          return {
            text: response.text,
            costCents: response.costCents,
            ...(response.finishReason !== undefined ? { finishReason: response.finishReason } : {}),
          }
        },
      }
      options.onProgress?.(`第 ${chapterNo} 章：生成去 AI 味逐字修改对`)
      const stages = new ChapterStageService(workspace)
      const report: ChapterHumanPolishReport = await stages.suggestHumanPolish(
        root,
        project,
        chapterNo,
        stageModel,
      )
      settle(report.costCents)
      let text = report.text
      let applied = false
      const rejected = [...report.rejected]
      if (options.apply && report.edits.length > 0) {
        const result = await stages.applyHumanPolish(root, chapterNo, report.edits)
        text = result.text
        applied = result.applied > 0
        rejected.push(...result.rejected)
      }
      return {
        projectId: project.id,
        projectTitle: project.title,
        rootPath: root,
        chapterNo,
        applied,
        edits: report.edits,
        rejected,
        costCents: report.costCents,
        before: report.before,
        after: report.after,
        text,
      }
    } finally {
      settle(0)
    }
  } finally {
    workspace.closeAll()
  }
}

function validateGenerateOptions(options: HeadlessGenerateOptions): void {
  if (!options.model.trim()) throw new InkError('INK_PROJECT_INVALID_FIELD', '模型 ID 不能为空')
  if (!options.reviewerModel.trim()) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '评审模型 ID 不能为空')
  }
  if (!/^https?:\/\//u.test(options.baseUrl.trim())) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', 'Base URL 必须是 http(s) 地址')
  }
  if (
    !Number.isInteger(options.context) ||
    !Number.isInteger(options.maxOutput) ||
    options.context < 1 ||
    options.maxOutput < 1 ||
    options.maxOutput > options.context
  ) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '上下文/最大输出非法（输出必须 ≤ 上下文）')
  }
  if (
    options.chapter !== undefined &&
    (!Number.isInteger(options.chapter) || options.chapter < 1)
  ) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', '起始章号必须是正整数')
  }
}

function createHeadlessModel(
  workspace: WorkspaceService,
  root: string,
  projectId: string,
  provider: ProviderTransport,
  options: HeadlessModelOptions,
): NightModel {
  return {
    async complete(request: NightModelRequest): Promise<NightModelResponse> {
      const model = request.modelRole === 'reviewer' ? options.reviewerModel : options.model
      const agentId = agentForPurpose(request.purpose, request.modelRole)
      const agent = workspace.agentProfile(agentId)
      const thinking = request.thinking ?? options.thinking
      const budget = computeModelBudget({
        purpose: request.purpose,
        ...(request.budget ?? {}),
        requestedTokens: request.maxTokens,
        modelMaxOutput: options.maxOutput,
        ...(agent?.maxOutputTokens ? { agentMaxOutput: agent.maxOutputTokens } : {}),
        thinkingMode: thinking.mode,
        reasoningEffort: thinking.effort,
        supportsThinking: thinking.mode !== 'off',
      })
      const temperature = agent?.temperature ?? request.temperature
      const messages = [
        { role: 'system' as const, content: request.system },
        { role: 'user' as const, content: request.prompt },
      ]
      const run = workspace.traceStart(root, {
        projectId,
        chapterNo: request.chapterNo,
        agentId,
        stage: stageForPurpose(request.purpose),
        model,
      })
      workspace.traceRequest(root, run.id, {
        messages,
        model,
        temperature,
        maxOutputTokens: budget.totalTokens,
        context_meta: request.contextMeta,
        stream: options.stream,
        thinking,
        purpose: request.purpose,
      })
      let attemptMaxTokens = Math.max(1, budget.totalTokens)
      let attemptThinking = thinking
      let attemptStream = options.stream
      let lastError: unknown
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const response = await provider.complete({
            model,
            messages,
            temperature,
            maxTokens: attemptMaxTokens,
            stream: attemptStream,
            thinking: attemptThinking,
            includeEffort: true,
            cacheKey: promptCacheKey(projectId, cacheRoleForPurpose(request.purpose)),
            jsonMode: purposeUsesJson(request.purpose),
          })
          const cost = costForUsage(response.usage, options.price)
          workspace.traceAppend(root, run.id, 'assistant', {
            content: response.text,
            ...(response.reasoning ? { reasoning: response.reasoning } : {}),
            ...(response.finishReason ? { finishReason: response.finishReason } : {}),
            usage: response.usage ?? null,
          })
          workspace.traceFinish(root, run.id, 'ok', cost)
          workspace.recordCost(root, {
            agentId,
            model,
            tokensIn: cost.tokensIn,
            tokensOut: cost.tokensOut,
            cacheHitTokens: cost.cacheHitTokens,
            costCents: cost.costCents,
          })
          if (attempt > 1) {
            workspace.traceAppend(root, run.id, 'inject', {
              kind: 'empty_output_retry_success',
              attempt,
              maxOutputTokens: attemptMaxTokens,
            })
          }
          return {
            text: response.text,
            costCents: cost.costCents,
            tokensIn: cost.tokensIn,
            tokensOut: cost.tokensOut,
            ...(response.finishReason !== undefined ? { finishReason: response.finishReason } : {}),
          }
        } catch (error) {
          lastError = error
          const failed = usageFromError(error)
          if (failed) {
            const cost = costForUsage(failed, options.price)
            workspace.traceFinish(root, run.id, 'failed', cost)
            workspace.recordCost(root, {
              agentId,
              model,
              tokensIn: cost.tokensIn,
              tokensOut: cost.tokensOut,
              cacheHitTokens: cost.cacheHitTokens,
              costCents: cost.costCents,
            })
          } else {
            workspace.traceFinish(root, run.id, 'failed')
          }
          workspace.traceAppend(root, run.id, 'error', {
            message: error instanceof Error ? error.message : String(error),
            code: error instanceof InkError ? error.code : 'INK_LLM_UNAVAILABLE',
            details: error instanceof InkError ? (error.details ?? null) : null,
          })
          const retry = planEmptyOutputRetry({
            error,
            attempt,
            maxTokens: attemptMaxTokens,
            maxOutputTokens: options.maxOutput,
            thinking: attemptThinking,
          })
          if (!retry) throw error
          attemptMaxTokens = retry.maxTokens
          attemptThinking = retry.thinking
          attemptStream = retry.stream
        }
      }
      throw lastError instanceof Error
        ? lastError
        : new InkError('INK_LLM_OUTPUT_TRUNCATED', '模型未返回正文')
    },
  }
}

function providerAuth(auth: HeadlessAuth): ProviderAuthOptions {
  if (auth === 'none') return { scheme: 'none' }
  if (auth === 'bearer') return { scheme: 'bearer' }
  if (auth === 'x-api-key') return { scheme: 'api-key', header: 'x-api-key' }
  return { scheme: 'api-key' }
}

function defaultAuth(provider: HeadlessProviderId): HeadlessAuth {
  return provider === 'anthropic' ? 'x-api-key' : 'bearer'
}

function stageForPurpose(purpose: NightModelRequest['purpose']): string {
  if (purpose === 'world' || purpose === 'blueprint') return 'P1'
  if (purpose === 'plan' || purpose === 'plans') return 'P2'
  if (purpose === 'draft') return 'P3'
  if (purpose === 'review') return 'P4'
  if (purpose === 'revise' || purpose === 'polish') return 'P5'
  if (purpose === 'semantic') return 'P6'
  if (purpose === 'ledger') return 'P7'
  if (purpose === 'summary') return 'P8'
  return 'P3'
}

function agentForPurpose(
  purpose: NightModelRequest['purpose'],
  modelRole: NightModelRequest['modelRole'],
): string {
  if (purpose === 'blueprint' || purpose === 'plan' || purpose === 'plans') return 'outliner'
  if (purpose === 'world') return 'worldsmith'
  if (purpose === 'review') return 'reviewer'
  if (purpose === 'semantic') return 'continuity'
  if (purpose === 'ledger' || purpose === 'summary') return 'showrunner'
  if (purpose === 'revise' || purpose === 'polish') return 'drafter'
  return modelRole === 'reviewer' ? 'reviewer' : 'drafter'
}

interface UsageLike {
  promptTokens?: number
  completionTokens?: number
  cachedTokens?: number
}

function costForUsage(
  usage: UsageLike | undefined,
  price: HeadlessPrice,
): { tokensIn: number; tokensOut: number; cacheHitTokens: number; costCents: number } {
  const tokensIn = usage?.promptTokens ?? 0
  const tokensOut = usage?.completionTokens ?? 0
  const cacheHitTokens = Math.min(tokensIn, usage?.cachedTokens ?? 0)
  const uncached = Math.max(0, tokensIn - cacheHitTokens)
  const costCents = Math.ceil(
    ((uncached * price.inputPerMTok +
      cacheHitTokens * price.cacheHitPerMTok +
      tokensOut * price.outputPerMTok) /
      1_000_000) *
      100,
  )
  return { tokensIn, tokensOut, cacheHitTokens, costCents }
}

function usageFromError(error: unknown): UsageLike | undefined {
  if (!(error instanceof InkError)) return undefined
  const details = error.details
  if (!details || typeof details !== 'object') return undefined
  const raw = (details as { usage?: unknown }).usage
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Record<string, unknown>
  const num = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
  const promptTokens = num(record['promptTokens'] ?? record['prompt_tokens'])
  const completionTokens = num(record['completionTokens'] ?? record['completion_tokens'])
  const cachedTokens = num(record['cachedTokens'] ?? record['cached_tokens'])
  if (!promptTokens && !completionTokens) return undefined
  return { promptTokens, completionTokens, cachedTokens }
}
