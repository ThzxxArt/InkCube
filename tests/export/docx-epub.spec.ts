import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { exportDocx, exportEpub } from '@inkcube/export'
import type { ChapterExport } from '@inkcube/export'

const project = { id: 'p1', title: '雾港 & 档案' }
const chapters: ChapterExport[] = [
  { no: 1, title: '雾港来信', content: '雾把码头吃掉了。\n\n连灯都只剩一团黄。' },
  { no: 2, title: '西区的空船', content: '船在雾里消失。' },
]

describe('DOCX / EPUB export', () => {
  it('DOCX 是有效 zip 且包含 document.xml', async () => {
    const buffer = await exportDocx(project, chapters)
    expect(buffer.subarray(0, 2).toString()).toBe('PK')
    const zip = await JSZip.loadAsync(buffer)
    expect(zip.file('word/document.xml')).not.toBeNull()
    const xml = await zip.file('word/document.xml')?.async('string')
    expect(xml).toContain('雾港')
  })

  it('EPUB 含 mimetype / container / nav / chapters', async () => {
    const buffer = await exportEpub(project, chapters)
    const zip = await JSZip.loadAsync(buffer)
    expect(await zip.file('mimetype')?.async('string')).toBe('application/epub+zip')
    expect(zip.file('META-INF/container.xml')).not.toBeNull()
    expect(zip.file('OEBPS/content.opf')).not.toBeNull()
    expect(zip.file('OEBPS/nav.xhtml')).not.toBeNull()
    expect(zip.file('OEBPS/ch001.xhtml')).not.toBeNull()
    const chapter = await zip.file('OEBPS/ch001.xhtml')?.async('string')
    expect(chapter).toContain('雾港来信')
    expect(chapter).toContain('雾把码头吃掉了')
    const opf = await zip.file('OEBPS/content.opf')?.async('string')
    expect(opf).toContain('雾港 &amp; 档案')
  })

  it('EPUB 空章节列表仍可生成', async () => {
    const buffer = await exportEpub(project, [])
    const zip = await JSZip.loadAsync(buffer)
    expect(zip.file('OEBPS/content.opf')).not.toBeNull()
  })

  it('空段落、空 id 与 XML 转义分支', async () => {
    const docx = await exportDocx(project, [{ no: 1, title: '空', content: '\n\n\n\n' }])
    expect((await JSZip.loadAsync(docx)).file('word/document.xml')).not.toBeNull()
    const epub = await exportEpub({ id: '', title: `<&"'>` }, [
      { no: 1, title: `<&"'>`, content: '\n\n空段\n\n' },
    ])
    const zip = await JSZip.loadAsync(epub)
    const opf = await zip.file('OEBPS/content.opf')?.async('string')
    expect(opf).toContain('&lt;&amp;&quot;&apos;&gt;')
  })
})
