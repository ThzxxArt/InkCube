import { createHash } from 'node:crypto'
import { InkError, PLUGIN_KINDS, type MarketPlugin, type PluginKind } from '@inkcube/contract'

export interface MarketFetchOptions {
  fetchImpl?: typeof fetch
  source?: 'bundled' | 'remote'
}

/** 静态市场索引：支持 `{ schema, plugins: [] }` 或裸数组。 */
export function parseMarketIndex(
  raw: unknown,
  source: 'bundled' | 'remote' = 'remote',
): MarketPlugin[] {
  const entries = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { plugins?: unknown }).plugins)
      ? (raw as { plugins: unknown[] }).plugins
      : null
  if (!entries) throw new InkError('INK_SCHEMA_PARSE_FAILED', '市场索引缺少 plugins 数组')
  const seen = new Set<string>()
  const result: MarketPlugin[] = []
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    if (
      typeof entry.id !== 'string' ||
      !/^ink-plugin-[a-z0-9-]{2,40}$/u.test(entry.id) ||
      typeof entry.name !== 'string' ||
      typeof entry.version !== 'string' ||
      typeof entry.description !== 'string' ||
      !Array.isArray(entry.kinds) ||
      entry.kinds.length === 0 ||
      !entry.kinds.every((kind) => PLUGIN_KINDS.includes(kind as PluginKind))
    ) {
      continue
    }
    if (seen.has(entry.id)) continue
    seen.add(entry.id)
    result.push({
      id: entry.id,
      name: entry.name,
      version: entry.version,
      description: entry.description,
      author: typeof entry.author === 'string' ? entry.author : undefined,
      kinds: entry.kinds as PluginKind[],
      permissions:
        entry.permissions && typeof entry.permissions === 'object'
          ? (entry.permissions as Record<string, unknown>)
          : {},
      source,
      checksum: typeof entry.checksum === 'string' ? entry.checksum : undefined,
      downloadUrl: typeof entry.downloadUrl === 'string' ? entry.downloadUrl : undefined,
      localPath: typeof entry.localPath === 'string' ? entry.localPath : undefined,
    })
  }
  return result
}

export async function fetchMarketIndex(
  url: string,
  options: MarketFetchOptions = {},
): Promise<MarketPlugin[]> {
  const fetchImpl = options.fetchImpl ?? fetch
  let response: Response
  try {
    response = await fetchImpl(url, { headers: { accept: 'application/json' } })
  } catch (error) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `市场索引不可达：${url}`, error)
  }
  if (!response.ok) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `市场索引返回 ${response.status}`)
  }
  try {
    return parseMarketIndex(await response.json(), options.source ?? 'remote')
  } catch (error) {
    if (error instanceof InkError) throw error
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '市场索引解析失败', error)
  }
}

export function verifyMarketArtifact(data: Buffer, checksum?: string): boolean {
  if (!checksum || checksum === 'sha256:dev-placeholder') return true
  if (!checksum.startsWith('sha256:')) return false
  const actual = createHash('sha256').update(data).digest('hex')
  return checksum === `sha256:${actual}`
}
