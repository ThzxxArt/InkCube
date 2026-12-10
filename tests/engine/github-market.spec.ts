import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { GITHUB_MARKET_METADATA_SCHEMA, fetchGitHubTopicMarket } from '@inkcube/engine'

const checksum = `sha256:${'a'.repeat(64)}`

interface SearchRepoOptions {
  fullName: string
  owner: string
  description?: string
  archived?: boolean
  fork?: boolean
}

function searchItem(options: SearchRepoOptions): Record<string, unknown> {
  return {
    full_name: options.fullName,
    html_url: `https://github.com/${options.fullName}`,
    owner: { login: options.owner },
    description: options.description ?? '演示插件',
    pushed_at: '2026-12-09T00:00:00Z',
    archived: options.archived === true,
    fork: options.fork === true,
  }
}

function metadata(options: {
  id: string
  version?: string
  repository: string
  overrides?: Record<string, unknown>
}): Record<string, unknown> {
  return {
    schema: GITHUB_MARKET_METADATA_SCHEMA,
    id: options.id,
    name: '演示插件',
    version: options.version ?? '1.0.0',
    description: '演示插件说明',
    author: 'Alice',
    kinds: ['tool'],
    permissions: { net: ['api.example.test'] },
    license: 'MIT',
    engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' },
    repository: options.repository,
    checksum,
    category: '写作辅助',
    tags: ['演示', '工具'],
    changelog: '1.0.0 · 首个版本',
    ...options.overrides,
  }
}

function searchResponse(
  items: unknown[],
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ items }), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function metadataUrl(fullName: string): string {
  return `https://github.com/${fullName}/releases/latest/download/inkplugin.json`
}

describe('GitHub topic 插件发现', () => {
  it('从 Release 元数据构建市场条目并标记官方仓库', async () => {
    const calls: string[] = []
    const fetchImpl = (async (input: string | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.startsWith('https://api.github.com/search/repositories')) {
        return searchResponse([
          searchItem({ fullName: 'ThzxxArt/inkcube-plugin-demo', owner: 'ThzxxArt' }),
          searchItem({ fullName: 'alice/ink-plugin-rhythm', owner: 'alice' }),
        ])
      }
      if (url === metadataUrl('ThzxxArt/inkcube-plugin-demo')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-official-demo',
              repository: 'https://github.com/ThzxxArt/inkcube-plugin-demo',
            }),
          ),
        )
      }
      if (url === metadataUrl('alice/ink-plugin-rhythm')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-rhythm',
              repository: 'https://github.com/alice/ink-plugin-rhythm',
            }),
          ),
        )
      }
      return new Response('missing', { status: 404 })
    }) as typeof fetch

    const result = await fetchGitHubTopicMarket('inkcube-plugin', {
      fetchImpl,
      token: 'ghp_test',
    })
    expect(result.warnings).toEqual([])
    expect(result.plugins.map((plugin) => plugin.id).sort()).toEqual([
      'ink-plugin-official-demo',
      'ink-plugin-rhythm',
    ])
    const official = result.plugins.find((plugin) => plugin.id === 'ink-plugin-official-demo')
    expect(official).toMatchObject({
      source: 'github',
      verified: true,
      version: '1.0.0',
      checksum,
      category: '写作辅助',
      repository: 'https://github.com/ThzxxArt/inkcube-plugin-demo',
      downloadUrl:
        'https://github.com/ThzxxArt/inkcube-plugin-demo/releases/latest/download/ink-plugin-official-demo-1.0.0.inkpkg',
    })
    expect(official?.tags).toEqual(['演示', '工具'])
    expect(result.plugins.find((plugin) => plugin.id === 'ink-plugin-rhythm')?.verified).toBe(
      undefined,
    )
    expect(calls[0]).toContain('topic%3Ainkcube-plugin')
  })

  it('跳过仓库不一致、清单错误与缺失 Release 的条目', async () => {
    const fetchImpl = (async (input: string | URL) => {
      const url = String(input)
      if (url.startsWith('https://api.github.com/search/repositories')) {
        return searchResponse([
          searchItem({ fullName: 'alice/ink-plugin-mismatch', owner: 'alice' }),
          searchItem({ fullName: 'alice/ink-plugin-broken', owner: 'alice' }),
          searchItem({ fullName: 'alice/ink-plugin-missing', owner: 'alice' }),
          searchItem({ fullName: 'alice/ink-plugin-invalid', owner: 'alice' }),
        ])
      }
      if (url === metadataUrl('alice/ink-plugin-mismatch')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-mismatch',
              repository: 'https://github.com/other/ink-plugin-mismatch',
            }),
          ),
        )
      }
      if (url === metadataUrl('alice/ink-plugin-broken')) {
        return new Response('not json')
      }
      if (url === metadataUrl('alice/ink-plugin-invalid')) {
        return new Response(
          JSON.stringify({
            schema: GITHUB_MARKET_METADATA_SCHEMA,
            repository: 'https://github.com/alice/ink-plugin-invalid',
          }),
        )
      }
      return new Response('missing', { status: 404 })
    }) as typeof fetch

    const result = await fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl })
    expect(result.plugins).toEqual([])
    expect(result.warnings).toHaveLength(4)
    expect(result.warnings.join('\n')).toContain('不一致')
    expect(result.warnings.join('\n')).toContain('JSON')
    expect(result.warnings.join('\n')).toContain('404')
    expect(result.warnings.join('\n')).toContain('id 不合规')
  })

  it('同名 id 冲突时官方仓库优先，其余冲突全部忽略', async () => {
    const fetchImpl = (async (input: string | URL) => {
      const url = String(input)
      if (url.startsWith('https://api.github.com/search/repositories')) {
        return searchResponse([
          searchItem({ fullName: 'alice/ink-plugin-conflict', owner: 'alice' }),
          searchItem({ fullName: 'bob/ink-plugin-conflict', owner: 'bob' }),
          searchItem({ fullName: 'ThzxxArt/ink-plugin-official', owner: 'ThzxxArt' }),
          searchItem({ fullName: 'alice/ink-plugin-official-fake', owner: 'alice' }),
        ])
      }
      if (url === metadataUrl('alice/ink-plugin-conflict')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-conflict',
              repository: 'https://github.com/alice/ink-plugin-conflict',
            }),
          ),
        )
      }
      if (url === metadataUrl('bob/ink-plugin-conflict')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-conflict',
              version: '1.1.0',
              repository: 'https://github.com/bob/ink-plugin-conflict',
            }),
          ),
        )
      }
      if (url === metadataUrl('ThzxxArt/ink-plugin-official')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-official',
              version: '1.0.0',
              repository: 'https://github.com/ThzxxArt/ink-plugin-official',
            }),
          ),
        )
      }
      if (url === metadataUrl('alice/ink-plugin-official-fake')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-official',
              version: '2.0.0',
              repository: 'https://github.com/alice/ink-plugin-official-fake',
            }),
          ),
        )
      }
      return new Response('missing', { status: 404 })
    }) as typeof fetch

    const result = await fetchGitHubTopicMarket('inkcube-plugin', {
      fetchImpl,
      officialOwners: ['ThzxxArt'],
    })
    expect(result.plugins.map((plugin) => [plugin.id, plugin.version, plugin.verified])).toEqual([
      ['ink-plugin-official', '1.0.0', true],
    ])
    expect(result.warnings.join('\n')).toContain('多个仓库声明同一插件 id')
    expect(result.warnings.join('\n')).toContain('忽略非官方仓库')
  })

  it('过滤 fork / archived 仓库并限制条目数', async () => {
    const fetchImpl = (async (input: string | URL) => {
      const url = String(input)
      if (url.startsWith('https://api.github.com/search/repositories')) {
        return searchResponse([
          searchItem({ fullName: 'alice/ink-plugin-fork', owner: 'alice', fork: true }),
          searchItem({ fullName: 'alice/ink-plugin-archived', owner: 'alice', archived: true }),
          searchItem({ fullName: 'alice/ink-plugin-one', owner: 'alice' }),
          searchItem({ fullName: 'alice/ink-plugin-two', owner: 'alice' }),
        ])
      }
      if (url === metadataUrl('alice/ink-plugin-one')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-one',
              repository: 'https://github.com/alice/ink-plugin-one',
            }),
          ),
        )
      }
      if (url === metadataUrl('alice/ink-plugin-two')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-two',
              repository: 'https://github.com/alice/ink-plugin-two',
            }),
          ),
        )
      }
      return new Response('missing', { status: 404 })
    }) as typeof fetch
    const result = await fetchGitHubTopicMarket('inkcube-plugin', {
      fetchImpl,
      maxPlugins: 1,
      perPage: 10,
    })
    expect(result.plugins.map((plugin) => plugin.id)).toEqual(['ink-plugin-one'])
  })

  it('忽略搜索响应中的非法仓库对象', async () => {
    const fetchImpl = (async (input: string | URL) => {
      if (String(input).startsWith('https://api.github.com/search/repositories')) {
        return searchResponse([
          null,
          {},
          { full_name: 'missing-owner' },
          { full_name: 'bad/name', html_url: 'not-a-url', owner: { login: 'x' } },
          {
            full_name: 'lab/ink-plugin-gitlab',
            html_url: 'https://gitlab.com/lab/ink-plugin-gitlab',
            owner: { login: 'lab' },
          },
          {
            full_name: 'lab/ink-plugin-no-owner',
            html_url: 'https://github.com/lab/ink-plugin-no-owner',
            owner: {},
          },
          {
            full_name: '../ink-plugin-evil',
            html_url: 'https://github.com/lab/ink-plugin-evil',
            owner: { login: 'lab' },
          },
          {
            full_name: 'lab/ink-plugin-private',
            html_url: 'https://github.com/lab/ink-plugin-private',
            owner: { login: 'lab' },
            private: true,
          },
          {
            full_name: 'lab/ink-plugin-disabled',
            html_url: 'https://github.com/lab/ink-plugin-disabled',
            owner: { login: 'lab' },
            disabled: true,
          },
          {
            full_name: 'lab/ink-plugin-spaces',
            html_url: 'https://github.com/lab/ink-plugin-spaces',
            owner: { login: 'lab' },
            description: '   ',
          },
        ])
      }
      return new Response('missing', { status: 404 })
    }) as typeof fetch
    const result = await fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl })
    expect(result.plugins).toEqual([])
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain('404')
  })

  it('兼容 author 对象、kind 简写与可选元数据', async () => {
    const fetchImpl = (async (input: string | URL) => {
      const url = String(input)
      if (url.startsWith('https://api.github.com/search/repositories')) {
        return searchResponse([
          searchItem({
            fullName: 'ThzxxArt/inkcube-plugin-flex',
            owner: 'ThzxxArt',
            description: '仓库描述回退',
          }),
        ])
      }
      if (url === metadataUrl('ThzxxArt/inkcube-plugin-flex')) {
        return new Response(
          JSON.stringify({
            schema: GITHUB_MARKET_METADATA_SCHEMA,
            id: 'ink-plugin-flex',
            name: '兼容元数据',
            version: '1.2.3',
            author: { name: 'Alice' },
            kind: ['gate'],
            checksum,
            repository: 'https://github.com/ThzxxArt/inkcube-plugin-flex',
            featured: true,
            publishedAt: '2026-12-01T00:00:00.000Z',
          }),
        )
      }
      return new Response('missing', { status: 404 })
    }) as typeof fetch
    const result = await fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl })
    expect(result.plugins[0]).toMatchObject({
      id: 'ink-plugin-flex',
      description: '仓库描述回退',
      author: 'Alice',
      kinds: ['gate'],
      permissions: {},
      featured: true,
      publishedAt: '2026-12-01T00:00:00.000Z',
      verified: true,
    })
  })

  it('拒绝超大、非对象、错 schema、错版本与字段缺失的元数据', async () => {
    const huge = JSON.stringify({
      schema: GITHUB_MARKET_METADATA_SCHEMA,
      padding: 'x'.repeat(70 * 1024),
    })
    const fetchImpl = (async (input: string | URL) => {
      const url = String(input)
      if (url.startsWith('https://api.github.com/search/repositories')) {
        return searchResponse(
          [
            'huge',
            'array',
            'schema',
            'version',
            'incomplete',
            'author-number',
            'invalid-version',
          ].map((name) => searchItem({ fullName: `lab/ink-plugin-${name}`, owner: 'lab' })),
        )
      }
      if (url === metadataUrl('lab/ink-plugin-huge')) return new Response(huge)
      if (url === metadataUrl('lab/ink-plugin-array')) return new Response('[]')
      if (url === metadataUrl('lab/ink-plugin-schema')) {
        return new Response(
          JSON.stringify({
            schema: 'other/schema',
            repository: 'https://github.com/lab/ink-plugin-schema',
          }),
        )
      }
      if (url === metadataUrl('lab/ink-plugin-version')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-version',
              version: 'latest',
              repository: 'https://github.com/lab/ink-plugin-version',
            }),
          ),
        )
      }
      if (url === metadataUrl('lab/ink-plugin-incomplete')) {
        return new Response(
          JSON.stringify({
            schema: GITHUB_MARKET_METADATA_SCHEMA,
            id: 'ink-plugin-incomplete',
            version: '1.0.0',
            repository: 'https://github.com/lab/ink-plugin-incomplete',
          }),
        )
      }
      if (url === metadataUrl('lab/ink-plugin-author-number')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-author-number',
              repository: 'https://github.com/lab/ink-plugin-author-number',
              overrides: { author: 42 },
            }),
          ),
        )
      }
      if (url === metadataUrl('lab/ink-plugin-invalid-version')) {
        return new Response(
          JSON.stringify(
            metadata({
              id: 'ink-plugin-invalid-version',
              version: '1.0',
              repository: 'https://github.com/lab/ink-plugin-invalid-version',
            }),
          ),
        )
      }
      return new Response('missing', { status: 404 })
    }) as typeof fetch
    const result = await fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl })
    expect(result.plugins.map((plugin) => plugin.id)).toEqual(['ink-plugin-author-number'])
    expect(result.warnings).toHaveLength(6)
    expect(result.warnings.join('\n')).toContain('超过 64KB')
    expect(result.warnings.join('\n')).toContain('必须是对象')
    expect(result.warnings.join('\n')).toContain('schema 必须是')
    expect(result.warnings.join('\n')).toContain('不是合法 semver')
    expect(result.warnings.join('\n')).toContain('字段不完整')
  })

  it('搜索失败时返回带额度提示的错误', async () => {
    const fetchImpl = (async () =>
      new Response('{}', {
        status: 403,
        headers: {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': '1760000000',
        },
      })) as typeof fetch
    await expect(fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl })).rejects.toThrow(
      'INKCUBE_GITHUB_TOKEN',
    )
    const noReset = (async () =>
      new Response('{}', {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0' },
      })) as typeof fetch
    await expect(fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl: noReset })).rejects.toThrow(
      '搜索额度已用完',
    )
    const limited = (async () => new Response('{}', { status: 500 })) as typeof fetch
    await expect(fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl: limited })).rejects.toThrow(
      'HTTP 500',
    )
  })

  it('搜索超时、网络错误与响应结构错误', async () => {
    const hanging = (async (_input: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })) as unknown as typeof fetch
    await expect(
      fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl: hanging, timeoutMs: 10 }),
    ).rejects.toThrow('超时')
    const offline = (async () => {
      throw new Error('offline')
    }) as typeof fetch
    await expect(
      fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl: offline }),
    ).rejects.toBeInstanceOf(InkError)
    const notJson = (async () => new Response('not json')) as typeof fetch
    await expect(fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl: notJson })).rejects.toThrow(
      InkError,
    )
    const noItems = (async () => new Response('{}')) as typeof fetch
    await expect(fetchGitHubTopicMarket('inkcube-plugin', { fetchImpl: noItems })).rejects.toThrow(
      InkError,
    )
    const badTopic = (async () => new Response('{}')) as typeof fetch
    await expect(fetchGitHubTopicMarket('bad_topic', { fetchImpl: badTopic })).rejects.toThrow(
      'topic 非法',
    )
  })

  it('Release 元数据超时只丢弃该仓库', async () => {
    const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('https://api.github.com/search/repositories')) {
        return searchResponse([searchItem({ fullName: 'alice/ink-plugin-slow', owner: 'alice' })])
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    }) as unknown as typeof fetch
    const result = await fetchGitHubTopicMarket('inkcube-plugin', {
      fetchImpl,
      metadataTimeoutMs: 10,
    })
    expect(result.plugins).toEqual([])
    expect(result.warnings[0]).toContain('超时')
  })
})
