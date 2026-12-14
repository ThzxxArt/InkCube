import { countChars } from '@inkcube/domain'

/**
 * 人味体检：把“AI 味 / 文青病 / 翻译腔”拆成可复核的文本信号。
 *
 * 它不是门控，也不替代 P4 评审。它的用途是给执笔和评审一份具体的
 * “哪里可能不对”的清单：翻译腔结构、AI 套话、空泛大词、句长过于均匀、
 * 对白过于完整书面、解释性总结、破折号/“了”字结尾密度。
 *
 * 关键原则：单项数字不等于 AI 味。一个比喻、一个破折号、一句短句都可能是
 * 人味；只有结合上下文、能引用具体段落并说明读者感受时，才可作为评审证据。
 */

export type HumanTextureHitKind =
  'translationese' | 'ai-cliche' | 'abstract' | 'summary' | 'contrast'

export interface HumanTextureHit {
  kind: HumanTextureHitKind
  label: string
  quote: string
  index: number
  advice: string
}

export interface HumanTextureCounts {
  translationese: number
  aiCliche: number
  abstract: number
  summary: number
  contrast: number
  emDash: number
  leEndingStreak: number
}

export interface HumanTextureAudit {
  chars: number
  sentenceCount: number
  paragraphCount: number
  avgSentenceLen: number
  sentenceLengthCv: number
  dialogueRatio: number
  shortDialogueRatio: number
  abstractDensity: number
  metaphorDensity: number
  counts: HumanTextureCounts
  hits: HumanTextureHit[]
  signals: string[]
}

interface PatternRule {
  kind: HumanTextureHitKind
  label: string
  source: string
  advice: string
}

const PATTERN_RULES: readonly PatternRule[] = [
  {
    kind: 'translationese',
    label: '对于……来说',
    source: '对于[^。！？\\n]{1,20}来说',
    advice: '改成“他对这件事……”的中文语序，或直接写人的反应。',
  },
  {
    kind: 'translationese',
    label: '使得',
    source: '使得',
    advice: '改成“弄得 / 让 / 结果”，多数时候直接删掉。',
  },
  {
    kind: 'translationese',
    label: '进行了一个……动作',
    source: '进行(?:了)?(?:一个|一次)?[^。！？\\n]{0,12}(?:动作|行为|操作)',
    advice: '直接写动作本身，不要写“进行了……”。',
  },
  {
    kind: 'translationese',
    label: '与此同时',
    source: '与此同时',
    advice: '真实转场用单独一行「……」；同一场景内直接接下一句。',
  },
  {
    kind: 'translationese',
    label: '当……的时候',
    source: '当[^。！？\\n]{1,24}的时候',
    advice: '改成“……时”或直接按动作顺序写。',
  },
  {
    kind: 'translationese',
    label: '在……的过程中',
    source: '在[^。！？\\n]{1,24}的(?:过程|时候)中',
    advice: '删掉过程壳，直接写发生的事。',
  },
  {
    kind: 'translationese',
    label: '被……所……',
    source: '被[^。！？\\n]{1,16}所[^。！？\\n]{1,8}',
    advice: '改成主动句，或直接说结果。',
  },
  {
    kind: 'translationese',
    label: '一种……的感觉',
    source: '(?:一种|一股)[^。！？\\n]{0,12}(?:感觉|情绪|力量|氛围)',
    advice: '把感觉落到动作、身体反应或具体物件上。',
  },
]

const AI_CLICHE: ReadonlyArray<{ phrase: string; advice: string }> = [
  { phrase: '心中涌起', advice: '写他手上的动作或身体反应，不写“心中涌起”。' },
  { phrase: '难以言喻', advice: '说不出就写他说了什么、没说什么。' },
  { phrase: '五味杂陈', advice: '把味道/情绪拆成具体细节。' },
  { phrase: '嘴角勾起', advice: '写笑意有没有到眼睛，或直接写下一句台词。' },
  { phrase: '眼底闪过', advice: '写视线落在哪、停了多久。' },
  { phrase: '空气仿佛凝固', advice: '写谁先打破沉默、谁没接话。' },
  { phrase: '时间仿佛静止', advice: '写具体动作和等待的时长。' },
  { phrase: '落针可闻', advice: '写一个具体的声音，或直接写沉默里谁动了。' },
  { phrase: '命运的齿轮', advice: '删掉宿命总结，写眼前的选择与代价。' },
  { phrase: '无声地诉说', advice: '物件不会诉说；写它怎么碍事、怎么被使用。' },
  { phrase: '泛起涟漪', advice: '写水面/关系里具体发生了什么。' },
  { phrase: '灵魂深处', advice: '写身体、记忆或当下反应，不写灵魂。' },
  { phrase: '时代的洪流', advice: '写具体政策、账单、工作或街上的变化。' },
  { phrase: '岁月的长河', advice: '写具体年份、旧物或人的变化。' },
  { phrase: '生活的重担', advice: '写房租、药费、通勤、谁在等钱。' },
  { phrase: '成年人的世界', advice: '删掉总结句，写这个人今天必须做的选择。' },
  { phrase: '仿佛在诉说着', advice: '删掉拟人总结，写物件的实际状态。' },
  { phrase: '见证着这一切', advice: '删掉“见证”，写谁看见了什么。' },
  { phrase: '诠释着', advice: '删掉解释，写动作和结果。' },
  { phrase: '交织成一幅', advice: '删掉画卷式总结，写具体画面。' },
  { phrase: '一抹苦涩', advice: '写他嘴里/手上的具体感觉。' },
  { phrase: '一丝不易察觉', advice: '要么让读者看见，要么不写。' },
  { phrase: '嘴角泛起', advice: '写笑的原因和对方的反应。' },
  { phrase: '眸光微闪', advice: '写他看哪里、做了什么。' },
  { phrase: '神色莫名', advice: '写可观察的表情/动作，不写“莫名”。' },
  { phrase: '意味深长地', advice: '写他说了什么、停顿在哪。' },
]

const ABSTRACT_WORDS = [
  '命运',
  '宿命',
  '孤独',
  '灵魂',
  '救赎',
  '深渊',
  '虚无',
  '时代',
  '人性',
  '红尘',
  '沧桑',
  '薄凉',
  '岁月',
  '光阴',
  '流年',
  '执念',
  '众生',
  '悲欢',
  '浮沉',
  '缱绻',
  '旖旎',
  '荒芜',
  '破碎感',
  '诗意',
  '远方',
] as const

const SUMMARY_PATTERNS: ReadonlyArray<{ label: string; source: string; advice: string }> = [
  {
    label: '这意味着',
    source: '(?:这|那)(?:意味着|说明|代表着)',
    advice: '删掉解释，让读者从事实自己得出结论。',
  },
  { label: '换句话说', source: '换句话说', advice: '删掉换句话解释；前一句已经说过了。' },
  {
    label: '拟人化诉说',
    source: '(?:仿佛|似乎|好像)在(?:诉说|告诉|见证)',
    advice: '写物件的实际状态或人的动作。',
  },
  {
    label: '无声见证',
    source: '无声地(?:诉说|见证|诠释)',
    advice: '删掉拟人总结，写谁看见了什么。',
  },
  { label: '见证/诠释', source: '(?:见证|诠释)着', advice: '删掉解释性动词，写具体事件。' },
]

const CONTRAST_PATTERN = {
  label: '不是……而是……',
  source: '不是[^。！？\\n]{2,30}而是',
  advice: '改成直接陈述；不要让叙述者替人物做解释。',
}

const METAPHOR_MARKERS = ['仿佛', '如同', '宛如', '犹如', '好似', '恰似', '似的', '像'] as const

const QUOTE_PATTERN = /[“"「](.*?)[”"」]/gu

function bodyOf(text: string): string {
  return text
    .split('\n')
    .filter((line) => !line.startsWith('# '))
    .join('\n')
}

function sentencesOf(text: string): string[] {
  return bodyOf(text)
    .split(/[。！？!?]/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
}

function paragraphsOf(text: string): string[] {
  return text
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0 && !paragraph.startsWith('# '))
}

function occurrences(text: string, word: string): number {
  let count = 0
  let cursor = 0
  while (cursor < text.length) {
    const index = text.indexOf(word, cursor)
    if (index < 0) break
    count += 1
    cursor = index + word.length
  }
  return count
}

function clip(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 10)
  const end = Math.min(text.length, index + length + 10)
  return text.slice(start, end).replace(/\s+/gu, ' ').trim()
}

function pushHit(
  hits: HumanTextureHit[],
  seen: Set<string>,
  text: string,
  hit: Omit<HumanTextureHit, 'quote'>,
): void {
  const key = `${hit.kind}:${hit.label}:${hit.index}`
  if (seen.has(key)) return
  seen.add(key)
  hits.push({ ...hit, quote: clip(text, hit.index, hit.label.length) })
}

function collectPatterns(
  text: string,
  rules: ReadonlyArray<{
    kind: HumanTextureHitKind
    label: string
    source: string
    advice: string
  }>,
  hits: HumanTextureHit[],
  seen: Set<string>,
): void {
  for (const rule of rules) {
    const regex = new RegExp(rule.source, 'gu')
    for (const match of text.matchAll(regex)) {
      const index = match.index ?? 0
      pushHit(hits, seen, text, {
        kind: rule.kind,
        label: rule.label,
        index,
        advice: rule.advice,
      })
    }
  }
}

function collectPhrases(
  text: string,
  phrases: ReadonlyArray<{ phrase: string; advice: string }>,
  hits: HumanTextureHit[],
  seen: Set<string>,
): void {
  for (const item of phrases) {
    let cursor = 0
    while (cursor < text.length) {
      const index = text.indexOf(item.phrase, cursor)
      if (index < 0) break
      pushHit(hits, seen, text, {
        kind: 'ai-cliche',
        label: item.phrase,
        index,
        advice: item.advice,
      })
      cursor = index + item.phrase.length
    }
  }
}

function collectAbstractWords(text: string, hits: HumanTextureHit[], seen: Set<string>): number {
  let count = 0
  for (const word of ABSTRACT_WORDS) {
    let cursor = 0
    while (cursor < text.length) {
      const index = text.indexOf(word, cursor)
      if (index < 0) break
      count += 1
      pushHit(hits, seen, text, {
        kind: 'abstract',
        label: word,
        index,
        advice: '把大词换成具体的人、事、钱、时间、身体反应或选择。',
      })
      cursor = index + word.length
    }
  }
  return count
}

function sentenceLengthStats(sentences: string[]): { mean: number; cv: number } {
  if (sentences.length === 0) return { mean: 0, cv: 0 }
  const lengths = sentences.map((sentence) => countChars(sentence))
  const mean = lengths.reduce((sum, value) => sum + value, 0) / lengths.length
  if (mean === 0) return { mean: 0, cv: 0 }
  const variance = lengths.reduce((sum, value) => sum + (value - mean) ** 2, 0) / lengths.length
  return { mean, cv: Math.sqrt(variance) / mean }
}

function dialogueStats(text: string): {
  ratio: number
  shortRatio: number
  segments: number
} {
  const chars = countChars(text)
  const segments = [...text.matchAll(QUOTE_PATTERN)].map((match) => match[1] ?? '')
  if (chars === 0 || segments.length === 0) {
    return { ratio: 0, shortRatio: 0, segments: segments.length }
  }
  const quoted = segments.reduce((sum, segment) => sum + countChars(segment), 0)
  const short = segments.filter((segment) => countChars(segment) <= 12).length
  return {
    ratio: quoted / chars,
    shortRatio: short / segments.length,
    segments: segments.length,
  }
}

function leEndingStreak(text: string): number {
  const narration = text.replace(/[“"「][^”"」]*[”"」]/gu, '')
  let streak = 0
  let max = 0
  for (const sentence of narration.split(/[。！？!?]/u)) {
    const value = sentence.trim()
    if (!value) continue
    if (value.endsWith('了')) {
      streak += 1
      max = Math.max(max, streak)
    } else {
      streak = 0
    }
  }
  return max
}

export function auditHumanTexture(text: string): HumanTextureAudit {
  const body = bodyOf(text)
  // 对话内的破折号、打断与“不是……而是……”是角色语言特征，N-30/N-32 明确
  // 豁免；体检统计“叙述层”时先剥离引号内容，避免把人物口头禅当成作者毛病。
  const narration = body.replace(new RegExp(QUOTE_PATTERN.source, QUOTE_PATTERN.flags), '')
  const chars = countChars(body)
  const sentences = sentencesOf(text)
  const paragraphs = paragraphsOf(text)
  const { mean, cv } = sentenceLengthStats(sentences)
  const dialogue = dialogueStats(body)
  const hits: HumanTextureHit[] = []
  const seen = new Set<string>()

  collectPatterns(body, PATTERN_RULES, hits, seen)
  collectPhrases(body, AI_CLICHE, hits, seen)
  const abstractCount = collectAbstractWords(body, hits, seen)
  collectPatterns(
    body,
    SUMMARY_PATTERNS.map((item) => ({ ...item, kind: 'summary' as const })),
    hits,
    seen,
  )
  collectPatterns(narration, [{ ...CONTRAST_PATTERN, kind: 'contrast' as const }], hits, seen)

  const counts: HumanTextureCounts = {
    translationese: hits.filter((hit) => hit.kind === 'translationese').length,
    aiCliche: hits.filter((hit) => hit.kind === 'ai-cliche').length,
    abstract: abstractCount,
    summary: hits.filter((hit) => hit.kind === 'summary').length,
    contrast: hits.filter((hit) => hit.kind === 'contrast').length,
    emDash: occurrences(narration, '——'),
    leEndingStreak: leEndingStreak(body),
  }

  const abstractDensity = chars === 0 ? 0 : (abstractCount / chars) * 1000
  const metaphorCount = METAPHOR_MARKERS.reduce((sum, marker) => sum + occurrences(body, marker), 0)
  const metaphorDensity = chars === 0 ? 0 : (metaphorCount / chars) * 1000

  const signals: string[] = []
  if (counts.translationese > 0) {
    signals.push(`翻译腔/公文腔 ${counts.translationese} 处，优先改成中文口语语序。`)
  }
  if (counts.aiCliche >= 2) {
    signals.push(`AI/文青套话 ${counts.aiCliche} 处，检查是否在替读者总结情绪。`)
  }
  if (abstractDensity > 6) {
    signals.push(`空泛大词 ${abstractDensity.toFixed(1)}/千字，偏高；大词要落到具体人事。`)
  }
  if (metaphorDensity > 8) {
    signals.push(`比喻标记 ${metaphorDensity.toFixed(1)}/千字，偏密；检查是否每个动作都在配比喻。`)
  }
  if (sentences.length >= 10 && cv > 0 && cv < 0.22) {
    signals.push(`句长变异系数 ${cv.toFixed(2)}，句长过于均匀，读起来容易像模板。`)
  }
  if (dialogue.segments >= 3 && dialogue.ratio > 0.08 && dialogue.shortRatio < 0.12) {
    signals.push('对白偏长、偏完整，缺少停顿/抢话/答非所问的生活毛边。')
  }
  if (counts.contrast > 0) {
    signals.push('存在“不是……而是……”解释句式，建议改成直接陈述。')
  }
  if (counts.leEndingStreak >= 3) {
    signals.push(`叙述层连续 ${counts.leEndingStreak} 句以“了”结尾，节奏偏拖。`)
  }
  if (counts.emDash > 4) {
    signals.push(`叙述层破折号 ${counts.emDash} 处，偏多；能断句就断句。`)
  }
  if (chars >= 800 && dialogue.ratio < 0.06) {
    signals.push('几乎无对白；若本章不是纯动作/独处场景，人物关系会显得空。')
  }

  return {
    chars,
    sentenceCount: sentences.length,
    paragraphCount: paragraphs.length,
    avgSentenceLen: mean,
    sentenceLengthCv: cv,
    dialogueRatio: dialogue.ratio,
    shortDialogueRatio: dialogue.shortRatio,
    abstractDensity,
    metaphorDensity,
    counts,
    hits: hits.sort((left, right) => left.index - right.index).slice(0, 24),
    signals,
  }
}

function groupHitLabels(hits: HumanTextureHit[], kind: HumanTextureHitKind): string[] {
  const labels: string[] = []
  for (const hit of hits.filter((item) => item.kind === kind)) {
    if (labels.length >= 3) break
    const label = `「${hit.quote}」`
    if (!labels.includes(label)) labels.push(label)
  }
  return labels
}

/**
 * 给 prompt 用的紧凑文本。强调“只作参考，不是门控结论”，避免模型把体检
 * 数字当成新的评分表，机械地把所有比喻/短句/口语都删掉。
 */
export function formatHumanTextureAudit(audit: HumanTextureAudit): string {
  const lines = [
    '以下是人味体检的确定性统计，只作参考，不是门控结论：',
    `- 规模：${audit.chars} 字 / ${audit.sentenceCount} 句 / ${audit.paragraphCount} 段；平均句长 ${audit.avgSentenceLen.toFixed(1)} 字；句长变异系数 ${audit.sentenceLengthCv.toFixed(2)}（低于 0.22 表示过于均匀）。`,
    `- 对话占比 ${(audit.dialogueRatio * 100).toFixed(1)}%；短对白占比 ${(audit.shortDialogueRatio * 100).toFixed(1)}%。`,
    `- 空泛大词 ${audit.abstractDensity.toFixed(1)}/千字；比喻标记 ${audit.metaphorDensity.toFixed(1)}/千字；叙述层破折号 ${audit.counts.emDash} 处；连续“了”结尾 ${audit.counts.leEndingStreak} 句。`,
  ]
  const translationese = groupHitLabels(audit.hits, 'translationese')
  if (translationese.length > 0) {
    lines.push(`- 翻译腔命中：${translationese.join('；')}。`)
  }
  const cliche = groupHitLabels(audit.hits, 'ai-cliche')
  if (cliche.length > 0) {
    lines.push(`- AI/文青套话：${cliche.join('；')}。`)
  }
  const abstract = groupHitLabels(audit.hits, 'abstract')
  if (abstract.length > 0) {
    lines.push(`- 空泛大词：${abstract.join('；')}。`)
  }
  const summary = groupHitLabels(audit.hits, 'summary')
  if (summary.length > 0) {
    lines.push(`- 解释性总结：${summary.join('；')}。`)
  }
  const contrast = groupHitLabels(audit.hits, 'contrast')
  if (contrast.length > 0) {
    lines.push(`- 解释句式：${contrast.join('；')}。`)
  }
  if (audit.signals.length > 0) {
    lines.push(`- 需要结合正文核对：${audit.signals.join(' ')}`)
  } else {
    lines.push('- 未发现明显人味风险信号；不要为了显得严格硬找问题。')
  }
  lines.push(
    '判断提醒：单项数字不等于 AI 味。必须引用具体段落，判断它是否让读者感到文本在套模板、作者在替人物表演，或人物不在场；不要机械删除比喻、短句、口语和方言。',
  )
  return lines.join('\n')
}

/** 供测试/脚本使用的单个信号查询；门控不直接消费。 */
export function hasHumanTextureRisk(text: string): boolean {
  const audit = auditHumanTexture(text)
  return (
    audit.counts.translationese > 0 ||
    audit.counts.aiCliche >= 2 ||
    audit.abstractDensity > 6 ||
    audit.metaphorDensity > 8
  )
}
