import {
  compareVersions,
  InkError,
  parsePluginRegistrySource,
  sameRepository,
  type MarketPlugin,
} from '@inkcube/contract'
import { parseMarketIndex } from './market.js'

export const DEFAULT_GITHUB_PLUGIN_TOPIC = 'inkcube-plugin'
export const GITHUB_RELEASE_METADATA_ASSET = 'inkplugin.json'
export const GITHUB_MARKET_METADATA_SCHEMA = 'inkcube/plugin-release@1'

const MAX_METADATA_BYTES = 64 * 1024
const MAX_SEARCH_BYTES = 1024 * 1024
const DEFAULT_SEARCH_TIMEOUT_MS = 8_000
const DEFAULT_METADATA_TIMEOUT_MS = 6_000
const DEFAULT_PER_PAGE = 30
const DEFAULT_MAX_PLUGINS = 40
const DEFAULT_CONCURRENCY = 4
const OFFICIAL_OWNERS = ['thzxxart']

export interface GitHubMarketFetchOptions {
  fetchImpl?: typeof fetch
  /** 只读公共仓库的 GitHub Token；没有 Token 时受 10 次/分钟搜索限额。 */
  token?: string
  timeoutMs?: number
  metadataTimeoutMs?: number
  perPage?: number
  maxPlugins?: number
  concurrency?: number
  userAgent?: string
  /** 官方发布者 GitHub owner；默认只认 `thzxxart`。 */
  officialOwners?: string[]
}

export interface GitHubMarketResult {
  plugins: MarketPlugin[]
  warnings: string[]
}

interface GitHubSearchRepository {
  fullName: string
  htmlUrl: string
  owner: string
  description?: string
  pushedAt?: string
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function optionalString(value: unknown, max = 500): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : undefined
}

function authorName(value: unknown): string | undefined {
  if (typeof value === 'string') return optionalString(value, 120)
  if (value && typeof value === 'object') {
    return optionalString((value as { name?: unknown }).name, 120)
  }
  return undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asRepository(value: unknown): GitHubSearchRepository | undefined {
  if (!isRecord(value)) return undefined
  const fullName = optionalString(value.full_name, 200)
  const htmlUrl = optionalString(value.html_url, 500)
  const owner = optionalString((value.owner as { login?: unknown } | undefined)?.login, 100)
  if (!fullName || !htmlUrl || !owner) return undefined
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(fullName)) return undefined
  const [ownerName, repositoryName] = fullName.split('/')
  if (
    !ownerName ||
    !repositoryName ||
    ownerName === '.' ||
    ownerName === '..' ||
    repositoryName === '.' ||
    repositoryName === '..'
  ) {
    return undefined
  }
  try {
    if (new URL(htmlUrl).hostname !== 'github.com') return undefined
  } catch {
    return undefined
  }
  if (
    value.private === true ||
    value.archived === true ||
    value.disabled === true ||
    value.fork === true
  ) {
    return undefined
  }
  return {
    fullName,
    htmlUrl,
    owner,
    description: optionalString(value.description, 300),
    pushedAt: optionalString(value.pushed_at, 40),
  }
}

async function readResponseTextLimited(
  response: Response,
  maxBytes: number,
  label: string,
): Promise<string> {
  const tooLarge = (): InkError =>
    new InkError('INK_PLUGIN_INCOMPATIBLE', `${label}超过 ${Math.round(maxBytes / 1024)}KB 上限`)
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw tooLarge()
  }
  if (!response.body) {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw tooLarge()
    return text
  }
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw tooLarge()
      }
      chunks.push(Buffer.from(value))
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  label: string,
  maxBytes: number,
): Promise<{ response: Response; text: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal })
    // 响应体读取也必须在超时生命周期内，且按字节上限流式读取，避免恶意大响应打爆内存。
    const text = await readResponseTextLimited(response, maxBytes, label)
    return { response, text }
  } catch (error) {
    if (controller.signal.aborted) {
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', `${label}超时（${timeoutMs}ms）`)
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await fn(items[index] as T)
    }
  })
  await Promise.all(workers)
  return results
}

function searchError(response: Response, topic: string): InkError {
  const remaining = response.headers.get('x-ratelimit-remaining')
  const resetEpoch = Number(response.headers.get('x-ratelimit-reset') ?? 0)
  const reset =
    Number.isFinite(resetEpoch) && resetEpoch > 0
      ? new Date(resetEpoch * 1000).toISOString()
      : undefined
  const hint =
    remaining === '0'
      ? `GitHub API 搜索额度已用完${reset ? `，预计 ${reset} 重置` : ''}；可设置 INKCUBE_GITHUB_TOKEN 提高额度`
      : `topic:${topic} 搜索未成功；请稍后重试或设置 INKCUBE_GITHUB_TOKEN`
  return new InkError(
    'INK_PLUGIN_INCOMPATIBLE',
    `GitHub 插件搜索失败（HTTP ${response.status}）：${hint}`,
    { status: response.status, remaining, reset },
  )
}

async function loadRepositoryEntry(
  repo: GitHubSearchRepository,
  options: {
    fetchImpl: typeof fetch
    metadataAsset: string
    metadataTimeoutMs: number
    userAgent: string
    officialOwners: string[]
  },
): Promise<MarketPlugin> {
  const metadataUrl = `https://github.com/${repo.fullName}/releases/latest/download/${options.metadataAsset}`
  const { response, text } = await fetchWithTimeout(
    options.fetchImpl,
    metadataUrl,
    {
      headers: {
        accept: 'application/json',
        'user-agent': options.userAgent,
      },
      redirect: 'follow',
    },
    options.metadataTimeoutMs,
    `GitHub Release 元数据请求（${repo.fullName}）`,
    MAX_METADATA_BYTES,
  )
  if (!response.ok) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `GitHub Release 元数据返回 ${response.status}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'GitHub Release 元数据不是合法 JSON', error)
  }
  if (!isRecord(raw)) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'GitHub Release 元数据必须是对象')
  }
  if (raw.schema !== GITHUB_MARKET_METADATA_SCHEMA) {
    throw new InkError(
      'INK_SCHEMA_PARSE_FAILED',
      `GitHub Release 元数据 schema 必须是 ${GITHUB_MARKET_METADATA_SCHEMA}`,
    )
  }
  if (!sameRepository(optionalString(raw.repository, 500), repo.htmlUrl)) {
    throw new InkError(
      'INK_PLUGIN_SIGNATURE_INVALID',
      `插件元数据仓库 ${String(raw.repository ?? '未声明')} 与发现仓库 ${repo.htmlUrl} 不一致`,
    )
  }
  const id = optionalString(raw.id, 80)
  const version = optionalString(raw.version, 80)
  if (!id || !/^ink-plugin-[a-z0-9-]{2,40}$/u.test(id)) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'GitHub 元数据 id 不合规')
  }
  if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'GitHub 元数据 version 不是合法 semver')
  }
  const official = options.officialOwners.includes(repo.owner.toLowerCase())
  const rawEntry: Record<string, unknown> = {
    id,
    name: raw.name,
    version,
    description: raw.description ?? repo.description ?? '',
    author: authorName(raw.author),
    kinds: raw.kinds ?? raw.kind,
    permissions: raw.permissions ?? {},
    checksum: raw.checksum,
    downloadUrl: `https://github.com/${repo.fullName}/releases/latest/download/${id}-${version}.inkpkg`,
    category: raw.category,
    tags: raw.tags,
    homepage: raw.homepage,
    repository: repo.htmlUrl,
    changelog: raw.changelog,
    license: raw.license,
    engines: raw.engines,
    publishedAt: raw.publishedAt ?? repo.pushedAt,
    featured: official && raw.featured === true ? true : undefined,
    verified: official ? true : undefined,
  }
  const parsed = parseMarketIndex([rawEntry], 'remote')[0]
  if (!parsed) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'GitHub Release 元数据字段不完整')
  }
  return { ...parsed, source: 'github' }
}

/**
 * 通过 GitHub topic 发现第三方插件。
 *
 * 发现规则：
 * 1. `GET /search/repositories?q=topic:<topic>` 找到公开仓库；
 * 2. 读取每个仓库 latest Release 的 `inkplugin.json`；
 * 3. 用元数据里的 `repository` 与发现仓库绑定，防止同名 id 跨仓库抢占升级；
 * 4. 插件包固定为同仓库 Release 的 `<id>-<version>.inkpkg`。
 *
 * 单个仓库的 Release 元数据失败只产生 warning，不影响其它插件。
 */
export async function fetchGitHubTopicMarket(
  topicInput: string,
  options: GitHubMarketFetchOptions = {},
): Promise<GitHubMarketResult> {
  const source = parsePluginRegistrySource(`github-topic:${topicInput}`)
  if (!source || source.type !== 'github-topic') {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `GitHub topic 非法：${topicInput}`)
  }
  const topic = source.topic
  const fetchImpl = options.fetchImpl ?? fetch
  const token = options.token?.trim() || undefined
  const timeoutMs = clampInt(options.timeoutMs, DEFAULT_SEARCH_TIMEOUT_MS, 100, 60_000)
  const metadataTimeoutMs = clampInt(
    options.metadataTimeoutMs,
    DEFAULT_METADATA_TIMEOUT_MS,
    100,
    60_000,
  )
  const perPage = clampInt(options.perPage, DEFAULT_PER_PAGE, 1, 100)
  const maxPlugins = clampInt(options.maxPlugins, DEFAULT_MAX_PLUGINS, 1, 100)
  const concurrency = clampInt(options.concurrency, DEFAULT_CONCURRENCY, 1, 8)
  const userAgent = optionalString(options.userAgent, 120) ?? 'InkCube'
  const officialOwners = (options.officialOwners ?? OFFICIAL_OWNERS).map((owner) =>
    owner.trim().toLowerCase(),
  )
  const warnings: string[] = []
  const searchUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(
    `topic:${topic}`,
  )}&sort=updated&order=desc&per_page=${perPage}`
  let response: Response
  let searchText: string
  try {
    const result = await fetchWithTimeout(
      fetchImpl,
      searchUrl,
      {
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': userAgent,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      },
      timeoutMs,
      'GitHub 插件搜索',
      MAX_SEARCH_BYTES,
    )
    response = result.response
    searchText = result.text
  } catch (error) {
    if (error instanceof InkError) throw error
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `GitHub 插件搜索不可达（topic:${topic}）`, error)
  }
  if (!response.ok) throw searchError(response, topic)
  let payload: unknown
  try {
    payload = JSON.parse(searchText) as unknown
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'GitHub 搜索响应不是合法 JSON', error)
  }
  if (!isRecord(payload) || !Array.isArray(payload.items)) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'GitHub 搜索响应缺少 items 数组')
  }
  const repositories = payload.items
    .map((item) => asRepository(item))
    .filter((item): item is GitHubSearchRepository => item !== undefined)
    .slice(0, maxPlugins)
  const metadataAsset = GITHUB_RELEASE_METADATA_ASSET
  const loaded = await mapLimit(repositories, concurrency, async (repo) => {
    try {
      return {
        repo,
        entry: await loadRepositoryEntry(repo, {
          fetchImpl,
          metadataTimeoutMs,
          userAgent,
          officialOwners,
          metadataAsset,
        }),
        warning: undefined,
      }
    } catch (error) {
      return {
        repo,
        entry: undefined,
        warning: `${repo.fullName}: ${error instanceof Error ? error.message : String(error)}`,
      }
    }
  })
  const byId = new Map<string, MarketPlugin>()
  const conflicts = new Set<string>()
  for (const result of loaded) {
    if (result.warning) warnings.push(result.warning)
    if (!result.entry) continue
    const entry = result.entry
    const existing = byId.get(entry.id)
    if (!existing) {
      byId.set(entry.id, entry)
      continue
    }
    if (sameRepository(existing.repository, entry.repository)) {
      if (compareVersions(entry.version, existing.version) > 0) byId.set(entry.id, entry)
      continue
    }
    // 同名 id 来自两个仓库：官方仓库优先；否则全部丢弃并告警，避免静默劫持。
    if (existing.verified === true && entry.verified !== true) {
      warnings.push(`${entry.id}: 忽略非官方仓库 ${entry.repository ?? entry.id}`)
      continue
    }
    if (existing.verified !== true && entry.verified === true) {
      warnings.push(`${entry.id}: 使用官方仓库 ${entry.repository ?? entry.id}`)
      byId.set(entry.id, entry)
      conflicts.delete(entry.id)
      continue
    }
    conflicts.add(entry.id)
    warnings.push(
      `${entry.id}: 多个仓库声明同一插件 id（${existing.repository ?? '?'} / ${
        entry.repository ?? '?'
      }），已全部忽略`,
    )
  }
  for (const id of conflicts) byId.delete(id)
  return { plugins: [...byId.values()], warnings: warnings.slice(0, 50) }
}
