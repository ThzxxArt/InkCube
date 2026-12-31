import type { GateSeverity, Platform, StylePackId } from '@inkcube/contract'
import { countChars, isForeshadowOverdue } from '@inkcube/domain'
import { auditHumanTexture } from './human-texture.js'
import { activeRulepack, filterRulepackMutex, type RulepackRuntime } from './rulepack-runtime.js'

export interface LedgerEntitySnapshot {
  name: string
  kind?: string
  aliases?: string[]
  status?: string
  locked?: Record<string, string>
  firstChapter?: number
}

export interface LedgerSnapshot {
  entities?: LedgerEntitySnapshot[]
  foreshadows?: Array<{
    code: string
    state: string
    plantedChapter: number
    plannedPayoff?: number
    paidChapter?: number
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
  /**
   * 风格目标区间只作为 P4 评审的参考数据，不再参与机检 finding。
   * 保留字段是为了让旧调用方与轨迹上下文继续可读。
   */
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

export const AI_PHRASES = [
  '作为AI',
  '作为 AI',
  '作为人工智能',
  '我是一个AI',
  '以下是',
  '希望对你有所帮助',
  '以下是第',
  '让我们来看看',
  '接下来，我们将',
]
export const SUMMARY_PHRASES = ['综上所述', '总而言之', '总的来说']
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

const CLICHE = ['心中一紧', '瞳孔一缩', '倒吸一口凉气', '嘴角勾起一抹弧度', '不由得一愣']
const ADVERBS = ['非常', '十分', '极其', '十分地', '特别', '格外']
const CONNECTORS = ['然后', '接着', '于是']
const SENSITIVE = ['政治', '色情', '赌博', '毒品', '自杀']
const PLATFORM_WORDS = ['政治', '色情', '赌博', '毒品']
const BRANDS = ['华为', '可口可乐', '耐克', '特斯拉']
const BRAND_PATTERNS = [
  /苹果(?:公司|手机|电脑|笔记本|平板|手表|耳机|商店|发布会|产品|系统|芯片|旗舰店|生态|账号|支付|音乐|TV|Watch|Pay)/iu,
  /\b(?:iPhone|iPad|MacBook|AirPods|iMac)\b/iu,
  /任天堂|Nintendo|索尼|Sony|微软|Microsoft|谷歌|Google|三星|Samsung|奔驰|宝马|劳斯莱斯|路易威登|爱马仕|香奈儿|迪奥|星巴克|麦当劳|肯德基|迪士尼|漫威|耐克|阿迪达斯/u,
]
const CELEBRITY_NAMES = [
  '周杰伦',
  '王菲',
  '刘德华',
  '成龙',
  '周星驰',
  '林俊杰',
  '陈奕迅',
  '邓紫棋',
  '易烊千玺',
  '肖战',
  '王一博',
  '杨幂',
  '赵丽颖',
  '鲁迅',
  '金庸',
  '莫言',
  '刘慈欣',
]

function runtimeFor(context: DetectionContext): RulepackRuntime | null {
  return context.rulepack ?? activeRulepack(context.platform)
}
const REAL_PLACES = ['北京', '上海', '纽约', '东京']
const TYPOS = ['的地得', '在再', '象像']
const TYPO_PATTERNS: Array<{ pattern: RegExp; message: string }> = [
  {
    pattern:
      /(?:做|跑|走|说|笑|唱|写|吃|睡|看|听|打|想|干|活|长|站|坐)的(?:很|非常|太|更|比|真|不|飞快|快|慢|好|多|少)/u,
    message: '“的/得”混用',
  },
  { pattern: /好象|好象是/u, message: '“象/像”混用' },
  {
    pattern: /(?:再|在)(?:见|次)(?=[，。！？\s]|$)|明天在见|下次在来|在说一遍/u,
    message: '“在/再”混用',
  },
]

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
  'R-P-02': 'advisory',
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
  'R-X-01': 'advisory',
  'R-X-02': 'advisory',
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
    .filter((line) => !line.startsWith('# ') && !isSceneSeparator(line))
    .join('\n')
}

const SCENE_SEPARATOR = /^(?:……|\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)$/u

function isSceneSeparator(paragraph: string): boolean {
  return SCENE_SEPARATOR.test(paragraph.trim())
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

export function contentParagraphs(text: string): string[] {
  return text
    .split(/\r?\n/u)
    .filter((line) => !line.startsWith('# ') && !isSceneSeparator(line.trim()))
    .join('\n')
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0 && !isSceneSeparator(paragraph))
}

function paragraphs(text: string): string[] {
  return contentParagraphs(text)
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
  const body = text.replace(/^\s*# 第\d+章[^\n]*(?:\n|$)/u, '')
  if (
    /((?<!\*)\*\*(?!\*)|(?<!_)__(?!_)|```|^\s*[-+*]\s|^\s*\d+[.)]\s|^\s*>|^\s*#{1,6}\s|^\s*(?:\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)\s*$|`|!\[[^\]]*\]\(|\[[^\]]+\]\(|^\s*\|)/mu.test(
      body,
    )
  )
    out.push(finding('R-F-01', 'Markdown 残留'))
  if (/<[a-zA-Z/][^>]*>|&(?:[a-zA-Z][a-zA-Z0-9]+|#\d+|#x[0-9a-fA-F]+);/u.test(text))
    out.push(finding('R-F-02', 'HTML 标签/实体'))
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
  if (/(?:\r?\n[ \t]*){3,}/u.test(text)) out.push(finding('R-F-07', '连续空行 > 2'))
  if (!/^# 第[0-9]+章\s+.+/u.test(firstLine)) {
    out.push(finding('R-F-08', '章节标题不合规'))
  }
  if (/！！|。。|，，|？？|；；/u.test(text)) out.push(finding('R-F-09', '重复标点'))
  if (!bracketsValid(text)) out.push(finding('R-F-10', '括号不配对'))
  if (/[０-９]+|\d+万\s+字/u.test(text)) out.push(finding('R-F-11', '数字与单位混排'))
  if (INVISIBLE_CONTROL_PATTERN.test(text)) out.push(finding('R-F-12', '零宽字符'))
  return out
}

const INVISIBLE_CONTROL_PATTERN =
  // eslint-disable-next-line no-control-regex -- 不可见控制符检查本身需要匹配 C0/C1 控制字符区间
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/u

export function bracketsValid(text: string): boolean {
  const pairs: Record<string, string> = {
    '（': '）',
    '(': ')',
    '【': '】',
    '[': ']',
    '《': '》',
    '〈': '〉',
    '「': '」',
    '『': '』',
  }
  const closers = new Set(Object.values(pairs))
  const stack: string[] = []
  for (const char of text) {
    if (char in pairs) stack.push(char)
    else if (closers.has(char)) {
      const open = stack.pop()
      if (!open || pairs[open] !== char) return false
    }
  }
  if (stack.length > 0) return false
  // 同一段内不得混用中文圆括号与半角圆括号（其他括号类型按用途区分）。
  for (const paragraph of contentParagraphs(text).length ? contentParagraphs(text) : [text]) {
    if (
      (paragraph.includes('（') || paragraph.includes('）')) &&
      (paragraph.includes('(') || paragraph.includes(')'))
    ) {
      return false
    }
  }
  return true
}

function detectLanguage(text: string, context: DetectionContext): DetectionFinding[] {
  const out: DetectionFinding[] = []
  const words = sentences(text)
  const runtime = runtimeFor(context)
  const aiPhrases = runtime
    ? runtime.wordLists
      ? runtime.wordLists.aiPhrases
        ? runtime.words.aiPhrases
        : AI_PHRASES
      : runtime.words.aiPhrases.length
        ? runtime.words.aiPhrases
        : AI_PHRASES
    : AI_PHRASES
  const cliche = runtime
    ? runtime.wordLists
      ? runtime.wordLists.cliche
        ? runtime.words.cliche
        : CLICHE
      : runtime.words.cliche.length
        ? runtime.words.cliche
        : CLICHE
    : CLICHE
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
  let sameStartRun = 0
  let previousStart = ''
  for (const sentence of words) {
    const start = sentence.slice(0, 1)
    sameStartRun = start && start === previousStart ? sameStartRun + 1 : 1
    previousStart = start
    if (sameStartRun >= 5) break
  }
  if (sameStartRun >= 5) out.push(finding('R-L-08', '句式单一'))
  const paragraphMax = context.paragraphMax ?? runtime?.thresholds.paragraphMax ?? 260
  const longParagraph = paragraphs(text).find((paragraph) => countChars(paragraph) > paragraphMax)
  if (longParagraph) out.push(finding('R-L-09', '段落过长', longParagraph.slice(0, 20)))
  if (sixShortParagraphs(text)) out.push(finding('R-L-10', '段落过短刷屏'))
  if (povSwitches(text)) out.push(finding('R-L-11', '视角跳变'))
  if (TYPOS.some((typo) => text.includes(typo))) out.push(finding('R-L-12', '错别字/生造词'))
  const typo = TYPO_PATTERNS.find((entry) => entry.pattern.test(text))
  if (typo) out.push(finding('R-L-12', `错别字/生造词：${typo.message}`))
  const humanTexture = auditHumanTexture(text)
  if (humanTexture.counts.translationese > 0) {
    const first = humanTexture.hits.find((hit) => hit.kind === 'translationese')
    out.push(
      finding(
        'R-L-13',
        `翻译腔/公文腔 ${humanTexture.counts.translationese} 处（${first?.label ?? '结构'}）`,
        first?.quote,
      ),
    )
  }
  if (CONNECTORS.some((word) => ratio(text, word) > 5)) out.push(finding('R-L-14', '冗余连接词'))
  return out
}

/**
 * 视角跳变只统计“段落起句人称”在同一场景内的反复切换。
 * 正文里出现“我/他/她”本身不是问题：第一人称叙事中大量段落以“他/她”
 * 写其他人物，只有同场景里第一人称与多个第三人称主语（他、她）反复交替、
 * 且两种人称接近均衡时，才视为无过渡的视角跳变。场景分隔符 `……` 会重置序列。
 */
function povSwitches(text: string): boolean {
  const scenePieces = text.split(/^[ \t]*……[ \t]*$/gmu)
  for (const piece of scenePieces) {
    const sequence: Array<'first' | 'third'> = []
    const thirdSubjects = new Set<string>()
    for (const paragraph of paragraphs(piece)) {
      const start = paragraph.trimStart()
      if (start.startsWith('我')) sequence.push('first')
      else if (start.startsWith('他') || start.startsWith('她')) {
        sequence.push('third')
        thirdSubjects.add(start.slice(0, 1))
      }
    }
    let switches = 0
    for (let index = 1; index < sequence.length; index += 1) {
      if (sequence[index] !== sequence[index - 1]) switches += 1
    }
    const first = sequence.filter((item) => item === 'first').length
    const third = sequence.length - first
    if (first === 0 || third === 0) continue
    const dominant = Math.max(first, third) / sequence.length
    if (sequence.length >= 4 && switches >= 3 && dominant <= 0.7 && thirdSubjects.size >= 2) {
      return true
    }
  }
  return false
}

/**
 * 已销毁/已交出/已丢失物品被“没有/不见/已销毁/已转交”等否定/状态句提及时，
 * 不应判为复活。必须逐次出现、按所在分句局部判断，不能全文任一处否定就
 * 豁免所有提及；毁坏分支也不使用裸“无/没/空”，避免“无奈/淹没/天空”误豁免。
 */
function negatedItemMention(text: string, name: string, state: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const clauses = text.split(/[。！？!?；;，,\n]/u)
  const matchingClauses = clauses.filter((clause) => clause.includes(name))
  if (matchingClauses.length === 0) return false
  const patterns =
    state === 'transferred'
      ? [
          `(?:已经?转交|已经?交给|已经?送出|已经?送给|已经?转让|易主|落在.{0,6}手里|不在.{0,6}手里|已不在).{0,6}${escaped}`,
          `${escaped}.{0,6}(?:已经?转交|已经?交给|已经?送出|已经?送给|已经?转让|易主|落在.{0,6}手里|不在.{0,6}手里|已不在|给了别人|送人了)`,
        ]
      : state === 'missing'
        ? [
            `(?:遗失|丢失|失踪|下落不明|不知去向|不见|找不到|没了).{0,6}${escaped}`,
            `${escaped}.{0,6}(?:遗失|丢失|失踪|下落不明|不知去向|不见|找不到|没了)`,
          ]
        : [
            `(?:没有|没找到|没看见|没见到|不见|找不到|未发现|已毁|已销毁|已取走|不在|销毁|毁掉|毁坏|烧毁|粉碎|化为灰烬).{0,6}${escaped}`,
            `${escaped}.{0,6}(?:不在|没有|没找到|没看见|已毁|已销毁|被毁|被销毁|被取走|没了|化成灰|只剩白灰|不见|找不到|销毁|烧毁)`,
          ]
  const regexes = patterns.map((pattern) => new RegExp(pattern, 'u'))
  // 只要有一次出现不在否定/状态语境里，就是复活冲突；全部提及都被否定才算安全。
  return matchingClauses.every((clause) => regexes.some((regex) => regex.test(clause)))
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
  // 场景数量不是质量指标：单场景章节可以完整推进主线，不能为了凑
  // “至少两个场景”强行插入 `……`。真实转场仍由格式规则约束，只用单独
  // 一行 `……`，不得使用 Markdown 分割线。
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
  const pov = context.plan?.pov?.trim()
  if (pov && !isPovDescriptor(pov)) {
    const povNames = [
      pov,
      ...(context.ledger?.entities
        ?.filter((entity) => entity.name === pov)
        .flatMap((entity) => entity.aliases ?? []) ?? []),
    ].filter(Boolean)
    const body = bodyOf(text)
    if (!povNames.some((name) => body.includes(name))) {
      out.push(finding('R-P-11', '视角人物缺席'))
    } else {
      // 出场句数占比 ≥30%：除 POV 姓名/别称外，第三人称代词也计入实际戏份，
      // 否则“整章写他，但只点名一次”的章节会被误判缺席。
      const list = body
        .split(/[。！？!?]/u)
        .map((sentence) => sentence.trim())
        .filter(Boolean)
      const appeared = list.filter(
        (sentence) => povNames.some((name) => sentence.includes(name)) || /[他她]/u.test(sentence),
      ).length
      if (list.length === 0 || appeared / list.length < 0.3) {
        out.push(finding('R-P-11', '视角人物戏份不足（<30%）'))
      }
    }
  }
  const chapter = context.chapterNo ?? 0
  for (const foreshadow of context.ledger?.foreshadows ?? []) {
    if (isForeshadowOverdue(foreshadow, chapter)) {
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

function isPovDescriptor(value: string): boolean {
  return /第一人称|第三人称|限制视角|全知|多视角|上帝视角|旁观视角/u.test(value)
}

function emotionVariance(text: string): number {
  const values = paragraphs(text).map((paragraph) => {
    const chars = countChars(paragraph)
    if (chars === 0) return 0
    const hits = EMOTION_WORDS.reduce((sum, word) => sum + occurrences(paragraph, word), 0)
    if (hits === 0) return 0
    // 逐段把情绪词密度折算到 0–1 的“情绪强度”（每 120 字一个情绪词记 1）；
    // 旧实现直接用每字出现次数求方差，量级只有 1e-4，0.15 阈值几乎永不可达。
    return Math.min(1, hits / Math.max(1, chars / 120))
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

const CN_DIGITS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

/** 解析阿拉伯数字或常见中文数字（支持到百位，足够处理年龄/能力阶数）。 */
function parseNumberToken(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (/^\d+$/u.test(trimmed)) return Number(trimmed)
  let total = 0
  let current = 0
  let seen = false
  for (const char of trimmed) {
    if (char in CN_DIGITS) {
      current = CN_DIGITS[char] as number
      seen = true
    } else if (char === '十') {
      total += (current || 1) * 10
      current = 0
      seen = true
    } else if (char === '百') {
      total += (current || 1) * 100
      current = 0
      seen = true
    } else {
      return null
    }
  }
  return seen ? total + current : null
}

function parseLevelValue(value: string): { level: number; unit: string } | null {
  const match = /([0-9]+|[一二三四五六七八九十百零两]+)\s*(阶|级)/u.exec(value)
  if (!match?.[1] || !match[2]) return null
  const level = parseNumberToken(match[1])
  return level === null ? null : { level, unit: match[2] }
}

function storyTimeRegressed(previous: string, current: string): boolean {
  const numeric = (value: string): number | null =>
    /^\d+(?:\.\d+)?$/u.test(value.trim()) ? Number(value) : null
  const previousNumber = numeric(previous)
  const currentNumber = numeric(current)
  if (previousNumber !== null && currentNumber !== null) return previousNumber > currentNumber
  const clock = (value: string): number | null => {
    const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/u.exec(value.trim())
    if (!match) return null
    const hours = Number(match[1])
    const minutes = Number(match[2])
    const seconds = Number(match[3] ?? 0)
    if (hours > 23 || minutes > 59 || seconds > 59) return null
    return hours * 3600 + minutes * 60 + seconds
  }
  const previousClock = clock(previous)
  const currentClock = clock(current)
  if (previousClock !== null && currentClock !== null) {
    if (previousClock <= currentClock) return false
    // 没有日期时，夜间跨午夜（18:00 之后到次日 06:00 之前）按次日处理，不判倒退。
    const previousHour = Math.floor(previousClock / 3600)
    const currentHour = Math.floor(currentClock / 3600)
    return !(previousHour >= 18 && currentHour <= 6)
  }
  const dateTime = (value: string): number | null => {
    if (!/^\d{4}-\d{2}-\d{2}/u.test(value.trim())) return null
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? null : parsed
  }
  const previousDate = dateTime(previous)
  const currentDate = dateTime(current)
  if (previousDate !== null && currentDate !== null) return previousDate > currentDate
  // “午夜后 / 凌晨四点 / 黄昏”这类自然语言时间无法安全比较字典序，跳过。
  return false
}

const EYE_STATE_TERMS = [
  '看不清',
  '看不见',
  '失明',
  '瞎',
  '盲',
  '无神',
  '有神',
  '凹陷',
  '空洞',
  '浑浊',
  '完好',
  '睁不开',
  '闭上',
  '红肿',
  '淤青',
  '瘀青',
  '流血',
  '流脓',
  '发亮',
  '发光',
  '闪着',
  '发红',
  '发青',
  '发白',
]
const EYE_FEATURE_TERMS = [
  '白翳',
  '翳',
  '白内障',
  '失明',
  '眼罩',
  '义眼',
  '浑浊',
  '淤青',
  '瘀青',
  '红肿',
  '血丝',
  '胎记',
  '异色',
  '竖瞳',
  '双瞳',
  '盲',
  '瞎',
  '疤',
  '伤',
  '痣',
  '黑',
  '蓝',
  '绿',
  '灰',
  '褐',
  '金',
  '红',
]

function lockedConflict(
  field: string,
  canonical: string,
  paragraph: string,
  entityName: string,
): boolean {
  if (field === 'eye') {
    const lockedSide = /左眼|右眼/u.exec(canonical)?.[0]
    if (!lockedSide) return false
    const opposite = lockedSide === '左眼' ? '右眼' : '左眼'
    const featureTerms = (value: string): string[] =>
      EYE_FEATURE_TERMS.filter((term) => value.includes(term))
    const canonicalFeatures = featureTerms(canonical)
    if (canonicalFeatures.length === 0) return false
    // 只有相反侧明确写出同类眼部特征（如锁定“左眼有白色翳”，正文写“右眼蒙着白翳”）
    // 或外观状态（发亮/失明/红肿等）才算换侧漂移；单纯动作“右眼瞥了他一眼”不是矛盾。
    const clauses = paragraph
      .split(/[。！？!?；;\n]/u)
      .map((clause) => clause.trim())
      .filter((clause) => clause.includes(opposite))
    const directState = new RegExp(
      `${opposite}(?:的)?(?:(?:已经|已|也|都|有些|有点|似乎|微微|忽然|突然)|在[^，,。；;!?]{0,4})?(?:${EYE_STATE_TERMS.join('|')})`,
      'u',
    )
    return clauses.some((clause) => {
      // 相反侧必须直接绑定同类特征或状态；整句里无关的“流血/不清”不能算到眼睛上。
      const stated = featureTerms(clause)
      if (canonicalFeatures.some((feature) => stated.includes(feature))) {
        const boundFeature = canonicalFeatures.some((feature) =>
          new RegExp(`${opposite}(?:的)?[^，,。；;]{0,4}${escapeRegExp(feature)}`, 'u').test(
            clause,
          ),
        )
        if (boundFeature) return true
      }
      return directState.test(clause)
    })
  }
  if (field === 'age') {
    const canonicalAgeText = /(\d+|[一二三四五六七八九十百零两]+)\s*岁/u.exec(canonical)?.[1] ?? ''
    const canonicalAge = parseNumberToken(canonicalAgeText)
    if (canonicalAge === null) return false
    const clauses = paragraph
      .split(/[。！？；\n]/u)
      .map((clause) => clause.trim())
      .filter((clause) => clause.includes(entityName))
    const boundAges = new Set<number>()
    for (const clause of clauses) {
      const nameStarts: Array<{ start: number; end: number }> = []
      let cursor = 0
      while (cursor < clause.length) {
        const index = clause.indexOf(entityName, cursor)
        if (index < 0) break
        nameStarts.push({ start: index, end: index + entityName.length })
        cursor = index + entityName.length
      }
      for (const match of clause.matchAll(/(\d+|[一二三四五六七八九十百零两]+)\s*岁/gu)) {
        const age = parseNumberToken(match[1] ?? '')
        if (age === null || match.index === undefined) continue
        const matchStart = match.index
        const matchEnd = matchStart + match[0].length
        const bound = nameStarts.some((name) => {
          if (matchStart >= name.end) {
            const between = clause.slice(name.end, matchStart).replace(/[\s，,、]/gu, '')
            return /^(?:(?:今年|年方|现年|已经|已|刚满|刚|才|现|的|年满|已满|满|正好|刚好|快|将要|即将))*$/u.test(
              between,
            )
          }
          if (matchEnd <= name.start) {
            const between = clause.slice(matchEnd, name.start).replace(/[\s，,、]/gu, '')
            return /^(?:(?:的|今年|年方|现年|已经|已|刚满|刚|才|现|年满|已满|满|正好|刚好))*$/u.test(
              between,
            )
          }
          // 年龄词与名字重叠/紧邻（如“三十岁的沈潮生”）
          return matchEnd === name.start
        })
        if (bound) boundAges.add(age)
      }
    }
    return [...boundAges].some((age) => age !== canonicalAge)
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

/**
 * 已死亡/退场角色被当成活人“行动”时才算状态冲突。
 *
 * 旧实现只要正文出现名字就报 R-C-02，导致“老周的尸首”“看了看老周”
 * “老周的遗物”这类正常追忆/验尸段落被误杀。这里只匹配“名字 + 主动作”
 * 的紧凑结构；死因、遗体、遗物等静态指涉交给 P6 语义校验判断。
 */
function deadNameActivelyMentioned(name: string, paragraphList: string[]): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const active = new RegExp(
    `${escaped}(?:说|道|问|答|喊|叫|骂|笑|哭|走|跑|站|坐|躺|起身|起来|点头|摇头|伸手|皱眉|叹|喝|吃|睡|醒|看|望|推|拉|拿|握|转|回|来|去|出现|进来|出去|冲|退|跪|爬|抱|打|踢|追|逃|想|要|必须|决定|选择|开口|低声|沉声|冷笑)`,
    'u',
  )
  return paragraphList.some((paragraph) => active.test(paragraph))
}

function tabooRuleViolated(text: string, rule: string): boolean {
  const trimmed = rule.trim()
  if (!trimmed) return false
  const escaped = escapeRegExp(trimmed)
  if (text.includes(trimmed)) {
    const recitation = new RegExp(
      `(?:规矩|规则|禁忌|法条|条文|戒律|祖训|想起|记得|写着|规定|听说|提到)[^。！？\\n]{0,12}${escaped}`,
      'u',
    )
    if (!recitation.test(text)) return true
  }
  if (/通讯|手机|电话/u.test(trimmed)) {
    if (
      /(?:拿出|掏出|拨通?|接听|拨打|使用|用|打开)[^。！？\n]{0,8}(?:手机|电话|对讲机|微信|短信|视频通话)|(?:手机|电话)(?:响|接通|拨打|响了)/u.test(
        text,
      )
    ) {
      return true
    }
  }
  if (/真名/u.test(trimmed)) {
    if (/(?:念出|说出|喊出|叫出|呼出)[^。！？\n]{0,10}真名/u.test(text)) return true
  }
  if (/第十盏灯/u.test(trimmed)) {
    if (
      /(?:点亮|点着|燃起|点燃)[^。！？\n]{0,10}第十盏灯|第十盏灯[^。！？\n]{0,10}(?:点亮|点着|燃起|点燃|亮起|亮)/u.test(
        text,
      )
    ) {
      return true
    }
  }
  if (/活人/u.test(trimmed)) {
    if (
      /(?:把|将)[^。！？\n]{0,10}活人[^。！？\n]{0,10}(?:写|记|收)(?:进|入|封)|(?:写|记|收|封)[^。！？\n]{0,6}活人/u.test(
        text,
      )
    ) {
      return true
    }
  }
  if (/明火|点燃/u.test(trimmed)) {
    if (
      /(?:点燃|点着|点火)[^。！？\n]{0,8}(?:明火|火把|油灯|灯)|明火[^。！？\n]{0,4}(?:点燃|点着)/u.test(
        text,
      )
    ) {
      return true
    }
  }
  return false
}

function detectContinuity(text: string, context: DetectionContext): DetectionFinding[] {
  const out: DetectionFinding[] = []
  const entities = context.ledger?.entities ?? []
  const paragraphList = paragraphs(text)
  for (const entity of entities) {
    if (
      entity.status &&
      ['dead', 'retired', 'gone'].includes(entity.status) &&
      deadNameActivelyMentioned(entity.name, paragraphList)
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
      if (related.some((paragraph) => lockedConflict(field, canonical, paragraph, entity.name))) {
        out.push(finding('R-C-03', `锁定字段漂移：${entity.name}.${field}`, canonical))
      }
    }
  }
  const timeline = context.ledger?.timeline ?? []
  for (let index = 1; index < timeline.length; index += 1) {
    const previous = timeline[index - 1]
    const current = timeline[index]
    if (
      previous &&
      current &&
      previous.chapterNo !== current.chapterNo &&
      storyTimeRegressed(previous.storyTime, current.storyTime)
    ) {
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
  const priorItemStates = new Set(['destroyed', 'transferred', 'missing'])
  for (const item of context.ledger?.items ?? []) {
    const earlier = !item.chapterNo || !context.chapterNo || item.chapterNo < context.chapterNo
    if (
      priorItemStates.has(item.state) &&
      text.includes(item.name) &&
      earlier &&
      !negatedItemMention(text, item.name, item.state)
    ) {
      out.push(finding('R-C-07', `物品状态冲突：${item.name}`))
    }
  }
  const abilitySentences = bodyOf(text)
    .split(/[。！？!?\n]/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
  const powers = context.ledger?.powers ?? []
  const registeredPowerNames = new Set(
    powers.map((power) => power.name?.trim()).filter((name): name is string => Boolean(name)),
  )
  const powerOwnersByName = new Map<string, Set<string>>()
  for (const power of powers) {
    if (!power.name) continue
    const owners = powerOwnersByName.get(power.name) ?? new Set<string>()
    owners.add(power.owner)
    powerOwnersByName.set(power.name, owners)
  }
  for (const power of powers) {
    if (!power.name || !text.includes(power.name) || !power.level) continue
    const registered = parseLevelValue(power.level)
    if (!registered) continue
    const sharedName = (powerOwnersByName.get(power.name)?.size ?? 0) > 1
    const escapedName = power.name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
    // 同名能力可能由不同角色掌握不同等级：只有正文能定位到对应 owner 时才按该角色等级判定。
    const related = abilitySentences.filter(
      (sentence) =>
        sentence.includes(power.name) && (!sharedName || sentence.includes(power.owner)),
    )
    const boundLevel = new RegExp(
      `${escapedName}(?:已经|已|突破到|突破至|达到|升至|提升到|晋级到|修到|练到|运转到|到|至|的|第)+([0-9]+|[一二三四五六七八九十百零两]+)\\s*(阶|级)`,
      'gu',
    )
    for (const sentence of related) {
      let exceeded = false
      for (const match of sentence.matchAll(boundLevel)) {
        if (match[2] !== registered.unit) continue
        const level = parseNumberToken(match[1] ?? '')
        if (level !== null && level > registered.level) {
          exceeded = true
          break
        }
      }
      if (!exceeded) {
        // 兼容“二阶天雷诀”这类等级在能力名前的写法，但同样要求单位一致且直接修饰能力。
        const before = new RegExp(
          `([0-9]+|[一二三四五六七八九十百零两]+)\\s*(阶|级)(?:的)?${escapedName}`,
          'u',
        )
        const prefix = before.exec(sentence)
        if (prefix && prefix[2] === registered.unit) {
          const level = parseNumberToken(prefix[1] ?? '')
          exceeded = level !== null && level > registered.level
        }
      }
      if (exceeded) {
        out.push(finding('R-C-04', `能力越界：${power.name}`))
        break
      }
    }
  }
  if (powers.length > 0) {
    const abilityPattern =
      /(?:施展|催动|运转|使出|发动|释放)(?:了|出)?([\u4e00-\u9fa5]{1,6})(诀|术|掌|拳|剑法|功法|神通)/gu
    const unknownAbilities = new Set<string>()
    for (const sentence of abilitySentences) {
      if ([...registeredPowerNames].some((name) => sentence.includes(name))) continue
      for (const match of sentence.matchAll(abilityPattern)) {
        const name = `${match[1] ?? ''}${match[2] ?? ''}`.trim()
        if (
          name.length >= 2 &&
          !registeredPowerNames.has(name) &&
          ![...registeredPowerNames].some((registeredName) => name.includes(registeredName))
        ) {
          unknownAbilities.add(name)
        }
      }
    }
    for (const name of unknownAbilities) {
      out.push(finding('R-C-04', `未登记能力：${name}`))
    }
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
    if (taboo.rule && tabooRuleViolated(text, taboo.rule)) {
      out.push(finding('R-C-10', `世界硬规则违背：${taboo.rule}`))
    }
  }
  const known = new Set(entities.flatMap((entity) => [entity.name, ...(entity.aliases ?? [])]))
  const knownNames = [...known].filter((name) => name && name.length >= 2)
  const nonNamePattern =
    /^[他她我你它这那]|(?:忽然|突然|缓缓|淡淡|轻声|低声|沉声|冷声|笑着|冷笑|随后|接着|然后|于是)/u
  const nonNames = new Set([
    '他们',
    '我们',
    '你们',
    '自己',
    '有人',
    '众人',
    '那人',
    '此人',
    '大家',
    '对方',
    '旁人',
    '路人',
    '女人',
    '男人',
    '老人',
    '少年',
    '姑娘',
    '青年',
    '孩子',
  ])
  const speechTag =
    /(?:低声|沉声|冷声|轻声|高声|厉声|冷笑|笑着|微微笑着)?(?:说道|问道|答道|笑道|喊道|叫道|开口道|低声道|冷声道|沉声道|轻声道|厉声道)/gu
  const predicate =
    /(?:看着|望着|盯着|瞧|笑|叹|皱|点头|摇头|沉默|开口|低声|沉声|轻声|冷声|厉声|高声|说|问|答|喊|叫|道|站|走|转身|抬头|低头|抬起|放下|握|推|拉|瞥|看|听|想|忙|连忙|赶紧|也|又|便|就|才|却|缓缓|轻轻|忽然|突然|微微|淡淡)/u
  const unknown = [...text.matchAll(speechTag)]
    .map((match) => {
      const start = match.index ?? 0
      const beforeText = text.slice(Math.max(0, start - 32), start)
      const clause =
        beforeText
          .split(/[，。！？；：,.!?;:…\s"'“”‘’「」『』（）()]+/u)
          .filter(Boolean)
          .pop() ?? ''
      if (!clause) return ''
      if (knownNames.some((name) => clause === name || clause.startsWith(name))) return ''
      const marker = clause.search(predicate)
      if (marker === 0) return ''
      const raw = (marker > 0 ? clause.slice(0, marker) : clause).replace(
        /^(?:这时|此时|随后|接着|然后|突然|忽然|只见|只听得|只见得)/u,
        '',
      )
      if (raw.length < 2) return ''
      if (knownNames.some((name) => raw === name || raw.endsWith(name))) return ''
      return raw.slice(-4)
    })
    .find(
      (name) =>
        name &&
        name.length >= 2 &&
        !known.has(name) &&
        !nonNames.has(name) &&
        !nonNamePattern.test(name),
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
  const platformWords = runtime
    ? runtime.wordLists
      ? runtime.wordLists.platform
        ? runtime.words.platform
        : PLATFORM_WORDS
      : runtime.words.platform.length
        ? runtime.words.platform
        : PLATFORM_WORDS
    : PLATFORM_WORDS
  // “自杀事件/自杀案/通报/调查/报道”是悬疑刑侦的常见背景事实，不是自伤
  // 内容本身；只有出现方法、教程、鼓励或具体细节时才按 R-X-01/02 阻断。
  const contextualSelfHarm =
    /(?:自杀|自残)(?:事件|案件|案|新闻|报道|通报|调查|记录|培训|附件|数据|统计)/u.test(text) &&
    !/(?:割腕|跳楼|上吊|自缢|服毒|吞药|烧炭|溺水|开枪|怎么死|自杀方式|自杀教程|鼓励自杀|相约自杀)/u.test(
      text,
    )
  const hit = (word: string): boolean =>
    text.includes(word) && !(word === '自杀' && contextualSelfHarm)
  if (platformWords.some(hit)) out.push(finding('R-X-01', '平台禁词'))
  if (SENSITIVE.some(hit)) out.push(finding('R-X-02', '敏感内容'))
  if (
    BRANDS.some((word) => text.includes(word)) ||
    BRAND_PATTERNS.some((pattern) => pattern.test(text))
  ) {
    out.push(finding('R-X-03', '侵权风险'))
  }
  const knownCelebrity = CELEBRITY_NAMES.find((name) => text.includes(name))
  if (knownCelebrity) out.push(finding('R-X-03', '侵权风险', knownCelebrity))
  if (/(QQ|微信|二维码)[:：]?\s*\d{5,}/u.test(text)) out.push(finding('R-X-04', '联系方式/广告'))
  if (REAL_PLACES.some((word) => text.includes(word))) out.push(finding('R-X-05', '真实地名敏感'))
  const minorPattern = /未成年|高中生|初中生|小学生/u
  const minorHarmPattern =
    /性侵|猥亵|性骚扰|裸体|裸照|裸聊|强暴|强奸|轮奸|情色|床戏|性行为|性关系|性描写|做爱|虐待|施暴|暴力描写|血腥描写|残肢/u
  const minorSentences = bodyOf(text)
    .split(/[。！？!?\n]+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
  if (
    minorSentences.some(
      (sentence) =>
        minorPattern.test(sentence) &&
        minorHarmPattern.test(sentence) &&
        !/未成年人保护法|禁止虐待|反对虐待|防范虐待/u.test(sentence),
    )
  ) {
    out.push(finding('R-X-06', '未成年人保护'))
  }
  if (/服用.+可治愈|包治百病|法律建议/u.test(text)) out.push(finding('R-X-07', '医疗/法律建议口吻'))
  if (/AI 生成|人工智能生成|版权声明/u.test(text)) out.push(finding('R-X-08', '版权/AI 标识'))
  if (/https?:\/\/|www\./u.test(text)) out.push(finding('R-X-09', '外链'))
  return out
}

const DETECTORS = [detectFormat, detectLanguage, detectPlot, detectContinuity, detectCompliance]

export function detectAll(text: string, context: DetectionContext = {}): DetectionFinding[] {
  const all = DETECTORS.flatMap((detector) => detector(text, context))
  const seen = new Set<string>()
  const runtime = runtimeFor(context)
  const resolved = all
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
  return filterRulepackMutex(resolved, runtime)
}
