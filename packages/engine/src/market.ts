import { createHash } from 'node:crypto'
import {
  compareVersions,
  InkError,
  PLUGIN_KINDS,
  normalizeRepositoryUrl,
  sameRepository,
  type MarketPlugin,
  type PluginKind,
  type PluginManifest,
} from '@inkcube/contract'

export interface MarketFetchOptions {
  fetchImpl?: typeof fetch
  source?: 'bundled' | 'remote'
  /** 索引请求超时；默认 5 秒，避免插件台被不可达的远端索引卡住。 */
  timeoutMs?: number
}

function optionalString(value: unknown, max = 500): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return trimmed.slice(0, max)
}

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u
const CHECKSUM_PATTERN = /^sha256:[0-9a-f]{64}$/u

function safeHttpUrl(value: unknown): string | undefined {
  const text = optionalString(value, 2000)
  if (!text) return undefined
  try {
    const url = new URL(text)
    return url.protocol === 'https:' || url.protocol === 'http:' ? text : undefined
  } catch {
    return undefined
  }
}

function marketChecksum(value: unknown, source: 'bundled' | 'remote'): string | undefined {
  if (typeof value !== 'string') return undefined
  const checksum = value.trim()
  if (CHECKSUM_PATTERN.test(checksum)) return checksum
  if (source === 'bundled' && checksum === 'sha256:dev-placeholder') return checksum
  return undefined
}

/**
 * 本地路径只允许相对路径。远端索引即使伪造 `localPath` 也不能把安装器
 * 指向本机目录；`bundledPluginPath` 还会再做一次 base 越界检查。
 */
function safeLocalPath(value: unknown): string | undefined {
  const text = optionalString(value, 1000)?.replaceAll('\\', '/')
  if (!text || text.startsWith('/') || /^[a-z]:/iu.test(text)) return undefined
  if (text.split('/').includes('..')) return undefined
  return text
}

function marketEngines(value: unknown): { inkcube: string; node: string } | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as { inkcube?: unknown; node?: unknown }
  if (typeof record.inkcube !== 'string' || typeof record.node !== 'string') return undefined
  const inkcube = record.inkcube.trim()
  const node = record.node.trim()
  return inkcube && node ? { inkcube, node } : undefined
}

function optionalTags(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const tags = [...new Set(value.filter((tag): tag is string => typeof tag === 'string'))]
    .map((tag) => tag.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 12)
  return tags.length ? tags : undefined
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
  const byId = new Map<string, MarketPlugin>()
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    if (
      typeof entry.id !== 'string' ||
      !/^ink-plugin-[a-z0-9-]{2,40}$/u.test(entry.id) ||
      typeof entry.name !== 'string' ||
      typeof entry.version !== 'string' ||
      !SEMVER_PATTERN.test(entry.version) ||
      typeof entry.description !== 'string' ||
      !Array.isArray(entry.kinds) ||
      entry.kinds.length === 0 ||
      !entry.kinds.every((kind) => PLUGIN_KINDS.includes(kind as PluginKind))
    ) {
      continue
    }
    const downloadUrl = safeHttpUrl(entry.downloadUrl)
    // 本地路径只属于随包内置条目；远端索引必须提供下载地址。
    let localPath: string | undefined
    if (source === 'bundled') {
      const rawLocalPath = optionalString(entry.localPath, 1000)
      if (rawLocalPath) {
        localPath = safeLocalPath(rawLocalPath)
        // 显式声明了非法本地路径就跳过，不能悄悄降级成别的来源。
        if (!localPath) continue
      }
    }
    if (!localPath && !downloadUrl) continue
    const plugin: MarketPlugin = {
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
      checksum: marketChecksum(entry.checksum, source),
      downloadUrl,
      localPath,
      category: optionalString(entry.category, 40),
      tags: optionalTags(entry.tags),
      homepage: safeHttpUrl(entry.homepage),
      repository: safeHttpUrl(entry.repository),
      changelog: optionalString(entry.changelog, 5000),
      featured: entry.featured === true ? true : undefined,
      verified: entry.verified === true ? true : undefined,
      license: optionalString(entry.license, 100),
      engines: marketEngines(entry.engines),
      downloads:
        typeof entry.downloads === 'number' && Number.isFinite(entry.downloads)
          ? Math.max(0, Math.floor(entry.downloads))
          : undefined,
      publishedAt: optionalString(entry.publishedAt, 40),
    }
    const existing = byId.get(plugin.id)
    // 同一 id 重复时取最高 semver，而不是“先到先得”；避免索引刷新时回退旧版。
    if (!existing || compareVersions(plugin.version, existing.version) > 0) {
      byId.set(plugin.id, plugin)
    }
  }
  return [...byId.values()]
}

export async function fetchMarketIndex(
  url: string,
  options: MarketFetchOptions = {},
): Promise<MarketPlugin[]> {
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? 5000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response: Response
    try {
      response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      })
    } catch (error) {
      const timedOut = controller.signal.aborted
      throw new InkError(
        'INK_PLUGIN_INCOMPATIBLE',
        timedOut ? `市场索引请求超时（${timeoutMs}ms）：${url}` : `市场索引不可达：${url}`,
        error,
      )
    }
    if (!response.ok) {
      await cancelBody(response)
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', `市场索引返回 ${response.status}`)
    }
    try {
      // 读取响应体也受同一个总超时保护，不能响应头返回后就清掉定时器。
      const payload: unknown = await response.json()
      return parseMarketIndex(payload, options.source ?? 'remote')
    } catch (error) {
      if (controller.signal.aborted) {
        throw new InkError('INK_PLUGIN_INCOMPATIBLE', `市场索引请求超时（${timeoutMs}ms）：${url}`)
      }
      if (error instanceof InkError) throw error
      throw new InkError('INK_SCHEMA_PARSE_FAILED', '市场索引解析失败', error)
    }
  } finally {
    clearTimeout(timer)
  }
}

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel()
  } catch {
    // 响应体已释放或连接已断开。
  }
}

export function verifyMarketArtifact(data: Buffer, checksum?: string): boolean {
  if (!checksum || checksum === 'sha256:dev-placeholder') return true
  if (!checksum.startsWith('sha256:')) return false
  const actual = createHash('sha256').update(data).digest('hex')
  return checksum === `sha256:${actual}`
}

/**
 * 市场条目与插件包内清单必须指向同一个插件。
 *
 * 只校验索引/元数据里的归档 SHA256 不够：同一个仓库可以上传一个“清单 id
 * 完全不同”的包，从而覆盖别的插件。GitHub 来源还要求 `repository` 与发现
 * 仓库一致，防止另一个仓库用同名 id 抢占升级。
 */
export function assertMarketManifestMatches(entry: MarketPlugin, manifest: PluginManifest): void {
  if (entry.id !== manifest.id) {
    throw new InkError(
      'INK_PLUGIN_INCOMPATIBLE',
      `插件包清单 id ${manifest.id} 与市场条目 ${entry.id} 不一致`,
    )
  }
  if (entry.version !== manifest.version) {
    throw new InkError(
      'INK_PLUGIN_INCOMPATIBLE',
      `插件包版本 ${manifest.version} 与市场条目 ${entry.version} 不一致`,
    )
  }
  if (entry.repository) {
    if (!manifest.repository || !sameRepository(entry.repository, manifest.repository)) {
      throw new InkError(
        'INK_PLUGIN_SIGNATURE_INVALID',
        `插件包仓库 ${manifest.repository ?? '未声明'} 与市场来源 ${
          normalizeRepositoryUrl(entry.repository) ?? entry.repository
        } 不一致`,
      )
    }
    return
  }
  if (entry.source === 'github') {
    throw new InkError('INK_PLUGIN_SIGNATURE_INVALID', 'GitHub 插件包必须在清单声明 repository')
  }
}

/** 市场条目声明了仓库时，升级必须来自已安装版本声明的同一仓库，防止同名 id 跨仓库接管。 */
export function assertMarketUpdateRepository(
  entry: MarketPlugin,
  installedRepository: string | undefined,
): void {
  if (!entry.repository) return
  if (installedRepository && sameRepository(entry.repository, installedRepository)) return
  throw new InkError(
    'INK_PLUGIN_SIGNATURE_INVALID',
    `已安装插件来自 ${installedRepository ?? '未声明仓库'}，与市场来源 ${
      entry.repository ?? '未声明仓库'
    } 不一致；请先卸载再安装`,
  )
}
