import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { fetchMarketIndex, parseMarketIndex, verifyMarketArtifact } from '@inkcube/engine'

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
    const curated = parseMarketIndex({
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
    })[0]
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
    expect(parseMarketIndex([entry])).toHaveLength(1)
    expect(() => parseMarketIndex({})).toThrow(InkError)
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
})
