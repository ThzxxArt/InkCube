import {
  defineGate,
  definePlugin,
  defineTool,
  type GateRuleLike,
  type PluginContext,
  type ToolResult,
} from '@inkcube/sdk'

/* ------------------------------------------------------------------ */
/* 配置                                                                */
/* ------------------------------------------------------------------ */

export type ProseRadarSensitivity = 'relaxed' | 'standard' | 'strict'

export interface ProseRadarConfig {
  /** 单次分析允许的最大原始字符数；防止把整本书误传给插件。 */
  maxChars: number
  /** 重复短语返回条数。 */
  topRepeats: number
  /** 口水词阈值松紧；strict 更早提示。 */
  sensitivity: ProseRadarSensitivity
  /** 是否向 P3/P5 注册 XG 门控；关闭后只保留手动雷达。 */
  gateEnabled: boolean
  /** 追加关注词；会同时进入工具提示与门控规则。 */
  extraPhrases: string[]
}

export interface ProseRadarInput {
  text: string
}

export type ProseRadarSeverity = 'info' | 'warn' | 'risk'

export interface ProseRadarWarning {
  code: `RHY-${string}`
  severity: ProseRadarSeverity
  title: string
  message: string
  evidence?: string
}

export interface ProseRadarRepeat {
  phrase: string
  count: number
  example: string
}

export interface ProseRadarTic {
  word: string
  count: number
  threshold: number
  perK: number
}

export interface ProseRadarResult {
  inputChars: number
  truncated: boolean
  chars: number
  paragraphs: number
  sentences: number
  dialogueChars: number
  dialogueRatio: number
  readingSeconds: number
  sentence: {
    avg: number
    median: number
    p90: number
    max: number
    shortRatio: number
    longRatio: number
  }
  paragraph: {
    avg: number
    median: number
    max: number
    longRatio: number
    oneSentenceRatio: number
  }
  repeats: ProseRadarRepeat[]
  tics: ProseRadarTic[]
  warnings: ProseRadarWarning[]
  score: number
  label: string
  summary: string
}

const DEFAULT_CONFIG: ProseRadarConfig = {
  maxChars: 50_000,
  topRepeats: 8,
  sensitivity: 'standard',
  gateEnabled: true,
  extraPhrases: [],
}

const SENSITIVITY_FACTOR: Record<ProseRadarSensitivity, number> = {
  relaxed: 1.5,
  standard: 1,
  strict: 0.7,
}

export function readConfig(raw: unknown = {}): ProseRadarConfig {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const maxChars =
    typeof value.maxChars === 'number' &&
    Number.isInteger(value.maxChars) &&
    value.maxChars >= 20_000 &&
    value.maxChars <= 200_000
      ? value.maxChars
      : DEFAULT_CONFIG.maxChars
  const topRepeats =
    typeof value.topRepeats === 'number' &&
    Number.isInteger(value.topRepeats) &&
    value.topRepeats >= 3 &&
    value.topRepeats <= 20
      ? value.topRepeats
      : DEFAULT_CONFIG.topRepeats
  const sensitivity =
    value.sensitivity === 'relaxed' || value.sensitivity === 'strict'
      ? value.sensitivity
      : DEFAULT_CONFIG.sensitivity
  const gateEnabled = value.gateEnabled !== false
  const extraPhrases = Array.isArray(value.extraPhrases)
    ? [
        ...new Set(
          value.extraPhrases
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter((item) => item.length >= 2 && item.length <= 20),
        ),
      ].slice(0, 30)
    : []
  return { maxChars, topRepeats, sensitivity, gateEnabled, extraPhrases }
}

/**
 * 口水词按本章字数缩放，避免 9,000 字长章和高频短章共用同一个绝对阈值。
 * 0.7–1.6 的缩放区间足以覆盖 300 字微章到 9,000 字长章，同时保留绝对下限。
 */
function scaledThreshold(config: ProseRadarConfig, base: number, chars: number): number {
  const scale = Math.max(0.7, Math.min(1.6, chars / 4000))
  return Math.max(2, Math.round(base * SENSITIVITY_FACTOR[config.sensitivity] * scale))
}

/* ------------------------------------------------------------------ */
/* 纯文本分析                                                          */
/* ------------------------------------------------------------------ */

const graphemeSegmenter = new Intl.Segmenter('zh-Hans', { granularity: 'grapheme' })

/** 与宿主字数口径保持同一量级：去 Markdown、去空白、按 grapheme 计数。 */
export function countGraphemes(text: string): number {
  const stripped = text
    .replace(/```/gu, '')
    .replace(/`/gu, '')
    .replace(/^#{1,6}\s+/gmu, '')
    .replace(/^(\s*)[-+*]\s+/gmu, '$1')
    .replace(/^(\s*)>\s?/gmu, '$1')
    .replace(/(\*\*|__)(.*?)\1/gu, '$2')
    .replace(/(?<!\*)\*(?!\*)/gu, '')
    .replace(/(?<!_)_(?!_)/gu, '')
    .replace(/\s/gu, '')
  return [...graphemeSegmenter.segment(stripped)].length
}

const HEADING = /^\s*#\s+/u
const SCENE_SEPARATOR = /^(?:…{2,}|\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)$/u

function stripHeading(text: string): string {
  return text
    .split('\n')
    .filter((line) => !HEADING.test(line))
    .join('\n')
}

export function splitParagraphs(text: string): string[] {
  return stripHeading(text)
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0 && !SCENE_SEPARATOR.test(paragraph))
}

export function splitSentences(text: string): string[] {
  return stripHeading(text)
    .split(/\n+/u)
    .flatMap((line) => line.split(/[。！？!?]+/u))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0 && !SCENE_SEPARATOR.test(sentence))
}

function sentenceCount(paragraph: string): number {
  return paragraph
    .split(/[。！？!?]+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean).length
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

function percentile(values: number[], ratio: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))
  return sorted[index] ?? 0
}

function truncate(value: string, max = 48): string {
  const compact = value.replace(/\s+/gu, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max)}…`
}

const DIALOGUE_PAIRS: Array<[string, string]> = [
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
  ['"', '"'],
  ['‘', '’'],
]

/**
 * 引号内字数统计。手动扫描而不是使用 `{1,500}` 正则，
 * 避免长独白（>500 字）被静默截断后低估对话占比。
 */
export function dialogueChars(text: string): number {
  let total = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    const pair = DIALOGUE_PAIRS.find(([opener]) => opener === char)
    if (!pair) continue
    const close = text.indexOf(pair[1], index + 1)
    if (close < 0) continue
    total += countGraphemes(text.slice(index + 1, close))
    index = close
  }
  return total
}

const STOP_CHARS = new Set(
  '的了着过是在有和与就都也又还很太更最不没我你他她它们这那哪什么怎一个自己已经时候起来出来进去过来下去一种因为所以但是然后现在如果以及并且或者'.split(
    '',
  ),
)

/** 短语首尾是虚词时通常只是“人名+把/被/的”之类片段，不作为重复短语提示。 */
const EDGE_STOP_CHARS = new Set(
  '把被让给对向从到和与及为以于就都也又还却则而并但是有不没很太更最地得着过了吗呢吧啊呀的之其'.split(
    '',
  ),
)

function compactText(value: string): string {
  return value.replace(/[^\p{L}\p{N}]/gu, '')
}

function hasContent(phrase: string): boolean {
  const first = phrase[0]
  const last = phrase.at(-1)
  if (first && EDGE_STOP_CHARS.has(first)) return false
  if (last && EDGE_STOP_CHARS.has(last)) return false
  let content = 0
  let han = 0
  for (const char of phrase) {
    if (!STOP_CHARS.has(char)) content += 1
    if (/\p{Script=Han}/u.test(char)) han += 1
  }
  // 纯数字/年份重复不是文风问题；至少两个汉字才作为短语候选。
  return content >= 2 && han >= 2
}

function occurrences(text: string, word: string): number {
  if (!word) return 0
  return text.split(word).length - 1
}

/**
 * 重复短语检测：只在单句内取 4–6 字窗口，避免跨句拼接出无意义片段。
 * 3 次以上才提示；已选中的长短语会吞掉它的子串，避免“笑了笑”和“笑了笑说”
 * 同时刷屏。
 */
export function detectRepeats(text: string, config: ProseRadarConfig): ProseRadarRepeat[] {
  const sentences = splitSentences(text).slice(0, 4000)
  const compactSentences: string[] = []
  const examples = new Map<string, string>()
  const windowCounts = new Map<string, number>()
  for (const sentence of sentences) {
    const compact = compactText(sentence)
    if (compact.length < 8) continue
    const bounded = compact.slice(0, 500)
    compactSentences.push(bounded)
    for (let size = 4; size <= 6; size += 1) {
      for (let index = 0; index + size <= bounded.length; index += 1) {
        const phrase = bounded.slice(index, index + size)
        if (!hasContent(phrase)) continue
        windowCounts.set(phrase, (windowCounts.get(phrase) ?? 0) + 1)
        if (!examples.has(phrase)) examples.set(phrase, truncate(sentence))
      }
    }
  }
  if (windowCounts.size === 0) return []
  // 句间用 NUL 分隔，重复短语不能跨句拼接。
  const corpus = compactSentences.join('\u0000')
  const ranked = [...windowCounts.entries()]
    .sort((left, right) => {
      const countDiff = right[1] - left[1]
      if (countDiff !== 0) return countDiff
      return right[0].length - left[0].length
    })
    .slice(0, 240)
    .map(([phrase]) => ({ phrase, count: corpus.split(phrase).length - 1 }))
    .filter((item) => item.count >= 3)
    .sort((left, right) => {
      const countDiff = right.count - left.count
      if (countDiff !== 0) return countDiff
      return right.phrase.length - left.phrase.length
    })
  const selected: ProseRadarRepeat[] = []
  for (const item of ranked) {
    if (selected.length >= config.topRepeats) break
    const overlaps = selected.some(
      (entry) => entry.phrase.includes(item.phrase) || item.phrase.includes(entry.phrase),
    )
    if (overlaps) continue
    selected.push({
      phrase: item.phrase,
      count: item.count,
      example: examples.get(item.phrase) ?? '',
    })
  }
  return selected
}

interface TicDefinition {
  word: string
  base: number
}

const TICS: TicDefinition[] = [
  { word: '突然', base: 5 },
  { word: '缓缓', base: 5 },
  { word: '微微', base: 5 },
  { word: '淡淡', base: 5 },
  { word: '轻轻', base: 6 },
  { word: '深吸一口气', base: 3 },
  { word: '嘴角', base: 6 },
  { word: '眼神', base: 6 },
  { word: '眼中', base: 6 },
  { word: '心中', base: 8 },
  { word: '竟然', base: 6 },
  { word: '居然', base: 6 },
  { word: '不禁', base: 6 },
  { word: '仿佛', base: 5 },
  { word: '宛如', base: 5 },
  { word: '似乎', base: 8 },
  { word: '然后', base: 8 },
  { word: '接着', base: 8 },
  { word: '于是', base: 6 },
  { word: '与此同时', base: 3 },
  { word: '下意识', base: 4 },
  { word: '本能', base: 5 },
  { word: '显然', base: 5 },
  { word: '其实', base: 6 },
]

export function detectTics(text: string, chars: number, config: ProseRadarConfig): ProseRadarTic[] {
  const definitions = [
    ...TICS.map((item) => ({
      word: item.word,
      threshold: scaledThreshold(config, item.base, chars),
    })),
    ...config.extraPhrases.map((word) => ({
      word,
      threshold: scaledThreshold(config, 3, chars),
    })),
  ]
  const seen = new Set<string>()
  const hits: ProseRadarTic[] = []
  for (const definition of definitions) {
    if (seen.has(definition.word)) continue
    seen.add(definition.word)
    const count = occurrences(text, definition.word)
    if (count < definition.threshold) continue
    hits.push({
      word: definition.word,
      count,
      threshold: definition.threshold,
      perK: chars > 0 ? round((count / chars) * 1000, 2) : 0,
    })
  }
  return hits.sort((left, right) => right.count - left.count).slice(0, 10)
}

function lastContentParagraph(paragraphs: string[]): string {
  return paragraphs.at(-1) ?? ''
}

function hookLooksWeak(paragraph: string): boolean {
  if (!paragraph) return false
  if (countGraphemes(paragraph) >= 30) return false
  return !/[？?！!…“”「」『』]/u.test(paragraph)
}

export function analyzeProse(rawText: string, config: ProseRadarConfig): ProseRadarResult {
  const truncated = rawText.length > config.maxChars
  const text = truncated ? rawText.slice(0, config.maxChars) : rawText
  const chars = countGraphemes(text)
  const paragraphs = splitParagraphs(text)
  const sentences = splitSentences(text)
  const sentenceLengths = sentences
    .map((sentence) => countGraphemes(sentence))
    .filter((value) => value > 0)
  const paragraphLengths = paragraphs.map((paragraph) => countGraphemes(paragraph)).filter(Boolean)
  const shortSentences = sentenceLengths.filter((value) => value <= 12).length
  const longSentences = sentenceLengths.filter((value) => value >= 45).length
  const longParagraphs = paragraphLengths.filter((value) => value >= 180).length
  const oneSentenceParagraphs = paragraphs.filter(
    (paragraph) => sentenceCount(paragraph) <= 1,
  ).length
  const sentenceStats = {
    avg: round(
      sentenceLengths.reduce((sum, value) => sum + value, 0) / Math.max(1, sentenceLengths.length),
    ),
    median: round(median(sentenceLengths)),
    p90: round(percentile(sentenceLengths, 0.9)),
    max: sentenceLengths.length > 0 ? Math.max(...sentenceLengths) : 0,
    shortRatio: round(shortSentences / Math.max(1, sentenceLengths.length), 2),
    longRatio: round(longSentences / Math.max(1, sentenceLengths.length), 2),
  }
  const paragraphStats = {
    avg: round(
      paragraphLengths.reduce((sum, value) => sum + value, 0) /
        Math.max(1, paragraphLengths.length),
    ),
    median: round(median(paragraphLengths)),
    max: paragraphLengths.length > 0 ? Math.max(...paragraphLengths) : 0,
    longRatio: round(longParagraphs / Math.max(1, paragraphLengths.length), 2),
    oneSentenceRatio: round(oneSentenceParagraphs / Math.max(1, paragraphs.length), 2),
  }
  const dialogue = dialogueChars(text)
  const dialogueRatio = round(dialogue / Math.max(1, chars), 3)
  const repeats = detectRepeats(text, config)
  const tics = detectTics(text, chars, config)
  const warnings: ProseRadarWarning[] = []
  let score = 100

  if (sentenceStats.avg > 42) {
    const risk = sentenceStats.avg > 55
    score -= risk ? 18 : 10
    warnings.push({
      code: 'RHY-01',
      severity: risk ? 'risk' : 'warn',
      title: '长句偏多',
      message: `平均句长 ${sentenceStats.avg} 字，高于 42 字的阅读舒适区；建议把 40 字以上的句子拆开或改用短句收束。`,
    })
  }
  if (sentenceStats.max > 80) {
    score -= 6
    warnings.push({
      code: 'RHY-09',
      severity: 'warn',
      title: '超长句',
      message: `最长句子 ${sentenceStats.max} 字，读者容易在中途丢失主语。`,
      evidence: truncate(
        sentences.find((sentence) => countGraphemes(sentence) === sentenceStats.max) ?? '',
      ),
    })
  }
  if (sentenceStats.shortRatio >= 0.65 && sentenceLengths.length >= 20) {
    score -= 6
    warnings.push({
      code: 'RHY-02',
      severity: 'info',
      title: '短句占比偏高',
      message: `${Math.round(sentenceStats.shortRatio * 100)}% 的句子不超过 12 字，节奏偏碎；连续短句之间补一个带动作或信息的承接句。`,
    })
  }
  if (paragraphStats.max > 260) {
    score -= 12
    warnings.push({
      code: 'RHY-03',
      severity: 'risk',
      title: '段落墙',
      message: `最长段落 ${paragraphStats.max} 字，超过 260 字的排版上限；建议按动作/信息转折拆段。`,
      evidence: truncate(
        paragraphs.find((paragraph) => countGraphemes(paragraph) === paragraphStats.max) ?? '',
      ),
    })
  } else if (paragraphStats.longRatio >= 0.3) {
    score -= 5
    warnings.push({
      code: 'RHY-03',
      severity: 'info',
      title: '长段集中',
      message: `${Math.round(paragraphStats.longRatio * 100)}% 的段落达到 180 字，移动端阅读压力偏大。`,
    })
  }
  if (paragraphStats.oneSentenceRatio >= 0.55 && paragraphs.length >= 12) {
    score -= 4
    warnings.push({
      code: 'RHY-04',
      severity: 'info',
      title: '一句一段',
      message: `${Math.round(paragraphStats.oneSentenceRatio * 100)}% 的段落只有一句，连续刷屏会稀释信息密度；可把同一场景的动作与反应合并。`,
    })
  }
  if (chars >= 1000 && dialogueRatio < 0.05) {
    score -= 4
    warnings.push({
      code: 'RHY-05',
      severity: 'info',
      title: '对话稀缺',
      message: `对话只占 ${Math.round(dialogueRatio * 100)}%，连续叙述较长；关键冲突可以改成人物互相试探。`,
    })
  }
  if (dialogueRatio > 0.85 && chars >= 1000) {
    score -= 4
    warnings.push({
      code: 'RHY-05',
      severity: 'info',
      title: '对话过密',
      message: `对话占 ${Math.round(dialogueRatio * 100)}%，场景与动作容易被对白吞掉；补一两句环境或身体反应。`,
    })
  }
  if (repeats.length > 0) {
    const total = repeats.reduce((sum, item) => sum + item.count, 0)
    score -= Math.min(15, total * 2)
    warnings.push({
      code: 'RHY-06',
      severity: repeats[0]!.count >= 5 ? 'warn' : 'info',
      title: '重复短语',
      message: `检测到 ${repeats.length} 组重复短语，最高「${repeats[0]!.phrase}」出现 ${repeats[0]!.count} 次；换说法或删掉重复动作。`,
      evidence: repeats[0]!.example,
    })
  }
  if (tics.length > 0) {
    score -= Math.min(15, tics.length * 3)
    warnings.push({
      code: 'RHY-07',
      severity: 'info',
      title: '口水词偏多',
      message: `${tics.length} 个习惯词超过阈值：${tics
        .slice(0, 4)
        .map((item) => `${item.word}×${item.count}`)
        .join('、')}。`,
    })
  }
  const lastParagraph = lastContentParagraph(paragraphs)
  if (hookLooksWeak(lastParagraph)) {
    score -= 4
    warnings.push({
      code: 'RHY-08',
      severity: 'info',
      title: '章末钩子偏弱',
      message: '最后一段较短且没有疑问、转折或未决动作；连载章末建议留一个必须翻页的问题。',
      evidence: truncate(lastParagraph),
    })
  }
  const normalizedScore = Math.max(0, Math.min(100, score))
  const label =
    normalizedScore >= 85
      ? '节奏稳'
      : normalizedScore >= 70
        ? '可读'
        : normalizedScore >= 55
          ? '需打磨'
          : '风险'
  const summary =
    warnings.length === 0
      ? `${normalizedScore} 分 · ${label}；句长、段落、对话与重复度都在舒适区。`
      : `${normalizedScore} 分 · ${label}；${warnings.length} 条提示，优先处理 ${
          warnings.find((warning) => warning.severity !== 'info')?.title ?? warnings[0]!.title
        }。`
  return {
    inputChars: rawText.length,
    truncated,
    chars,
    paragraphs: paragraphs.length,
    sentences: sentences.length,
    dialogueChars: dialogue,
    dialogueRatio,
    readingSeconds: Math.round((chars / 400) * 60),
    sentence: sentenceStats,
    paragraph: paragraphStats,
    repeats,
    tics,
    warnings,
    score: normalizedScore,
    label,
    summary,
  }
}

/* ------------------------------------------------------------------ */
/* 插件贡献点                                                          */
/* ------------------------------------------------------------------ */

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

function gateThreshold(config: ProseRadarConfig, base: number): number {
  return Math.max(2, Math.round(base * SENSITIVITY_FACTOR[config.sensitivity]))
}

export function buildProseRadarGate(rawConfig: unknown = {}) {
  const config = readConfig(rawConfig)
  const rules: GateRuleLike[] = []
  if (config.gateEnabled) {
    rules.push(
      {
        code: 'PHR-01',
        pattern: '突然',
        message: '“突然”使用过多，转折显得机械',
        // 插件门控只能做绝对次数；阈值刻意保守，密度判断由 prose.radar 页面负责。
        minMatches: gateThreshold(config, 8),
        severity: 'advisory',
      },
      {
        code: 'PHR-02',
        pattern: '缓缓|微微|淡淡|轻轻',
        message: '轻柔类副词密度偏高，动作缺少差异',
        minMatches: gateThreshold(config, 12),
        severity: 'advisory',
      },
      {
        code: 'PHR-03',
        pattern: '仿佛|宛如|好似',
        message: '比喻词重复偏多，意象容易同质化',
        minMatches: gateThreshold(config, 10),
        severity: 'advisory',
      },
      {
        code: 'PHR-04',
        pattern: '深吸一口气|嘴角勾起|眼神复杂|心中一凛|心中一惊|不由自主地|下意识地',
        message: '套路化身体反应反复出现',
        minMatches: gateThreshold(config, 5),
        severity: 'advisory',
      },
      {
        code: 'PHR-05',
        pattern: '值得注意的是|综上所述|总而言之|不难看出|由此可见|换句话说',
        message: '叙述中出现总结式套话',
        minMatches: gateThreshold(config, 2),
        severity: 'advisory',
      },
      {
        code: 'PHR-06',
        pattern: '对于[^。！？\\n]{0,12}来说|在[^。！？\\n]{0,12}的过程中|进行了[^。！？\\n]{0,6}',
        message: '翻译腔句式偏多',
        minMatches: gateThreshold(config, 5),
        severity: 'advisory',
      },
    )
    // 插件门控对正则总长有 500 字符上限；超长规则会被整条跳过。
    // 这里按转义后的长度累计，保证关注词再多也不会生成一条静默失效的规则。
    if (config.extraPhrases.length > 0) {
      const parts: string[] = []
      let length = 0
      for (const phrase of config.extraPhrases) {
        const escaped = escapeRegExp(phrase)
        if (length + escaped.length + 1 > 400) break
        parts.push(escaped)
        length += escaped.length + 1
      }
      if (parts.length > 0) {
        rules.push({
          code: 'PHR-07',
          pattern: parts.join('|'),
          message: '命中作者关注词',
          minMatches: 1,
          severity: 'advisory',
        })
      }
    }
  }
  return {
    config,
    gate: defineGate({
      id: 'XG-prose-radar',
      title: '文风雷达附加检查',
      severity: 'advisory',
      order: 120,
      appliesTo: ['P3', 'P5'],
      rules,
    }),
  }
}

export function buildProseRadarTool(rawConfig: unknown = {}) {
  const config = readConfig(rawConfig)
  return defineTool({
    name: 'prose.radar',
    title: '文风雷达',
    description:
      '在不调用模型的情况下分析章节句长、段落、对话占比、重复短语、口水词与章末钩子，返回 0–100 节奏分与可执行建议。',
    scopes: ['text:read'],
    idempotent: true,
    validate(args: unknown): boolean {
      if (!args || typeof args !== 'object' || Array.isArray(args)) return false
      const text = (args as { text?: unknown }).text
      return typeof text === 'string' && text.length > 0 && text.length <= config.maxChars
    },
    async handler(args: unknown): Promise<ToolResult<ProseRadarResult>> {
      const text = (args as ProseRadarInput).text
      const result = analyzeProse(text, config)
      return {
        ok: true,
        value: result,
        render: result.truncated ? `${result.summary}（输入超长，已截断分析）` : result.summary,
        meta: { total: result.warnings.length, truncated: result.truncated },
      }
    },
  })
}

export const proseRadarGate = buildProseRadarGate().gate
export const proseRadarTool = buildProseRadarTool()

export default definePlugin({
  id: 'ink-plugin-prose-radar',
  name: '文风雷达',
  version: '0.1.0',
  kinds: ['tool', 'gate', 'ui'],
  apply(ctx: PluginContext, rawConfig?: unknown) {
    const config = readConfig(rawConfig)
    const { gate } = buildProseRadarGate(rawConfig)
    const tool = buildProseRadarTool(rawConfig)
    if (config.gateEnabled) ctx.registerGate(gate)
    ctx.registerTool(tool)
    const scope = {
      panel: 'prose-radar',
      tool: 'prose.radar',
      gate: 'XG-prose-radar',
      maxChars: config.maxChars,
      topRepeats: config.topRepeats,
      sensitivity: config.sensitivity,
      gateEnabled: config.gateEnabled,
      categories: '句长、段落、对话、重复、口水词、章末钩子',
      mode: 'deterministic',
    }
    ctx.registerUi('quality.column', {
      id: 'prose-radar-quality',
      title: '文风雷达',
      description: '句长/段落/对话/重复/口水词；不调用模型的文风体检。',
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'prose-radar-view',
      title: '文风雷达',
      description: '读取本章或粘贴文本，检查句长、段落、对话占比、重复短语与章末钩子。',
      kind: 'page',
      data: scope,
    })
    ctx.log(
      `prose radar registered: tool=${tool.name} gate=${gate.id} sensitivity=${config.sensitivity} gateEnabled=${config.gateEnabled}`,
    )
  },
})
