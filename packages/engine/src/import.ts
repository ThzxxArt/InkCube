import { countChars } from '@inkcube/domain'

export interface RawChapter {
  title: string
  content: string
  startLine: number
  chars: number
}

export interface SplitOptions {
  headingPattern?: RegExp
  includePreamble?: boolean
}

const DEFAULT_HEADING =
  /^#{0,6}\s*(?:第[0-9一二三四五六七八九十百千零两]+章|楔子|序章|尾声|后记|番外)(?![^\n]*[。！？!?])[^\n]{0,40}$/u

/**
 * 既有稿切分：默认识别“第N章 / 楔子 / 序章 / 尾声 / 后记 / 番外”。
 * 返回预览数据，不直接落盘；用户确认边界后再导入。
 */
export function splitManuscript(text: string, options: SplitOptions = {}): RawChapter[] {
  const pattern = options.headingPattern ?? DEFAULT_HEADING
  const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')
  const headings: Array<{ index: number; title: string }> = []
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim()
    if (trimmed.length > 0 && pattern.test(trimmed)) {
      headings.push({ index, title: trimmed.replace(/^#{1,6}\s*/u, '') })
    }
  }

  if (headings.length === 0) {
    const content = lines.join('\n').trim()
    return content.length === 0
      ? []
      : [{ title: '正文', content, startLine: 1, chars: countChars(content) }]
  }

  const chapters: RawChapter[] = []
  const preamble = lines
    .slice(0, headings[0]?.index ?? 0)
    .join('\n')
    .trim()
  if ((options.includePreamble ?? true) && preamble.length > 0) {
    chapters.push({ title: '前言', content: preamble, startLine: 1, chars: countChars(preamble) })
  }
  for (const [position, heading] of headings.entries()) {
    const next = headings[position + 1]?.index ?? lines.length
    const content = lines
      .slice(heading.index + 1, next)
      .join('\n')
      .trim()
    chapters.push({
      title: heading.title,
      content,
      startLine: heading.index + 1,
      chars: countChars(content),
    })
  }
  return chapters
}
