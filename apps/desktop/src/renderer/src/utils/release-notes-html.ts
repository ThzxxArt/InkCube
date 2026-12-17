/**
 * Release Notes HTML 安全渲染器。
 *
 * GitHub Releases API 被限流/不可达时，electron-updater 会从 releases.atom
 * 读取 `<content type="html">`，其中的 Release 正文是 HTML 而不是 Markdown。
 * 这里用纯字符串解析器把远端 HTML 归一化为应用自己的受控 HTML：
 * 只接受白名单标签与属性，丢弃脚本/样式等危险内容，所有文本与属性一律转义，
 * 链接只允许安全协议，图片只显示说明文字而不加载远端资源。
 */

const MAX_HTML_NOTES_CHARS = 200_000
const DROP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'noscript',
  'noembed',
  'noframes',
  'plaintext',
  'template',
  'svg',
  'math',
  'textarea',
  'title',
  'head',
  'meta',
  'link',
  'base',
])
const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'command',
  'embed',
  'hr',
  'img',
  'input',
  'keygen',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])
const BLOCK_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'blockquote',
  'ul',
  'ol',
  'table',
  'pre',
  'hr',
])
const BLOCK_CONTAINERS = new Set([
  'div',
  'section',
  'article',
  'main',
  'header',
  'footer',
  'aside',
  'figure',
  'figcaption',
  'details',
  'summary',
  'dl',
  'dt',
  'dd',
])
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  copy: '©',
  reg: '®',
  trade: '™',
}

interface HtmlTextNode {
  type: 'text'
  text: string
}

interface HtmlElementNode {
  type: 'element'
  tag: string
  attrs: Record<string, string>
  children: HtmlNode[]
}

type HtmlNode = HtmlTextNode | HtmlElementNode

interface ParsedTag {
  tag: string
  closing: boolean
  attrs: Record<string, string>
  selfClosing: boolean
  end: number
}

export function escapeReleaseHtml(value: string): string {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;')
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]+);/gu, (match, body: string) => {
    if (body.startsWith('#')) {
      const hex = body[1]?.toLowerCase() === 'x'
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10)
      if (
        !Number.isInteger(code) ||
        code <= 0 ||
        code > 0x10ffff ||
        (code >= 0xd800 && code <= 0xdfff)
      ) {
        return match
      }
      try {
        return String.fromCodePoint(code)
      } catch {
        return match
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match
  })
}

function safeHref(raw: string): string | undefined {
  const value = raw.trim()
  if (!value || value.length > 1000) return undefined
  if (/^(?:https?:\/\/|mailto:|\/(?!\/)|#|\.{1,2}\/)/iu.test(value)) return value
  return undefined
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu
  let match: RegExpExecArray | null
  while ((match = pattern.exec(raw))) {
    const name = match[1]?.toLowerCase()
    if (!name || Object.hasOwn(attrs, name)) continue
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attrs
}

function parseTagAt(input: string, start: number): ParsedTag | null {
  if (input[start] !== '<') return null
  let cursor = start + 1
  let closing = false
  if (input[cursor] === '/') {
    closing = true
    cursor += 1
  }
  const nameMatch = /^[A-Za-z][A-Za-z0-9:-]*/u.exec(input.slice(cursor))
  if (!nameMatch) return null
  const tag = nameMatch[0].toLowerCase()
  cursor += nameMatch[0].length
  let quote = ''
  let close = -1
  for (let index = cursor; index < input.length; index += 1) {
    const char = input[index] ?? ''
    if (quote) {
      if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === '<') return null
    if (char === '>') {
      close = index
      break
    }
  }
  if (close < 0) return null
  let region = input.slice(cursor, close)
  let selfClosing = false
  if (/\/\s*$/u.test(region)) {
    selfClosing = true
    region = region.replace(/\/\s*$/u, '')
  }
  return {
    tag,
    closing,
    attrs: closing ? {} : parseAttributes(region),
    selfClosing,
    end: close + 1,
  }
}

function parseHtml(input: string): HtmlNode[] {
  const root: HtmlElementNode = { type: 'element', tag: '#root', attrs: {}, children: [] }
  const stack: HtmlElementNode[] = [root]
  let text = ''
  let index = 0

  const appendText = (value: string): void => {
    if (!value) return
    const parent = stack[stack.length - 1]
    if (!parent) return
    const previous = parent.children[parent.children.length - 1]
    if (previous?.type === 'text') previous.text += value
    else parent.children.push({ type: 'text', text: value })
  }
  const flushText = (): void => {
    if (!text) return
    appendText(decodeEntities(text))
    text = ''
  }

  while (index < input.length) {
    const char = input[index] ?? ''
    if (char !== '<') {
      text += char
      index += 1
      continue
    }
    if (input.startsWith('<!--', index)) {
      flushText()
      const end = input.indexOf('-->', index + 4)
      index = end >= 0 ? end + 3 : input.length
      continue
    }
    if (input.startsWith('<![CDATA[', index)) {
      flushText()
      const end = input.indexOf(']]>', index + 9)
      appendText(decodeEntities(input.slice(index + 9, end >= 0 ? end : input.length)))
      index = end >= 0 ? end + 3 : input.length
      continue
    }
    if (input[index + 1] === '!' || input[index + 1] === '?') {
      flushText()
      const end = input.indexOf('>', index + 2)
      index = end >= 0 ? end + 1 : input.length
      continue
    }
    const parsed = parseTagAt(input, index)
    if (!parsed) {
      text += '<'
      index += 1
      continue
    }
    flushText()
    index = parsed.end
    if (DROP_CONTENT_TAGS.has(parsed.tag)) {
      if (!parsed.closing && !parsed.selfClosing && !VOID_TAGS.has(parsed.tag)) {
        const closePattern = new RegExp(`</${parsed.tag}\\s*>`, 'iu')
        const match = closePattern.exec(input.slice(index))
        index = match ? index + match.index + match[0].length : input.length
      }
      continue
    }
    if (parsed.closing) {
      let matched = -1
      for (let depth = stack.length - 1; depth > 0; depth -= 1) {
        if (stack[depth]?.tag === parsed.tag) {
          matched = depth
          break
        }
      }
      if (matched > 0) stack.length = matched
      continue
    }
    const node: HtmlElementNode = {
      type: 'element',
      tag: parsed.tag,
      attrs: parsed.attrs,
      children: [],
    }
    const parent = stack[stack.length - 1]
    parent?.children.push(node)
    if (!VOID_TAGS.has(parsed.tag) && !parsed.selfClosing && stack.length < 128) {
      stack.push(node)
    }
  }
  flushText()
  return root.children
}

function nodeText(node: HtmlNode, blockSpacing = false): string {
  if (node.type === 'text') return node.text
  if (node.tag === 'img') {
    const alt = (node.attrs['alt'] ?? '').trim() || '未命名'
    return blockSpacing ? ` 图片：${alt} ` : `图片：${alt}`
  }
  if (node.tag === 'br') return blockSpacing ? ' ' : '\n'
  if (node.tag === 'input') return ''
  if (node.tag === 'pre' || node.tag === 'code') {
    return node.children.map((child) => nodeText(child, false)).join('')
  }
  const inner = node.children.map((child) => nodeText(child, blockSpacing)).join('')
  if (blockSpacing && (BLOCK_TAGS.has(node.tag) || BLOCK_CONTAINERS.has(node.tag))) {
    return ` ${inner} `
  }
  return inner
}

function plainText(nodes: HtmlNode[]): string {
  return nodes
    .map((node) => nodeText(node, true))
    .join(' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

function alignClass(node: HtmlElementNode): string {
  const align = (node.attrs['align'] ?? '').trim().toLowerCase()
  if (align === 'center') return 'release-align-center'
  if (align === 'right') return 'release-align-right'
  return 'release-align-left'
}

function codeLanguage(node: HtmlElementNode): string {
  const direct = (node.attrs['lang'] ?? node.attrs['data-lang'] ?? '').trim()
  if (direct) return direct.slice(0, 40)
  const code = node.children.find(
    (child): child is HtmlElementNode => child.type === 'element' && child.tag === 'code',
  )
  const cls = code?.attrs['class'] ?? node.attrs['class'] ?? ''
  const match = /(?:^|\s)language-([A-Za-z0-9_+.-]+)/u.exec(cls)
  return match?.[1]?.slice(0, 40) ?? ''
}

function renderCodeBlock(text: string, language: string): string {
  return `<div class="release-code-block"><div class="release-code-bar"><span>${escapeReleaseHtml(
    language || 'text',
  )}</span><em>code</em></div><pre class="release-code"><code>${escapeReleaseHtml(
    text.replace(/\n$/u, ''),
  )}</code></pre></div>`
}

function renderInlineNodes(nodes: HtmlNode[], depth = 0): string {
  if (depth > 24) {
    return escapeReleaseHtml(nodes.map((node) => nodeText(node, false)).join(''))
  }
  return nodes
    .map((node): string => {
      if (node.type === 'text') return escapeReleaseHtml(node.text)
      switch (node.tag) {
        case 'strong':
        case 'b':
          return `<strong>${renderInlineNodes(node.children, depth + 1)}</strong>`
        case 'em':
        case 'i':
          return `<em>${renderInlineNodes(node.children, depth + 1)}</em>`
        case 'del':
        case 's':
        case 'strike':
          return `<del>${renderInlineNodes(node.children, depth + 1)}</del>`
        case 'u':
          return `<u>${renderInlineNodes(node.children, depth + 1)}</u>`
        case 'sub':
        case 'sup':
          return `<${node.tag}>${renderInlineNodes(node.children, depth + 1)}</${node.tag}>`
        case 'code':
          return `<code class="release-inline-code">${escapeReleaseHtml(
            node.children.map((child) => nodeText(child, false)).join(''),
          )}</code>`
        case 'a': {
          const children = renderInlineNodes(node.children, depth + 1)
          const href = safeHref(node.attrs['href'] ?? '')
          return href
            ? `<a class="release-note-link" href="${escapeReleaseHtml(
                href,
              )}" data-release-link="1" rel="noreferrer noopener">${children}</a>`
            : children
        }
        case 'img': {
          const alt = (node.attrs['alt'] ?? '').trim() || '未命名'
          const title = node.attrs['title'] ?? node.attrs['src'] ?? alt
          return `<span class="release-note-image" title="${escapeReleaseHtml(
            title,
          )}">图片：${escapeReleaseHtml(alt)}</span>`
        }
        case 'br':
          return '<br>'
        case 'input': {
          if ((node.attrs['type'] ?? '').trim().toLowerCase() !== 'checkbox') return ''
          const checked = Object.hasOwn(node.attrs, 'checked')
          return `<span class="release-task ${checked ? 'is-done' : ''}" aria-hidden="true">${
            checked ? '✓' : '○'
          }</span>`
        }
        default:
          return renderInlineNodes(node.children, depth + 1)
      }
    })
    .join('')
}

function renderTableRow(row: HtmlElementNode, depth: number): string {
  const cells = row.children
    .filter(
      (child): child is HtmlElementNode =>
        child.type === 'element' && (child.tag === 'th' || child.tag === 'td'),
    )
    .map(
      (cell) =>
        `<${cell.tag} class="${alignClass(cell)}">${renderInlineNodes(
          cell.children,
          depth + 1,
        )}</${cell.tag}>`,
    )
    .join('')
  return `<tr>${cells}</tr>`
}

function renderTableRows(container: HtmlElementNode, depth: number): string {
  return container.children
    .filter((child): child is HtmlElementNode => child.type === 'element' && child.tag === 'tr')
    .map((row) => renderTableRow(row, depth))
    .join('')
}

function renderTable(node: HtmlElementNode, depth: number): string {
  let body = ''
  let directRows = ''
  for (const child of node.children) {
    if (child.type !== 'element') continue
    if (child.tag === 'thead' || child.tag === 'tbody' || child.tag === 'tfoot') {
      const rows = renderTableRows(child, depth)
      if (rows) body += `<${child.tag}>${rows}</${child.tag}>`
    } else if (child.tag === 'tr') {
      directRows += renderTableRow(child, depth)
    } else if (child.tag === 'caption') {
      body += `<caption>${renderInlineNodes(child.children, depth + 1)}</caption>`
    }
  }
  if (directRows) body += `<tbody>${directRows}</tbody>`
  return `<div class="release-table-wrap"><table class="release-table">${body}</table></div>`
}

function renderListItem(item: HtmlElementNode, listDepth: number): string {
  let inlineHtml = ''
  let nested = ''
  let buffer: HtmlNode[] = []
  const flushInline = (): void => {
    if (buffer.length === 0) return
    inlineHtml += renderInlineNodes(buffer, 1)
    buffer = []
  }
  for (const child of item.children) {
    if (child.type === 'element' && (child.tag === 'ul' || child.tag === 'ol')) {
      flushInline()
      nested += renderListHtml(child, listDepth + 1)
      continue
    }
    if (child.type === 'element' && child.tag === 'p') {
      flushInline()
      inlineHtml += renderInlineNodes(child.children, 1)
      continue
    }
    if (child.type === 'element' && (child.tag === 'pre' || child.tag === 'blockquote')) {
      flushInline()
      nested += renderBlockElement(child, 1)
      continue
    }
    buffer.push(child)
  }
  flushInline()
  return `<li class="release-list-item">${inlineHtml}${nested}</li>`
}

function renderListHtml(node: HtmlElementNode, listDepth: number): string {
  let items = ''
  for (const child of node.children) {
    if (child.type === 'element' && child.tag === 'li') {
      items += renderListItem(child, listDepth)
    } else if (child.type === 'element' && (child.tag === 'ul' || child.tag === 'ol')) {
      items += renderListHtml(child, listDepth + 1)
    }
  }
  let start = ''
  if (node.tag === 'ol') {
    const rawStart = Number.parseInt(node.attrs['start'] ?? '', 10)
    if (Number.isInteger(rawStart) && rawStart >= 1 && rawStart <= 1_000_000) {
      start = ` start="${rawStart}"`
    }
  }
  const className = listDepth > 0 ? 'release-list release-list-nested' : 'release-list'
  return `<${node.tag} class="${className}"${start}>${items}</${node.tag}>`
}

function isBlockNode(node: HtmlNode): boolean {
  return node.type === 'element' && (BLOCK_TAGS.has(node.tag) || BLOCK_CONTAINERS.has(node.tag))
}

function hasMeaningfulNodes(nodes: HtmlNode[]): boolean {
  return nodes.some((node) =>
    node.type === 'element' ? node.tag !== 'br' : node.text.trim().length > 0,
  )
}

function renderBlockElement(node: HtmlElementNode, depth: number): string {
  if (depth > 18) {
    return `<p class="release-paragraph">${escapeReleaseHtml(
      node.children.map((child) => nodeText(child, false)).join(''),
    )}</p>`
  }
  const heading = /^h([1-6])$/u.exec(node.tag)
  if (heading) {
    const level = heading[1] ?? '1'
    return `<h${level} class="release-heading release-h${level}">${renderInlineNodes(
      node.children,
      depth + 1,
    )}</h${level}>`
  }
  switch (node.tag) {
    case 'p':
      return hasMeaningfulNodes(node.children)
        ? `<p class="release-paragraph">${renderInlineNodes(node.children, depth + 1)}</p>`
        : ''
    case 'hr':
      return '<hr class="release-rule">'
    case 'blockquote':
      return `<blockquote class="release-quote">${renderBlockNodes(
        node.children,
        depth + 1,
      )}</blockquote>`
    case 'pre':
      return renderCodeBlock(
        node.children.map((child) => nodeText(child, false)).join(''),
        codeLanguage(node),
      )
    case 'ul':
    case 'ol':
      return renderListHtml(node, 0)
    case 'table':
      return renderTable(node, depth + 1)
    default:
      return renderBlockNodes(node.children, depth + 1)
  }
}

function renderBlockNodes(nodes: HtmlNode[], depth = 0): string {
  if (depth > 22) {
    return `<p class="release-paragraph">${escapeReleaseHtml(plainText(nodes))}</p>`
  }
  let html = ''
  let inlineBuffer: HtmlNode[] = []
  const flushInline = (): void => {
    if (inlineBuffer.length === 0) return
    const meaningful = inlineBuffer.some(
      (node) => node.type === 'element' || node.text.trim().length > 0,
    )
    if (meaningful) {
      html += `<p class="release-paragraph">${renderInlineNodes(inlineBuffer, depth + 1)}</p>`
    }
    inlineBuffer = []
  }
  for (const node of nodes) {
    if (isBlockNode(node)) {
      flushInline()
      if (node.type === 'element') html += renderBlockElement(node, depth + 1)
    } else {
      inlineBuffer.push(node)
    }
  }
  flushInline()
  return html
}

/** 判断 Release 正文是否来自 GitHub Atom / UpdateInfo 的 HTML 版本。 */
export function looksLikeHtmlReleaseNotes(raw: string): boolean {
  const trimmed = raw.trimStart()
  if (!trimmed.startsWith('<')) return false
  const stripped = trimmed.replace(/^(?:<!--[\s\S]*?-->\s*)+/u, '')
  return /^<(?:h[1-6]|p|blockquote|ul|ol|table|div|pre|section|article|header|footer|hr)\b/iu.test(
    stripped,
  )
}

/** 将 GitHub 渲染的 Release HTML 归一化为受控 HTML。 */
export function renderReleaseHtmlNotes(html: string): string {
  const source = (html ?? '').slice(0, MAX_HTML_NOTES_CHARS)
  if (!source.trim()) return ''
  const nodes = parseHtml(source)
  return renderBlockNodes(nodes)
}

/** HTML 发布说明的纯文本摘要（设置页/窄卡片）。 */
export function releaseHtmlExcerpt(html: string, maxChars = 140): string {
  const source = (html ?? '').slice(0, MAX_HTML_NOTES_CHARS)
  if (!source.trim()) return ''
  const text = plainText(parseHtml(source))
  if (!text) return ''
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text
}
