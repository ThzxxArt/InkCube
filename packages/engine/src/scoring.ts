import type { ChapterScore, GateSeverity } from '@inkcube/contract'
import {
  computeScore,
  countChars,
  countParagraphs,
  inspectWordCount,
  SCORE_DIMENSIONS,
} from '@inkcube/domain'
import {
  activeRulepack,
  detectAll,
  type DetectionContext,
  type DetectionFinding,
  type RulepackRuntime,
} from '@inkcube/rules'

export interface MachineScoringContext extends DetectionContext {
  entityNames?: string[]
  genre?: string
  semantic?: Array<{ id: string; pass: boolean }>
}

export interface MachineScoreHit {
  dimension: string
  code: string
  deduction: number
  evidence: string
}

export interface MachineScoreResult {
  dimensions: {
    'R-W-08': number
    'R-W-10': number
    'R-W-13': number
    'R-W-14': number
    'R-W-15': number
  }
  hits: MachineScoreHit[]
  findings: DetectionFinding[]
}

const EVENT_VERBS = [
  '走',
  '杀',
  '签',
  '换',
  '逃',
  '失',
  '夺',
  '拿',
  '找',
  '救',
  '拦',
  '推',
  '冲',
  '追',
  '问',
  '答',
]

export function scoreMachine(
  text: string,
  context: MachineScoringContext = {},
): MachineScoreResult {
  // 调用方没有显式传规则包时，按已配置的资源根解析一次；否则 YAML 里的
  // scores 目标不会进入真实评分，所谓“规则包唯一来源”就会退化成硬编码。
  const runtime = context.rulepack ?? activeRulepack(context.platform) ?? undefined
  const effective: MachineScoringContext = runtime ? { ...context, rulepack: runtime } : context
  const findings = detectAll(text, effective)
  const hits: MachineScoreHit[] = []
  const dimensions = {
    'R-W-08': scoreInfoDensity(text, effective, hits),
    'R-W-10': scoreLanguage(text, findings, hits, effective),
    'R-W-13': scoreFormat(findings, hits),
    'R-W-14': scoreStructure(text, effective, hits),
    'R-W-15': scoreContinuity(findings, context.semantic ?? [], hits),
  }
  return { dimensions, hits, findings }
}

export function scoreChapter(
  chapterNo: number,
  modelScores: Readonly<Record<string, number | undefined>>,
  machine: MachineScoreResult,
): ChapterScore & { machine: MachineScoreResult } {
  const values = { ...modelScores, ...machine.dimensions }
  return { ...computeScore(chapterNo, values), machine }
}

function scoreInfoDensity(
  text: string,
  context: MachineScoringContext,
  hits: MachineScoreHit[],
): number {
  const chars = countChars(text)
  const entities = new Set((context.entityNames ?? []).filter((name) => text.includes(name))).size
  const events = sentencesOf(text).filter((sentence) =>
    EVENT_VERBS.some((verb) => sentence.includes(verb)),
  ).length
  const density = chars === 0 ? 0 : (entities + events * 0.6) / (chars / 100)
  const [min, max] = densityTargetForGenre(context.genre, context.rulepack)
  const deviation =
    density < min
      ? (min - density) / Math.max(min, 0.0001)
      : density > max
        ? (density - max) / max
        : 0
  let score = 8
  if (deviation > 0) {
    if (deviation <= 0.15) score = 6
    else if (deviation <= 0.3) score = 4
    else if (deviation <= 0.5) score = 2
    else score = 0
    hits.push({
      dimension: 'R-W-08',
      code: 'R-W-08',
      deduction: 8 - score,
      evidence: `density=${density.toFixed(2)}, target=[${min},${max}]`,
    })
  }
  return score
}

/**
 * R-W-08 目标密度按“每百字”计。
 *
 * 旧目标 2.0–6.0 是按早期夹具估的，真实 2000–3000 字章节通常只有
 * 0.6–1.0（10–20 个实体/事件句），导致该维度长期 0 分。这里按真实
 * 章节标定：正常叙事 0.55–2.4；玄幻动作密度更高，悬疑略高，言情略低。
 */
export function densityTargetForGenre(
  genre?: string,
  rulepack?: RulepackRuntime,
): [number, number] {
  const configured = rulepack?.scores['R-W-08']?.target
  const [baseMin, baseMax] = configured ?? [0.55, 2.4]
  const factor = genre === '玄幻' ? 1.2 : genre === '悬疑' ? 1.1 : genre === '言情' ? 0.9 : 1
  const round = (value: number): number => Math.round(value * 100) / 100
  return [round(baseMin * factor), round(baseMax * factor)]
}

function scoreLanguage(
  text: string,
  findings: DetectionFinding[],
  hits: MachineScoreHit[],
  context: MachineScoringContext,
): number {
  const sentences = sentencesOf(text)
  const prose = proseOf(text)
  const avg = sentences.length === 0 ? 0 : countChars(prose) / sentences.length
  // 句长目标优先用项目风格包实测目标；没有目标时回退规则包阈值/通用区间。
  // 古风/武侠的平均句长天然偏短，不能用 18–34 一刀切。
  const thresholds = context.rulepack?.thresholds
  const fallbackRange: [number, number] =
    context.stylePack === 'ancient-elegant' || context.stylePack === 'wuxia-classic'
      ? [12, 28]
      : thresholds
        ? [thresholds.avgSentenceMin, thresholds.avgSentenceMax]
        : [18, 34]
  const [sentenceMin, sentenceMax] = context.styleTargets?.['R-S-01'] ?? fallbackRange
  // 风格包区间是“常态参考”，对话密集或摊牌场景允许短句临时压低均值。
  // 这里给 ±3 字容差，避免“P4 判贴合、机检仍扣分”的自相矛盾。
  const s1 = avg >= Math.max(0, sentenceMin - 3) && avg <= sentenceMax + 3
  // 2-gram 重复只看叙述层：短对白里的“他说/我说/老刁”是人物语言，不是
  // 叙述模板；把对话算进去会让对话驱动章节被稳定误扣。
  const narration = text.replace(/[“"「][^”"」]*[”"」]/gu, '')
  const s2 = ngramRepeatRate(narration) <= (thresholds?.repeatNgram ?? 0.06)
  const s3 = sentences.filter((sentence) => occurrences(sentence, '的') >= 3).length <= 2
  const s4 = !findings.some((finding) => finding.code === 'R-F-09' || finding.code === 'R-F-10')
  let score = 0
  const items = [s1, s2, s3, s4]
  for (const [index, pass] of items.entries()) {
    if (pass) score += 1.5
    else {
      score += 0
      hits.push({
        dimension: 'R-W-10',
        code: 'R-W-10',
        deduction: 1.5,
        evidence: `s${index + 1} 不满足`,
      })
    }
  }
  // 人味扣分：翻译腔、三段式套话、陈词滥调各 −0.5，最多 −1.5。
  // 只接高精度 advisory 机检，不用比喻/短句/口语本身扣分，避免把正常人味
  // 当成 AI 味误杀。R-L-04 已由 s3 覆盖，不重复扣。
  const humanCodes = ['R-L-03', 'R-L-07', 'R-L-13'] as const
  const hitCodes = new Set(findings.map((finding) => finding.code))
  for (const code of humanCodes) {
    if (!hitCodes.has(code)) continue
    score -= 0.5
    hits.push({
      dimension: 'R-W-10',
      code,
      deduction: 0.5,
      evidence: '人味扣分（翻译腔/套话/陈词滥调）',
    })
  }
  return Math.max(0, score)
}

function ngramRepeatRate(text: string): number {
  const chars = [...text.replace(/\s/gu, '')]
  const grams = chars.slice(0, -1).map((char, index) => `${char}${chars[index + 1]}`)
  if (grams.length === 0) return 0
  const counts = new Map<string, number>()
  for (const gram of grams) counts.set(gram, (counts.get(gram) ?? 0) + 1)
  const repeated = [...counts.values()]
    .filter((count) => count > 1)
    .reduce((sum, count) => sum + count, 0)
  return repeated / grams.length
}

function scoreFormat(findings: DetectionFinding[], hits: MachineScoreHit[]): number {
  let score = 6
  const byCode = new Map<string, GateSeverity>()
  for (const finding of findings.filter((item) => item.code.startsWith('R-F-'))) {
    byCode.set(finding.code, finding.severity)
  }
  for (const [code, severity] of byCode) {
    if (severity === 'blocking') {
      score -= 1
      hits.push({ dimension: 'R-W-13', code, deduction: 1, evidence: '格式 blocker' })
    } else if (severity === 'advisory') {
      score -= 0.25
      hits.push({ dimension: 'R-W-13', code, deduction: 0.25, evidence: '格式 advisory' })
    }
  }
  return Math.max(0, score)
}

function scoreStructure(
  text: string,
  context: MachineScoringContext,
  hits: MachineScoreHit[],
): number {
  let score = 5
  const chars = countChars(text)
  const min = context.wordsMin ?? 0
  const max = context.wordsMax ?? Number.MAX_SAFE_INTEGER
  if (min > 0 && max > 0) {
    const inspection = inspectWordCount(chars, { min, max })
    if (inspection.state !== 'ok') {
      // 规则书 R-W-14：区间内不扣；±5% 容差内 −0.5；真正越界才 −2。
      // 之前任何偏差都按 −2 处理，会把“门控可放行的轻微字数偏差”直接
      // 压到 minScore 以下，造成 P4/P5 无休止修订。
      const deduction = inspection.gateState === 'ok' ? 0.5 : 2
      score -= deduction
      hits.push({
        dimension: 'R-W-14',
        code: 'R-W-14',
        deduction,
        evidence: `字数 ${chars} ${inspection.state === 'under' ? '低于' : '高于'}目标 [${inspection.min},${inspection.max}]（门控允许 ${inspection.allowedMin}–${inspection.allowedMax}）`,
      })
    }
  }
  const paragraphs = countParagraphs(text)
  if (paragraphs < 12 || paragraphs > 80) {
    score -= 1
    hits.push({ dimension: 'R-W-14', code: 'R-W-14', deduction: 1, evidence: `段落 ${paragraphs}` })
  }
  const paragraphMax = context.rulepack?.thresholds.paragraphMax ?? 260
  const longParagraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split(/\r?\n/u)
        .filter((line) => !/^#{1,6}\s+/u.test(line.trim()))
        .join('\n')
        .trim(),
    )
    .filter((paragraph) => paragraph && countChars(paragraph) > paragraphMax).length
  if (longParagraphs > 0) {
    const deduction = Math.min(1, longParagraphs * 0.5)
    score -= deduction
    hits.push({
      dimension: 'R-W-14',
      code: 'R-W-14',
      deduction,
      evidence: `长段落 ${longParagraphs}`,
    })
  }
  // 场景数量不扣分：单场景章节只要结构完整就是合法章节；
  // 需要转场时才使用单独一行 `……`。
  return Math.max(0, score)
}

function scoreContinuity(
  findings: DetectionFinding[],
  semantic: Array<{ id: string; pass: boolean }>,
  hits: MachineScoreHit[],
): number {
  let score = 4
  for (const finding of findings.filter((item) => item.code.startsWith('R-C-'))) {
    if (finding.severity === 'blocking') {
      score -= 2
      hits.push({
        dimension: 'R-W-15',
        code: finding.code,
        deduction: 2,
        evidence: finding.message,
      })
    } else if (finding.severity === 'advisory') {
      score -= 0.5
      hits.push({
        dimension: 'R-W-15',
        code: finding.code,
        deduction: 0.5,
        evidence: finding.message,
      })
    }
  }
  for (const item of semantic) {
    if (!item.pass) {
      const deduction = item.id === 'SEM-01' || item.id === 'SEM-03' ? 2 : 1
      score -= deduction
      hits.push({ dimension: 'R-W-15', code: item.id, deduction, evidence: '语义检查失败' })
    }
  }
  return Math.max(0, score)
}

function proseOf(text: string): string {
  return text
    .split('\n')
    .filter((line) => !line.startsWith('# '))
    .join('\n')
}

function sentencesOf(text: string): string[] {
  return proseOf(text)
    .split(/[。！？!?]/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
}

function occurrences(text: string, word: string): number {
  return text.split(word).length - 1
}

export const MACHINE_DIMENSION_IDS = SCORE_DIMENSIONS.filter(
  (dimension) => dimension.source === 'machine',
).map((dimension) => dimension.id)
