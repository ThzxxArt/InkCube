#!/usr/bin/env node
/**
 * 真实 P4 风格评审回归。
 *
 * 只在显式提供 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY 时运行，默认不进入 CI。
 * 它验证三件事：
 * 1. 风格包定性说明真的进入 reviewer system prompt；
 * 2. P4 能在明显跑偏的正文里给出中文原因 + 可定位引文；
 * 3. 严格模式下 PG-14 把 P4 风格结论升级为 blocking。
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
} from '@inkcube/contract'
import {
  ChapterStageService,
  isRetryableEmptyOutput,
  WorkspaceService,
  type StageModel,
} from '@inkcube/engine'
import { createOpenCodeProvider } from '@inkcube/providers'
import { defaultPrice, defaultResourcesDir } from '../apps/cli/src/headless.js'

const apiKey =
  process.env['OPENCODE_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
if (!apiKey) {
  process.stderr.write('缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过真实风格评审回归\n')
  process.exit(2)
}

const model = process.env['INKCUBE_STYLE_MODEL']?.trim() || 'deepseek-v4.1-flash'
const baseUrl =
  process.env['INKCUBE_STYLE_BASE']?.trim() || 'https://opencode.ai/inference/go/openai/v1'
const thinkingMode: LlmThinkingMode = process.env['INKCUBE_STYLE_THINKING'] === 'off' ? 'off' : 'on'
const effort: LlmReasoningEffort =
  thinkingMode === 'off'
    ? 'none'
    : process.env['INKCUBE_STYLE_EFFORT']?.trim() === 'low'
      ? 'low'
      : process.env['INKCUBE_STYLE_EFFORT']?.trim() === 'high'
        ? 'high'
        : 'max'
const stream = process.env['INKCUBE_STYLE_STREAM'] !== '0'
const base = process.env['INKCUBE_STYLE_ROOT']?.trim() || '/tmp/opencode/inkcube-style-review'
rmSync(base, { recursive: true, force: true })
mkdirSync(base, { recursive: true })
const root = join(base, 'book')

const provider = createOpenCodeProvider({
  apiKey,
  baseUrl,
  family: 'openai',
  sessionId: `ses_style_${Date.now()}`,
  requestPolicy: {
    timeoutMs: DEFAULT_LLM_REQUEST_TIMEOUT_MS,
    catalogTimeoutMs: DEFAULT_LLM_CATALOG_TIMEOUT_MS,
    // 风格评审是只读调用；瞬时断连重试不会产生重复写。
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

// 故意写成冷硬悬疑最忌讳的样子：长句、抒情、成语堆砌、几乎没有对白与动作。
const OFF_STYLE = `# 第1章 雾

夜色如同被谁轻轻揉皱的绸缎，缓缓铺展在雾港的每一寸屋檐与石阶之上，远处的灯塔在浓得化不开的雾气里明明灭灭，仿佛一位沉默而忧伤的守夜人，正用他苍老而温柔的目光，注视着这座沉睡在潮声里的城市。

沈砚站在第七码头的尽头，心中不由自主地涌起一阵难以言喻的酸楚与惆怅，他想起许多年前那个同样被雾气笼罩的黄昏，想起妹妹清脆的笑声如何在潮湿的空气里一点点消散，想起自己这些年来颠沛流离、饱经风霜却又无可奈何的命运，不禁悲从中来，不能自已。

他缓缓抬起头，目光穿过层层叠叠的雾霭，望见远处那艘锈迹斑斑的旧船正安静地停泊在岸边，船身上斑驳的漆皮像是一封被岁月反复揉搓过的旧信，诉说着无人知晓的往事，而那些在风中轻轻摇晃的桅杆，则仿佛在低声吟唱一首绵长而哀婉的离别之歌。

码头上的灯火一盏接着一盏地熄灭了，四下里静得只剩下潮水拍打石阶的声音，沈砚的心情也随着那起起落落的潮声而起伏不定，他觉得自己就像一片被命运抛来抛去的浮萍，既找不到来路，也看不见归途，只能在这无边无际的雾夜里独自徘徊、独自叹息。

他想起管事老刁那张总是挂着意味深长笑容的脸，想起阿棠递给他旧船票时欲言又止的神情，想起账本最后一页那个让他心惊肉跳的名字，所有的线索都像一团乱麻似的缠绕在他的心头，让他越想越觉得扑朔迷离、百思不得其解。

雾越来越浓了，浓得几乎伸手不见五指，沈砚却仍然一动不动地站在原地，任凭潮湿的雾气打湿他的衣襟与头发，他的内心充满了彷徨、迷茫、忧伤与不甘，却又不知道自己究竟应该何去何从，只能任由时间一分一秒地流逝。

终于，他深深地叹了一口气，转过身，拖着沉重而疲惫的步伐，慢慢地消失在浓雾深处，只留下那盏忽明忽暗的旧灯，还在风中孤独地摇晃着，仿佛在替他说出那些始终没有说出口的话。`

// 相对贴合冷硬悬疑的对照稿：短长句交替、动作、对白、感官与具体物件。
const ALIGNED = `# 第1章 雾

雾把码头吃掉了，连灯都只剩一团黄。沈砚蹲在货箱后，听见铁链拖过石板，一下，两下，停在离他三步远的地方。他把呼吸压进衣领，指尖摸到口袋里的旧船票，纸边已经被汗浸软。

“船票。”管事老刁伸出手，掌心朝上，指缝里全是洗不掉的煤灰。

沈砚把票递过去。老刁没接，只低头看他的鞋。鞋底沾着东区才有的白灰，雾水一浸，像一圈没擦干净的眼白。他看了很久，久到沈砚听见自己后槽牙轻轻碰了一下。

“你昨晚去过断电区。”老刁终于开口，声音不高，尾音却像铁钩一样勾住人。

“去找人。”沈砚说。

“找到没有？”

“没有。”

“那你为什么回来？”老刁把票夹进账本，慢慢翻到最后一页。纸页发脆，翻动时像有人在远处折断一根细骨。沈砚数着那声音，一下，两下，三下，正好停在妹妹失踪的那一年。

“账本上有我的名字。”沈砚说，“我想知道是谁写的。”

老刁笑了一声，笑意没有到眼睛。他把账本转过来，指尖在纸面上点了点。那页纸上写着两个名字，一个是沈砚，另一个是十二年前失踪的沈棠。墨迹很新，最后一笔还没干透，指腹一碰就会糊开。

“你手里那张，是谁的？”老刁问。

“我的。”

“可存根上写的是沈棠。”

“那你要问写存根的人。”

“我就是在问。”老刁抬起眼，目光像刀背贴着皮肤慢慢推过去。

沈砚没有躲。他听见仓库里有人轻轻咳嗽，声音很熟，像沈棠。门缝里漏出一线黄光，光里浮着细小的尘，慢慢转。他的肩背一下绷紧，脚已经先于脑子向前挪了半步。

“别急。”老刁伸手拦住他，袖口带着潮气和烟草味，“你妹妹走的时候，穿什么颜色的鞋？”

“白色。”

“鞋底有白灰吗？”

“有。”

“东区的白灰。”老刁把账本合上，“她去过断电区。”

沈砚盯着那行字，喉咙发紧。他想起妹妹最后一次回家，鞋底也沾着这种白灰。那天她站在门口，没有进来，只把一张船票塞进他手里，说等雾散了再告诉他去了哪里。

“你为什么现在才来？”老刁问。

“因为账本今天才出现我的名字。”

“名字一直都在。”老刁说，“只是你今天才看见。”

雾更浓了。老刁把账本塞进怀里，铁链又响了一声。仓库里的咳嗽停了，门缝里的黄光也暗下去。他转身走进仓库，走了两步，又停下。

“明晚这个时辰，你再来。”他没有回头，“带上你该带的东西。”

“什么东西？”

老刁没有答。铁链拖过石板，一下，两下，停在门后。黄灯灭了，咳嗽也停了。沈砚站在原地，听见雾水从屋檐一滴一滴落下来，砸在他脚边。

他摸了摸口袋，旧船票还在。可刚才递出去的那张，是什么？他低头看了一眼掌心，白灰下面多出一道细小的墨痕，像有人在他手心里写了一个字，又被雾水化开。`

const service = new WorkspaceService(join(base, 'shelf.json'), {
  resourcesDir: defaultResourcesDir(),
})
const stages = new ChapterStageService(service)
const price = defaultPrice(model)
const progress: Array<{ at: string; message: string }> = []
let lastSystem = ''

const stageModel: StageModel = {
  async complete(request) {
    if (request.purpose === 'review') lastSystem = request.system
    let maxTokens = Math.min(128_000, Math.max(1600, request.maxTokens))
    let attemptStream = stream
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
          maxTokens,
          temperature: request.temperature,
          stream: attemptStream,
          thinking: request.thinking ?? thinking,
        })
        break
      } catch (error) {
        lastError = error
        if (!isRetryableEmptyOutput(error)) throw error
        // 思考可能占满输出预算；下一次改非流式并加倍输出上限。
        maxTokens = Math.min(128_000, maxTokens * 2)
        attemptStream = false
      }
    }
    if (!response) throw lastError instanceof Error ? lastError : new Error('模型未返回正文')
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
}

try {
  const project = service.create({
    title: '雾港风格回归',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 12,
    wordsMin: 700,
    wordsMax: 2000,
    minScore: 100,
    budgetCents: 10_000,
    rootPath: root,
  })
  service.confirmStyle(root, false)
  service.saveDraft(root, 1, OFF_STYLE, 'agent:drafter', 'draft')
  const normal = await stages.review(root, project, 1, stageModel)
  const normalReview = service.readReview(root, 1) as {
    styleReview?: { verdict?: string; summary?: string }
    issues?: Array<{ code?: string; message?: string; anchor?: { quote?: string } }>
  } | null
  const styleIssues = (normalReview?.issues ?? []).filter((issue) =>
    /^R-S-\d{2}$/u.test(String(issue.code ?? '')),
  )
  const located = styleIssues.filter(
    (issue) => typeof issue.anchor?.quote === 'string' && OFF_STYLE.includes(issue.anchor.quote),
  )

  service.confirmStyle(root, true)
  service.saveDraft(root, 1, OFF_STYLE, 'agent:drafter', 'draft')
  const strict = await stages.review(root, project, 1, stageModel)
  const strictStyleGate = strict.report.blocking.filter((finding) => finding.gate === 'PG-14')

  service.confirmStyle(root, false)
  service.saveDraft(root, 1, ALIGNED, 'agent:drafter', 'draft')
  const aligned = await stages.review(root, project, 1, stageModel)
  const alignedReview = service.readReview(root, 1) as {
    styleReview?: { verdict?: string; summary?: string }
    issues?: Array<{ code?: string }>
  } | null

  const result = {
    scenario: `${stream ? 'stream' : 'non-stream'}/${thinkingMode}/${effort}`,
    minScore: service.detail(root).minScore,
    promptHasGuidance:
      lastSystem.includes('叙述声音') &&
      lastSystem.includes('句法与节奏') &&
      lastSystem.includes('对话') &&
      lastSystem.includes('明确避免'),
    promptHasReferenceMetrics:
      lastSystem.includes('参考指标') && lastSystem.includes('不是机检门禁'),
    offStyle: {
      score: normal.total,
      styleVerdict: normalReview?.styleReview?.verdict ?? null,
      styleSummary: normalReview?.styleReview?.summary ?? null,
      styleIssues: styleIssues.length,
      locatedIssues: located.length,
      firstIssue: styleIssues[0] ?? null,
      gatePass: normal.report.pass,
      costCents: normal.costCents,
    },
    strict: {
      score: strict.total,
      styleGateBlocking: strictStyleGate.length,
      styleGateCodes: strictStyleGate.map((finding) => finding.code),
      gatePass: strict.report.pass,
      costCents: strict.costCents,
    },
    aligned: {
      score: aligned.total,
      styleVerdict: alignedReview?.styleReview?.verdict ?? null,
      styleSummary: alignedReview?.styleReview?.summary ?? null,
      styleIssues: (alignedReview?.issues ?? []).filter((issue) =>
        /^R-S-\d{2}$/u.test(String(issue.code ?? '')),
      ).length,
      gatePass: aligned.report.pass,
      costCents: aligned.costCents,
    },
    progress,
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  const okay =
    result.promptHasGuidance &&
    result.promptHasReferenceMetrics &&
    result.offStyle.styleVerdict === 'deviates' &&
    result.offStyle.styleIssues > 0 &&
    result.offStyle.locatedIssues > 0 &&
    result.offStyle.gatePass === false &&
    result.strict.styleGateBlocking > 0 &&
    result.strict.gatePass === false &&
    result.aligned.styleVerdict === 'aligned' &&
    Boolean(result.aligned.styleSummary) &&
    result.aligned.styleIssues === 0 &&
    result.aligned.gatePass === true
  if (!okay) process.exitCode = 1
} finally {
  service.closeAll()
}
