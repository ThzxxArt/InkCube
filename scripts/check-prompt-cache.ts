#!/usr/bin/env node
/**
 * 真实前缀缓存探针。
 *
 * 用同一本书的第 1 章与第 2 章构造执笔请求：system 必须逐字一致，
 * user 消息按章节变化。连续发两次真实请求，读取 usage.cachedTokens，
 * 验证缓存键与稳定前缀是否真的生效。
 *
 * 只在显式提供 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY 时运行；默认不进 CI。
 */
import { createHash } from 'node:crypto'
import type { ChapterPlanInput, ProjectSummary } from '@inkcube/contract'
import { buildRoleRequest, promptCacheKey, type RoleContextInput } from '@inkcube/engine'
import { createOpenCodeProvider } from '@inkcube/providers'

const apiKey =
  process.env['OPENCODE_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
if (!apiKey) {
  process.stderr.write('缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过缓存探针\n')
  process.exit(2)
}

const baseUrl =
  process.env['INKCUBE_CACHE_BASE']?.trim() || 'https://opencode.ai/inference/go/openai/v1'
const model = process.env['INKCUBE_CACHE_MODEL']?.trim() || 'deepseek-v4.1-flash'
const rawRounds = process.env['INKCUBE_CACHE_ROUNDS']
const parsedRounds = rawRounds === undefined ? 3 : Number(rawRounds)
if (!Number.isInteger(parsedRounds) || parsedRounds < 1 || parsedRounds > 5) {
  process.stderr.write('INKCUBE_CACHE_ROUNDS 必须是 1–5 的整数\n')
  process.exit(2)
}
const rounds = parsedRounds

const project: ProjectSummary = {
  id: 'cache-probe',
  title: '缓存探针',
  genre: '悬疑',
  platform: 'fanqie',
  stylePack: 'cold-suspense',
  archivedChapters: 0,
  totalChapters: 12,
  averageScore: 0,
  updatedAt: new Date().toISOString(),
  rootPath: '/tmp/opencode/inkcube-cache-probe',
}

const settings = { wordsMin: 900, wordsMax: 1200, minScore: 90, budgetCents: 1000 }

function plan(chapterNo: number): ChapterPlanInput {
  return {
    title: `第${chapterNo}次夜巡`,
    pov: '沈砚',
    goal: '查清码头失踪的货箱',
    obstacle: '巡夜人阻拦',
    beats: [
      { goal: '接到报案', obstacle: '雨夜封路', turn: '发现新脚印' },
      { goal: '进入仓库', obstacle: '铁锁', turn: '找到钥匙' },
      { goal: '核对货单', obstacle: '账本缺页', turn: '对上编号' },
      { goal: '遭遇阻拦', obstacle: '巡夜人', turn: '亮出证件' },
      { goal: '带走证据', obstacle: '追兵', turn: '跳上渡船' },
    ],
    hook: '货箱里躺着本该已经下葬的人',
    wordTarget: { min: 900, max: 1200 },
  }
}

function inputFor(chapterNo: number, role: 'drafter' | 'reviewer'): RoleContextInput {
  return {
    project,
    chapterNo,
    settings,
    plan: plan(chapterNo),
    worldPlan: {
      rules: [{ title: '雾港潮汐', detail: '雾中视觉半径不超过五米' }],
      locations: [{ name: '第七码头', detail: '东区入夜断电' }],
      constraints: ['不得使用现代通讯设备'],
      forbidden: ['御剑飞行'],
    },
    blueprint: {
      logline: '巡夜人在货箱里看见死去的人。',
      themes: ['身份'],
      worldRules: [{ title: '雾港潮汐', detail: '雾中视觉半径不超过五米' }],
      factions: [{ name: '码头帮', goal: '控制雾港' }],
      characters: [
        { name: '沈砚', role: '巡夜人', motivation: '查清父亲失踪', locked: '左眼有疤' },
      ],
      volumes: [{ title: '第一卷', chapters: 12, arc: '追查货箱' }],
      foreshadows: [{ code: 'FS-001', title: '货箱', payoffChapter: 8 }],
    },
    ledger: {
      entities: [{ name: '沈砚', aliases: ['阿砚'], locked: { 左眼: '有疤' }, status: 'active' }],
      foreshadows: [{ code: 'FS-001', title: '货箱', state: 'planted', plantedChapter: 1 }],
      timeline: [],
      items: [],
      powers: [],
      factions: [],
      addresses: [],
      taboos: [],
    },
    recent: [],
    ...(chapterNo > 1
      ? {
          previous: {
            chapterNo: chapterNo - 1,
            title: `第${chapterNo - 1}次夜巡`,
            text: `# 第${chapterNo - 1}章 夜巡\n\n沈砚在码头发现了第一只货箱。`,
          },
        }
      : {}),
    styleProfile: {
      id: 'cold-suspense',
      name: '冷硬悬疑',
      guidance: {
        description: '冷峻、克制、以环境与动作承载情绪。',
        narrativeVoice: ['叙述贴近主角感官，不写全知解释。'],
        sentenceRhythm: ['关键动作处用短句切断节奏。'],
        dialogueStyle: ['对白短、带试探和隐瞒。'],
        imageryStyle: ['比喻来自雾、铁、盐与旧账。'],
        pacing: ['每场至少一次状态变化。'],
        sensory: ['vision', 'hearing'],
        avoid: ['不用“心中一紧”等套话。'],
      },
      metrics: {},
      tolerance: 2,
    },
    styleStrict: false,
    styleTargets: { 'R-S-01': [18, 26], 'R-S-02': [0.18, 0.28] },
    ...(role === 'reviewer'
      ? {
          currentText: `# 第${chapterNo}章 夜巡\n\n沈砚在码头发现了第一只货箱，箱盖内侧刻着自己的名字。`,
        }
      : {}),
  }
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16)
}

async function main(): Promise<number> {
  const provider = createOpenCodeProvider({
    apiKey,
    baseUrl,
    family: 'openai',
    maxTokensField: 'max_tokens',
    requestPolicy: { timeoutMs: 600_000, catalogTimeoutMs: 30_000, maxRetries: 0 },
  })

  const roles: Array<{
    role: 'drafter' | 'reviewer'
    systemHash: string
    systemIdentical: boolean
    systemChars: number
    cacheKey: string | null
    calls: Array<{ chapter: number; promptTokens: number; cachedTokens: number }>
    cacheHitRate: number
  }> = []

  for (const role of ['drafter', 'reviewer'] as const) {
    const first = buildRoleRequest(role, inputFor(1, role), { reservedOut: 2000 })
    const second = buildRoleRequest(role, inputFor(2, role), { reservedOut: 2000 })
    const cacheKey = promptCacheKey(project.id, role)
    const calls: Array<{ chapter: number; promptTokens: number; cachedTokens: number }> = []
    for (let round = 0; round < rounds; round += 1) {
      for (const [chapter, request] of [
        [1, first],
        [2, second],
      ] as const) {
        const response = await provider.complete({
          model,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.prompt },
          ],
          maxTokens: 80,
          temperature: 0.2,
          stream: false,
          thinking: { mode: 'off', effort: 'none', budgetTokens: null, display: 'omitted' },
          includeEffort: true,
          ...(cacheKey ? { cacheKey } : {}),
        })
        calls.push({
          chapter,
          promptTokens: response.usage?.promptTokens ?? 0,
          cachedTokens: response.usage?.cachedTokens ?? 0,
        })
      }
    }
    const totalPrompt = calls.reduce((sum, call) => sum + call.promptTokens, 0)
    const totalCached = calls.reduce((sum, call) => sum + call.cachedTokens, 0)
    roles.push({
      role,
      systemHash: hash(first.system),
      systemIdentical: first.system === second.system,
      systemChars: first.system.length,
      cacheKey: cacheKey ?? null,
      calls,
      cacheHitRate: totalPrompt > 0 ? Math.round((totalCached / totalPrompt) * 1000) / 10 : 0,
    })
  }

  const totalPrompt = roles
    .flatMap((role) => role.calls)
    .reduce((sum, call) => sum + call.promptTokens, 0)
  const totalCached = roles
    .flatMap((role) => role.calls)
    .reduce((sum, call) => sum + call.cachedTokens, 0)
  const systemIdentical = roles.every((role) => role.systemIdentical)
  const cacheHitOk = roles.every((role) => {
    const chapterTwo = role.calls.filter((call) => call.chapter === 2)
    return (
      role.systemIdentical &&
      chapterTwo.length > 0 &&
      chapterTwo.every((call) => call.cachedTokens > 0)
    )
  })
  const result = {
    model,
    rounds,
    roles,
    cacheHitRate: totalPrompt > 0 ? Math.round((totalCached / totalPrompt) * 1000) / 10 : 0,
    ok: systemIdentical && cacheHitOk,
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  for (const role of roles) {
    if (!role.systemIdentical) {
      process.stderr.write(`${role.role} 跨章 system 前缀不一致；缓存无法命中\n`)
      return 1
    }
    const chapterTwo = role.calls.filter((call) => call.chapter === 2)
    if (chapterTwo.length > 0 && chapterTwo.some((call) => call.cachedTokens === 0)) {
      process.stderr.write(
        `${role.role} 跨章第 2 章请求未命中稳定前缀缓存；请检查网关缓存策略或 cacheKey\n`,
      )
      return 1
    }
  }
  return 0
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
