import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { InkError, type MarketPlugin, type PluginManifest } from '@inkcube/contract'
import {
  assertMarketManifestMatches,
  assertMarketUpdateRepository,
  fetchMarketIndex,
  parseMarketIndex,
  verifyMarketArtifact,
} from '@inkcube/engine'

const entry = {
  id: 'ink-plugin-market-demo',
  name: '市场示例',
  version: '1.0.0',
  description: '演示插件',
  author: 'ThzxxArt',
  kinds: ['tool'],
  permissions: { net: [] },
  checksum: 'sha256:dev-placeholder',
  localPath: 'plugins/demo',
}

const remoteEntry = {
  ...entry,
  localPath: undefined,
  downloadUrl: 'https://registry.test/demo.inkpkg',
  checksum: `sha256:${'c'.repeat(64)}`,
}

function fetchWith(body: unknown, status = 200): typeof fetch {
  return (async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch
}

describe('plugin market registry', () => {
  it('解析对象/裸数组索引并跳过非法与重复项', () => {
    const parsed = parseMarketIndex(
      {
        schema: 'inkcube/registry@1',
        plugins: [
          entry,
          null,
          { ...entry, id: 'dup', name: undefined },
          { ...entry, id: 'ink-plugin-market-other', name: '另一个', kinds: ['bad'] },
          { ...entry },
        ],
      },
      'bundled',
    )
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toMatchObject({ source: 'bundled', localPath: 'plugins/demo' })
    const curated = parseMarketIndex(
      {
        plugins: [
          {
            ...entry,
            id: 'ink-plugin-market-curated',
            category: '写作辅助',
            tags: ['对话', '节奏'],
            homepage: 'https://example.test/plugin',
            changelog: '0.2.0 · 新增节奏提示',
            featured: true,
            downloads: 128,
            publishedAt: '2026-12-07T00:00:00.000Z',
          },
        ],
      },
      'bundled',
    )[0]
    expect(curated).toMatchObject({
      category: '写作辅助',
      tags: ['对话', '节奏'],
      featured: true,
      downloads: 128,
    })
    const minimal = parseMarketIndex({
      plugins: [
        {
          ...entry,
          id: 'ink-plugin-market-minimal',
          author: undefined,
          permissions: undefined,
          checksum: undefined,
          localPath: undefined,
          downloadUrl: 'https://registry.test/minimal.inkpkg',
        },
      ],
    })
    expect(minimal[0]).toMatchObject({
      permissions: {},
      downloadUrl: 'https://registry.test/minimal.inkpkg',
    })
    expect(minimal[0]?.author).toBeUndefined()
    expect(parseMarketIndex([entry], 'bundled')).toHaveLength(1)
    // 远端索引不能通过 localPath 安装本机目录，必须提供下载地址。
    expect(parseMarketIndex([entry])).toHaveLength(0)
    expect(parseMarketIndex([{ ...entry, localPath: '../escape' }], 'bundled')).toHaveLength(0)
    expect(parseMarketIndex([{ ...entry, localPath: '/tmp/escape' }], 'bundled')).toHaveLength(0)
    expect(() => parseMarketIndex({})).toThrow(InkError)
  })

  it('同 id 取最高 semver，拒绝非法版本/URL，并解析生态运营字段', () => {
    const parsed = parseMarketIndex({
      plugins: [
        { ...remoteEntry, id: 'ink-plugin-market-ver', version: '1.0.0' },
        { ...remoteEntry, id: 'ink-plugin-market-ver', version: '1.1.0' },
        { ...remoteEntry, id: 'ink-plugin-market-bad-version', version: 'latest' },
        {
          ...remoteEntry,
          id: 'ink-plugin-market-bad-url',
          downloadUrl: 'javascript:alert(1)',
          checksum: undefined,
        },
        {
          ...remoteEntry,
          id: 'ink-plugin-market-official',
          checksum: 'sha256:dev-placeholder',
          verified: true,
          license: 'MIT',
          engines: { inkcube: '>=0.1.21 <2.0.0', node: '>=24.9.0' },
        },
      ],
    })
    expect(parsed.map((item) => item.id)).toEqual([
      'ink-plugin-market-ver',
      'ink-plugin-market-official',
    ])
    expect(parsed[0]?.version).toBe('1.1.0')
    const official = parsed.find((item) => item.id === 'ink-plugin-market-official')
    expect(official).toMatchObject({
      verified: true,
      license: 'MIT',
      engines: { inkcube: '>=0.1.21 <2.0.0', node: '>=24.9.0' },
    })
    // 远端 placeholder 不能当成真实校验。
    expect(official?.checksum).toBeUndefined()
  })

  it('拉取索引成功、HTTP 失败与网络失败', async () => {
    const ok = await fetchMarketIndex('https://registry.test/index.json', {
      fetchImpl: fetchWith({ plugins: [entry] }),
      source: 'bundled',
    })
    expect(ok[0]?.id).toBe(entry.id)
    expect(ok[0]?.source).toBe('bundled')
    await expect(
      fetchMarketIndex('https://registry.test/index.json', {
        fetchImpl: fetchWith({ plugins: [entry] }, 500),
      }),
    ).rejects.toThrow(InkError)
    await expect(
      fetchMarketIndex('https://registry.test/index.json', {
        fetchImpl: (async () => {
          throw new Error('offline')
        }) as typeof fetch,
      }),
    ).rejects.toThrow(InkError)
    await expect(
      fetchMarketIndex('https://registry.test/index.json', {
        fetchImpl: fetchWith('not-json'),
      }),
    ).rejects.toThrow(InkError)
    await expect(
      fetchMarketIndex('https://registry.test/index.json', {
        fetchImpl: fetchWith({}),
      }),
    ).rejects.toThrow(InkError)
  })

  it('索引请求超时返回可行动错误', async () => {
    const hanging = (async (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })) as unknown as typeof fetch
    await expect(
      fetchMarketIndex('https://registry.test/slow.json', {
        fetchImpl: hanging,
        timeoutMs: 10,
      }),
    ).rejects.toThrow('超时')
  })

  it('checksum 校验支持 sha256 / placeholder / 非法算法', () => {
    const data = Buffer.from('artifact')
    const sum = createHash('sha256').update(data).digest('hex')
    expect(verifyMarketArtifact(data)).toBe(true)
    expect(verifyMarketArtifact(data, 'sha256:dev-placeholder')).toBe(true)
    expect(verifyMarketArtifact(data, `sha256:${sum}`)).toBe(true)
    expect(verifyMarketArtifact(data, `sha256:${'0'.repeat(64)}`)).toBe(false)
    expect(verifyMarketArtifact(data, 'md5:abc')).toBe(false)
  })

  it('市场条目必须与包内清单 id/版本/仓库一致', () => {
    const manifest: PluginManifest = {
      apiVersion: 'inkcube/v1',
      id: 'ink-plugin-market-demo',
      name: '市场示例',
      version: '1.0.0',
      kind: ['tool'],
      engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' },
      entry: { host: './src/index.ts' },
      permissions: {
        net: [],
        fs: { read: [], write: [] },
        db: { read: [], write: [] },
        ui: { slots: [] },
        secrets: [],
      },
      repository: 'https://github.com/ThzxxArt/InkCube',
    }
    const entry: MarketPlugin = {
      ...remoteEntry,
      kinds: ['tool'],
      source: 'remote',
      repository: 'https://github.com/ThzxxArt/InkCube',
    }
    expect(() => assertMarketManifestMatches(entry, manifest)).not.toThrow()
    expect(() =>
      assertMarketManifestMatches({ ...entry, id: 'ink-plugin-other' }, manifest),
    ).toThrow(InkError)
    expect(() => assertMarketManifestMatches({ ...entry, version: '2.0.0' }, manifest)).toThrow(
      InkError,
    )
    expect(() =>
      assertMarketManifestMatches(
        { ...entry, repository: 'https://github.com/other/InkCube' },
        manifest,
      ),
    ).toThrow(InkError)
    expect(() =>
      assertMarketManifestMatches(
        { ...entry, source: 'github' },
        { ...manifest, repository: undefined },
      ),
    ).toThrow(InkError)
    expect(() =>
      assertMarketManifestMatches({ ...entry, repository: undefined }, manifest),
    ).not.toThrow()
    expect(() =>
      assertMarketUpdateRepository(entry, 'https://github.com/ThzxxArt/InkCube'),
    ).not.toThrow()
    expect(() =>
      assertMarketUpdateRepository(
        { ...entry, source: 'github' },
        'https://github.com/other/InkCube',
      ),
    ).toThrow(InkError)
    expect(() => assertMarketUpdateRepository({ ...entry, source: 'github' }, undefined)).toThrow(
      InkError,
    )
    expect(() => assertMarketUpdateRepository(entry, undefined)).toThrow(InkError)
    expect(() =>
      assertMarketUpdateRepository({ ...entry, repository: undefined }, undefined),
    ).not.toThrow()
  })
})
