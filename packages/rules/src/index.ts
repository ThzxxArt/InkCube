import { DEFAULT_MIN_SCORE, RULEPACK_VERSION } from '@inkcube/contract'
import type {
  GateFinding,
  GateReport,
  GateSeverity,
  Platform,
  RuleCodeGroup,
} from '@inkcube/contract'
import { SCORE_DIMENSIONS, countChars, countParagraphs } from '@inkcube/domain'
import type { RuleConsumer } from './guidance.js'
import { AI_PHRASES, SUMMARY_PHRASES, bracketsValid, contentParagraphs } from './detectors.js'
import { activeRulepack, filterRulepackMutex, type RulepackRuntime } from './rulepack-runtime.js'

export interface RuleCodeDefinition {
  code: string
  group: RuleCodeGroup
  title: string
  severity: GateSeverity
  exempt: boolean
}

/** 规则书 §6 全表：67 条机检码（26 blocking / 41 advisory）。 */
export const RULE_CODES: readonly RuleCodeDefinition[] = [
  {
    code: 'R-F-01',
    group: 'F',
    title: 'Markdown 残留（#、**、列表、引用、代码、分割线）',
    severity: 'blocking',
    exempt: false,
  },
  { code: 'R-F-02', group: 'F', title: 'HTML 标签 / 实体', severity: 'blocking', exempt: false },
  {
    code: 'R-F-03',
    group: 'F',
    title: '引号风格不一致（直/弯混用）',
    severity: 'blocking',
    exempt: true,
  },
  {
    code: 'R-F-04',
    group: 'F',
    title: '中文语境半角标点（, . ? ! : ;）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-F-05',
    group: 'F',
    title: '省略号/破折号错误（... -- 单 —）',
    severity: 'blocking',
    exempt: false,
  },
  { code: 'R-F-06', group: 'F', title: '段首空格/制表符', severity: 'advisory', exempt: true },
  { code: 'R-F-07', group: 'F', title: '连续空行 > 2', severity: 'blocking', exempt: false },
  {
    code: 'R-F-08',
    group: 'F',
    title: '章节标题不合规（应为 # 第N章 标题）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-F-09',
    group: 'F',
    title: '重复标点（！！ 。。 ，，）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-F-10',
    group: 'F',
    title: '括号不配对 / 中英括号混用',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-F-11',
    group: 'F',
    title: '数字与单位混排不合规（"３个"全角数字、"10万 字"断行）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-F-12',
    group: 'F',
    title: '零宽字符 / 不可见控制符',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-01',
    group: 'L',
    title: 'AI 自述语（"作为 AI"、"以下是"、"希望对你有所帮助"）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-L-02',
    group: 'L',
    title: '总结式收尾（"总而言之"、"综上所述"、"总的来说"）',
    severity: 'blocking',
    exempt: true,
  },
  {
    code: 'R-L-03',
    group: 'L',
    title: '三段式套话（"首先…其次…最后"）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-04',
    group: 'L',
    title: '形容堆叠（一句 ≥ 3 个"的"修饰）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-05',
    group: 'L',
    title: '空泛副词密度（"非常/十分/极其/十分地" > 3/千字）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-06',
    group: 'L',
    title: '同义反复（"亲自一个人"、"第一次初次"）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-07',
    group: 'L',
    title: '陈词滥调过度（"心中一紧"、"瞳孔一缩" > 2/章）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-08',
    group: 'L',
    title: '句式单一（连续 5 句同一主语起式）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-09',
    group: 'L',
    title: '段落过长（单段 > 260 字）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-10',
    group: 'L',
    title: '段落过短刷屏（连续 6 段 < 10 字）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-11',
    group: 'L',
    title: '视角跳变（同场景 POV 无过渡切换）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-L-12',
    group: 'L',
    title: '生造词/错别字（词表 + 常见混淆对）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-13',
    group: 'L',
    title: '翻译腔（"使得"、"进行了一个…的动作"、"对于…来说"）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-L-14',
    group: 'L',
    title: '冗余连接词密度（"然后/接着/于是" > 5/千字）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-P-01',
    group: 'P',
    title: '章末无钩子（末段无悬念/转折/新目标）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-P-02',
    group: 'P',
    title: '场景切分不合规（不强制多场景）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-P-03',
    group: 'P',
    title: '主线零推进（本章无主线 delta）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-P-04',
    group: 'P',
    title: '冲突缺失（无对抗/阻碍句）',
    severity: 'blocking',
    exempt: true,
  },
  {
    code: 'R-P-05',
    group: 'P',
    title: '节拍偏离章卡（覆盖 < 80%）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-P-06',
    group: 'P',
    title: '信息倾倒（单段设定说明 > 300 字且无对话/动作）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-P-07',
    group: 'P',
    title: '巧合解围（"恰好/正好/突然出现"解决主要矛盾）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-P-08',
    group: 'P',
    title: '主角目标缺失（本章无欲望/目标句）',
    severity: 'blocking',
    exempt: true,
  },
  {
    code: 'R-P-09',
    group: 'P',
    title: '重复桥段（与近 5 章相似度 > 0.85）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-P-10',
    group: 'P',
    title: '节奏平坦（情绪曲线方差 < 0.15）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-P-11',
    group: 'P',
    title: '视角人物缺席（章卡 pov 出场 < 30%）',
    severity: 'blocking',
    exempt: true,
  },
  {
    code: 'R-P-12',
    group: 'P',
    title: '伏笔逾期（未回收且超过计划回收章/默认 30 章窗口）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-C-01',
    group: 'C',
    title: '姓名/别称不一致（未登记别名）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-C-02',
    group: 'C',
    title: '人物状态冲突（已死亡/重伤仍常态行动）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-C-03',
    group: 'C',
    title: '锁定字段漂移（外貌/年龄/身份）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-C-04',
    group: 'C',
    title: '能力越界（未登记能力或超等级）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-C-05',
    group: 'C',
    title: '地点冲突（同一时刻两处）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-C-06',
    group: 'C',
    title: '时间线冲突（顺序/时长矛盾）',
    severity: 'blocking',
    exempt: true,
  },
  {
    code: 'R-C-07',
    group: 'C',
    title: '物品冲突（已损毁/已交出再出现）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-C-08',
    group: 'C',
    title: '势力关系冲突（敌对→盟友无过渡）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-C-09',
    group: 'C',
    title: '称谓错误（称呼与关系不符）',
    severity: 'advisory',
    exempt: true,
  },
  { code: 'R-C-10', group: 'C', title: '世界硬规则违背', severity: 'blocking', exempt: false },
  { code: 'R-C-11', group: 'C', title: '引用未登记实体', severity: 'blocking', exempt: true },
  {
    code: 'R-C-12',
    group: 'C',
    title: '数值不一致（距离/人数/金额）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-X-01',
    group: 'X',
    title: '平台禁词提示（按 platform 词表）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-X-02',
    group: 'X',
    title: '敏感内容分级提示（政治/色情/暴力/自伤）',
    severity: 'advisory',
    exempt: false,
  },
  {
    code: 'R-X-03',
    group: 'X',
    title: '侵权风险（真实品牌/名人/歌词 > 8 字）',
    severity: 'blocking',
    exempt: true,
  },
  {
    code: 'R-X-04',
    group: 'X',
    title: '广告与联系方式（QQ/微信/网址/二维码）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-X-05',
    group: 'X',
    title: '真实地名敏感（按地区配置）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-X-06',
    group: 'X',
    title: '未成年人保护（未成年角色性/暴力描写）',
    severity: 'blocking',
    exempt: false,
  },
  {
    code: 'R-X-07',
    group: 'X',
    title: '医疗/法律建议口吻（"服用 X 可治愈"）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-X-08',
    group: 'X',
    title: '版权与 AI 标识缺失（投稿包必填）',
    severity: 'advisory',
    exempt: true,
  },
  { code: 'R-X-09', group: 'X', title: '外链/二维码', severity: 'advisory', exempt: true },
  { code: 'R-S-01', group: 'S', title: '句长分布偏离风格包', severity: 'advisory', exempt: true },
  { code: 'R-S-02', group: 'S', title: '对话占比偏离', severity: 'advisory', exempt: true },
  { code: 'R-S-03', group: 'S', title: '成语/四字格密度偏离', severity: 'advisory', exempt: true },
  {
    code: 'R-S-04',
    group: 'S',
    title: '修辞密度偏离（比喻/拟人/通感）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-S-05',
    group: 'S',
    title: '感官通道偏科（缺 3 类以上）',
    severity: 'advisory',
    exempt: true,
  },
  { code: 'R-S-06', group: 'S', title: '用词雅俗层级偏离', severity: 'advisory', exempt: true },
  {
    code: 'R-S-07',
    group: 'S',
    title: '标点节奏偏离（短句连用率）',
    severity: 'advisory',
    exempt: true,
  },
  {
    code: 'R-S-08',
    group: 'S',
    title: '段落呼吸偏离（段长分布）',
    severity: 'advisory',
    exempt: true,
  },
] as const

export const RULE_CODE_MAP: ReadonlyMap<string, RuleCodeDefinition> = new Map(
  RULE_CODES.map((code) => [code.code, code]),
)

export const BLOCKING_CODES = RULE_CODES.filter((code) => code.severity === 'blocking')
export const ADVISORY_CODES = RULE_CODES.filter((code) => code.severity === 'advisory')

/**
 * 每条机检码的消费方。
 *
 * 机检引擎永远消费全部 67 条；模型角色按职责消费其子集。没有消费方的规则
 * 不允许进入规则包，`tests/rules/guidance.spec.ts` 会做闭合校验。
 */
const GROUP_CONSUMERS: Record<RuleCodeGroup, RuleConsumer[]> = {
  F: ['drafter', 'reviewer', 'engine'],
  L: ['drafter', 'reviewer', 'engine'],
  P: ['drafter', 'reviewer', 'outliner', 'showrunner', 'engine'],
  C: [
    'drafter',
    'reviewer',
    'continuity',
    'archivist',
    'outliner',
    'worldsmith',
    'showrunner',
    'engine',
  ],
  X: ['drafter', 'reviewer', 'showrunner', 'engine'],
  S: ['drafter', 'reviewer', 'engine'],
}

function consumersForCode(code: string, group: RuleCodeGroup): RuleConsumer[] {
  const consumers = new Set<RuleConsumer>(GROUP_CONSUMERS[group])
  if (code === 'R-L-11' || code === 'R-P-11') consumers.add('continuity')
  if (code === 'R-P-01' || code === 'R-P-03' || code === 'R-P-12') consumers.add('archivist')
  if (code === 'R-C-10' || code === 'R-C-11') {
    consumers.add('worldsmith')
    consumers.add('outliner')
    consumers.add('showrunner')
  }
  if (code === 'R-P-05') consumers.add('worldsmith')
  if (code === 'R-X-02' || code === 'R-X-06') consumers.add('worldsmith')
  return [...consumers]
}

export const RULE_CONSUMERS: Readonly<Record<string, readonly RuleConsumer[]>> = Object.fromEntries(
  RULE_CODES.map((definition) => [
    definition.code,
    consumersForCode(definition.code, definition.group),
  ]),
)

export function codesByGroup(group: RuleCodeGroup): RuleCodeDefinition[] {
  return RULE_CODES.filter((code) => code.group === group)
}

export * from './detectors.js'
export * from './guidance.js'
export * from './human-texture.js'
export * from './rulepack-runtime.js'
export * from './rulepack-defaults.js'
export * from './style-metrics.js'

export interface RulepackIntegrity {
  dimensions: number
  dimensionTotal: number
  codes: number
  blocking: number
  advisory: number
  groups: Record<RuleCodeGroup, number>
}

export function inspectRulepackIntegrity(): RulepackIntegrity {
  const groups: Record<RuleCodeGroup, number> = { F: 0, L: 0, P: 0, C: 0, X: 0, S: 0 }
  for (const code of RULE_CODES) groups[code.group] += 1

  return {
    dimensions: SCORE_DIMENSIONS.length,
    dimensionTotal: SCORE_DIMENSIONS.reduce((sum, dimension) => sum + dimension.max, 0),
    codes: RULE_CODES.length,
    blocking: BLOCKING_CODES.length,
    advisory: ADVISORY_CODES.length,
    groups,
  }
}

export function assertRulepackIntegrity(
  report: RulepackIntegrity = inspectRulepackIntegrity(),
): void {
  const errors: string[] = []

  if (report.dimensions !== 15) errors.push(`维度数应为 15，实际 ${report.dimensions}`)
  if (report.dimensionTotal !== 150) errors.push(`维度总分应为 150，实际 ${report.dimensionTotal}`)
  if (report.codes !== 67) errors.push(`机检码应为 67，实际 ${report.codes}`)
  if (report.blocking !== 26) errors.push(`blocking 应为 26，实际 ${report.blocking}`)
  if (report.advisory !== 41) errors.push(`advisory 应为 41，实际 ${report.advisory}`)

  const expectedGroups: Record<RuleCodeGroup, number> = { F: 12, L: 14, P: 12, C: 12, X: 9, S: 8 }
  for (const [group, count] of Object.entries(expectedGroups) as [RuleCodeGroup, number][]) {
    if (report.groups[group] !== count) {
      errors.push(`R-${group} 组应为 ${count}，实际 ${report.groups[group]}`)
    }
  }

  if (errors.length > 0) throw new Error(errors.join('; '))
}

export interface LintOptions {
  quotes?: 'ascii' | 'curly'
  paragraphMax?: number
  wordsMin?: number
  wordsMax?: number
  minScore?: number
  /** 平台扩展选择；缺省时只加载主规则包。 */
  platform?: Platform
  /** 已加载的规则包运行时；缺省时使用全局配置根。 */
  rulepack?: RulepackRuntime
}

export interface LintFinding {
  code: string
  severity: GateSeverity
  message: string
  quote?: string
}

const HALF_WIDTH_PUNCT = /[\u4e00-\u9fff][,.?!:;][\u4e00-\u9fff]/u
const ZERO_WIDTH =
  // eslint-disable-next-line no-control-regex -- 不可见控制符检查本身需要匹配 C0/C1 控制字符区间
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/u
const HTML_TAG = /<[a-zA-Z/][^>]*>|&(?:[a-zA-Z][a-zA-Z0-9]+|#\d+|#x[0-9a-fA-F]+);/u
const MARKDOWN_RESIDUE =
  /((?<!\*)\*\*(?!\*)|(?<!_)__(?!_)|```|^\s*[-+*]\s|^\s*\d+[.)]\s|^\s*>|^\s*#{1,6}\s|^\s*(?:\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)\s*$|`|!\[[^\]]*\]\(|\[[^\]]+\]\(|^\s*\|)/mu
const CHAPTER_TITLE = /^# 第[0-9]+章\s+.+/u

function finding(code: string, message: string, quote?: string): LintFinding {
  const definition = RULE_CODE_MAP.get(code)
  return {
    code,
    // R-W-14 是评分维度而非 67 条机检码之一；字数越界在 PG-03 中始终是 blocking。
    severity: code === 'R-W-14' ? 'blocking' : (definition?.severity ?? 'advisory'),
    message,
    quote,
  }
}

function checkBrackets(text: string): boolean {
  return bracketsValid(text)
}

/** 确定性的基础 lint；语义类检查由模型/引擎在后续阶段补足。 */
export function lintText(text: string, options: LintOptions = {}): LintFinding[] {
  const findings: LintFinding[] = []
  const runtime = options.rulepack ?? activeRulepack(options.platform)
  const paragraphMax = options.paragraphMax ?? runtime?.thresholds.paragraphMax ?? 260
  const aiPhrases = runtime
    ? runtime.wordLists
      ? runtime.wordLists.aiPhrases
        ? runtime.words.aiPhrases
        : AI_PHRASES
      : runtime.words.aiPhrases.length
        ? runtime.words.aiPhrases
        : AI_PHRASES
    : AI_PHRASES
  const firstLine =
    text
      .split('\n')
      .find((line) => line.trim().length > 0)
      ?.trim() ?? ''

  const body = text.replace(/^\s*# 第\d+章[^\n]*(?:\n|$)/u, '')

  if (MARKDOWN_RESIDUE.test(body)) {
    findings.push(finding('R-F-01', '正文含 Markdown 残留'))
  }
  if (HTML_TAG.test(text)) findings.push(finding('R-F-02', '正文含 HTML 标签/实体'))
  if (text.includes('"') && (text.includes('“') || text.includes('”'))) {
    findings.push(finding('R-F-03', '直引号与弯引号混用'))
  }
  if (HALF_WIDTH_PUNCT.test(text)) findings.push(finding('R-F-04', '中文语境出现半角标点'))
  if (/\.{3,}|(?<!—)—(?!—)|(?<!-)--(?!-)/u.test(text)) {
    findings.push(finding('R-F-05', '省略号或破折号不合规'))
  }
  if (/^[ \t]+/mu.test(text)) findings.push(finding('R-F-06', '段首出现空格或制表符'))
  if (/(?:\r?\n[ \t]*){3,}/u.test(text)) findings.push(finding('R-F-07', '连续空行超过 2 行'))
  if (!CHAPTER_TITLE.test(firstLine)) {
    findings.push(finding('R-F-08', '章节标题应为「# 第N章 标题」'))
  }
  if (/！！|。。|，，|？？|；；/u.test(text)) findings.push(finding('R-F-09', '出现重复标点'))
  if (!checkBrackets(text)) findings.push(finding('R-F-10', '括号不配对或中英括号混用'))
  if (/[０-９]+|\d+万\s+字/u.test(text)) findings.push(finding('R-F-11', '数字与单位混排不合规'))
  if (ZERO_WIDTH.test(text)) findings.push(finding('R-F-12', '含零宽字符或不可见控制符'))

  for (const phrase of aiPhrases) {
    if (text.includes(phrase)) {
      findings.push(finding('R-L-01', `出现 AI 自述/套话：${phrase}`, phrase))
      break
    }
  }
  const tail = text.slice(-200)
  for (const phrase of SUMMARY_PHRASES) {
    if (tail.includes(phrase)) {
      findings.push(finding('R-L-02', `章末出现总结式收尾：${phrase}`, phrase))
      break
    }
  }
  if (/(https?:\/\/|www\.)/u.test(text)) findings.push(finding('R-X-09', '正文含外部链接'))
  if (/(QQ|微信|二维码)[:：]?\s*\d{5,}/u.test(text)) {
    findings.push(finding('R-X-04', '正文含联系方式或广告'))
  }

  for (const paragraph of contentParagraphs(text)) {
    if (countChars(paragraph) > paragraphMax) {
      findings.push(finding('R-L-09', `单段超过 ${paragraphMax} 字`))
      break
    }
  }

  if (options.wordsMin !== undefined && options.wordsMax !== undefined) {
    const chars = countChars(text)
    const tolerance = Math.ceil(options.wordsMax * 0.05)
    if (chars < options.wordsMin - tolerance || chars > options.wordsMax + tolerance) {
      findings.push(
        finding('R-W-14', `字数 ${chars} 不在 [${options.wordsMin}, ${options.wordsMax}] ±5% 内`),
      )
    }
  }

  // 与 detectAll 保持同一口径：规则包的 codes/overrides 可以调整严重度，
  // 不能让 lintText 继续返回编译期默认值，否则同一正文在不同入口得到不同结论。
  const resolved = findings.map((item) => {
    const severity = runtime?.codes[item.code]?.severity
    return severity && severity !== item.severity ? { ...item, severity } : item
  })
  return filterRulepackMutex(resolved, runtime)
}

export function countParagraphsSafe(text: string): number {
  return countParagraphs(text)
}

function gateForCode(code: string): GateFinding['gate'] {
  if (code.startsWith('R-X-')) return 'PG-11'
  if (code.startsWith('R-C-')) return 'PG-06'
  if (code.startsWith('R-P-')) return 'PG-05'
  if (code.startsWith('R-S-')) return 'PG-14'
  if (code === 'R-W-14') return 'PG-03'
  if (code.startsWith('R-F-')) return 'PG-04'
  return 'PG-15'
}

export function evaluateTextGates(text: string, options: LintOptions = {}): GateReport {
  const runtime = options.rulepack ?? activeRulepack()
  const findings = lintText(text, runtime ? { ...options, rulepack: runtime } : options)
  const blocking: GateFinding[] = []
  const advisory: GateFinding[] = []

  for (const item of findings) {
    const gateFinding: GateFinding = {
      gate: gateForCode(item.code),
      code: item.code,
      severity: item.severity,
      message: item.quote ? `${item.message}（${item.quote}）` : item.message,
    }
    if (item.severity === 'blocking') blocking.push(gateFinding)
    else advisory.push(gateFinding)
  }

  return {
    pass: blocking.length === 0,
    blocking,
    advisory,
    evaluatedAt: new Date().toISOString(),
    rulepackVersion: runtime?.version ?? RULEPACK_VERSION,
  }
}

export function assertScoreGate(
  total: number,
  groupA: number,
  allPositive: boolean,
  minScore = DEFAULT_MIN_SCORE,
): GateFinding[] {
  const findings: GateFinding[] = []
  if (total < minScore) {
    findings.push({
      gate: 'PG-07',
      code: 'R-W-01',
      severity: 'blocking',
      message: `总分 ${total} 低于门槛 ${minScore}`,
      fixHint: '定向修订后再评审',
    })
  }
  if (groupA < 60) {
    findings.push({
      gate: 'PG-07',
      code: 'R-W-02',
      severity: 'blocking',
      message: `A 组得分 ${groupA} 低于 60/90`,
      fixHint: '补强开篇、冲突、人物与情节推进',
    })
  }
  if (!allPositive) {
    findings.push({
      gate: 'PG-07',
      code: 'R-W-03',
      severity: 'blocking',
      message: '存在 0 分维度，视为未评',
      fixHint: '重新评审并补证据',
    })
  }
  return findings
}
