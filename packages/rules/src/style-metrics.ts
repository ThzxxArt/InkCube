import { countChars } from '@inkcube/domain'

/**
 * 风格指标的单一计算口径。
 *
 * 门控、质量台、稿件台与文档必须引用同一份实现，避免“界面显示一套、
 * 门控按另一套”的漂移。所有密度均按“每千字”归一化。
 */
export interface StyleMetricMeasurement {
  code: string
  label: string
  value: number
  min: number
  max: number
  pass: boolean
}

export const STYLE_METRIC_LABELS: Record<string, string> = {
  'R-S-01': '平均句长',
  'R-S-02': '对话占比',
  'R-S-03': '成语/四字格密度',
  'R-S-04': '修辞密度',
  'R-S-07': '短句率',
  'R-S-08': '段长中位',
}

const SCENE_SEPARATOR = /^(?:……|\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)$/u

function bodyOf(text: string): string {
  return text
    .split('\n')
    .filter((line) => !line.startsWith('# ') && !SCENE_SEPARATOR.test(line.trim()))
    .join('\n')
}

function sentencesOf(text: string): string[] {
  return bodyOf(text)
    .split(/[。！？!?]/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
}

function paragraphsOf(text: string): string[] {
  return bodyOf(text)
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0 && !SCENE_SEPARATOR.test(paragraph))
}

function quotedChars(text: string): number {
  let total = 0
  for (const match of text.matchAll(/[“"「](.*?)[”"」]/gu)) total += countChars(match[1] as string)
  return total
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

function density(count: number, chars: number): number {
  // 调用方已处理空文本；这里保持纯数学换算。
  return count / (chars / 1000)
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle] as number
  return ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
}

/**
 * 常用四字成语词表。
 *
 * 这里刻意不追求完整词典：规则只需要一个可解释、可复核的“成语/四字格”
 * 近似统计。词表覆盖悬疑、动作、心理与日常叙事中的高频成语；未收录的
 * 四字格由下方结构模式补充。真正权威的词典应由规则包插件提供。
 */
const COMMON_IDIOMS = [
  '不寒而栗',
  '毛骨悚然',
  '若无其事',
  '不动声色',
  '小心翼翼',
  '难以置信',
  '迫不及待',
  '理所当然',
  '无可奈何',
  '不由自主',
  '恍然大悟',
  '不知所措',
  '毫不犹豫',
  '半信半疑',
  '若有所思',
  '心照不宣',
  '面面相觑',
  '屏息凝神',
  '蹑手蹑脚',
  '悄无声息',
  '万籁俱寂',
  '鸦雀无声',
  '死气沉沉',
  '阴森恐怖',
  '心惊肉跳',
  '魂飞魄散',
  '提心吊胆',
  '胆战心惊',
  '草木皆兵',
  '风声鹤唳',
  '四面楚歌',
  '危机四伏',
  '暗流涌动',
  '波谲云诡',
  '扑朔迷离',
  '错综复杂',
  '盘根错节',
  '抽丝剥茧',
  '顺藤摸瓜',
  '水落石出',
  '真相大白',
  '一目了然',
  '显而易见',
  '不言而喻',
  '意味深长',
  '耐人寻味',
  '回味无穷',
  '意犹未尽',
  '戛然而止',
  '突如其来',
  '猝不及防',
  '防不胜防',
  '措手不及',
  '手忙脚乱',
  '镇定自若',
  '从容不迫',
  '泰然自若',
  '面不改色',
  '不动如山',
  '目光如炬',
  '炯炯有神',
  '目不转睛',
  '聚精会神',
  '全神贯注',
  '心无旁骛',
  '屏气敛息',
  '轻手轻脚',
  '鬼鬼祟祟',
  '偷偷摸摸',
  '形迹可疑',
  '行踪不明',
  '下落不明',
  '生死未卜',
  '凶多吉少',
  '九死一生',
  '死里逃生',
  '劫后余生',
  '心有余悸',
  '记忆犹新',
  '历历在目',
  '恍如隔世',
  '物是人非',
  '时过境迁',
  '沧海桑田',
  '斗转星移',
  '光阴似箭',
  '日月如梭',
  '夜以继日',
  '废寝忘食',
  '孜孜不倦',
  '锲而不舍',
  '持之以恒',
  '坚持不懈',
  '全力以赴',
  '竭尽全力',
  '尽心尽力',
  '千方百计',
  '想方设法',
  '费尽心机',
  '绞尽脑汁',
  '冥思苦想',
  '深思熟虑',
  '三思而行',
  '谨小慎微',
  '如履薄冰',
  '战战兢兢',
  '诚惶诚恐',
  '毕恭毕敬',
  '彬彬有礼',
  '温文尔雅',
  '文质彬彬',
  '落落大方',
  '从容自若',
  '谈笑风生',
  '滔滔不绝',
  '口若悬河',
  '妙语连珠',
  '一言不发',
  '沉默寡言',
  '三缄其口',
  '守口如瓶',
  '欲言又止',
  '吞吞吐吐',
  '支支吾吾',
  '含糊其辞',
  '闪烁其词',
  '直言不讳',
  '一针见血',
  '入木三分',
  '淋漓尽致',
  '恰到好处',
  '天衣无缝',
  '无懈可击',
  '完美无缺',
  '十全十美',
  '无可挑剔',
  '不足为奇',
  '司空见惯',
  '习以为常',
  '屡见不鲜',
  '前所未有',
  '空前绝后',
  '独一无二',
  '举世无双',
  '闻名遐迩',
  '家喻户晓',
  '人尽皆知',
  '众所周知',
  '有目共睹',
] as const

const IDIOM_PATTERNS = [
  // AABB：密密麻麻、浩浩荡荡
  /([\u4e00-\u9fff])\1([\u4e00-\u9fff])\2/gu,
  // ABAC：自言自语、患得患失
  /([\u4e00-\u9fff])([\u4e00-\u9fff])\1([\u4e00-\u9fff])/gu,
  // ABCB：将计就计、一了百了
  /([\u4e00-\u9fff])([\u4e00-\u9fff])([\u4e00-\u9fff])\2/gu,
  // ABCC：生机勃勃、得意洋洋
  /([\u4e00-\u9fff])([\u4e00-\u9fff])([\u4e00-\u9fff])\3/gu,
  // AABC：津津有味、历历在目
  /([\u4e00-\u9fff])\1([\u4e00-\u9fff])([\u4e00-\u9fff])/gu,
] as const

/**
 * 成语/四字格密度。
 *
 * 统计口径：内置高频成语词表命中 + 五类四字结构（AABB/ABAC/ABCB/ABCC/AABC）。
 * 同一位置只计一次，避免词表与结构模式重复计数。它不是完整词典，
 * 但能稳定区分“完全不用四字格”和“有文采意识”的文本。
 */
export function idiomDensity(text: string): number {
  const chars = countChars(text)
  if (chars === 0) return 0
  const positions = new Set<number>()
  for (const idiom of COMMON_IDIOMS) {
    let cursor = 0
    while (cursor < text.length) {
      const index = text.indexOf(idiom, cursor)
      if (index < 0) break
      positions.add(index)
      cursor = index + idiom.length
    }
  }
  for (const pattern of IDIOM_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      positions.add(match.index as number)
    }
  }
  return density(positions.size, chars)
}

const XIANG_NON_METAPHOR =
  /(?:好像|画像|偶像|图像|像素|肖像|雕像|塑像|影像|镜像|像样|不像|人像|录像|头像|佛像|神像|实像|虚像|像片|相像|像话)/gu
const RHETORIC_MARKERS = ['仿佛', '如同', '宛如', '犹如', '好似', '恰似', '似的'] as const

/** 修辞标记数：明确比喻词 + 独立作比喻的“像”（排除好像/画像等普通词）。 */
export function countRhetoricMarkers(text: string): number {
  const explicit = RHETORIC_MARKERS.reduce((sum, marker) => sum + occurrences(text, marker), 0)
  const stripped = text.replace(XIANG_NON_METAPHOR, '')
  return explicit + occurrences(stripped, '像')
}

/** 修辞标记密度：明确比喻词，不把普通“如果/如今”算进去。 */
export function rhetoricDensity(text: string): number {
  const chars = countChars(text)
  if (chars === 0) return 0
  return density(countRhetoricMarkers(text), chars)
}

/** R-S-01/02/03/04/07/08 的原始值；R-S-05/06 是分类判断，不在此表。 */
export function styleMetricValues(text: string): Record<string, number> {
  // 标题行不参与风格指标：句数、字数、对话占比、段长使用同一正文口径。
  const body = bodyOf(text)
  const chars = countChars(body)
  const sentences = sentencesOf(text)
  const paragraphs = paragraphsOf(text)
  return {
    'R-S-01': sentences.length === 0 ? 0 : chars / sentences.length,
    'R-S-02': chars === 0 ? 0 : quotedChars(body) / chars,
    'R-S-03': idiomDensity(body),
    'R-S-04': rhetoricDensity(body),
    'R-S-07':
      sentences.length === 0
        ? 0
        : sentences.filter((sentence) => countChars(sentence) <= 8).length / sentences.length,
    'R-S-08': median(paragraphs.map(countChars)),
  }
}

/** 把原始值映射到目标区间，供门控、修订提示与风格页共用。 */
export function measureStyleMetrics(
  text: string,
  targets: Record<string, [number, number]>,
): StyleMetricMeasurement[] {
  const values = styleMetricValues(text)
  return Object.entries(targets)
    .filter(([code]) => values[code] !== undefined && STYLE_METRIC_LABELS[code] !== undefined)
    .map(([code, [min, max]]) => {
      const value = values[code] as number
      return {
        code,
        label: STYLE_METRIC_LABELS[code] as string,
        value,
        min,
        max,
        pass: value >= min && value <= max,
      }
    })
}
