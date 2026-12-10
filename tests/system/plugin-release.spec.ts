import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')
const temporary: string[] = []

function tempDir(): string {
  const path = mkdtempSync(join(tmpdir(), 'inkcube-plugin-release-'))
  temporary.push(path)
  return path
}

function runRelease(source: string, output: string): string {
  return execFileSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/plugin.ts', 'release', source, output],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
}

afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true })
})

describe('plugin:release', () => {
  it('生成 .inkpkg / inkplugin.json / SHA256SUMS.txt', () => {
    const work = tempDir()
    const source = join(work, 'plugin')
    const output = join(work, 'release')
    cpSync(join(root, 'plugins/ink-style-cold-suspense'), source, { recursive: true })
    rmSync(join(source, 'node_modules'), { recursive: true, force: true })
    const result = JSON.parse(runRelease(source, output)) as {
      archive: string
      metadata: string
      sums: string
      checksum: string
    }
    expect(existsSync(result.archive)).toBe(true)
    expect(existsSync(result.metadata)).toBe(true)
    expect(existsSync(result.sums)).toBe(true)
    const archive = readFileSync(result.archive)
    const checksum = `sha256:${createHash('sha256').update(archive).digest('hex')}`
    expect(result.checksum).toBe(checksum)
    const metadata = JSON.parse(readFileSync(result.metadata, 'utf8')) as {
      schema: string
      id: string
      version: string
      repository: string
      checksum: string
    }
    expect(metadata).toMatchObject({
      schema: 'inkcube/plugin-release@1',
      id: 'ink-plugin-style-cold-suspense',
      version: '0.2.0',
      repository: 'https://github.com/ThzxxArt/InkCube',
      checksum,
    })
    expect(readFileSync(result.sums, 'utf8')).toContain(checksum.slice('sha256:'.length))
  }, 30_000)

  it('缺少 description / repository 时拒绝发布', () => {
    const work = tempDir()
    const source = join(work, 'plugin')
    cpSync(join(root, 'examples/market-plugins/ink-market-dialogue-rhythm'), source, {
      recursive: true,
    })
    expect(() => runRelease(source, join(work, 'release'))).toThrow()
  }, 30_000)
})
