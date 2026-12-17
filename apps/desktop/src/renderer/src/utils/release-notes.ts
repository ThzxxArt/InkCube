/**
 * Release Notes 安全渲染器（Markdown + GitHub HTML 双模式）。
 *
 * 更新中心的 Release 正文来自 GitHub API（Markdown）、测试 feed，或
 * electron-updater 在 API 不可用时回退的 releases.atom HTML。Markdown 走
 * 本文件的受控解析；HTML 交给 release-notes-html.ts 的白名单解析器。
 * 两种输入都不会执行原始 HTML、脚本或加载远端图片。
 */
import {
  escapeReleaseHtml,
  looksLikeHtmlReleaseNotes,
  releaseHtmlExcerpt,
  renderReleaseHtmlNotes,
} from './release-notes-html.js'

export { escapeReleaseHtml }

const MAX_NOTES_CHARS = 200_000
const STASH_START = '\uE000'
const STASH_END = '\uE001'
const PLACEHOLDER_PATTERN = new RegExp(`${STASH_START}(\\d+)${STASH_END}`, 'gu')

function stripStashMarkers(value: string): string {
  return value.split(STASH_START).join('').split(STASH_END).join('')
}

function safeHref(raw: string): string | undefined {
  const value = raw.trim()
  if (!value || value.length > 1000) return undefined
  if (/^(?:https?:\/\/|mailto:|\/(?!\/)|#|\.{1,2}\/)/iu.test(value)) return value
  return undefined
}

function renderInline(raw: string, depth = 0): string {
  if (depth > 6) return escapeReleaseHtml(raw)
  const placeholders: string[] = []
  const stash = (html: string): string => {
    placeholders.push(html)
    return `${STASH_START}${placeholders.length - 1}${STASH_END}`
  }
  let text = stripStashMarkers(raw)
  // 反斜杠转义的字面字符先占位，避免被后续强调规则吃掉。
  text = text.replace(/\\([\\`*{}[\]()#+\-.!_>~|])/gu, (_match, char: string) =>
    stash(escapeReleaseHtml(char)),
  )
  // 行内代码优先占位，内部不再解析强调/链接。
  text = text.replace(/(`+)([^`\n]+?)\1/gu, (_match, _ticks: string, code: string) =>
    stash(`<code class="release-inline-code">${escapeReleaseHtml(code)}</code>`),
  )
  // 图片不发起外部请求，只显示说明文字与可选标题。
  text = text.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu,
    (_match, alt: string, url: string) => {
      const href = safeHref(url)
      return stash(
        href
          ? `<span class="release-note-image" title="${escapeReleaseHtml(href)}">图片：${escapeReleaseHtml(
              alt || '未命名',
            )}</span>`
          : escapeReleaseHtml(alt),
      )
    },
  )
  text = text.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu,
    (_match, label: string, url: string) => {
      const href = safeHref(url)
      const content = renderInline(label, depth + 1)
      return stash(
        href
          ? `<a class="release-note-link" href="${escapeReleaseHtml(
              href,
            )}" data-release-link="1" rel="noreferrer noopener">${content}</a>`
          : content,
      )
    },
  )
  text = escapeReleaseHtml(text)
  text = text.replace(/\*\*\*([^*\n]+?)\*\*\*/gu, '<strong><em>$1</em></strong>')
  text = text.replace(/\*\*([^*\n]+?)\*\*/gu, '<strong>$1</strong>')
  text = text.replace(/__([^_\n]+?)__/gu, '<strong>$1</strong>')
  text = text.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/gu, '$1<em>$2</em>')
  text = text.replace(/(^|[^\p{L}\p{N}_])_([^_\n]+?)_(?![\p{L}\p{N}_])/gu, '$1<em>$2</em>')
  text = text.replace(/~~([^~\n]+?)~~/gu, '<del>$1</del>')
  text = text.replace(/\n/gu, '<br>')
  return text.replace(
    PLACEHOLDER_PATTERN,
    (_match, index: string) => placeholders[Number(index)] ?? '',
  )
}

function splitTableRow(line: string): string[] {
  let value = line.trim()
  if (value.startsWith('|')) value = value.slice(1)
  if (value.endsWith('|')) value = value.slice(0, -1)
  return value.split(/(?<!\\)\|/u).map((cell) => cell.replace(/\\\|/gu, '|').trim())
}

function isTableSeparator(line: string): boolean {
  if (!line.includes('|')) return false
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/u.test(cell))
}

function isFence(line: string): RegExpExecArray | null {
  return /^\s{0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_+-]*)\s*$/u.exec(line)
}

function isHeading(line: string): boolean {
  return /^\s{0,3}#{1,6}[ \t]+/u.test(line)
}

function isListItem(line: string): boolean {
  return /^(\s*)([-*+]|\d+[.)])[ \t]+/u.test(line)
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? ''
  if (/^\s*$/u.test(line)) return true
  if (isFence(line) || isHeading(line) || isListItem(line)) return true
  if (/^\s{0,3}>/u.test(line)) return true
  if (/^\s{0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/u.test(line)) return true
  if (line.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1] ?? '')) {
    return true
  }
  return false
}

interface ListItem {
  indent: number
  ordered: boolean
  text: string
  task?: boolean
}

function renderList(items: ListItem[]): string {
  const stack: Array<{ indent: number; tag: 'ul' | 'ol' }> = []
  let html = ''
  for (const item of items) {
    const tag = item.ordered ? 'ol' : 'ul'
    while (stack.length > 0 && item.indent < (stack[stack.length - 1]?.indent ?? 0)) {
      const frame = stack.pop()
      if (frame) html += `</li></${frame.tag}>`
    }
    const top = stack[stack.length - 1]
    if (!top) {
      html += `<${tag} class="release-list">`
      stack.push({ indent: item.indent, tag })
    } else if (item.indent > top.indent) {
      html += `<${tag} class="release-list release-list-nested">`
      stack.push({ indent: item.indent, tag })
    } else if (top.tag !== tag) {
      html += `</li></${top.tag}><${tag} class="release-list">`
      stack[stack.length - 1] = { indent: item.indent, tag }
    } else {
      html += '</li>'
    }
    const task =
      item.task === undefined
        ? ''
        : `<span class="release-task ${item.task ? 'is-done' : ''}" aria-hidden="true">${
            item.task ? '✓' : '○'
          }</span>`
    html += `<li class="release-list-item">${task}${renderInline(item.text)}`
  }
  while (stack.length > 0) {
    const frame = stack.pop()
    if (frame) html += `</li></${frame.tag}>`
  }
  return html
}

function renderBlocks(lines: string[], depth = 0): string {
  const blocks: string[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index] ?? ''
    if (/^\s*$/u.test(line)) {
      index += 1
      continue
    }
    const fence = isFence(line)
    if (fence) {
      const marker = fence[1] ?? '```'
      const markerChar = marker[0] ?? '`'
      const minimum = marker.length
      const lang = fence[2] ?? ''
      const code: string[] = []
      index += 1
      while (index < lines.length) {
        const current = lines[index] ?? ''
        const close = /^\s{0,3}(`{3,}|~{3,})\s*$/u.exec(current)
        if (close && close[1]?.[0] === markerChar && close[1].length >= minimum) {
          index += 1
          break
        }
        code.push(current)
        index += 1
      }
      blocks.push(
        `<div class="release-code-block"><div class="release-code-bar"><span>${escapeReleaseHtml(
          lang || 'text',
        )}</span><em>code</em></div><pre class="release-code"><code>${escapeReleaseHtml(
          code.join('\n'),
        )}</code></pre></div>`,
      )
      continue
    }
    const heading = /^\s{0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*$/u.exec(line)
    if (heading) {
      const level = heading[1]?.length ?? 1
      blocks.push(
        `<h${level} class="release-heading release-h${level}">${renderInline(
          heading[2] ?? '',
        )}</h${level}>`,
      )
      index += 1
      continue
    }
    if (/^\s{0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/u.test(line)) {
      blocks.push('<hr class="release-rule">')
      index += 1
      continue
    }
    if (
      line.includes('|') &&
      index + 1 < lines.length &&
      isTableSeparator(lines[index + 1] ?? '')
    ) {
      const headers = splitTableRow(line)
      const separators = splitTableRow(lines[index + 1] ?? '')
      const alignments = headers.map((_header, cellIndex) => {
        const separator = separators[cellIndex] ?? ''
        if (separator.startsWith(':') && separator.endsWith(':')) return 'center'
        if (separator.endsWith(':')) return 'right'
        return 'left'
      })
      index += 2
      const rows: string[][] = []
      while (index < lines.length) {
        const current = lines[index] ?? ''
        if (/^\s*$/u.test(current) || !current.includes('|')) break
        rows.push(splitTableRow(current))
        index += 1
      }
      const head = headers
        .map(
          (cell, cellIndex) =>
            `<th class="release-align-${alignments[cellIndex] ?? 'left'}">${renderInline(cell)}</th>`,
        )
        .join('')
      const body = rows
        .map((row) => {
          const cells = headers
            .map((_header, cellIndex) => {
              const cell = row[cellIndex] ?? ''
              return `<td class="release-align-${
                alignments[cellIndex] ?? 'left'
              }">${renderInline(cell)}</td>`
            })
            .join('')
          return `<tr>${cells}</tr>`
        })
        .join('')
      blocks.push(
        `<div class="release-table-wrap"><table class="release-table"><thead><tr>${head}</tr></thead>${
          body ? `<tbody>${body}</tbody>` : ''
        }</table></div>`,
      )
      continue
    }
    if (/^\s{0,3}>/u.test(line)) {
      const quoteLines: string[] = []
      while (index < lines.length && /^\s{0,3}>/u.test(lines[index] ?? '')) {
        quoteLines.push((lines[index] ?? '').replace(/^\s{0,3}>[ \t]?/u, ''))
        index += 1
      }
      const inner =
        depth > 4 ? escapeReleaseHtml(quoteLines.join('\n')) : renderBlocks(quoteLines, depth + 1)
      blocks.push(`<blockquote class="release-quote">${inner}</blockquote>`)
      continue
    }
    if (isListItem(line)) {
      const items: ListItem[] = []
      while (index < lines.length) {
        const current = lines[index] ?? ''
        if (/^\s*$/u.test(current)) {
          const next = lines[index + 1]
          if (next !== undefined && isListItem(next)) {
            index += 1
            continue
          }
          break
        }
        const match = /^(\s*)([-*+]|\d+[.)])[ \t]+(.*)$/u.exec(current)
        if (!match) {
          // 列表项的续行：缩进文本并入上一项。
          const previous = items[items.length - 1]
          if (previous && /^\s{2,}\S/u.test(current) && !isBlockStart(lines, index)) {
            previous.text += `\n${current.trim()}`
            index += 1
            continue
          }
          break
        }
        const indentText = (match[1] ?? '').replace(/\t/gu, '  ')
        let text = match[3] ?? ''
        let task: boolean | undefined
        const taskMatch = /^\[([ xX])\][ \t]+(.*)$/u.exec(text)
        if (taskMatch) {
          task = taskMatch[1]?.toLowerCase() === 'x'
          text = taskMatch[2] ?? ''
        }
        items.push({
          indent: indentText.length,
          ordered: /^\d/u.test(match[2] ?? ''),
          text,
          ...(task !== undefined ? { task } : {}),
        })
        index += 1
      }
      blocks.push(renderList(items))
      continue
    }
    const paragraph: string[] = [line]
    index += 1
    while (index < lines.length && !isBlockStart(lines, index)) {
      paragraph.push(lines[index] ?? '')
      index += 1
    }
    blocks.push(`<p class="release-paragraph">${renderInline(paragraph.join('\n'))}</p>`)
  }
  return blocks.join('')
}

/** 将 Release Markdown 或 GitHub HTML 渲染为受控 HTML（远端文本均已过滤/转义）。 */
export function renderReleaseNotes(notes: string): string {
  const normalized = stripStashMarkers(notes ?? '').replace(/\r\n?/gu, '\n')
  if (!normalized.trim()) return ''
  if (looksLikeHtmlReleaseNotes(normalized)) {
    return renderReleaseHtmlNotes(normalized.slice(0, MAX_NOTES_CHARS))
  }
  const lines = normalized.slice(0, MAX_NOTES_CHARS).split('\n')
  return renderBlocks(lines)
}

/** 设置页卡片摘要：从 Markdown 或 HTML 发布说明提取可读文本。 */
export function releaseNotesExcerpt(notes: string, maxChars = 140): string {
  const normalized = (notes ?? '').replace(/\r\n?/gu, '\n')
  if (looksLikeHtmlReleaseNotes(normalized)) {
    return releaseHtmlExcerpt(normalized.slice(0, MAX_NOTES_CHARS), maxChars)
  }
  const plain = normalized
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])\s*/gmu, '')
    .replace(/[*_`~|]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .replace(/\s+([：，。；！？、）】》])/gu, '$1')
    .trim()
  if (!plain) return ''
  return plain.length > maxChars ? `${plain.slice(0, maxChars)}…` : plain
}
