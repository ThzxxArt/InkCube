import { randomUUID } from 'node:crypto'
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import JSZip from 'jszip'
import { formatChapterHeading } from '@inkcube/domain'
import type { ProjectSummary } from '@inkcube/contract'

export interface ChapterExport {
  no: number
  title: string
  content: string
}

export interface ExportOptions {
  includeToc?: boolean
  volumeTitle?: string
}

export function toMarkdown(
  project: Pick<ProjectSummary, 'title'>,
  chapters: readonly ChapterExport[],
  options: ExportOptions = {},
): string {
  const lines: string[] = [`# ${project.title}`, '']
  if (options.includeToc ?? true) {
    lines.push('## 目录', '')
    for (const chapter of chapters) {
      lines.push(`- ${formatChapterHeading(chapter.no, chapter.title)}`)
    }
    lines.push('')
  }

  for (const chapter of chapters) {
    lines.push(
      `## ${formatChapterHeading(chapter.no, chapter.title)}`,
      '',
      chapter.content.trim(),
      '',
    )
  }
  return lines.join('\n').trimEnd() + '\n'
}

export function toPlainText(chapters: readonly ChapterExport[]): string {
  return chapters
    .map(
      (chapter) =>
        `${formatChapterHeading(chapter.no, chapter.title)}\n\n${chapter.content.trim()}`,
    )
    .join('\n\n')
    .trimEnd()
    .concat('\n')
}

export function toInkProjectManifest(project: ProjectSummary): string {
  return JSON.stringify(
    {
      format: 'inkcube/inkproject@1',
      project: {
        id: project.id,
        title: project.title,
        genre: project.genre,
        platform: project.platform,
        stylePack: project.stylePack,
        archivedChapters: project.archivedChapters,
        totalChapters: project.totalChapters,
      },
      exportedAt: new Date().toISOString(),
    },
    null,
    2,
  )
}

export async function exportDocx(
  project: Pick<ProjectSummary, 'title'>,
  chapters: readonly ChapterExport[],
  options: ExportOptions = {},
): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({ text: project.title, heading: HeadingLevel.TITLE }),
  ]
  if (options.includeToc ?? false) {
    children.push(new Paragraph({ text: '目录', heading: HeadingLevel.HEADING_1 }))
    for (const chapter of chapters) {
      children.push(
        new Paragraph({
          text: formatChapterHeading(chapter.no, chapter.title),
          bullet: { level: 0 },
        }),
      )
    }
    children.push(new Paragraph({ text: '' }))
  }
  for (const chapter of chapters) {
    children.push(
      new Paragraph({
        text: formatChapterHeading(chapter.no, chapter.title),
        heading: HeadingLevel.HEADING_1,
      }),
    )
    for (const paragraph of chapter.content.split(/\n\s*\n/)) {
      const text = paragraph.trim()
      if (text) children.push(new Paragraph({ children: [new TextRun(text)] }))
    }
  }
  return Packer.toBuffer(new Document({ sections: [{ children }] }))
}

export async function exportEpub(
  project: Pick<ProjectSummary, 'title' | 'id'>,
  chapters: readonly ChapterExport[],
): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`,
  )
  const bookId = project.id || randomUUID()
  zip.file('OEBPS/nav.xhtml', epubNav(project, chapters))
  zip.file('OEBPS/toc.ncx', epubNcx(project, chapters, bookId))
  const manifest: string[] = []
  const spine: string[] = []
  for (const chapter of chapters) {
    const id = `ch${String(chapter.no).padStart(3, '0')}`
    zip.file(`OEBPS/${id}.xhtml`, chapterXhtml(project, chapter))
    manifest.push(`<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`)
    spine.push(`<itemref idref="${id}"/>`)
  }
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:${escapeXml(bookId)}</dc:identifier>
    <dc:title>${escapeXml(project.title)}</dc:title>
    <dc:language>zh-CN</dc:language>
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z')}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    ${manifest.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spine.join('\n    ')}
  </spine>
</package>`,
  )
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    mimeType: 'application/epub+zip',
  })
}

function chapterXhtml(project: Pick<ProjectSummary, 'title'>, chapter: ChapterExport): string {
  const heading = formatChapterHeading(chapter.no, chapter.title)
  const paragraphs = chapter.content
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `    <p>${escapeXml(paragraph)}</p>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-CN">
<head><title>${escapeXml(heading)}</title><meta charset="UTF-8"/></head>
<body>
  <h1>${escapeXml(heading)}</h1>
${paragraphs}
</body>
</html>`
}

function epubNav(
  project: Pick<ProjectSummary, 'title'>,
  chapters: readonly ChapterExport[],
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-CN">
<head><title>${escapeXml(project.title)}</title></head>
<body><nav epub:type="toc"><h1>${escapeXml(project.title)}</h1><ol>
${chapters.map((chapter) => `<li><a href="ch${String(chapter.no).padStart(3, '0')}.xhtml">${escapeXml(formatChapterHeading(chapter.no, chapter.title))}</a></li>`).join('\n')}
</ol></nav></body></html>`
}

function epubNcx(
  project: Pick<ProjectSummary, 'title'>,
  chapters: readonly ChapterExport[],
  bookId: string,
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="urn:uuid:${escapeXml(bookId)}"/></head>
<docTitle><text>${escapeXml(project.title)}</text></docTitle>
<navMap>
${chapters.map((chapter, index) => `<navPoint id="nav-${index + 1}" playOrder="${index + 1}"><navLabel><text>${escapeXml(formatChapterHeading(chapter.no, chapter.title))}</text></navLabel><content src="ch${String(chapter.no).padStart(3, '0')}.xhtml"/></navPoint>`).join('\n')}
</navMap></ncx>`
}

/** 移除 XML 1.0 非法控制字符与未配对代理项；否则生成的 XHTML/OPF/NCX 无法通过阅读器解析。 */
function sanitizeXml(value: string): string {
  let output = ''
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff)
    ) {
      output += char
    }
  }
  return output
}

function escapeXml(value: string): string {
  return sanitizeXml(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}
