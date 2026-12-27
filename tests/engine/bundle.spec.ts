import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  WorkspaceService,
  createProjectBundle,
  restoreProjectBundle,
  type ProjectBundleManifest,
} from '@inkcube/engine'
import { openDatabase, type InkDatabase } from '@inkcube/store'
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
      mkdirSync(join(root, 'outline'), { recursive: true })
      writeFileSync(join(root, 'outline/extra.yaml'), 'schema: test\n', 'utf8')
      const bundle = join(base, 'book.inkproject')
      const manifest = await createProjectBundle(root, bundle)
      expect(manifest.format).toBe('inkcube/inkproject@1')
      expect(manifest.databaseHash).toMatch(/^[0-9a-f]{64}$/)
      expect(manifest.files?.some((file) => file.path === 'chapters/chapter-001.md')).toBe(true)
      expect(manifest.files?.some((file) => file.path === 'outline/extra.yaml')).toBe(true)
      expect(manifest.files?.some((file) => file.path === 'journal.jsonl')).toBe(false)
      const zip = await JSZip.loadAsync(readFileSync(bundle))
      expect(zip.file('manifest.json')).not.toBeNull()
      expect(zip.file('inkcube.db')).not.toBeNull()
      expect(zip.file('chapters/chapter-001.md')).not.toBeNull()
      // 源项目的 pending journal 不随包迁移，恢复后由新项目自己的归档流程重建。
      expect(zip.file('journal.jsonl')).toBeNull()

      const originalId = service.open(root).id
      const restoredRoot = join(base, 'restored')
      const summary = await restoreProjectBundle(bundle, restoredRoot)
      expect(summary.title).toBe('打包样书')
      expect(summary.rootPath).toBe(restoredRoot)
      // 恢复项目换发新 ID，避免与原项目在同一书架内 ID 冲突。
      expect(summary.id).not.toBe(originalId)
      service.open(restoredRoot)
      expect(new Set(service.list().map((item) => item.id)).size).toBe(2)
      expect(service.rootFor(originalId)).toBe(resolve(root))
      expect(service.rootFor(summary.id)).toBe(resolve(restoredRoot))
      expect(service.readChapter(restoredRoot, 1).text).toContain('打包正文')
      expect(service.readChapter(root, 1).text).toContain('打包正文')
      expect(readFileSync(join(restoredRoot, 'outline/extra.yaml'), 'utf8')).toContain('schema')

      const database = openDatabase({ path: join(restoredRoot, 'inkcube.db') })
      try {
        expect(database.db.pragma('integrity_check', { simple: true })).toBe('ok')
        expect(database.db.pragma('foreign_key_check')).toEqual([])
        for (const table of ['chapter', 'revision']) {
          const row = database.db
            .prepare(`SELECT count(*) AS count FROM "${table}" WHERE project_id = ?`)
            .get(originalId) as { count: number }
          expect(row.count, table).toBe(0)
          const restoredRow = database.db
            .prepare(`SELECT count(*) AS count FROM "${table}" WHERE project_id = ?`)
            .get(summary.id) as { count: number }
          expect(restoredRow.count, table).toBeGreaterThan(0)
        }
      } finally {
        database.close()
      }

      // 删除恢复项目不得影响原项目。
      service.deleteProject({ projectId: summary.id, confirmTitle: summary.title })
      expect(existsSync(restoredRoot)).toBe(false)
      expect(service.list().map((item) => item.id)).toEqual([originalId])
      expect(service.readChapter(root, 1).text).toContain('打包正文')
    } finally {
      service.closeAll()
    }
  })

  it('大项目多文件 + 4MB 二进制走 staging/流式打包并可完整恢复', async () => {
    const { base, root, service } = setup()
    try {
      mkdirSync(join(root, 'outline'), { recursive: true })
      const big = randomBytes(4 * 1024 * 1024)
      writeFileSync(join(root, 'outline/big.bin'), big)
      for (let index = 0; index < 120; index += 1) {
        writeFileSync(join(root, 'outline', `f-${index}.txt`), `file-${index}\n`, 'utf8')
      }
      const bundle = join(base, 'large.inkproject')
      const manifest = await createProjectBundle(root, bundle)
      expect(manifest.files?.length).toBeGreaterThanOrEqual(121)
      const bigFile = manifest.files?.find((file) => file.path === 'outline/big.bin')
      expect(bigFile).toMatchObject({ size: big.byteLength })

      const restoredRoot = join(base, 'large-restored')
      await restoreProjectBundle(bundle, restoredRoot)
      expect(readFileSync(join(restoredRoot, 'outline/big.bin')).equals(big)).toBe(true)
      expect(readFileSync(join(restoredRoot, 'outline/f-119.txt'), 'utf8')).toBe('file-119\n')
    } finally {
      service.closeAll()
    }
  })

  it('空 content_hash 章 / .tmp / symlink 不进入 bundle', async () => {
    const { base, root, service } = setup()
    try {
      const projectId = service.open(root).id
      const database = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)?.database.db
      database
        ?.prepare(
          `INSERT INTO chapter
           (project_id, no, title, status, word_count, score, content_hash, archived_at)
           VALUES (?, 2, '空章', 'idle', 0, NULL, NULL, NULL)`,
        )
        .run(projectId)
      mkdirSync(join(root, 'outline'), { recursive: true })
      writeFileSync(join(root, 'outline/ignored.tmp'), 'x', 'utf8')
      if (process.platform !== 'win32') {
        writeFileSync(join(root, 'outline/target.txt'), 'target', 'utf8')
        symlinkSync('target.txt', join(root, 'outline/link.txt'))
      }
      const manifest = await createProjectBundle(root, join(base, 'skip.inkproject'))
      expect(manifest.files?.some((file) => file.path === 'chapters/chapter-002.md')).toBe(false)
      expect(manifest.files?.some((file) => file.path === 'outline/ignored.tmp')).toBe(false)
      expect(manifest.files?.some((file) => file.path === 'outline/link.txt')).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('整包排除 exports 导出产物，避免旧包套新包；保留用户 snapshots', async () => {
    const { root, service } = setup()
    try {
      mkdirSync(join(root, 'exports'), { recursive: true })
      writeFileSync(join(root, 'exports/previous.inkproject'), 'old-bundle', 'utf8')
      mkdirSync(join(root, 'snapshots'), { recursive: true })
      writeFileSync(join(root, 'snapshots/ch001-手工快照.md'), '# 第1章 雾\n\n快照', 'utf8')
      const target = join(root, 'exports/book.inkproject')
      const manifest = await createProjectBundle(root, target)
      expect(manifest.files?.some((file) => file.path.startsWith('exports/'))).toBe(false)
      expect(manifest.files?.some((file) => file.path === 'snapshots/ch001-手工快照.md')).toBe(true)
      const zip = await JSZip.loadAsync(readFileSync(target))
      expect(zip.file('exports/previous.inkproject')).toBeNull()
      expect(zip.file('exports/book.inkproject')).toBeNull()
      expect(zip.file('snapshots/ch001-手工快照.md')).not.toBeNull()
      expect(readFileSync(join(root, 'exports/previous.inkproject'), 'utf8')).toBe('old-bundle')
    } finally {
      service.closeAll()
    }
  })

  it('章节文件缺失时拒绝打包', async () => {
    const { base, root, service } = setup()
    try {
      rmSync(join(root, 'chapters/chapter-001.md'))
      await expect(createProjectBundle(root, join(base, 'missing.inkproject'))).rejects.toThrow(
        InkError,
      )
    } finally {
      service.closeAll()
    }
  })

  it('全量快照：篡改文件/数据库/新增未登记文件都拒绝', async () => {
    const { base, root, service } = setup()
    try {
      const bundle = join(base, 'book.inkproject')
      await createProjectBundle(root, bundle)
      const tampered = async (name: string, mutate: (zip: JSZip) => void): Promise<string> => {
        const zip = await JSZip.loadAsync(readFileSync(bundle))
        mutate(zip)
        const path = join(base, name)
        writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
        return path
      }
      const badChapter = await tampered('bad-chapter.inkproject', (zip) => {
        zip.file('chapters/chapter-001.md', '# 第1章 雾\n\n被改。')
      })
      await expect(restoreProjectBundle(badChapter, join(base, 'bad-chapter-out'))).rejects.toThrow(
        InkError,
      )

      const badDatabase = await tampered('bad-db.inkproject', (zip) => {
        zip.file('inkcube.db', Buffer.from('bad'))
      })
      await expect(restoreProjectBundle(badDatabase, join(base, 'bad-db-out'))).rejects.toThrow(
        InkError,
      )

      const extra = await tampered('extra-file.inkproject', (zip) => {
        zip.file('extra.txt', 'x')
      })
      await expect(restoreProjectBundle(extra, join(base, 'extra-out'))).rejects.toThrow(InkError)

      const rewriteManifest = async (
        name: string,
        mutate: (manifest: ProjectBundleManifest) => void,
      ): Promise<string> => {
        const zip = await JSZip.loadAsync(readFileSync(bundle))
        const manifest = JSON.parse(
          await zip.file('manifest.json')!.async('string'),
        ) as ProjectBundleManifest
        mutate(manifest)
        zip.file('manifest.json', JSON.stringify(manifest))
        const path = join(base, name)
        writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
        return path
      }
      const noDatabaseHash = await rewriteManifest('no-db-hash.inkproject', (manifest) => {
        delete manifest.databaseHash
      })
      await expect(
        restoreProjectBundle(noDatabaseHash, join(base, 'no-db-hash-out')),
      ).rejects.toThrow(InkError)

      const missingFile = await rewriteManifest('missing-file.inkproject', (manifest) => {
        manifest.files?.push({ path: 'missing.txt', hash: '0'.repeat(64), size: 1 })
      })
      await expect(
        restoreProjectBundle(missingFile, join(base, 'missing-file-out')),
      ).rejects.toThrow(InkError)

      const badSize = await rewriteManifest('bad-size.inkproject', (manifest) => {
        manifest.files![0]!.size += 1
      })
      await expect(restoreProjectBundle(badSize, join(base, 'bad-size-out'))).rejects.toThrow(
        InkError,
      )

      const malformed = await rewriteManifest('malformed.inkproject', (manifest) => {
        manifest.files!.push({} as never)
      })
      await expect(restoreProjectBundle(malformed, join(base, 'malformed-out'))).rejects.toThrow(
        InkError,
      )
    } finally {
      service.closeAll()
    }
  })

  it('旧包没有 files/databaseHash 时仍可恢复', async () => {
    const { base, root, service } = setup()
    try {
      const bundle = join(base, 'book.inkproject')
      await createProjectBundle(root, bundle)
      const zip = await JSZip.loadAsync(readFileSync(bundle))
      const manifest = JSON.parse(await zip.file('manifest.json')!.async('string')) as Record<
        string,
        unknown
      >
      delete manifest.files
      delete manifest.databaseHash
      zip.file('manifest.json', JSON.stringify(manifest))
      const old = join(base, 'old.inkproject')
      writeFileSync(old, await zip.generateAsync({ type: 'nodebuffer' }))
      const restored = await restoreProjectBundle(old, join(base, 'old-out'))
      expect(restored.title).toBe('打包样书')
    } finally {
      service.closeAll()
    }
  })

  it('项目根目录已有 manifest.json 时拒绝打包，避免覆盖', async () => {
    const { base, root, service } = setup()
    try {
      writeFileSync(join(root, 'manifest.json'), '{}')
      await expect(createProjectBundle(root, join(base, 'conflict.inkproject'))).rejects.toThrow(
        InkError,
      )
    } finally {
      service.closeAll()
    }
  })

  it('正文与 DB 快照 hash 不一致时拒绝打包', async () => {
    const { base, root, service } = setup()
    try {
      writeFileSync(join(root, 'chapters/chapter-001.md'), '# 第1章 雾\n\n被篡改。', 'utf8')
      await expect(createProjectBundle(root, join(base, 'bad.inkproject'))).rejects.toThrow(
        InkError,
      )
      expect(existsSync(join(base, 'bad.inkproject'))).toBe(false)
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

  it('拒绝超过 1MB 的 manifest.json（zip 解压上限）', async () => {
    const base = tempProject()
    const bad = join(base, 'huge-manifest.inkproject')
    const zip = new JSZip()
    zip.file(
      'manifest.json',
      JSON.stringify({
        format: 'inkcube/inkproject@1',
        createdAt: new Date().toISOString(),
        project: { id: 'p1', title: '超长清单' },
        pad: 'x'.repeat(1_100_000),
      }),
    )
    writeFileSync(bad, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
    await expect(restoreProjectBundle(bad, join(base, 'dest'))).rejects.toThrow(
      /manifest\.json 超过大小上限/,
    )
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
