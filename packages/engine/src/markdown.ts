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
 * 清理模型正文的 Markdown/排版残留。
 *
 * 目标：章节正文不出现任何 Markdown 标签。分割线统一转成单独一行 `……`，
 * 标题、强调、列表、引用、代码、链接、表格与 HTML 全部降级为纯文本；
 * 系统标题行由 normalizeDraft / normalizeRevision 重新补在最前面。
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
