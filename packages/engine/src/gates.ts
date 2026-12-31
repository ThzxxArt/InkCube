import type { GateFinding, GateReport, PipelineStage, StylePackId } from '@inkcube/contract'
import {
  DEFAULT_MIN_SCORE,
  GENRES,
  PLATFORMS,
  RULEPACK_VERSION,
  STYLE_PACKS,
} from '@inkcube/contract'
import {
  SCORE_DIMENSIONS,
  computeScore,
  countChars,
  countParagraphs,
  createAnchor,
  inspectWordCount,
  missingForeshadowSummaryCodes,
  validWordTarget,
} from '@inkcube/domain'
import {
  activeRulepack,
  detectAll,
  hasUnsafeRegexPattern,
  matchesPlanPhrase,
  type DetectionContext,
  type LedgerSnapshot,
} from '@inkcube/rules'

export interface GateProject {
  genre: string
  platform: string
  stylePack: string
  wordsMin: number
  wordsMax: number
  totalChapters: number
  minScore: number
  budgetCents: number
  rootPath: string
  schemaVersion: number
}

export interface GateReview {
  subjectHash?: string
  scores?: Record<string, number>
  issues?: Array<{
    code: string
    severity: 'blocking' | 'advisory' | 'report'
    message?: string
    anchor?: { quote: string }
  }>
  proofs?: Array<{ kind: string; quote: string }>
  /** P4 对本章风格是否偏离风格包的明确结论。 */
  styleReview?: { verdict: 'aligned' | 'deviates' | 'unknown'; summary?: string }
  /** P4 评审对叙事/语言启发式机检的误报复核；只允许覆盖 R-P/R-L。 */
  machineOverrides?: Array<{ code: string; reason?: string; quote?: string }>
}

export interface GateCheck {
  subjectHash?: string
  machine?: { hits?: Array<{ code: string; severity: string; count?: number }> }
  semantic?: Array<{ id: string; pass: boolean; note?: string }>
}

export interface GateArtifact {
  path?: string
  hash?: string
  schema?: string
  data?: unknown
}

export interface PluginGateRule {
  code: string
  pattern?: string
  flags?: string
  message: string
  severity?: 'blocking' | 'advisory'
  minMatches?: number
  kind?: 'regex' | 'pov-absent'
  /** 仅在指定平台项目上求值；为空表示所有平台。 */
  platforms?: string[]
}

export interface PluginGateDefinition {
  id: `XG-${string}`
  title: string
  severity: 'blocking' | 'advisory'
  order: number
  appliesTo: PipelineStage[]
  rules?: PluginGateRule[]
}

export interface GateContext {
  stage: PipelineStage
  chapterNo: number
  projectId?: string
  text: string
  project?: GateProject
  plan?: {
    title?: string
    pov?: string
    goal?: string
    obstacle?: string
    beats?: Array<{ goal: string; obstacle: string; turn: string }>
    hook?: string
    wordTarget?: { min: number; max: number }
    wordTargetSource?: 'project' | 'manual'
  }
  worldPlan?: {
    rules?: Array<{ title?: string; detail?: string }>
    locations?: Array<{ name?: string; detail?: string }>
    constraints?: string[]
    forbidden?: string[]
  }
  review?: GateReview
  check?: GateCheck
  summaryCard?: Record<string, unknown>
  handoff?: Record<string, unknown>
  artifacts?: Partial<Record<string, GateArtifact>>
  ledger?: LedgerSnapshot
  prevChapterText?: string
  previousScore?: number
  /** 修订前已经存在的 blocker 码；用于区分“旧问题未修完”与“本次新增 blocker”。 */
  previousBlockingCodes?: string[]
  /** 修订是否触及修订前 blocker 的正文锚点；null/undefined 表示无可比对锚点。 */
  revisionTouchedIssueAnchors?: boolean | null
  rounds?: number
  maxReviseRounds?: number
  stylePack?: StylePackId
  styleStrict?: boolean
  styleTargets?: Record<string, [number, number]>
  minScore?: number
  rulepackVersion?: string
  /** 由插件运行时注册的 XG-* 门控；按 order 顺序同步求值。 */
  externalGates?: PluginGateDefinition[]
  journal?: Array<{ txid: string; state: string; manifestHash?: string }>
  runEvents?: Array<{ seq: number }>
  subjectHash?: string
  /** 单门控夹具直接调用 evaluateGate 时绕过阶段适用范围 */
  forceGate?: boolean
}

const REQUIRED_ARTIFACTS: Record<PipelineStage, string[]> = {
  P0: ['project'],
  P1: ['world_plan'],
  P2: ['chapter_plan'],
  P3: ['draft'],
  P4: ['review'],
  P5: ['draft'],
  P6: ['check'],
  P7: ['ledger'],
  P8: ['final'],
  P9: ['final', 'summary', 'handoff'],
}

function finding(
  gate: GateFinding['gate'],
  code: string,
  severity: GateFinding['severity'],
  message: string,
  fixHint?: string,
): GateFinding {
  return { gate, code, severity, message, fixHint }
}

function applies(context: GateContext, stages: readonly PipelineStage[]): boolean {
  return context.forceGate === true || stages.includes(context.stage)
}

function blockingCodes(context: GateContext): GateFinding[] {
  return detectAll(context.text, detectionContext(context))
    .filter((item) => item.severity === 'blocking')
    .map((item) => finding('PG-15', item.code, 'blocking', item.message))
}

function detectionContext(context: GateContext): DetectionContext {
  return {
    chapterNo: context.chapterNo,
    quotes: 'ascii',
    platform: context.project?.platform as DetectionContext['platform'],
    stylePack: context.stylePack,
    styleTargets: context.styleTargets,
    wordsMin: context.project?.wordsMin,
    wordsMax: context.project?.wordsMax,
    plan: context.plan,
    ledger: context.ledger,
    prevChapterText: context.prevChapterText,
    rounds: context.rounds,
  }
}

function gate01(context: GateContext): GateFinding[] {
  const findings: GateFinding[] = []
  for (const required of REQUIRED_ARTIFACTS[context.stage]) {
    const artifact = context.artifacts?.[required]
    if (!artifact) {
      findings.push(
        finding('PG-01', 'INK_SCHEMA_FIELD_MISSING', 'blocking', `缺少产物：${required}`),
      )
      continue
    }
    if (!artifact.schema) {
      findings.push(
        finding('PG-01', 'INK_SCHEMA_FIELD_MISSING', 'blocking', `产物缺少 schema：${required}`),
      )
    }
    if (!artifact.hash) {
      findings.push(
        finding('PG-01', 'INK_SCHEMA_DIGEST_MISMATCH', 'blocking', `产物缺少 hash：${required}`),
      )
    }
  }
  if (context.subjectHash) {
    for (const required of REQUIRED_ARTIFACTS[context.stage]) {
      const artifact = context.artifacts?.[required]
      if (artifact?.hash && artifact.hash !== context.subjectHash) {
        findings.push(
          finding(
            'PG-01',
            'INK_SCHEMA_DIGEST_MISMATCH',
            'blocking',
            `产物 hash 与 subjectHash 不一致：${required}`,
          ),
        )
      }
    }
  }
  return findings
}

function gate02(context: GateContext): GateFinding[] {
  if (!applies(context, ['P0'])) return []
  const project = context.project
  if (!project) return [finding('PG-02', 'INK_PROJECT_INVALID_FIELD', 'blocking', '缺少项目元数据')]
  const findings: GateFinding[] = []
  if (!project.genre || !project.platform || !project.stylePack) {
    findings.push(
      finding(
        'PG-02',
        'INK_PROJECT_INVALID_FIELD',
        'blocking',
        'genre/platform/style_pack 不能为空',
      ),
    )
  }
  if (project.genre && !GENRES.includes(project.genre as (typeof GENRES)[number])) {
    findings.push(
      finding('PG-02', 'INK_PROJECT_INVALID_FIELD', 'blocking', `未知题材：${project.genre}`),
    )
  }
  if (project.platform && !PLATFORMS.includes(project.platform as (typeof PLATFORMS)[number])) {
    findings.push(
      finding('PG-02', 'INK_PROJECT_INVALID_FIELD', 'blocking', `未知平台：${project.platform}`),
    )
  }
  if (project.stylePack && !STYLE_PACKS.includes(project.stylePack as StylePackId)) {
    findings.push(
      finding('PG-02', 'INK_PROJECT_INVALID_FIELD', 'blocking', `未知风格包：${project.stylePack}`),
    )
  }
  if (project.wordsMin <= 0 || project.wordsMin >= project.wordsMax) {
    findings.push(finding('PG-02', 'INK_PROJECT_INVALID_FIELD', 'blocking', '字数区间非法'))
  }
  if (project.totalChapters < 1) {
    findings.push(finding('PG-02', 'INK_PROJECT_INVALID_FIELD', 'blocking', '总章数必须 ≥ 1'))
  }
  if (project.minScore < 90 || project.minScore > 140) {
    findings.push(
      finding('PG-02', 'INK_PROJECT_INVALID_FIELD', 'blocking', 'minScore 必须在 [90,140]'),
    )
  }
  if (project.budgetCents <= 0) {
    findings.push(finding('PG-02', 'INK_PROJECT_INVALID_FIELD', 'blocking', '预算必须 > 0'))
  }
  if (project.schemaVersion > 1) {
    findings.push(finding('PG-02', 'INK_SCHEMA_TOO_NEW', 'blocking', 'schema_version 高于代码支持'))
  }
  return findings
}

function gate03(context: GateContext): GateFinding[] {
  if (!applies(context, ['P3', 'P5'])) return []
  // 只有作者显式保存 manual 的章卡 wordTarget 才是本章合同；
  // 模型/蓝图自动生成或旧计划缺省时，门控必须跟随项目设置。
  const planTarget =
    context.plan?.wordTargetSource === 'manual' ? validWordTarget(context.plan?.wordTarget) : null
  const min = planTarget?.min ?? context.project?.wordsMin ?? 0
  const max = planTarget?.max ?? context.project?.wordsMax ?? 0
  const findings: GateFinding[] = []
  if (min > 0 && max > 0) {
    const chars = countChars(context.text)
    const inspection = inspectWordCount(chars, { min, max })
    if (inspection.gateState !== 'ok') {
      findings.push(
        finding(
          'PG-03',
          'R-W-14',
          'blocking',
          `字数 ${chars} 不在 [${min},${max}] ±${inspection.tolerance}（门控允许 ${inspection.allowedMin}–${inspection.allowedMax}）`,
        ),
      )
    }
  }
  const paragraphCount = countParagraphs(context.text)
  if (paragraphCount < 12 || paragraphCount > 80) {
    findings.push(finding('PG-03', 'R-W-14', 'blocking', `段落数 ${paragraphCount} 不在 [12,80]`))
  }
  const runtime = activeRulepack(
    context.project?.platform as DetectionContext['platform'] | undefined,
  )
  const paragraphMax = runtime?.thresholds.paragraphMax ?? 260
  const longParagraph = context.text
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split(/\r?\n/u)
        .filter((line) => !line.startsWith('# '))
        .join('\n')
        .trim(),
    )
    .find((paragraph) => paragraph && countChars(paragraph) > paragraphMax)
  if (longParagraph) {
    findings.push(finding('PG-03', 'R-W-14', 'blocking', `单段超过 ${paragraphMax} 字`))
  }
  // 场景数量不是门控项：单场景章节只要字数、段落与内容完整即可通过。
  // 真实转场仍由 R-F-01/R-P-02 约束格式，不强制每章插入 `……`。
  return findings
}

function gate04(context: GateContext): GateFinding[] {
  if (!applies(context, ['P3', 'P5'])) return []
  return detectAll(context.text, detectionContext(context))
    .filter((item) => item.code.startsWith('R-F-') && item.severity === 'blocking')
    .map((item) => finding('PG-04', item.code, 'blocking', item.message))
}

function gate05(context: GateContext): GateFinding[] {
  if (!applies(context, ['P1', 'P2', 'P5'])) return []
  const findings: GateFinding[] = []
  if (context.stage === 'P1') {
    const world = context.worldPlan
    const rules = Array.isArray(world?.rules) ? world.rules : []
    if (rules.length < 1 || rules.length > 20) {
      findings.push(
        finding('PG-05', 'R-P-05', 'blocking', `世界规则数 ${rules.length} 不在 [1,20]`),
      )
    }
    for (const [index, rule] of rules.entries()) {
      if (!rule.title?.trim() || !rule.detail?.trim()) {
        findings.push(
          finding('PG-05', 'R-P-05', 'blocking', `世界规则 ${index + 1} 缺 title/detail`),
        )
      }
    }
    for (const [index, location] of (world?.locations ?? []).entries()) {
      if (!location.name?.trim()) {
        findings.push(finding('PG-05', 'R-P-05', 'blocking', `世界地点 ${index + 1} 缺 name`))
      }
    }
    return findings
  }
  const beats = context.plan?.beats ?? []
  if (beats.length < 5 || beats.length > 8) {
    findings.push(finding('PG-05', 'R-P-05', 'blocking', `节拍数 ${beats.length} 不在 [5,8]`))
  }
  for (const [index, beat] of beats.entries()) {
    if (!beat.goal || !beat.obstacle || !beat.turn) {
      findings.push(finding('PG-05', 'R-P-05', 'blocking', `节拍 ${index + 1} 字段缺失`))
    }
  }
  // P2 还没有正文：覆盖率/钩子落地属于 P5 的检查，不能拿空正文判 P2 失败。
  if (context.stage === 'P2') return findings
  if (beats.length > 0) {
    // 与 detectPlot 的 R-P-05 口径一致：一个节拍只要目标/阻力/转折任一
    // 能在正文中定位，就算被覆盖。只认 goal 会把“改写但推进完整”的修订误杀。
    const covered = beats.filter((beat) =>
      [beat.goal, beat.obstacle, beat.turn].some(
        (item) => item.trim().length > 0 && matchesPlanPhrase(context.text, item),
      ),
    ).length
    if (covered / beats.length < 0.8) {
      findings.push(
        finding('PG-05', 'R-P-05', 'blocking', `节拍覆盖率 ${covered}/${beats.length} < 80%`),
      )
    }
  }
  if (context.plan?.hook && !matchesPlanPhrase(context.text, context.plan.hook)) {
    findings.push(finding('PG-05', 'R-P-01', 'blocking', '章末钩子未体现'))
  }
  return findings
}

function gate06(context: GateContext): GateFinding[] {
  if (!applies(context, ['P6'])) return []
  const findings = detectAll(context.text, detectionContext(context))
    .filter((item) => item.code.startsWith('R-C-') && item.severity === 'blocking')
    .map((item) => finding('PG-06', item.code, 'blocking', item.message, '对账或改正文'))
  const semantic = context.check?.semantic ?? []
  if (semantic.length > 0) {
    const expected = ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05']
    const ids = new Set(semantic.map((item) => item.id))
    if (semantic.length !== 5 || ids.size !== 5 || expected.some((id) => !ids.has(id))) {
      findings.push(
        finding('PG-06', 'SEM-00', 'blocking', '语义检查必须恰好包含 SEM-01..SEM-05 且 id 唯一'),
      )
    }
  }
  for (const item of semantic) {
    if (!item.pass) {
      findings.push(finding('PG-06', item.id, 'blocking', `语义检查失败：${item.note ?? item.id}`))
    }
  }
  return findings
}

function gate07(context: GateContext): GateFinding[] {
  if (!applies(context, ['P4'])) return []
  const review = context.review
  if (!review?.scores) {
    return [finding('PG-07', 'INK_SCORE_BELOW_THRESHOLD', 'blocking', '缺少评审分数')]
  }
  const score = computeScore(context.chapterNo, review.scores)
  const runtime = activeRulepack(
    context.project?.platform as DetectionContext['platform'] | undefined,
  )
  const minScore =
    context.minScore ??
    context.project?.minScore ??
    runtime?.thresholds.minScore ??
    DEFAULT_MIN_SCORE
  const findings: GateFinding[] = []
  if (score.total < minScore) {
    findings.push(
      finding(
        'PG-07',
        'INK_SCORE_BELOW_THRESHOLD',
        'blocking',
        `总分 ${score.total} < ${minScore}`,
      ),
    )
  }
  if (score.groupA < 60) {
    findings.push(
      finding('PG-07', 'INK_SCORE_BELOW_THRESHOLD', 'blocking', `A 组 ${score.groupA} < 60`),
    )
  }
  for (const dimension of SCORE_DIMENSIONS) {
    // 机检维度 0 分是有效低分；模型/混合维度 0 才代表未评。
    if (dimension.source !== 'machine' && (score.dimensions[dimension.id] ?? 0) <= 0) {
      findings.push(
        finding('PG-07', 'INK_SCORE_BELOW_THRESHOLD', 'blocking', `维度 ${dimension.id} 为 0`),
      )
    }
  }
  // P4 的评审 issue 不是“仅供参考”：severity=blocking 必须阻止 P4 通过并进入 P5。
  // 真实模型曾出现分数 121 但 N-02 角色知识边界越界仍归档的情况，根源就是这里漏判。
  const overridden = machineOverrideCodes(review, context.text)
  const reviewBlockers = (review.issues ?? []).filter(
    (issue) =>
      issue.severity === 'blocking' &&
      typeof issue.code === 'string' &&
      issue.code.length > 0 &&
      // R-S 由 PG-14 单独处理：严格模式才升级为 blocking；
      // 不能让 PG-07 把普通模式下的风格建议也当成硬阻断。
      !/^R-S-\d{2}$/u.test(issue.code) &&
      !overridden.has(issue.code),
  )
  for (const issue of reviewBlockers) {
    const quote = issue.anchor?.quote?.trim() ?? ''
    const anchor = quote ? createAnchor(context.text, quote) : null
    findings.push({
      gate: 'PG-07',
      code: issue.code,
      severity: 'blocking',
      message: issue.message?.trim() || `评审阻断：${issue.code}`,
      ...(anchor ? { anchor } : {}),
      fixHint: '按评审意见完成 P5 修订后重新评审',
    })
  }
  return findings
}

function gate08(context: GateContext): GateFinding[] {
  if (!applies(context, ['P5'])) return []
  const findings: GateFinding[] = []
  // 人工修订不设硬轮次上限；自动修订由 NightRun 的 maxReviseRounds 控制尝试次数。
  // PG-08 只保留质量回归与新增 blocker 检查，避免“轮数到了但正文更差”被放过。
  const review = context.review
  if (review?.scores && context.previousScore !== undefined) {
    const score = computeScore(context.chapterNo, review.scores)
    if (score.total < context.previousScore - 5) {
      findings.push(
        finding(
          'PG-08',
          'INK_SCORE_REGRESSION',
          'blocking',
          `分数倒退：${context.previousScore} → ${score.total}`,
        ),
      )
    }
  }
  const newBlockers = review?.issues?.filter((issue) => issue.severity === 'blocking') ?? []
  // 修订前就存在的 blocker 不算“新增”；但若没有基线（旧数据/单门控夹具），
  // 保持原有保守语义，任何 blocker 都阻断，避免假绿。
  const introducedBlockers =
    context.previousBlockingCodes === undefined
      ? newBlockers
      : newBlockers.filter((issue) => !context.previousBlockingCodes?.includes(issue.code))
  if (introducedBlockers.length > 0 && context.previousScore !== undefined) {
    findings.push(
      finding(
        'PG-08',
        'INK_GATE_BLOCKED',
        'blocking',
        `修订后新增 ${introducedBlockers.length} 个 blocker：${introducedBlockers
          .map((issue) => issue.code)
          .join('、')}`,
      ),
    )
  }
  for (const issue of newBlockers) {
    const quote = issue.anchor?.quote?.trim() ?? ''
    if (quote && !context.text.includes(quote)) {
      findings.push(finding('PG-08', 'INK_GATE_BLOCKED', 'blocking', '修订锚点不在正文中'))
    }
  }
  // 只改无关段落、完全不碰原 blocker 锚点，视为“改别处应付”。
  if (context.revisionTouchedIssueAnchors === false) {
    findings.push(
      finding(
        'PG-08',
        'INK_GATE_BLOCKED',
        'blocking',
        '修订未触及原 blocker 的正文锚点；请针对问题段落修改',
      ),
    )
  }
  return findings
}

function gate09(context: GateContext): GateFinding[] {
  if (!applies(context, ['P4'])) return []
  const findings: GateFinding[] = []
  const review = context.review
  if (!review?.scores) return [finding('PG-09', 'INK_PROOF_MISSING', 'blocking', '缺少评分')]
  for (const dimension of SCORE_DIMENSIONS) {
    if (review.scores[dimension.id] === undefined) {
      findings.push(
        finding('PG-09', 'INK_PROOF_MISSING', 'blocking', `维度 ${dimension.id} 未评分`),
      )
    }
  }
  const proofs = review.proofs ?? []
  if (proofs.length !== 3) {
    findings.push(
      finding('PG-09', 'INK_PROOF_MISSING', 'blocking', `阅读证明应为 3 段，实际 ${proofs.length}`),
    )
  }
  for (const proof of proofs) {
    if (countChars(proof.quote) < 12 || !context.text.includes(proof.quote)) {
      findings.push(
        finding(
          'PG-09',
          'INK_PROOF_QUOTE_NOT_FOUND',
          'blocking',
          '阅读证明引文不可定位或不足 12 字',
        ),
      )
    }
  }
  for (const issue of review.issues ?? []) {
    const quote = issue.anchor?.quote?.trim() ?? ''
    if (quote && !context.text.includes(quote)) {
      findings.push(
        finding('PG-09', 'INK_PROOF_QUOTE_NOT_FOUND', 'blocking', 'issue 锚点引文不可定位'),
      )
    }
  }
  return findings
}

function gate10(context: GateContext): GateFinding[] {
  if (!applies(context, ['P1', 'P6'])) return []
  return detectAll(context.text, detectionContext(context))
    .filter((item) => item.code === 'R-C-11' && item.severity === 'blocking')
    .map((item) => finding('PG-10', 'R-C-11', 'blocking', item.message))
}

function gate11(context: GateContext): GateFinding[] {
  if (!applies(context, ['P3', 'P5'])) return []
  return detectAll(context.text, detectionContext(context))
    .filter((item) => item.code.startsWith('R-X-'))
    .map((item) =>
      finding(
        'PG-11',
        item.code,
        item.severity === 'blocking' ? 'blocking' : 'advisory',
        item.message,
      ),
    )
}

function gate12(context: GateContext): GateFinding[] {
  if (!applies(context, ['P7', 'P8', 'P9'])) return []
  const findings: GateFinding[] = []
  const hashes = [
    context.subjectHash,
    context.review?.subjectHash,
    context.check?.subjectHash,
  ].filter((value): value is string => Boolean(value))
  if (hashes.length > 1 && new Set(hashes).size > 1) {
    findings.push(
      finding('PG-12', 'INK_TXN_READBACK_MISMATCH', 'blocking', '三端 subjectHash 不一致'),
    )
  }
  for (const entry of context.journal ?? []) {
    if (!['pending', 'committed', 'rolled_back'].includes(entry.state)) {
      findings.push(
        finding(
          'PG-12',
          'INK_TXN_READBACK_MISMATCH',
          'blocking',
          `非法 journal 状态：${entry.state}`,
        ),
      )
    }
  }
  const events = context.runEvents ?? []
  for (let index = 1; index < events.length; index += 1) {
    if ((events[index]?.seq ?? 0) !== (events[index - 1]?.seq ?? 0) + 1) {
      findings.push(
        finding('PG-12', 'INK_TXN_READBACK_MISMATCH', 'blocking', 'run_event seq 不连续'),
      )
      break
    }
  }
  return findings
}

function gate13(context: GateContext): GateFinding[] {
  const findings: GateFinding[] = []
  if (context.stage === 'P2') {
    // hook 是连载章卡的结构性字段；pov/goal/obstacle 允许后续补全。
    for (const field of ['title', 'beats', 'wordTarget', 'hook'] as const) {
      if (!context.plan?.[field])
        findings.push(
          finding('PG-13', 'INK_SCHEMA_FIELD_MISSING', 'blocking', `章卡缺字段：${field}`),
        )
    }
  }
  if (context.stage === 'P8' || context.stage === 'P9') {
    const required = [
      '主线推进',
      '场景',
      'cast',
      '道具变动',
      '时间跨度',
      '伏笔动作',
      '情绪曲线',
      '钩子',
      '风险',
      '下章接口',
    ]
    for (const field of required) {
      const value = context.summaryCard?.[field]
      const present = Array.isArray(value)
        ? value.length > 0
        : typeof value === 'string'
          ? value.trim().length > 0
          : value !== undefined && value !== null
      if (!present) {
        findings.push(
          finding('PG-13', 'INK_SCHEMA_FIELD_MISSING', 'blocking', `摘要卡缺字段：${field}`),
        )
      }
    }
    if (!context.handoff || Object.keys(context.handoff).length === 0) {
      findings.push(finding('PG-13', 'INK_SCHEMA_FIELD_MISSING', 'blocking', 'handoff 为空'))
    }
    const missingForeshadows = missingForeshadowSummaryCodes(
      context.summaryCard,
      context.handoff,
      context.ledger?.foreshadows,
      context.chapterNo,
    )
    for (const code of missingForeshadows) {
      findings.push(
        finding(
          'PG-13',
          'INK_SCHEMA_FIELD_MISSING',
          'blocking',
          `摘要卡/交接未记录到期或逾期伏笔：${code}；请在伏笔动作或 handoff 中写出 FS 编号与动作`,
        ),
      )
    }
  }
  return findings
}

/**
 * PG-14：P4 风格评审。
 *
 * 风格是否偏离不再由数字区间机检判定。P4 评审官结合完整风格包画像与正文，
 * 输出带中文原因和正文定位的 R-S issue；PG-14 只负责把评审结论转成门控：
 * - 普通模式：advisory，保留问题供作者参考；
 * - 严格模式：blocking，阻止归档，但仍必须先完成 P4 评分。
 */
function gate14(context: GateContext): GateFinding[] {
  if (!applies(context, ['P4', 'P5'])) return []
  if (!context.stylePack || context.stylePack === 'none') return []
  const findings: GateFinding[] = []
  const styleReview = context.review?.styleReview
  if (!styleReview || typeof styleReview.summary !== 'string' || !styleReview.summary.trim()) {
    findings.push({
      gate: 'PG-14',
      code: 'INK_GATE_BLOCKED',
      severity: context.styleStrict ? 'blocking' : 'advisory',
      message: 'P4 未返回风格评审结论（styleReview）；无法判断本章是否贴合风格包。',
      fixHint: '重新评审 P4，要求输出 styleReview.verdict 与中文 summary',
    })
  }
  const styleIssues = (context.review?.issues ?? []).filter(
    (issue) => typeof issue.code === 'string' && /^R-S-\d{2}$/u.test(issue.code),
  )
  // verdict 是 P4 的风格结论；R-S issue 是证据/建议。模型偶尔会同时给
  // “aligned”和一条 R-S-01，严格模式下旧逻辑仍把后者升 blocking，造成
  // “评审说贴合、门控却阻断”的自相矛盾。aligned 已确认时只保留 advisory，
  // 只有 verdict=deviates（或缺失/unknown）才允许严格模式升级。
  const alignmentConfirmed = styleReview?.verdict === 'aligned'
  for (const issue of styleIssues) {
    const quote = issue.anchor?.quote?.trim() ?? ''
    const anchor = quote ? createAnchor(context.text, quote) : null
    findings.push({
      gate: 'PG-14',
      code: issue.code,
      severity: context.styleStrict && !alignmentConfirmed ? 'blocking' : 'advisory',
      message: issue.message?.trim() || `风格偏离：${issue.code}`,
      ...(anchor ? { anchor } : {}),
      fixHint: '按 P4 给出的段落定位调整语感；不要为凑指标删改剧情与章卡节拍',
    })
  }
  // 评审结论为偏离但没给出任何可执行问题，严格模式下仍应阻断，
  // 避免“只说不好、不说哪里不好”的空泛结论放行。
  if (
    context.styleStrict &&
    styleIssues.length === 0 &&
    typeof styleReview?.summary === 'string' &&
    styleReview.summary.trim()
  ) {
    const verdict = styleReview.verdict
    if (verdict === 'deviates') {
      findings.push(
        finding(
          'PG-14',
          'INK_GATE_BLOCKED',
          'blocking',
          `风格评审判定偏离，但未给出具体定位：${context.review?.styleReview?.summary ?? '请重新评审并引用问题句'}`,
          '重新评审 P4，至少给出一条带正文引文的 R-S issue',
        ),
      )
    }
  }
  return findings
}

/** 只允许评审官复核叙事/语言启发式；格式、连续性、合规与评分规则不可覆盖。 */
const OVERRIDABLE_MACHINE_CODE = /^R-(P|L)-\d{2}$/u

function machineOverrideCodes(review: GateReview | undefined, text: string): Set<string> {
  const codes = new Set<string>()
  for (const item of review?.machineOverrides ?? []) {
    const quote = typeof item.quote === 'string' ? item.quote.trim() : ''
    if (
      OVERRIDABLE_MACHINE_CODE.test(item.code) &&
      typeof item.reason === 'string' &&
      item.reason.trim().length >= 2 &&
      // 复核必须有正文证据；没有 quote 或 quote 不在正文里，不能放行 heuristic blocker。
      quote.length >= 2 &&
      text.includes(quote)
    ) {
      codes.add(item.code)
    }
  }
  // 兼容旧评审：模型已明确写出“机检误报”的 issue 同样视为复核结论。
  for (const item of review?.issues ?? []) {
    const quote = item.anchor?.quote?.trim() ?? ''
    if (
      OVERRIDABLE_MACHINE_CODE.test(item.code) &&
      typeof item.message === 'string' &&
      /机检误报|机器误报/u.test(item.message) &&
      quote.length >= 2 &&
      text.includes(quote)
    ) {
      codes.add(item.code)
    }
  }
  return codes
}

function gate15(context: GateContext): GateFinding[] {
  if (!applies(context, ['P6'])) return []
  const findings: GateFinding[] = []
  const seen = new Set<string>()
  const push = (code: string, message: string): void => {
    if (seen.has(code)) return
    seen.add(code)
    findings.push(finding('PG-15', code, 'blocking', message))
  }
  const overrides = machineOverrideCodes(context.review, context.text)
  const reviewed = new Set<string>()
  const pushOverride = (code: string): void => {
    if (reviewed.has(code)) return
    reviewed.add(code)
    findings.push(
      finding(
        'PG-15',
        code,
        'advisory',
        `机检命中已由 P4 评审复核为误报：${code}`,
        '保留为审计记录；如复核有误，重新评审 P4 后可恢复阻断',
      ),
    )
  }
  for (const item of blockingCodes(context)) {
    if (overrides.has(item.code)) pushOverride(item.code)
    else push(item.code, item.message)
  }
  const machine = context.check?.machine?.hits ?? []
  for (const hit of machine) {
    if (hit.severity !== 'blocking' || (hit.count ?? 1) <= 0) continue
    if (overrides.has(hit.code)) pushOverride(hit.code)
    else push(hit.code, `机检阻断项未清零：${hit.code}`)
  }
  return findings
}

const GATES = [
  gate01,
  gate02,
  gate03,
  gate04,
  gate05,
  gate06,
  gate07,
  gate08,
  gate09,
  gate10,
  gate11,
  gate12,
  gate13,
  gate14,
  gate15,
]

export function isUnsafePluginPattern(pattern: string): boolean {
  if (pattern.length > 500) return true
  // 覆盖嵌套量词（含嵌套分组/花括号量词）与反向引用，避免灾难性回溯。
  return hasUnsafeRegexPattern(pattern)
}

export function evaluatePluginGates(context: GateContext): GateFinding[] {
  const gates = [...(context.externalGates ?? [])].sort((left, right) => left.order - right.order)
  const findings: GateFinding[] = []
  for (const gate of gates) {
    if (!gate || typeof gate !== 'object') continue
    const gateId = typeof gate.id === 'string' && gate.id ? gate.id : 'XG-invalid'
    const appliesTo = Array.isArray(gate.appliesTo) ? gate.appliesTo : []
    if (!appliesTo.includes(context.stage)) continue
    const gateSeverity = gate.severity === 'blocking' ? 'blocking' : 'advisory'
    if (gate.rules !== undefined && !Array.isArray(gate.rules)) {
      findings.push(
        finding(
          gateId,
          'INK_RULEPACK_INVALID',
          'advisory',
          `插件门控 ${gateId} 的 rules 不是数组，已跳过`,
        ),
      )
      continue
    }
    for (const rule of gate.rules ?? []) {
      if (!rule || typeof rule !== 'object' || typeof rule.code !== 'string' || !rule.code) {
        findings.push(
          finding(
            gateId,
            'INK_RULEPACK_INVALID',
            'advisory',
            `插件门控 ${gateId} 存在无效规则，已跳过`,
          ),
        )
        continue
      }
      if (
        Array.isArray(rule.platforms) &&
        rule.platforms.length > 0 &&
        (!context.project?.platform || !rule.platforms.includes(context.project.platform))
      ) {
        continue
      }
      const severity =
        rule.severity === 'blocking' || rule.severity === 'advisory' ? rule.severity : gateSeverity
      if (rule.kind === 'pov-absent') {
        const pov = context.plan?.pov?.trim()
        if (pov && !context.text.includes(pov)) {
          findings.push(
            finding(gateId, rule.code, severity, rule.message || `视角人物缺席：${pov}`),
          )
        }
        continue
      }
      if (typeof rule.pattern !== 'string' || !rule.pattern) continue
      if (isUnsafePluginPattern(rule.pattern)) {
        findings.push(
          finding(
            gateId,
            'INK_RULEPACK_INVALID',
            'advisory',
            `插件门控 ${gateId} 的正则过长或存在嵌套量词风险，已跳过`,
          ),
        )
        continue
      }
      let regex: RegExp
      try {
        const rawFlags = typeof rule.flags === 'string' ? rule.flags : 'u'
        const flags = [...new Set(`${rawFlags.replace(/[^gimuys]/gu, '')}g`)].join('')
        regex = new RegExp(rule.pattern, flags)
      } catch {
        findings.push(
          finding(gateId, 'INK_RULEPACK_INVALID', 'advisory', `插件门控 ${gateId} 的正则无法编译`),
        )
        continue
      }
      const matches = [...context.text.matchAll(regex)].length
      const minimum = Math.max(1, rule.minMatches ?? 1)
      if (matches >= minimum) {
        findings.push(
          finding(
            gateId,
            rule.code,
            severity,
            `${rule.message}（命中 ${matches} 处）`,
            '按插件规则修正或豁免',
          ),
        )
      }
    }
  }
  return findings
}

export function evaluateGates(context: GateContext): GateReport {
  const findings = [...GATES.flatMap((gate) => gate(context)), ...evaluatePluginGates(context)]
  const blocking = findings.filter((item) => item.severity === 'blocking')
  const advisory = findings.filter((item) => item.severity !== 'blocking')
  return {
    pass: blocking.length === 0,
    blocking,
    advisory,
    evaluatedAt: new Date().toISOString(),
    rulepackVersion: context.rulepackVersion ?? RULEPACK_VERSION,
  }
}

export function evaluateGate(gate: GateFinding['gate'], context: GateContext): GateFinding[] {
  const index = Number(gate.slice(3)) - 1
  const handler = GATES[index]
  if (!handler) throw new Error(`未知门控：${gate}`)
  return handler({ ...context, forceGate: true }).filter((item) => item.gate === gate)
}
