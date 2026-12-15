import { formatChapterHeading } from '@inkcube/domain'

const SCENE_RULE = /^[ \t]*(?:\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)[ \t]*$/gmu
const SCENE_SEPARATOR = /^(?:\*{3,}|-{3,}|_{3,}|\*\s+\*\s+\*)$/u

/**
 * 场景转场是正文结构，不是 Markdown 标签。
 * 新正文统一使用单独一行 `……`；旧稿的 `***` / `---` / `___` 仍能识别为转场，
 * 但会由 R-F-01 标记为 Markdown 残留，促使正文迁移到 `……`。
 */
export function isSceneSeparator(paragraph: string): boolean {
  const value = paragraph.trim()
  return value === '……' || SCENE_SEPARATOR.test(value)
}

/**
 * 结尾是否明显像被截断的半句。
 *
 * `finishReason=length` 既可能是“半句被切”，也可能是“刚好顶到上限但句子
 * 完整”。只有后者不应触发整章重写；否则会在预算边界反复修复仍失败。
 * 这里只做保守判断：完整中文句子/对白/省略号结尾视为完整，其余交给
 * 后续门控（章末钩子、节拍覆盖）判断。
 */
export function looksTruncated(text: string): boolean {
  const value = text.trim()
  if (!value) return true
  return !/[。！？!?…”」』）)】\]]$/u.test(value)
}

/**
 * 确定性段落归并。
 *
 * 真实模型写长章时经常输出 100–160 个一句话短段，PG-03 的 12–80 段门控
 * 会反复阻断，而模型连续多轮“合并段落”仍可能不执行。这里只做不删字的
 * 结构归并：优先合并总字数最短、且合并后不超过单段上限的相邻段落；
 * 标题与场景转场不参与合并。
 *
 * 只处理段落过多；段落过少仍交给模型扩写，因为拆段需要语义判断。
 */
export function mergeExcessParagraphs(
  text: string,
  maxParagraphs = 80,
  maxCharsPerParagraph = 260,
): string {
  const trailingNewline = /\n$/u.test(text)
  const paragraphs = text
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
  if (paragraphs.length <= maxParagraphs) return text
  const protectedParagraph = (paragraph: string): boolean =>
    /^#\s+/u.test(paragraph) || isSceneSeparator(paragraph)
  const visibleChars = (value: string): number => value.replace(/\s/gu, '').length
  while (paragraphs.length > maxParagraphs) {
    let bestIndex = -1
    let bestChars = Number.POSITIVE_INFINITY
    for (let index = 0; index < paragraphs.length - 1; index += 1) {
      const left = paragraphs[index]!
      const right = paragraphs[index + 1]!
      if (protectedParagraph(left) || protectedParagraph(right)) continue
      const chars = visibleChars(`${left}${right}`)
      if (chars > maxCharsPerParagraph) continue
      if (chars < bestChars) {
        bestChars = chars
        bestIndex = index
      }
    }
    if (bestIndex < 0) break
    const left = paragraphs[bestIndex]!
    const right = paragraphs[bestIndex + 1]!
    // 中文直接拼接；两侧都是拉丁字母/数字时补一个空格，避免粘词。
    const separator = /[A-Za-z0-9]$/u.test(left) && /^[A-Za-z0-9]/u.test(right) ? ' ' : ''
    paragraphs.splice(bestIndex, 2, `${left}${separator}${right}`)
  }
  return `${paragraphs.join('\n\n')}${trailingNewline ? '\n' : ''}`
}

/**
 * 清理模型正文的 Markdown/排版残留。
 *
 * 目标：章节正文不出现任何 Markdown 标签。分割线统一转成单独一行 `……`，
 * 标题、强调、列表、引用、代码、链接、表格与 HTML 全部降级为纯文本；
 * 系统标题行由 normalizeChapterMarkdown 重新补在最前面。
 */
export function sanitizeGeneratedMarkdown(text: string): string {
  return (
    text
      .replaceAll('\r\n', '\n')
      .replaceAll('\r', '\n')
      .replace(/[\u200B-\u200F\uFEFF]/gu, '')
      .replace(/^\s*```[a-zA-Z0-9_-]*\s*$/gmu, '')
      // Markdown 分割线 → 场景转场
      .replace(SCENE_RULE, '……')
      // 标题、强调、删除线、行内代码
      .replace(/^#{1,6}\s+/gmu, '')
      .replace(/\*\*\*([^*\n]+)\*\*\*/gu, '$1')
      .replace(/\*\*([^*\n]+)\*\*/gu, '$1')
      .replace(/__([^_\n]+)__/gu, '$1')
      .replace(/~~([^~\n]+)~~/gu, '$1')
      .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/gu, '$1')
      .replace(/(?<!_)_([^_\n]+)_(?!_)/gu, '$1')
      .replace(/`([^`\n]+)`/gu, '$1')
      // 图片、链接、引用
      .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
      .replace(/^[ \t]*>\s?/gmu, '')
      // 无序 / 有序列表
      .replace(/^[ \t]*[-+*]\s+/gmu, '')
      .replace(/^[ \t]*\d+[.)]\s+/gmu, '')
      // 表格：分隔行删除，数据行降级为空格分隔
      .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/gmu, '')
      .replace(/^[ \t]*\|(.+)\|[ \t]*$/gmu, (_, inner: string) =>
        inner
          .split('|')
          .map((cell) => cell.trim())
          .join(' '),
      )
      // HTML 标签 / 实体
      .replace(/<[^>\n]+>/gu, '')
      .replace(/&[a-z]+;/gu, '')
      // 行尾双空格、单换行、段首缩进、标点与空行
      .replace(/[ \t]{2,}\n/gu, '\n\n')
      .replace(/([^\n])\n(?!\n)/gu, '$1\n\n')
      .replace(/^[ \t]+/gmu, '')
      .replace(/\.{3,}/gu, '……')
      .replace(/(?<!—)—(?!—)/gu, '——')
      .replace(/(?<!-)--(?!-)/gu, '——')
      .replace(/(?:^|\n)[ \t]*……[ \t]*(?:\n[ \t]*……[ \t]*)+/gu, '\n……\n')
      .replace(/\n{3,}/gu, '\n\n')
      .trim()
  )
}

const CHAPTER_HEADING_PREFIX = /^第[0-9一二三四五六七八九十百千零两]+章(?:\s|[:：、.．·-]|$)/u

/**
 * 统一章节正文标题：清洗 Markdown 后，无论模型返回无标题、错误章号、
 * 错误标题还是重复标题，都只保留一个正确的 `# 第N章 标题` 首行。
 * P3 初稿、字数修复稿与 P5 修订稿共用同一实现，避免只有一边校正标题。
 */
export function normalizeChapterMarkdown(raw: string, chapterNo: number, title: string): string {
  const value = sanitizeGeneratedMarkdown(raw)
  const fullHeading = formatChapterHeading(chapterNo, title)
  const expectedHeading = `# ${fullHeading}`
  const normalizedTitle = title
    .trim()
    .replace(/^第[0-9一二三四五六七八九十百千零两]+章[\s:：、.．·-]*/u, '')
  const body: string[] = []
  let scanningHead = true
  let scannedLines = 0
  for (const line of value.split('\n')) {
    const trimmed = line.trim()
    if (scanningHead && trimmed && scannedLines < 4) {
      scannedLines += 1
      const candidate = trimmed.replace(/^#{1,6}\s*/u, '').trim()
      const candidateTitle = candidate
        .replace(/^第[0-9一二三四五六七八九十百千零两]+章[\s:：、.．·-]*/u, '')
        .trim()
      if (
        candidate === fullHeading ||
        candidate === title.trim() ||
        CHAPTER_HEADING_PREFIX.test(candidate) ||
        (normalizedTitle && candidateTitle === normalizedTitle)
      ) {
        continue
      }
      scanningHead = false
    }
    body.push(line)
  }
  const cleaned = body
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .replace(/^\n+|\n+$/gu, '')
  if (!cleaned) return `${expectedHeading}\n`
  return mergeExcessParagraphs(`${expectedHeading}\n\n${cleaned}\n`)
}
