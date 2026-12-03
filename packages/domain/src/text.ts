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
    .map((paragraph) => paragraph.trim())
    .filter(Boolean).length
}
