/**
 * 字数口径（规则书 §11.1，唯一实现）。
 * 引擎、UI、门控、导出都必须调用这里，不得各自 `text.length`。
 */

const graphemeSegmenter = new Intl.Segmenter('zh-Hans', { granularity: 'grapheme' })

/**
 * 去掉 Markdown 标记符，但保留正文内容与全部标点。
 * 注意：这里不做 HTML 清洗；HTML 由 R-F-02 lint 判定。
 */
export function stripMarkdown(text: string): string {
  return text
    .replace(/```/g, '')
    .replace(/`/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-+*]\s+/gm, '$1')
    .replace(/^(\s*)>\s?/gm, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(?<!\*)\*(?!\*)/g, '')
    .replace(/(?<!_)_(?!_)/g, '')
}

/**
 * 引擎、UI、门控、导出共用的字数口径。
 * - 排除空白与 Markdown 标记符
 * - 保留汉字、字母、数字、全部标点（省略号 …… 按 2 个码点计）
 * - emoji 按 grapheme 计 1
 */
export function countChars(text: string): number {
  const normalized = stripMarkdown(text).replace(/\s/gu, '')
  return [...graphemeSegmenter.segment(normalized)].length
}

export function countParagraphs(text: string): number {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split(/\r?\n/u)
        .filter((line) => !/^#{1,6}\s+/u.test(line.trim()))
        .join('\n')
        .trim(),
    )
    .filter(Boolean).length
}

const CHAPTER_PREFIX = /^第[0-9一二三四五六七八九十百千零两]+章[\s:：、.．·-]*/u

/**
 * 从 Markdown 首个一级标题提取章节名。
 * `# 第1章 雾` → `雾`；`# 雾` → `雾`；无标题时用 fallback。
 */
export function extractChapterTitle(text: string, fallback: string): string {
  const heading = text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('# '))
  if (!heading) return fallback
  const raw = heading.replace(/^#\s*/, '').trim()
  const cleaned = raw.replace(CHAPTER_PREFIX, '').trim()
  return cleaned || raw || fallback
}

/**
 * 去掉正文开头的一级标题，避免导出时标题重复。
 * 只处理第一个非空行，正文中的其它标题保留。
 */
export function stripChapterHeading(text: string): string {
  const lines = text.split('\n')
  const index = lines.findIndex((line) => line.trim().length > 0)
  if (index < 0 || !lines[index]?.trim().startsWith('# ')) return text
  lines.splice(index, 1)
  while (lines.length > 0 && lines[0]?.trim() === '') {
    lines.shift()
  }
  return lines.join('\n')
}

/**
 * 生成导出用章节标题，容忍标题本身已含“第 N 章”前缀。
 */
export function formatChapterHeading(chapterNo: number, title: string): string {
  const prefix = `第${chapterNo}章`
  return title.startsWith(prefix) ? title : `${prefix} ${title}`
}
