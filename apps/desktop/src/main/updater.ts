import type {
  UpdateAssetKind,
  UpdateCheckResult,
  UpdateReleaseAsset,
  UpdateReleaseInfo,
} from '@inkcube/contract'

/** 官方手动下载页；主进程只允许打开这个固定地址。 */
export const RELEASE_PAGE_URL = 'https://github.com/ThzxxArt/InkCube/releases/latest'
/** GitHub Releases API：读取最新 Release 的 Markdown 正文与资产清单。 */
export const RELEASE_API_URL = 'https://api.github.com/repos/ThzxxArt/InkCube/releases/latest'
/** 测试/镜像覆盖；只接受 HTTPS 或本机 HTTP，避免更新说明来自明文公网。 */
export const UPDATE_FEED_URL_ENV = 'INKCUBE_UPDATE_FEED_URL'
const OFFICIAL_RELEASE_PREFIX = 'https://github.com/ThzxxArt/InkCube/releases/'
const MAX_RELEASE_NOTES_CHARS = 120_000
const MAX_RELEASE_ASSETS = 40

/** 启动自动检查只读取设置；手动检查始终可用。 */
export function shouldAutoCheckUpdate(settings: { autoCheckUpdates?: boolean } | null): boolean {
  return settings?.autoCheckUpdates !== false
}

export function isAllowedUpdateFeedUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    if (url.username || url.password) return false
    if (url.protocol === 'https:') return true
    const host = url.hostname.toLowerCase()
    return (
      url.protocol === 'http:' &&
      (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]')
    )
  } catch {
    return false
  }
}

export function resolveUpdateFeedUrl(env: NodeJS.ProcessEnv = process.env): string {
  const override = env[UPDATE_FEED_URL_ENV]?.trim()
  return override && isAllowedUpdateFeedUrl(override) ? override : RELEASE_API_URL
}

export function updateAssetKind(name: string): UpdateAssetKind {
  const lower = name.toLowerCase()
  if (/\.(ya?ml|blockmap|sha256|json)$/u.test(lower)) return 'metadata'
  if (/\.(exe|msi)$/u.test(lower)) return 'windows'
  if (/\.(dmg|pkg|zip)$/u.test(lower)) return 'macos'
  if (/\.(appimage|deb|rpm|tar\.gz)$/u.test(lower)) return 'linux'
  return 'other'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function optionalString(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : undefined
}

function optionalSize(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined
  return Math.round(value)
}

function normalizeDate(value: unknown): string | undefined {
  const raw = optionalString(value, 80)
  if (!raw) return undefined
  const timestamp = Date.parse(raw)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined
}

function releaseUrlForTag(tag: string, rawUrl?: unknown): string {
  if (typeof rawUrl === 'string') {
    try {
      const parsed = new URL(rawUrl)
      if (parsed.protocol === 'https:' && parsed.origin === 'https://github.com') {
        const path = `${parsed.pathname}${parsed.search}${parsed.hash}`
        if (path.startsWith('/ThzxxArt/InkCube/releases/')) return parsed.toString()
      }
    } catch {
      // 非法 URL 回退到固定官方 tag 页。
    }
  }
  const safeTag = /^[0-9A-Za-z._-]{1,80}$/u.test(tag) ? tag : encodeURIComponent(tag)
  return `${OFFICIAL_RELEASE_PREFIX}tag/${safeTag}`
}

function mapAsset(raw: unknown): UpdateReleaseAsset | undefined {
  if (!isRecord(raw)) return undefined
  const name = optionalString(raw['name'], 160)
  if (!name) return undefined
  return {
    name,
    sizeBytes: optionalSize(raw['size']) ?? 0,
    kind: updateAssetKind(name),
  }
}

function looksLikeHtmlNotes(note: string): boolean {
  const trimmed = note.trimStart().replace(/^(?:<!--[\s\S]*?-->\s*)+/u, '')
  return /^<(?:h[1-6]|p|blockquote|ul|ol|table|div|pre|section|article|header|footer|hr)\b/iu.test(
    trimmed,
  )
}

function notesFromUpdateInfo(value: unknown): string {
  if (typeof value === 'string') return value.trim().slice(0, MAX_RELEASE_NOTES_CHARS)
  if (!Array.isArray(value)) return ''
  const parts: string[] = []
  for (const item of value.slice(0, 12)) {
    if (typeof item === 'string') {
      parts.push(item.trim())
      continue
    }
    if (!isRecord(item)) continue
    const note = optionalString(item['note'], MAX_RELEASE_NOTES_CHARS)
    if (!note) continue
    const version = optionalString(item['version'], 80)
    if (!version) {
      parts.push(note)
      continue
    }
    // GitHub Atom / electron-updater 的 releaseNotes 可能是 HTML；按原格式拼接，
    // 避免把 `<h1>` 等标签塞到 Markdown 标题后面导致双模式渲染误判。
    parts.push(
      looksLikeHtmlNotes(note) ? `<h3>${version}</h3>\n${note}` : `### ${version}\n\n${note}`,
    )
  }
  return parts.filter(Boolean).join('\n\n').slice(0, MAX_RELEASE_NOTES_CHARS)
}

/** 解析 GitHub Releases API 返回的 latest release；结构不完整时返回 null。 */
export function parseReleasePayload(payload: unknown): UpdateReleaseInfo | null {
  if (!isRecord(payload) || payload['draft'] === true) return null
  const tag = optionalString(payload['tag_name'], 80)
  if (!tag || !/^v?[0-9A-Za-z._-]+$/u.test(tag)) return null
  const version = tag.replace(/^v/iu, '')
  if (!version) return null
  const name = optionalString(payload['name'], 200) ?? `InkCube ${tag}`
  const notes =
    optionalString(payload['body'], MAX_RELEASE_NOTES_CHARS) ??
    optionalString(payload['body_html'], MAX_RELEASE_NOTES_CHARS) ??
    ''
  const rawAssets = Array.isArray(payload['assets']) ? payload['assets'] : []
  const assets = rawAssets
    .slice(0, MAX_RELEASE_ASSETS)
    .map(mapAsset)
    .filter((asset): asset is UpdateReleaseAsset => Boolean(asset))
  const publishedAt = normalizeDate(payload['published_at'])
  return {
    version,
    tag,
    name,
    ...(publishedAt ? { publishedAt } : {}),
    url: releaseUrlForTag(tag, payload['html_url']),
    notes,
    assets,
    prerelease: payload['prerelease'] === true,
  }
}

/** 把 electron-updater 的 UpdateInfo 转成同一套 Release 展示结构（API 不可用时的兜底）。 */
export function releaseFromUpdateInfo(info: unknown): UpdateReleaseInfo | null {
  if (!isRecord(info)) return null
  const rawVersion = optionalString(info['version'], 80)
  const version = rawVersion?.replace(/^v/iu, '')
  if (!version) return null
  const tag = `v${version}`
  const notes = notesFromUpdateInfo(info['releaseNotes'])
  const files = Array.isArray(info['files'])
    ? info['files']
        .slice(0, MAX_RELEASE_ASSETS)
        .map((file) => {
          if (!isRecord(file)) return undefined
          const rawUrl = optionalString(file['url'], 1000)
          const nameFromUrl = rawUrl ? rawUrl.split('/').pop()?.split('?')[0] : undefined
          const name = optionalString(file['name'], 160) ?? optionalString(nameFromUrl, 160)
          if (!name) return undefined
          return {
            name,
            sizeBytes: optionalSize(file['size']) ?? 0,
            kind: updateAssetKind(name),
          }
        })
        .filter((asset): asset is UpdateReleaseAsset => Boolean(asset))
    : []
  const publishedAt = normalizeDate(info['releaseDate'])
  return {
    version,
    tag,
    name: optionalString(info['releaseName'], 200) ?? `InkCube ${tag}`,
    ...(publishedAt ? { publishedAt } : {}),
    url: releaseUrlForTag(tag),
    notes,
    assets: files,
    prerelease: false,
  }
}

export interface UpdateSupportInput {
  packaged: boolean
  platform: NodeJS.Platform
  appImage?: string | undefined
  disabled?: boolean
}

export interface UpdateSupport {
  supported: boolean
  message?: string
}

/**
 * 自动更新依赖 electron-builder 生成的 latest*.yml 与平台安装格式：
 * - Windows：NSIS；
 * - macOS：签名后的 ZIP（DMG 只负责首次安装）；
 * - Linux：AppImage（deb 没有可用的原地更新协议）。
 *
 * 开发态、冒烟/自动化环境与显式关闭时都跳过，避免测试请求更新源或弹框。
 */
export function updateSupport(input: UpdateSupportInput): UpdateSupport {
  if (input.disabled) {
    return { supported: false, message: '自动更新已关闭' }
  }
  if (!input.packaged) {
    return { supported: false, message: '开发模式不检查更新；请使用打包后的安装包' }
  }
  if (input.platform === 'linux' && !input.appImage) {
    return {
      supported: false,
      message: 'Linux 仅 AppImage 支持自动更新；deb 或源码包请手动下载新版本',
    }
  }
  if (input.platform === 'darwin') {
    return {
      supported: false,
      message: 'macOS 自动更新需要签名与双架构更新元数据；当前请手动下载 DMG / ZIP',
    }
  }
  return { supported: true }
}

export function updateResult(
  status: UpdateCheckResult['status'],
  currentVersion: string,
  options: {
    version?: string
    message?: string
    release?: UpdateReleaseInfo
    canAutoUpdate?: boolean
    supportMessage?: string
    checkedAt?: string
    source?: UpdateCheckResult['source']
  } = {},
): UpdateCheckResult {
  return {
    status,
    currentVersion,
    ...(options.version ? { version: options.version } : {}),
    ...(options.message ? { message: options.message } : {}),
    ...(options.release ? { release: options.release } : {}),
    ...(options.canAutoUpdate !== undefined ? { canAutoUpdate: options.canAutoUpdate } : {}),
    ...(options.supportMessage ? { supportMessage: options.supportMessage } : {}),
    ...(options.checkedAt ? { checkedAt: options.checkedAt } : {}),
    ...(options.source ? { source: options.source } : {}),
  }
}
