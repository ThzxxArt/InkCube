import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { WorkspaceService, createProjectBundle, restoreProjectBundle } from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

const input = (root: string) => ({
  title: '打包样书',
  genre: '悬疑' as const,
  platform: 'fanqie' as const,
  stylePack: 'cold-suspense' as const,
  totalChapters: 10,
  wordsMin: 10,
  wordsMax: 2000,
  budgetCents: 3000,
  rootPath: root,
})

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  service.create(input(root))
  service.saveDraft(root, 1, '# 第1章 雾\n\n打包正文。')
  return { base, root, service }
}

describe('project bundle', () => {
  it('打包文件 + DB 快照 + manifest，并原子还原', async () => {
    const { base, root, service } = setup()
    try {
      const bundle = join(base, 'book.inkproject')
      const manifest = await createProjectBundle(root, bundle)
      expect(manifest.format).toBe('inkcube/inkproject@1')
      const zip = await JSZip.loadAsync(readFileSync(bundle))
      expect(zip.file('manifest.json')).not.toBeNull()
      expect(zip.file('inkcube.db')).not.toBeNull()
      expect(zip.file('chapters/chapter-001.md')).not.toBeNull()
      expect(zip.file('journal.jsonl')).not.toBeNull()

      const restoredRoot = join(base, 'restored')
      const summary = await restoreProjectBundle(bundle, restoredRoot)
      expect(summary.title).toBe('打包样书')
      expect(summary.rootPath).toBe(restoredRoot)
      const restored = new WorkspaceService(join(base, 'restored-shelf.json'))
      try {
        restored.open(restoredRoot)
        expect(restored.readChapter(restoredRoot, 1).text).toContain('打包正文')
      } finally {
        restored.closeAll()
      }
    } finally {
      service.closeAll()
    }
  })

  it('目标非空、缺 manifest、缺 DB 与路径越界都拒绝', async () => {
    const { base, root, service } = setup()
    try {
      const bundle = join(base, 'book.inkproject')
      await createProjectBundle(root, bundle)
      const occupied = join(base, 'occupied')
      writeFileSync(join(base, 'occupied-file'), 'x')
      await expect(restoreProjectBundle(bundle, base)).rejects.toThrow(InkError)

      const noManifest = join(base, 'no-manifest.inkproject')
      const zipNoManifest = new JSZip()
      zipNoManifest.file('inkcube.db', 'x')
      writeFileSync(noManifest, await zipNoManifest.generateAsync({ type: 'nodebuffer' }))
      await expect(restoreProjectBundle(noManifest, occupied)).rejects.toThrow(InkError)

      const noDatabase = join(base, 'no-db.inkproject')
      const zipNoDb = new JSZip()
      zipNoDb.file(
        'manifest.json',
        JSON.stringify({ format: 'inkcube/inkproject@1', createdAt: '', project: {} }),
      )
      writeFileSync(noDatabase, await zipNoDb.generateAsync({ type: 'nodebuffer' }))
      await expect(restoreProjectBundle(noDatabase, occupied)).rejects.toThrow(InkError)

      const unsafe = join(base, 'unsafe.inkproject')
      const zipUnsafe = new JSZip()
      zipUnsafe.file(
        'manifest.json',
        JSON.stringify({ format: 'inkcube/inkproject@1', createdAt: '', project: {} }),
      )
      zipUnsafe.file('inkcube.db', 'x')
      zipUnsafe.file('../escape.txt', 'x')
      writeFileSync(unsafe, await zipUnsafe.generateAsync({ type: 'nodebuffer' }))
      await expect(restoreProjectBundle(unsafe, occupied)).rejects.toThrow(InkError)

      const absolute = join(base, 'absolute.inkproject')
      const zipAbsolute = new JSZip()
      zipAbsolute.file(
        'manifest.json',
        JSON.stringify({ format: 'inkcube/inkproject@1', createdAt: '', project: {} }),
      )
      zipAbsolute.file('inkcube.db', 'x')
      zipAbsolute.file('/abs.txt', 'x')
      writeFileSync(absolute, await zipAbsolute.generateAsync({ type: 'nodebuffer' }))
      await expect(restoreProjectBundle(absolute, join(base, 'absolute-target'))).rejects.toThrow(
        InkError,
      )
    } finally {
      service.closeAll()
    }
  })

  it('不存在的包、空目标目录可还原、缺 manifest 文本与非 JSON manifest 抛错', async () => {
    const base = tempProject()
    const { service, root } = setup()
    try {
      const bundle = join(base, 'book.inkproject')
      await createProjectBundle(root, bundle)
      await expect(restoreProjectBundle(join(base, 'missing'), root)).rejects.toThrow(InkError)

      const emptyTarget = join(base, 'empty-target')
      mkdirSync(emptyTarget, { recursive: true })
      expect((await restoreProjectBundle(bundle, emptyTarget)).rootPath).toBe(emptyTarget)
    } finally {
      service.closeAll()
    }

    const empty = join(base, 'empty.inkproject')
    writeFileSync(empty, await new JSZip().generateAsync({ type: 'nodebuffer' }))
    await expect(restoreProjectBundle(empty, join(base, 'x'))).rejects.toThrow(InkError)

    const bad = join(base, 'bad.inkproject')
    const zip = new JSZip()
    zip.file('manifest.json', '{bad}')
    writeFileSync(bad, await zip.generateAsync({ type: 'nodebuffer' }))
    await expect(restoreProjectBundle(bad, join(base, 'y'))).rejects.toThrow(InkError)

    const unsupported = join(base, 'unsupported.inkproject')
    const zipUnsupported = new JSZip()
    zipUnsupported.file('manifest.json', JSON.stringify({ format: 'other' }))
    writeFileSync(unsupported, await zipUnsupported.generateAsync({ type: 'nodebuffer' }))
    await expect(restoreProjectBundle(unsupported, join(base, 'z'))).rejects.toThrow(InkError)
  })
})
