import { Readable } from 'node:stream'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import {
  detectMaterialKind,
  inspectMaterialFile,
  listProjectMaterials,
  loadProjectMaterials,
  materialFilesOnDisk,
  materialFormatOf,
  materialKindLabel,
  materialPreview,
  normalizeMaterialContent,
  readMaterialManifest,
  saveMaterialDrafts,
} from '@inkcube/engine'
import type { MaterialDraft } from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

const encoder = new TextEncoder()

describe('开书素材解析与落盘', () => {
  it('解析 UTF-8 文本、归一化换行并识别大纲', async () => {
    const draft = await inspectMaterialFile(
      '第一卷大纲.md',
      encoder.encode('# 大纲\r\n\r\n第1章 借灯\r\n第2章 还灯\r\n'),
    )
    expect(draft.name).toBe('第一卷大纲.md')
    expect(draft.kind).toBe('outline')
    expect(draft.format).toBe('markdown')
    expect(draft.content).toBe('# 大纲\n\n第1章 借灯\n第2章 还灯')
    expect(draft.chars).toBeGreaterThan(0)
    expect(draft.tokens).toBeGreaterThan(0)
    expect(draft.digest).toMatch(/^sha256:[0-9a-f]{64}$/u)
  })

  it('识别 GB18030 旧稿并解码为中文', async () => {
    // “设定”的 GBK 字节；UTF-8 解码会产生替换字符，触发 GB18030 回退。
    const draft = await inspectMaterialFile('setting.txt', Buffer.from([0xc9, 0xe8, 0xb6, 0xa8]))
    expect(draft.content).toBe('设定')
    expect(draft.kind).toBe('setting')
  })

  it('解析 DOCX 正文段落并保留换行', async () => {
    const zip = new JSZip()
    zip.file(
      'word/document.xml',
      [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
        '<w:body>',
        '<w:p><w:r><w:t>人物设定</w:t></w:r></w:p>',
        '<w:p><w:r><w:t>沈雾舟：提灯夜巡人。</w:t></w:r></w:p>',
        '<w:p><w:r><w:t>硬规则：雾灯以鲸油为燃料。</w:t></w:r></w:p>',
        '</w:body></w:document>',
      ].join(''),
    )
    const data = await zip.generateAsync({ type: 'uint8array' })
    const draft = await inspectMaterialFile('人物设定.docx', data)
    expect(draft.format).toBe('docx')
    expect(draft.kind).toBe('setting')
    expect(draft.content).toBe('人物设定\n沈雾舟：提灯夜巡人。\n硬规则：雾灯以鲸油为燃料。')
  })

  it('保存素材、按摘要去重并读取全文', async () => {
    const root = tempProject()
    const draft = await inspectMaterialFile(
      '世界设定.md',
      encoder.encode('雾灯必须以鲸油为燃料。\n熄灭后三息内不可点燃。'),
    )
    const first = saveMaterialDrafts(root, [draft])
    const second = saveMaterialDrafts(root, [{ ...draft, name: '世界设定-备份.md' }])
    expect(first.files).toHaveLength(1)
    expect(second.files[0]?.id).toBe(first.files[0]?.id)
    expect(readMaterialManifest(root).files).toHaveLength(1)
    const loaded = loadProjectMaterials(root)
    expect(loaded).toHaveLength(1)
    expect(loaded[0]?.content).toContain('鲸油')
    expect(listProjectMaterials(root)[0]?.kind).toBe('setting')
  })

  it('素材文件被外部修改时按摘要不一致阻断', async () => {
    const root = tempProject()
    const draft = await inspectMaterialFile('大纲.txt', encoder.encode('第1章 借灯'))
    saveMaterialDrafts(root, [draft])
    const file = readdirSync(join(root, 'materials')).find((name) => name.endsWith('.txt'))!
    writeFileSync(join(root, 'materials', file), '第1章 被篡改\n', 'utf8')
    expect(() => loadProjectMaterials(root)).toThrow(/摘要不一致/u)
  })

  it('拒绝不支持的格式与空文件', async () => {
    await expect(inspectMaterialFile('设定.pdf', encoder.encode('x'))).rejects.toThrow(
      /不支持的素材格式/u,
    )
    await expect(inspectMaterialFile('设定.md', new Uint8Array())).rejects.toThrow(/素材为空/u)
  })

  it('素材清单缺失时返回空列表而不是伪造素材', () => {
    const root = tempProject()
    expect(readMaterialManifest(root).files).toEqual([])
    expect(listProjectMaterials(root)).toEqual([])
  })

  it('按文件名与正文关键词推断素材类型', () => {
    expect(detectMaterialKind('主角人物小传.md')).toBe('setting')
    expect(detectMaterialKind('story-outline.md')).toBe('outline')
    expect(detectMaterialKind('随手记.md', '第1章 雾')).toBe('other')
  })

  it('全量替换会删除旧素材文件，避免删除后重试仍注入旧设定', async () => {
    const root = tempProject()
    const first = await inspectMaterialFile('旧设定.md', encoder.encode('旧规则：灯可以随便点。'))
    const second = await inspectMaterialFile(
      '新设定.md',
      encoder.encode('新规则：灯必须以鲸油为燃料。'),
    )
    saveMaterialDrafts(root, [first])
    const replaced = saveMaterialDrafts(root, [second], { replace: true })
    expect(replaced.files).toHaveLength(1)
    expect(replaced.files[0]?.name).toBe('新设定.md')
    expect(
      readdirSync(join(root, 'materials')).filter((name) => name.endsWith('.txt')),
    ).toHaveLength(1)
    expect(loadProjectMaterials(root)[0]?.content).toContain('鲸油')
    saveMaterialDrafts(root, [], { replace: true })
    expect(listProjectMaterials(root)).toEqual([])
  })

  it('全量替换校验失败时保留旧素材文件与清单', async () => {
    const root = tempProject()
    const first = await inspectMaterialFile('旧设定.md', encoder.encode('旧规则：灯可以随便点。'))
    saveMaterialDrafts(root, [first])
    expect(() =>
      saveMaterialDrafts(root, [{ ...first, digest: 'sha256:large', chars: 2_000_001 }], {
        replace: true,
      }),
    ).toThrow(/超过 2000000 字上限/)
    expect(loadProjectMaterials(root)[0]?.content).toBe(first.content)
    expect(
      readdirSync(join(root, 'materials')).filter((name) => name.endsWith('.txt')),
    ).toHaveLength(1)
  })

  it('素材清单路径越界时拒绝读取', async () => {
    const root = tempProject()
    const draft = await inspectMaterialFile('设定.md', encoder.encode('雾灯'))
    saveMaterialDrafts(root, [draft])
    const manifestPath = join(root, 'materials', 'manifest.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      files: Array<{ file: string }>
    }
    manifest.files[0]!.file = '../../etc/passwd'
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8')
    expect(() => loadProjectMaterials(root)).toThrow(/路径非法/u)
  })

  it('保存时拒绝超过文件数上限的素材', async () => {
    const root = tempProject()
    const drafts = await Promise.all(
      Array.from({ length: 21 }, (_, index) =>
        inspectMaterialFile(`设定-${index}.md`, encoder.encode(`规则 ${index}`)),
      ),
    )
    expect(() => saveMaterialDrafts(root, drafts)).toThrow(/最多保存 20 份/u)
  })

  it('识别 UTF-16LE BOM 文本', async () => {
    const text = '设定：雾灯'
    const data = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
    const draft = await inspectMaterialFile('utf16.md', data)
    expect(draft.content).toBe(text)
  })

  it('损坏的 DOCX 与缺少 document.xml 都给出可行动错误', async () => {
    await expect(inspectMaterialFile('坏.docx', new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(
      /DOCX 解析失败/u,
    )
    const zip = new JSZip()
    zip.file('word/styles.xml', '<w:styles/>')
    const data = await zip.generateAsync({ type: 'uint8array' })
    await expect(inspectMaterialFile('空.docx', data)).rejects.toThrow(/document\.xml/u)
  })

  it('格式、类型标签、预览与规范化覆盖全部边界', () => {
    expect(materialFormatOf('a.MD')).toBe('markdown')
    expect(materialFormatOf('a.markdown')).toBe('markdown')
    expect(materialFormatOf('a.json')).toBe('json')
    expect(materialFormatOf('a.yaml')).toBe('yaml')
    expect(materialFormatOf('a.yml')).toBe('yaml')
    expect(materialFormatOf('a.docx')).toBe('docx')
    expect(materialFormatOf('a.txt')).toBe('text')
    expect(materialKindLabel('outline')).toBe('大纲')
    expect(materialKindLabel('setting')).toBe('设定')
    expect(materialKindLabel('other')).toBe('其他资料')
    expect(materialKindLabel('unknown' as never)).toBe('其他资料')
    expect(materialPreview('  a\n\n b  ')).toBe('a b')
    expect(materialPreview('字'.repeat(10), 4)).toBe('字字字字…')
    expect(normalizeMaterialContent('\uFEFFa\r\n\r\n\r\n\r\nb \t\n')).toBe('a\n\n\nb')
  })

  it('拒绝空文件名、空白正文与超单文件上限', async () => {
    await expect(inspectMaterialFile('   ', encoder.encode('x'))).rejects.toThrow(/文件名不能为空/u)
    await expect(inspectMaterialFile('空.md', encoder.encode('   \n\n'))).rejects.toThrow(
      /没有可读取的正文/u,
    )
    const oversized = new Uint8Array(16 * 1024 * 1024 + 1)
    await expect(inspectMaterialFile('大.md', oversized)).rejects.toThrow(/素材过大/u)
  })

  it('保存时拒绝超过总字数上限', () => {
    const root = tempProject()
    const draft: MaterialDraft = {
      name: '超长.md',
      kind: 'outline',
      format: 'markdown',
      bytes: 1,
      chars: 2_000_001,
      tokens: 2_000_001,
      digest: 'sha256:large',
      preview: '',
      content: 'x',
    }
    expect(() => saveMaterialDrafts(root, [draft])).toThrow(/超过 2000000 字上限/u)
  })

  it('素材清单损坏 / schema 不支持 / 条目非法时阻断', () => {
    const root = tempProject()
    const directory = join(root, 'materials')
    const manifestPath = join(directory, 'manifest.json')
    const write = (content: string): void => {
      writeFileSync(manifestPath, content, 'utf8')
    }
    mkdirSync(directory, { recursive: true })
    write('{')
    expect(() => readMaterialManifest(root)).toThrow(/解析失败/u)
    write('null')
    expect(() => readMaterialManifest(root)).toThrow(/结构非法/u)
    write(JSON.stringify({ schema: 'other', files: [] }))
    expect(() => readMaterialManifest(root)).toThrow(/不支持的素材清单格式/u)
    write(JSON.stringify({ schema: 'inkcube/materials@1', files: [null] }))
    expect(() => readMaterialManifest(root)).toThrow(/第 1 项非法/u)
    write(
      JSON.stringify({
        schema: 'inkcube/materials@1',
        files: [{ id: 'mat-001', name: 'a', file: 'materials/a.txt' }],
      }),
    )
    expect(() => readMaterialManifest(root)).toThrow(/缺字段/u)
  })

  it('清单中的未知类型 / 格式回退为 other / text，并兼容缺失展示字段', () => {
    const root = tempProject()
    mkdirSync(join(root, 'materials'), { recursive: true })
    writeFileSync(
      join(root, 'materials', 'manifest.json'),
      JSON.stringify({
        schema: 'inkcube/materials@1',
        files: [
          {
            id: 'mat-001',
            name: '未知.md',
            kind: 'alien',
            format: 'alien',
            digest: 'sha256:x',
            file: 'materials/mat-001.txt',
          },
        ],
      }),
      'utf8',
    )
    const manifest = readMaterialManifest(root)
    expect(manifest.files[0]).toMatchObject({
      kind: 'other',
      format: 'text',
      chars: 0,
      tokens: 0,
      preview: '',
    })
    expect(manifest.updatedAt).toBe(new Date(0).toISOString())
  })

  it('素材文件缺失时阻断，materialFilesOnDisk 可列出目录状态', async () => {
    const root = tempProject()
    expect(materialFilesOnDisk(root)).toEqual([])
    const draft = await inspectMaterialFile('设定.md', encoder.encode('雾灯'))
    saveMaterialDrafts(root, [draft])
    expect(materialFilesOnDisk(root).some((name) => name.endsWith('.txt'))).toBe(true)
    const manifest = readMaterialManifest(root)
    writeFileSync(
      join(root, 'materials', 'manifest.json'),
      JSON.stringify({
        ...manifest,
        files: manifest.files.map((entry) => ({ ...entry, file: 'materials/missing.txt' })),
      }),
      'utf8',
    )
    expect(() => loadProjectMaterials(root)).toThrow(/素材文件缺失/u)
  })

  it('UTF-16BE BOM 与 DOCX XML 实体都能还原', async () => {
    const text = '设定：雾灯'
    const utf16be = Buffer.from(text, 'utf16le').swap16()
    const draft = await inspectMaterialFile(
      'utf16be.md',
      Buffer.concat([Buffer.from([0xfe, 0xff]), utf16be]),
    )
    expect(draft.content).toBe(text)

    const zip = new JSZip()
    zip.file(
      'word/document.xml',
      [
        '<w:document><w:body><w:p><w:r><w:t>&lt;规则&gt; &quot;鲸油&quot; &apos;灯&apos; &amp; &#65;&#x4e2d;&#x110000;</w:t></w:r></w:p>',
        '<w:p><w:r><w:t>甲</w:t><w:tab/><w:t>乙</w:t><w:br/><w:t>丙</w:t></w:r></w:p></w:body></w:document>',
      ].join(''),
    )
    const data = await zip.generateAsync({ type: 'uint8array' })
    const parsed = await inspectMaterialFile('实体.docx', data)
    expect(parsed.content).toContain('<规则> "鲸油" \'灯\' & A中')
    expect(parsed.content).toContain('甲\t乙\n丙')
  })

  it('无法生成安全文件名的素材仍能保存为 material 前缀', async () => {
    const root = tempProject()
    const draft = await inspectMaterialFile('!!!.md', encoder.encode('有效内容'))
    saveMaterialDrafts(root, [draft])
    expect(materialFilesOnDisk(root).some((name) => /^mat-001-material\.txt$/u.test(name))).toBe(
      true,
    )
  })

  it('素材内容保存为纯文本，不保留 docx 二进制', async () => {
    const root = tempProject()
    const zip = new JSZip()
    zip.file(
      'word/document.xml',
      '<w:document><w:body><w:p><w:r><w:t>大纲：第1章 借灯</w:t></w:r></w:p></w:body></w:document>',
    )
    const data = await zip.generateAsync({ type: 'uint8array' })
    const draft = await inspectMaterialFile('大纲.docx', data)
    saveMaterialDrafts(root, [draft])
    const files = readdirSync(join(root, 'materials'))
    const textFile = files.find((name) => name.endsWith('.txt'))!
    expect(textFile).toBeDefined()
    expect(readFileSync(join(root, 'materials', textFile), 'utf8')).toContain('第1章 借灯')
    expect(files.some((name) => name.endsWith('.docx'))).toBe(false)
  })

  it('UTF-8 BOM 文本与空目录全量替换', async () => {
    const draft = await inspectMaterialFile(
      'bom.md',
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('设定：鲸油', 'utf8')]),
    )
    expect(draft.content).toBe('设定：鲸油')
    const root = tempProject()
    const replaced = saveMaterialDrafts(root, [], { replace: true })
    expect(replaced.files).toEqual([])
  })

  it('DOCX 解压字符上限、流错误与构造异常都在检查前收敛', async () => {
    const chunks = Array.from({ length: 33 }, () => Buffer.alloc(1_048_576, 'a'))
    const tooLarge = vi.spyOn(JSZip, 'loadAsync').mockResolvedValue({
      file: () => ({ nodeStream: () => Readable.from(chunks) }),
    } as unknown as JSZip)
    try {
      await expect(inspectMaterialFile('bomb.docx', new Uint8Array([1, 2, 3]))).rejects.toThrow(
        /3200 万字符/,
      )
    } finally {
      tooLarge.mockRestore()
    }

    const brokenStream = new Readable({
      read() {
        this.destroy(new Error('stream boom'))
      },
    })
    const streamError = vi.spyOn(JSZip, 'loadAsync').mockResolvedValue({
      file: () => ({ nodeStream: () => brokenStream }),
    } as unknown as JSZip)
    try {
      await expect(inspectMaterialFile('broken-stream.docx', new Uint8Array([1]))).rejects.toThrow(
        /DOCX 正文解压失败/,
      )
    } finally {
      streamError.mockRestore()
    }

    const syncThrow = vi.spyOn(JSZip, 'loadAsync').mockResolvedValue({
      file: () => ({
        nodeStream: () => {
          throw new Error('nodeStream boom')
        },
      }),
    } as unknown as JSZip)
    try {
      await expect(inspectMaterialFile('sync-throw.docx', new Uint8Array([1]))).rejects.toThrow(
        /DOCX 正文解压失败/,
      )
    } finally {
      syncThrow.mockRestore()
    }
  })
})
