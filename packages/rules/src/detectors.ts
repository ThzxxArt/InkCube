import type { GateSeverity, Platform, StylePackId } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import { activeRulepack, type RulepackRuntime } from './rulepack-runtime.js'

export interface LedgerEntitySnapshot {
  name: string
  kind?: string
  aliases?: string[]
  status?: string
  locked?: Record<string, string>
}

export interface LedgerSnapshot {
  entities?: LedgerEntitySnapshot[]
  foreshadows?: Array<{
    code: string
    state: string
    plantedChapter: number
    plannedPayoff?: number
    title?: string
  }>
  timeline?: Array<{
    chapterNo: number
    storyTime: string
    location?: string
    cast?: string[]
  }>
  items?: Array<{ name: string; owner?: string; state: string; chapterNo?: number }>
  powers?: Array<{ owner: string; name: string; level?: string }>
  factions?: Array<{ a: string; b: string; relation: string; since: number }>
  addresses?: Array<{ from: string; to: string; term: string }>
  taboos?: Array<{ rule: string }>
}

export interface ChapterPlanSnapshot {
  beats?: Array<{ goal: string; obstacle: string; turn: string }>
  pov?: string
  goal?: string
  obstacle?: string
  hook?: string
}

export interface DetectionContext {
  chapterNo?: number
  quotes?: 'ascii' | 'curly'
  platform?: Platform
  stylePack?: StylePackId
  /** 运行时从 resources/styles/<id>.yaml 加载；缺失时才回退内置表。 */
  styleTargets?: Record<string, [number, number]>
  wordsMin?: number
  wordsMax?: number
  paragraphMax?: number
  plan?: ChapterPlanSnapshot
  ledger?: LedgerSnapshot
  prevChapterText?: string
  rounds?: number
  /** 已加载的规则包运行时；缺省时按 platform 使用全局配置根。 */
  rulepack?: RulepackRuntime
}

export interface DetectionFinding {
  code: string
  severity: GateSeverity
  message: string
  quote?: string
}

const AI_PHRASES = ['作为AI', '作为 AI', '以下是', '希望对你有所帮助']
const SUMMARY_PHRASES = ['综上所述', '总而言之', '总的来说']
const CONFLICT_WORDS = [
  '但是',
  '却',
  '拦住',
  '阻止',
  '威胁',
  '冲突',
  '对抗',
  '拒绝',
  '争夺',
  '追杀',
  '逼',
  '不能',
  '不敢',
  '不让',
  '不许',
  '不准',
  '禁止',
  '拦',
  '挡',
  '逼问',
]
const GOAL_WORDS = ['想要', '必须', '决定', '目标', '为了', '要拿', '要救', '要查', '打算']
const HOOK_WORDS = ['？', '?', '忽然', '竟然', '没想到', '就在这时', '秘密', '真相', '却', '但']
const COINCIDENCE_WORDS = ['恰好', '正好', '碰巧', '突然出现', '刚好']
const EMOTION_WORDS = ['怒', '喜', '悲', '惧', '惊', '急', '恨', '笑', '哭', '颤', '冷', '暖']
const SENSORY_WORDS: Record<string, string[]> = {
  vision: ['看', '望', '光', '影', '色', '雾'],
  hearing: ['听', '声', '响', '静', '噪'],
  smell: ['闻', '香', '臭', '气味'],
  touch: ['摸', '触', '冷', '热', '痛'],
  motion: ['跑', '冲', '退', '转身', '扑'],
}
const CLICHE = ['心中一紧', '瞳孔一缩', '倒吸一口凉气', '嘴角勾起一抹弧度', '不由得一愣']
const ADVERBS = ['非常', '十分', '极其', '十分地', '特别', '格外']
const TRANSLATIONESE = ['使得', '进行了一个', '对于', '来说', '与此同时']
const CONNECTORS = ['然后', '接着', '于是']
const SENSITIVE = ['政治', '色情', '赌博', '毒品', '自杀']
const PLATFORM_WORDS = ['政治', '色情', '赌博', '毒品']
const BRANDS = ['苹果', '华为', '可口可乐', '耐克', '特斯拉']

function runtimeFor(context: DetectionContext): RulepackRuntime | null {
  return context.rulepack ?? activeRulepack(context.platform)
}
const REAL_PLACES = ['北京', '上海', '纽约', '东京']
const TYPOS = ['的地得', '在再', '做作', '象像']

const STYLE_TARGETS: Partial<Record<StylePackId, Record<string, [number, number]>>> = {
  'cold-suspense': {
    'R-S-01': [18, 26],
    'R-S-02': [0.18, 0.28],
    'R-S-03': [2, 6],
    'R-S-04': [3, 7],
    'R-S-07': [0.25, 0.4],
    'R-S-08': [60, 110],
  },
  'hot-xuanhuan': {
    'R-S-01': [20, 30],
    'R-S-02': [0.12, 0.22],
    'R-S-03': [4, 10],
    'R-S-04': [5, 10],
    'R-S-07': [0.3, 0.45],
    'R-S-08': [50, 90],
  },
  'sweet-romance': {
    'R-S-01': [20, 30],
    'R-S-02': [0.3, 0.45],
    'R-S-03': [2, 6],
    'R-S-04': [4, 9],
    'R-S-07': [0.15, 0.3],
    'R-S-08': [40, 80],
  },
  'ancient-elegant': {
    'R-S-01': [14, 24],
    'R-S-02': [0.2, 0.32],
    'R-S-03': [8, 18],
    'R-S-04': [6, 12],
    'R-S-07': [0.1, 0.25],
    'R-S-08': [50, 100],
  },
  'urban-realist': {
    'R-S-01': [16, 26],
    'R-S-02': [0.25, 0.4],
    'R-S-03': [1, 4],
    'R-S-04': [2, 5],
    'R-S-07': [0.2, 0.35],
    'R-S-08': [50, 100],
  },
  'sci-fi-hard': {
    'R-S-01': [22, 34],
    'R-S-02': [0.1, 0.2],
    'R-S-03': [0, 3],
    'R-S-04': [2, 6],
    'R-S-07': [0.1, 0.25],
    'R-S-08': [80, 140],
  },
  'wuxia-classic': {
    'R-S-01': [16, 28],
    'R-S-02': [0.15, 0.28],
    'R-S-03': [6, 14],
    'R-S-04': [4, 9],
    'R-S-07': [0.2, 0.38],
    'R-S-08': [60, 110],
  },
  'light-comedy': {
    'R-S-01': [18, 28],
    'R-S-02': [0.35, 0.5],
    'R-S-03': [2, 6],
    'R-S-04': [3, 7],
    'R-S-07': [0.15, 0.3],
    'R-S-08': [30, 70],
  },
}

const SEVERITY: Record<string, GateSeverity> = {
  'R-F-01': 'blocking',
  'R-F-02': 'blocking',
  'R-F-03': 'blocking',
  'R-F-04': 'advisory',
  'R-F-05': 'blocking',
  'R-F-06': 'advisory',
  'R-F-07': 'blocking',
  'R-F-08': 'blocking',
  'R-F-09': 'advisory',
  'R-F-10': 'blocking',
  'R-F-11': 'advisory',
  'R-F-12': 'advisory',
  'R-L-01': 'blocking',
  'R-L-02': 'blocking',
  'R-L-03': 'advisory',
  'R-L-04': 'advisory',
  'R-L-05': 'advisory',
  'R-L-06': 'advisory',
  'R-L-07': 'advisory',
  'R-L-08': 'advisory',
  'R-L-09': 'advisory',
  'R-L-10': 'advisory',
  'R-L-11': 'blocking',
  'R-L-12': 'advisory',
  'R-L-13': 'advisory',
  'R-L-14': 'advisory',
  'R-P-01': 'blocking',
  'R-P-02': 'blocking',
  'R-P-03': 'blocking',
  'R-P-04': 'blocking',
  'R-P-05': 'blocking',
  'R-P-06': 'advisory',
  'R-P-07': 'advisory',
  'R-P-08': 'blocking',
  'R-P-09': 'advisory',
  'R-P-10': 'advisory',
  'R-P-11': 'blocking',
  'R-P-12': 'advisory',
  'R-C-01': 'advisory',
  'R-C-02': 'blocking',
  'R-C-03': 'blocking',
  'R-C-04': 'blocking',
  'R-C-05': 'blocking',
  'R-C-06': 'blocking',
  'R-C-07': 'blocking',
  'R-C-08': 'advisory',
  'R-C-09': 'advisory',
  'R-C-10': 'blocking',
  'R-C-11': 'blocking',
  'R-C-12': 'advisory',
  'R-X-01': 'blocking',
  'R-X-02': 'blocking',
  'R-X-03': 'blocking',
  'R-X-04': 'advisory',
  'R-X-05': 'advisory',
  'R-X-06': 'blocking',
  'R-X-07': 'advisory',
  'R-X-08': 'advisory',
  'R-X-09': 'advisory',
  'R-S-01': 'advisory',
  'R-S-02': 'advisory',
  'R-S-03': 'advisory',
  'R-S-04': 'advisory',
  'R-S-05': 'advisory',
  'R-S-06': 'advisory',
  'R-S-07': 'advisory',
  'R-S-08': 'advisory',
}

function finding(code: string, message: string, quote?: string): DetectionFinding {
  return { code, severity: SEVERITY[code] ?? 'advisory', message, quote }
}

function sentences(text: string): string[] {
  return bodyOf(text)
    .split(/[。！？!?]/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
}

function bodyOf(text: string): string {
  return text
    .split('\n')
    .filter((line) => !line.startsWith('# '))
    .join('\n')
}

const SCENE_SEPARATOR = /^(?:……|\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)$/u

function isSceneSeparator(paragraph: string): boolean {
  return SCENE_SEPARATOR.test(paragraph.trim())
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(
      (paragraph) =>
        paragraph.length > 0 && !paragraph.startsWith('# ') && !isSceneSeparator(paragraph),
    )
}

function occurrences(text: string, word: string): number {
  return text.split(word).length - 1
}

function ratio(text: string, word: string): number {
  const chars = countChars(text)
  return chars === 0 ? 0 : occurrences(text, word) / (chars / 1000)
}

function detectFormat(text: string, _context: DetectionContext): DetectionFinding[] {
  const out: DetectionFinding[] = []
  const firstLine =
    text
      .split('\n')
      .find((line) => line.trim())
      ?.trim() ?? ''
  const body = text.replace(/^# 第\d+章[^\n]*\n?/u, '')
  if (
    /((?<!\*)\*\*(?!\*)|(?<!_)__(?!_)|```|^\s*[-+*]\s|^\s*\d+[.)]\s|^\s*>|^\s*#{1,6}\s|^\s*(?:\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)\s*$|`|!\[[^\]]*\]\(|\[[^\]]+\]\(|^\s*\|)/mu.test(
      body,
    )
  )
    out.push(finding('R-F-01', 'Markdown 残留'))
  if (/<[a-zA-Z/][^>]*>|&[a-z]+;/u.test(text)) out.push(finding('R-F-02', 'HTML 标签/实体'))
  if (text.includes('"') && (text.includes('“') || text.includes('”'))) {
    out.push(finding('R-F-03', '直/弯引号混用'))
  }
  if (/[\u4e00-\u9fff][,.?!:;][\u4e00-\u9fff]/u.test(text)) {
    out.push(finding('R-F-04', '中文语境半角标点'))
  }
  if (/\.{3,}|(?<!—)—(?!—)|(?<!-)--(?!-)/u.test(text)) {
    out.push(finding('R-F-05', '省略号/破折号不合规'))
  }
  if (/^[ \t]+/m.test(text)) out.push(finding('R-F-06', '段首空格/制表符'))
  if (/\n{3,}/u.test(text)) out.push(finding('R-F-07', '连续空行 > 2'))
  if (!/^# 第[0-9]+章\s+.+/u.test(firstLine)) {
    out.push(finding('R-F-08', '章节标题不合规'))
  }
  if (/！！|。。|，，|？？|；；/u.test(text)) out.push(finding('R-F-09', '重复标点'))
  if (!balancedBrackets(text)) out.push(finding('R-F-10', '括号不配对'))
  if (/[０-９]+|\d+万\s+字/u.test(text)) out.push(finding('R-F-11', '数字与单位混排'))
  if (/[\u200B-\u200F\uFEFF]/u.test(text)) out.push(finding('R-F-12', '零宽字符'))
  return out
}

function balancedBrackets(text: string): boolean {
  const pairs: Record<string, string> = { '（': '）', '(': ')', '【': '】', '[': ']' }
  const closers = new Set(Object.values(pairs))
  const stack: string[] = []
  for (const char of text) {
    if (char in pairs) stack.push(char)
    else if (closers.has(char)) {
      const open = stack.pop()
      if (!open || pairs[open] !== char) return false
    }
  }
  return stack.length === 0
}

function detectLanguage(text: string, context: DetectionContext): DetectionFinding[] {
  const out: DetectionFinding[] = []
  const words = sentences(text)
  const runtime = runtimeFor(context)
  const aiPhrases = runtime?.words.aiPhrases.length ? runtime.words.aiPhrases : AI_PHRASES
  const cliche = runtime?.words.cliche.length ? runtime.words.cliche : CLICHE
  if (aiPhrases.some((phrase) => text.includes(phrase))) out.push(finding('R-L-01', 'AI 自述语'))
  if (SUMMARY_PHRASES.some((phrase) => text.slice(-200).includes(phrase))) {
    out.push(finding('R-L-02', '总结式收尾'))
  }
  if (text.includes('首先') && text.includes('其次') && text.includes('最后')) {
    out.push(finding('R-L-03', '三段式套话'))
  }
  if (words.some((sentence) => occurrences(sentence, '的') >= 3)) {
    out.push(finding('R-L-04', '形容堆叠'))
  }
  if (ADVERBS.some((adverb) => ratio(text, adverb) > 3)) out.push(finding('R-L-05', '空泛副词密度'))
  if (['亲自一个人', '第一次初次', '互相彼此'].some((phrase) => text.includes(phrase))) {
    out.push(finding('R-L-06', '同义反复'))
  }
  if (cliche.reduce((sum, phrase) => sum + occurrences(text, phrase), 0) > 2) {
    out.push(finding('R-L-07', '陈词滥调过度'))
  }
  const starts = words.slice(0, 5).map((sentence) => sentence.slice(0, 1))
  if (starts.length === 5 && starts.every((start) => start === starts[0])) {
    out.push(finding('R-L-08', '句式单一'))
  }
  const paragraphMax = context.paragraphMax ?? runtime?.thresholds.paragraphMax ?? 260
  const longParagraph = paragraphs(text).find((paragraph) => countChars(paragraph) > paragraphMax)
  if (longParagraph) out.push(finding('R-L-09', '段落过长', longParagraph.slice(0, 20)))
  if (sixShortParagraphs(text)) out.push(finding('R-L-10', '段落过短刷屏'))
  if (povSwitches(text)) out.push(finding('R-L-11', '视角跳变'))
  if (TYPOS.some((typo) => text.includes(typo))) out.push(finding('R-L-12', '错别字/生造词'))
  if (TRANSLATIONESE.some((phrase) => text.includes(phrase))) out.push(finding('R-L-13', '翻译腔'))
  if (CONNECTORS.some((word) => ratio(text, word) > 5)) out.push(finding('R-L-14', '冗余连接词'))
  return out
}

/**
 * 视角跳变只统计“段落起句人称”在两个以上场景/段落间的反复切换。
 * 正文里出现“我/他/她”本身不是问题：对话与转述都会自然包含。
 */
function povSwitches(text: string): boolean {
  const sequence: Array<'first' | 'third'> = []
  for (const paragraph of paragraphs(text)) {
    const start = paragraph.trimStart()
    if (start.startsWith('我')) sequence.push('first')
    else if (start.startsWith('他') || start.startsWith('她')) sequence.push('third')
  }
  let switches = 0
  for (let index = 1; index < sequence.length; index += 1) {
    if (sequence[index] !== sequence[index - 1]) switches += 1
  }
  const first = sequence.filter((item) => item === 'first').length
  const third = sequence.length - first
  if (first === 0 || third === 0) return false
  // 第一人称章节里“他/她”开头的段落通常是在写其他人物，不是视角切换。
  // 只有两种人称接近均衡、且反复交替时，才判定为视角跳变。
  const dominant = Math.max(first, third) / sequence.length
  return sequence.length >= 4 && switches >= 3 && dominant <= 0.7
}

/**
 * 已销毁物品被“没有/不见/已销毁”等否定句提及时，不应判为复活。
 * 只检查名字附近 6 个字，避免把“钟芯没有出现，但另一件物品还在”误判。
 */
function negatedDestroyedMention(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    `(?:没有|没|无|不见|找不到|未发现|已毁|已销毁|已取走|不在|空).{0,6}${escaped}|${escaped}.{0,6}(?:不在|没有|已毁|已销毁|被毁|被销毁|被取走|没了|化成灰|只剩白灰)`,
    'u',
  ).test(text)
}

function sixShortParagraphs(text: string): boolean {
  let streak = 0
  for (const paragraph of paragraphs(text)) {
    if (countChars(paragraph) < 10) streak += 1
    else streak = 0
    if (streak >= 6) return true
  }
  return false
}

const PLAN_STOP_BIGRAMS = new Set([
  '一个',
  '一些',
  '什么',
  '这个',
  '那个',
  '自己',
  '已经',
  '没有',
  '不能',
  '可以',
  '他们',
  '我们',
  '你们',
  '就是',
  '还是',
  '因为',
  '所以',
  '但是',
  '然后',
  '现在',
  '时候',
  '如果',
  '以及',
  '并且',
  '或者',
  '起来',
  '出来',
  '进去',
  '过来',
  '下去',
  '的时',
  '的人',
  '的事',
  '一种',
])

function normalizePlanText(value: string): string {
  return value.replace(/[\s，。！？、；：""''（）《》【】…—\-·,.!?;:()[\]]/gu, '')
}

/**
 * 章卡短语与正文的匹配。
 *
 * 旧实现只拿前 4 个字做 includes：
 * - “调出对话日志” vs 正文“调取对话日志”会误判；
 * - “断电前，屏幕打出：欢迎回来” vs 正文结尾“欢迎回来”也会误判。
 * 现在优先任意 4 字窗口，其次用去停用词后的双字覆盖率，既保留
 * “必须真的写到章卡内容”的约束，又不会被同义改写误伤。
 */
export function matchesPlanPhrase(text: string, phrase: string): boolean {
  const compactText = normalizePlanText(text)
  const compactPhrase = normalizePlanText(phrase)
  if (!compactPhrase) return false
  if (compactPhrase.length <= 4) return compactText.includes(compactPhrase)
  for (let index = 0; index <= compactPhrase.length - 4; index += 1) {
    if (compactText.includes(compactPhrase.slice(index, index + 4))) return true
  }
  const chars = [...compactPhrase]
  const grams = [
    ...new Set(chars.slice(0, -1).map((char, index) => `${char}${chars[index + 1]}`)),
  ].filter((gram) => !PLAN_STOP_BIGRAMS.has(gram))
  if (grams.length < 2) return compactText.includes(compactPhrase)
  const hits = grams.filter((gram) => compactText.includes(gram)).length
  return hits >= Math.max(2, Math.ceil(grams.length * 0.2))
}

function detectPlot(text: string, context: DetectionContext): DetectionFinding[] {
  const out: DetectionFinding[] = []
  const last = paragraphs(text).at(-1) ?? ''
  const hook = context.plan?.hook?.trim()
  const hasHook =
    (hook && hook.length >= 2 && matchesPlanPhrase(text.slice(-400), hook)) ||
    HOOK_WORDS.some((word) => last.includes(word))
  if (!hasHook) out.push(finding('R-P-01', '章末无钩子'))
  // 场景转场统一用单独一行 ……；旧稿的 *** / --- 仍识别为转场，
  // 但会被 R-F-01 标记为 Markdown 残留。
  const sceneCount = text.split(/\n\s*(?:……|\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)\s*\n/u).length
  if (sceneCount < 2) out.push(finding('R-P-02', '场景数不足'))
  const beats = context.plan?.beats ?? []
  const coveredBeats =
    beats.length === 0
      ? 0
      : beats.filter((beat) =>
          [beat.goal, beat.obstacle, beat.turn].some(
            (item) => item.trim().length > 0 && matchesPlanPhrase(text, item),
          ),
        ).length
  const beatCoverage = beats.length > 0 ? coveredBeats / beats.length : 0
  const beatsCovered = beats.length > 0 && beatCoverage >= 0.8
  // 章卡节拍覆盖 ≥80% 已经证明主线在推进；此时再因“目标句没有逐字出现”
  // 判 R-P-03/R-P-08 会把“改写但推进完整”的正文误杀。
  const goal = context.plan?.goal?.trim()
  const hasGoal =
    (goal && goal.length >= 2 && matchesPlanPhrase(text, goal)) ||
    GOAL_WORDS.some((word) => text.includes(word)) ||
    beatsCovered
  if (!hasGoal) out.push(finding('R-P-03', '主线零推进'))
  const obstacle = context.plan?.obstacle?.trim()
  const hasConflict =
    CONFLICT_WORDS.some((word) => text.includes(word)) ||
    Boolean(obstacle && obstacle.length >= 2 && matchesPlanPhrase(text, obstacle))
  if (!hasConflict) out.push(finding('R-P-04', '冲突缺失'))
  if (beats.length > 0 && !beatsCovered) out.push(finding('R-P-05', '节拍覆盖不足'))
  const dump = paragraphs(text).find(
    (paragraph) =>
      countChars(paragraph) > 300 && !/[“"「]/.test(paragraph) && !/[跑打走冲]/u.test(paragraph),
  )
  if (dump) out.push(finding('R-P-06', '信息倾倒', dump.slice(0, 20)))
  if (COINCIDENCE_WORDS.some((word) => text.includes(word))) out.push(finding('R-P-07', '巧合解围'))
  if (!hasGoal) out.push(finding('R-P-08', '主角目标缺失'))
  if (context.prevChapterText) {
    const similarity = jaccard(text, context.prevChapterText)
    if (similarity > 0.85) out.push(finding('R-P-09', '与近章高度重复'))
  }
  if (emotionVariance(text) < 0.15) out.push(finding('R-P-10', '情绪曲线平坦'))
  const pov = context.plan?.pov
  if (pov && !text.includes(pov)) out.push(finding('R-P-11', '视角人物缺席'))
  const chapter = context.chapterNo ?? 0
  for (const foreshadow of context.ledger?.foreshadows ?? []) {
    const window = foreshadow.plannedPayoff ?? 30
    if (foreshadow.state === 'planted' && chapter - foreshadow.plantedChapter > window) {
      out.push(finding('R-P-12', `伏笔逾期：${foreshadow.code}`))
    }
  }
  return out
}

function jaccard(a: string, b: string): number {
  const grams = (value: string) => {
    const chars = [...bodyOf(value).replace(/\s/gu, '')]
    return new Set(chars.slice(0, -1).map((char, index) => `${char}${chars[index + 1]}`))
  }
  const first = grams(a)
  const second = grams(b)
  let intersection = 0
  for (const gram of first) if (second.has(gram)) intersection += 1
  const union = first.size + second.size - intersection
  return union === 0 ? 0 : intersection / union
}

function emotionVariance(text: string): number {
  const values = paragraphs(text).map((paragraph) => {
    const chars = countChars(paragraph)
    return chars === 0
      ? 0
      : EMOTION_WORDS.reduce((sum, word) => sum + occurrences(paragraph, word), 0) / chars
  })
  if (values.length < 2) return 0
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
}

function preciseStoryTime(value: string | undefined): boolean {
  if (!value) return false
  return (
    /^\d+(?:\.\d+)?$/u.test(value.trim()) ||
    /^\d{4}-\d{2}-\d{2}/u.test(value.trim()) ||
    /^\d{1,2}:\d{2}/u.test(value.trim())
  )
}

function storyTimeRegressed(previous: string, current: string): boolean {
  const numeric = (value: string): number | null =>
    /^\d+(?:\.\d+)?$/u.test(value.trim()) ? Number(value) : null
  const previousNumber = numeric(previous)
  const currentNumber = numeric(current)
  if (previousNumber !== null && currentNumber !== null) return previousNumber > currentNumber
  const isDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}/u.test(value.trim())
  if (isDate(previous) && isDate(current)) {
    const previousTime = Date.parse(previous)
    const currentTime = Date.parse(current)
    if (!Number.isNaN(previousTime) && !Number.isNaN(currentTime)) {
      return previousTime > currentTime
    }
  }
  // “午夜后 / 凌晨四点 / 黄昏”这类自然语言时间无法安全比较字典序，跳过。
  return false
}

function lockedConflict(field: string, canonical: string, paragraph: string): boolean {
  if (field === 'eye') {
    const lockedSide = /左眼|右眼/u.exec(canonical)?.[0]
    const statedSide = /左眼|右眼/u.exec(paragraph)?.[0]
    return Boolean(lockedSide && statedSide && lockedSide !== statedSide)
  }
  if (field === 'age') {
    const lockedAge = /(\d+|[一二三四五六七八九十百]+)\s*岁/u.exec(canonical)?.[1]
    const statedAge = /(\d+|[一二三四五六七八九十百]+)\s*岁/u.exec(paragraph)?.[1]
    return Boolean(lockedAge && statedAge && lockedAge !== statedAge)
  }
  if (field === 'identity') {
    if (paragraph.includes(`不是${canonical}`) || paragraph.includes(`并非${canonical}`)) {
      return true
    }
    const stated = /(?:真实身份|身份)(?:是|为)([^。！？\n]{1,20})/u.exec(paragraph)?.[1]?.trim()
    if (stated) return !stated.includes(canonical) && !canonical.includes(stated)
    return false
  }
  return paragraph.includes(`不是${canonical}`) || paragraph.includes(`并非${canonical}`)
}

function detectContinuity(text: string, context: DetectionContext): DetectionFinding[] {
  const out: DetectionFinding[] = []
  const entities = context.ledger?.entities ?? []
  const paragraphList = paragraphs(text)
  for (const entity of entities) {
    if (
      entity.status &&
      ['dead', 'retired', 'gone'].includes(entity.status) &&
      text.includes(entity.name)
    ) {
      out.push(finding('R-C-02', `人物状态冲突：${entity.name}`))
    }
    const mentionsEntity = paragraphList.some((paragraph) => paragraph.includes(entity.name))
    if (!mentionsEntity) continue
    for (const [field, value] of Object.entries(entity.locked ?? {})) {
      const canonical = String(value ?? '').trim()
      // 长的 locked 文本是设定说明/剧情反转，不是可逐字核对的具体事实。
      // 这类内容应由语义校验判断，逐字包含检查只会制造假阳性。
      if (canonical.length < 2 || canonical.length > 30 || /[，。；！？\n]/u.test(canonical))
        continue
      const fieldWords: Record<string, string[]> = {
        eye: ['左眼', '右眼', '眼睛', '眼'],
        age: ['岁', '年龄'],
        identity: ['身份', '真实身份'],
      }
      const words = fieldWords[field] ?? [field]
      const related = paragraphList.filter(
        (paragraph) =>
          paragraph.includes(entity.name) && words.some((word) => paragraph.includes(word)),
      )
      if (related.some((paragraph) => lockedConflict(field, canonical, paragraph))) {
        out.push(finding('R-C-03', `锁定字段漂移：${entity.name}.${field}`, canonical))
      }
    }
  }
  const timeline = context.ledger?.timeline ?? []
  for (let index = 1; index < timeline.length; index += 1) {
    const previous = timeline[index - 1]
    const current = timeline[index]
    if (previous && current && storyTimeRegressed(previous.storyTime, current.storyTime)) {
      out.push(finding('R-C-06', `时间线倒退：${previous.chapterNo} → ${current.chapterNo}`))
    }
    if (
      previous &&
      current &&
      previous.chapterNo === current.chapterNo &&
      previous.storyTime === current.storyTime &&
      preciseStoryTime(previous.storyTime) &&
      previous.location &&
      current.location &&
      previous.location !== current.location &&
      (previous.cast ?? []).some((cast) => (current.cast ?? []).includes(cast))
    ) {
      out.push(finding('R-C-05', `同一人物同章两地：${previous.location}/${current.location}`))
    }
  }
  for (const item of context.ledger?.items ?? []) {
    const earlier = !item.chapterNo || !context.chapterNo || item.chapterNo < context.chapterNo
    if (
      item.state === 'destroyed' &&
      text.includes(item.name) &&
      earlier &&
      !negatedDestroyedMention(text, item.name)
    ) {
      out.push(finding('R-C-07', `物品状态冲突：${item.name}`))
    }
  }
  for (const power of context.ledger?.powers ?? []) {
    if (!power.name || !text.includes(power.name) || !power.level) continue
    const levelMatch = /([一二三四五六七八九十]+)阶/u.exec(power.level)
    if (!levelMatch) continue
    const levels = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
    const current = levels.indexOf(levelMatch[1] ?? '')
    const mentioned = levels.filter(
      (level) => current >= 0 && levels.indexOf(level) > current && text.includes(`${level}阶`),
    )
    if (mentioned.length > 0) out.push(finding('R-C-04', `能力越界：${power.name}`))
  }
  for (const faction of context.ledger?.factions ?? []) {
    if (
      text.includes(faction.a) &&
      text.includes(faction.b) &&
      faction.relation === 'hostile' &&
      text.includes('盟友')
    ) {
      out.push(finding('R-C-08', `势力关系冲突：${faction.a}/${faction.b}`))
    }
  }
  for (const address of context.ledger?.addresses ?? []) {
    if (text.includes(address.term) && !text.includes(address.to)) {
      out.push(finding('R-C-09', `称谓错误：${address.term}`))
    }
  }
  for (const taboo of context.ledger?.taboos ?? []) {
    if (taboo.rule && text.includes(taboo.rule))
      out.push(finding('R-C-10', `世界硬规则违背：${taboo.rule}`))
  }
  const known = new Set(entities.flatMap((entity) => [entity.name, ...(entity.aliases ?? [])]))
  const names = [
    ...text.matchAll(
      /(?:^|[\s，。！？；：“”"'「」])([\u4e00-\u9fa5]{2,3})(?=说道|问道|低声道|冷声道|沉声道|笑道|答道)/gu,
    ),
  ].map((match) => match[1] ?? '')
  const unknown = names.find(
    (name) =>
      name &&
      !known.has(name) &&
      !['他们', '我们', '你们', '自己', '有人', '众人', '那人', '此人'].includes(name),
  )
  if (unknown) out.push(finding('R-C-11', `引用未登记实体：${unknown}`, unknown))
  const numbers = [...text.matchAll(/([0-9一二三四五六七八九十百]+)\s*(米|人|岁|元|里|年)/gu)]
  const byUnit = new Map<string, Set<string>>()
  for (const match of numbers) {
    const unit = match[2] ?? ''
    const value = match[1] ?? ''
    byUnit.set(unit, new Set([...(byUnit.get(unit) ?? []), value]))
  }
  for (const [unit, values] of byUnit) {
    if (values.size > 1 && ['距离', '米', '人', '岁', '元', '里', '年'].includes(unit)) {
      out.push(finding('R-C-12', `数值可能不一致：${unit}`))
    }
  }
  if (entities.length > 0 && text.includes('别称')) out.push(finding('R-C-01', '姓名/别称需核对'))
  return out
}

function detectCompliance(text: string, context: DetectionContext): DetectionFinding[] {
  const out: DetectionFinding[] = []
  const runtime = runtimeFor(context)
  const platformWords = runtime?.words.platform.length ? runtime.words.platform : PLATFORM_WORDS
  if (platformWords.some((word) => text.includes(word))) out.push(finding('R-X-01', '平台禁词'))
  if (SENSITIVE.some((word) => text.includes(word))) out.push(finding('R-X-02', '敏感内容'))
  if (BRANDS.some((word) => text.includes(word))) out.push(finding('R-X-03', '侵权风险'))
  if (/(QQ|微信|二维码)[:：]?\s*\d{5,}/u.test(text)) out.push(finding('R-X-04', '联系方式/广告'))
  if (REAL_PLACES.some((word) => text.includes(word))) out.push(finding('R-X-05', '真实地名敏感'))
  if (
    /未成年|高中生|初中生|小学生/u.test(text) &&
    /(性|裸|床|强暴|情色|血腥|虐待|暴力)/u.test(text)
  ) {
    out.push(finding('R-X-06', '未成年人保护'))
  }
  if (/服用.+可治愈|包治百病|法律建议/u.test(text)) out.push(finding('R-X-07', '医疗/法律建议口吻'))
  if (/AI 生成|人工智能生成|版权声明/u.test(text)) out.push(finding('R-X-08', '版权/AI 标识'))
  if (/https?:\/\/|www\./u.test(text)) out.push(finding('R-X-09', '外链'))
  return out
}

function detectStyle(text: string, context: DetectionContext): DetectionFinding[] {
  const pack = context.stylePack
  if (!pack || pack === 'none') return []
  const targets = context.styleTargets ?? STYLE_TARGETS[pack]
  if (!targets) return []
  const out: DetectionFinding[] = []
  const words = sentences(text)
  const chars = countChars(text)
  const metrics: Record<string, number> = {
    'R-S-01': words.length === 0 ? 0 : chars / words.length,
    'R-S-02': chars === 0 ? 0 : countQuotedChars(text) / chars,
    'R-S-03': ratio(text, '成语') + ratio(text, '四字'),
    'R-S-04': ratio(text, '像') + ratio(text, '仿佛') + ratio(text, '如同'),
    'R-S-07':
      words.filter((sentence) => countChars(sentence) <= 8).length / Math.max(1, words.length),
    'R-S-08':
      paragraphs(text)
        .map(countChars)
        .sort((a, b) => a - b)[Math.floor(paragraphs(text).length / 2)] ?? 0,
  }
  for (const [code, [min, max]] of Object.entries(targets)) {
    const value = metrics[code]
    if (value === undefined) continue
    if (value < min || value > max)
      out.push(finding(code, `风格指标偏离：${value.toFixed(2)} 不在 [${min}, ${max}]`))
  }
  const sensory = Object.entries(SENSORY_WORDS).filter(([, wordsList]) =>
    wordsList.some((word) => text.includes(word)),
  ).length
  if (sensory < 3) out.push(finding('R-S-05', '感官通道偏科'))
  if (text.includes('雅') && text.includes('俗')) out.push(finding('R-S-06', '雅俗层级需核对'))
  return out
}

function countQuotedChars(text: string): number {
  let total = 0
  for (const match of text.matchAll(/[“"「](.*?)[”"」]/gu)) total += countChars(match[1] ?? '')
  return total
}

const DETECTORS = [
  detectFormat,
  detectLanguage,
  detectPlot,
  detectContinuity,
  detectCompliance,
  detectStyle,
]

export function detectAll(text: string, context: DetectionContext = {}): DetectionFinding[] {
  const all = DETECTORS.flatMap((detector) => detector(text, context))
  const seen = new Set<string>()
  const runtime = runtimeFor(context)
  return all
    .filter((item) => {
      const key = `${item.code}:${item.message}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map((item) => {
      const severity = runtime?.codes[item.code]?.severity
      return severity && severity !== item.severity ? { ...item, severity } : item
    })
}
