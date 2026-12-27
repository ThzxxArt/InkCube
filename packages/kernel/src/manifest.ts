import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parse as parseYaml } from 'yaml'
import semver from 'semver'
import { z } from 'zod'
import { InkError, PLUGIN_KINDS, UI_SLOTS } from '@inkcube/contract'
import type { PluginKind, PluginManifest, PluginPermissions } from '@inkcube/contract'

const pluginKindSchema = z.enum([...PLUGIN_KINDS] as [PluginKind, ...PluginKind[]])
const uiSlotSchema = z.enum([...UI_SLOTS] as [string, ...string[]])

const permissionsSchema = z
  .object({
    fs: z
      .object({
        read: z.array(z.string().min(1)).default([]),
        write: z.array(z.string().min(1)).default([]),
      })
      .strict()
      .optional(),
    net: z.array(z.string().min(1)).default([]),
    db: z
      .object({
        read: z.array(z.string().min(1)).default([]),
        write: z.array(z.string().min(1)).default([]),
      })
      .strict()
      .optional(),
    llm: z
      .object({
        budget: z
          .object({
            maxCallsPerChapter: z.number().int().min(0).optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    ui: z
      .object({
        slots: z.array(uiSlotSchema).default([]),
      })
      .strict()
      .optional(),
    secrets: z.array(z.string().min(1)).default([]),
  })
  .strict()

const semverRangeSchema = z
  .string()
  .min(1)
  .refine((value) => semver.validRange(value) !== null, '必须是合法 semver 范围')

const STRICT_SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u

const manifestSchema = z
  .object({
    apiVersion: z.literal('inkcube/v1'),
    id: z.string().regex(/^ink-plugin-[a-z0-9-]{2,40}$/),
    name: z.string().min(1).max(40),
    version: z.string().regex(STRICT_SEMVER, '必须是 semver'),
    kind: z.array(pluginKindSchema).min(1),
    description: z.string().min(1).max(200).optional(),
    category: z.string().min(1).max(40).optional(),
    tags: z.array(z.string().min(1).max(40)).max(12).optional(),
    homepage: z.string().min(1).max(500).optional(),
    repository: z.string().min(1).max(500).optional(),
    author: z
      .object({
        name: z.string().min(1),
        url: z.string().min(1).optional(),
        email: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    license: z.string().min(1).optional(),
    engines: z
      .object({
        inkcube: semverRangeSchema,
        node: semverRangeSchema,
      })
      .strict(),
    entry: z
      .object({
        host: z.string().min(1),
        ui: z.string().min(1).optional(),
      })
      .strict(),
    permissions: permissionsSchema.optional(),
    config: z
      .object({
        schema: z.string().min(1).optional(),
        defaults: z.record(z.string(), z.unknown()).optional(),
      })
      .strict()
      .optional(),
    trust: z
      .object({
        signature: z.string().min(1).optional(),
        /** ed25519 SPKI DER 的 base64；与 signature 成对出现。 */
        publicKey: z.string().min(1).optional(),
        /** 发布者密钥指纹；缺省时由 publicKey 计算。 */
        keyId: z.string().min(1).optional(),
        checksum: z.string().min(1).optional(),
        /** 对整个插件包（不含 plugin.yaml / node_modules）的确定性摘要。 */
        packageChecksum: z
          .string()
          .regex(/^sha256:[0-9a-f]{64}$/u, 'packageChecksum 必须是 sha256 摘要')
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export interface ManifestParseOptions {
  hostVersion?: string
  nodeVersion?: string
  baseDir?: string
  /** 第三方安装包必须开启；内置示例允许共享 ../shared 入口。 */
  enforceEntryContainment?: boolean
}

export interface ParsedManifest {
  manifest: PluginManifest
  entryPath: string
  uiEntryPath?: string
  /** 原始 plugin.yaml 字节的 sha256；loadPluginManifest 才会填充。 */
  manifestDigest?: string
}

function normalizePermissions(permissions: PluginPermissions): PluginPermissions {
  return {
    ...permissions,
    net: permissions.net ?? [],
    fs: {
      read: permissions.fs?.read ?? [],
      write: permissions.fs?.write ?? [],
    },
    db: {
      read: permissions.db?.read ?? [],
      write: permissions.db?.write ?? [],
    },
    ui: {
      slots: permissions.ui?.slots ?? [],
    },
    secrets: permissions.secrets ?? [],
  }
}

export function parsePluginManifest(
  raw: unknown,
  options: ManifestParseOptions = {},
): ParsedManifest {
  const parsed = manifestSchema.safeParse(raw)
  if (!parsed.success) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'plugin.yaml 校验失败', parsed.error.issues)
  }

  const manifest = {
    ...parsed.data,
    permissions: normalizePermissions((parsed.data.permissions ?? {}) as PluginPermissions),
  } as PluginManifest

  const hostVersion = options.hostVersion ?? '0.1.0'
  const nodeVersion = options.nodeVersion ?? process.versions.node
  if (semver.valid(hostVersion) === null) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `宿主版本非法：${hostVersion}`)
  }
  if (semver.valid(nodeVersion) === null) {
    throw new InkError('INK_PLUGIN_INCOMPATIBLE', `Node 版本非法：${nodeVersion}`)
  }
  if (!semver.satisfies(hostVersion, manifest.engines.inkcube)) {
    throw new InkError(
      'INK_PLUGIN_INCOMPATIBLE',
      `插件要求 InkCube ${manifest.engines.inkcube}，当前 ${hostVersion}`,
    )
  }
  if (!semver.satisfies(nodeVersion, manifest.engines.node)) {
    throw new InkError(
      'INK_PLUGIN_INCOMPATIBLE',
      `插件要求 Node ${manifest.engines.node}，当前 ${nodeVersion}`,
    )
  }

  const baseDir = options.baseDir ?? process.cwd()
  const entryPath = isAbsolute(manifest.entry.host)
    ? manifest.entry.host
    : resolve(baseDir, manifest.entry.host)
  const uiEntryPath = manifest.entry.ui
    ? isAbsolute(manifest.entry.ui)
      ? manifest.entry.ui
      : resolve(baseDir, manifest.entry.ui)
    : undefined
  // 第三方插件入口必须位于插件目录内（按真实路径解析符号链接）；绝对路径、../ 与逃逸符号链接不允许。
  if (options.baseDir !== undefined && options.enforceEntryContainment === true) {
    for (const [label, target] of [
      ['entry.host', entryPath],
      ['entry.ui', uiEntryPath],
    ] as const) {
      if (!target) continue
      if (!isPathInside(baseDir, target) || pathHasSymlinkSegment(baseDir, target)) {
        throw new InkError(
          'INK_PLUGIN_INCOMPATIBLE',
          `${label} 必须位于插件目录内：${manifest.entry.host}`,
        )
      }
    }
  }

  return { manifest, entryPath, uiEntryPath }
}

export function loadPluginManifest(
  manifestPath: string,
  options: ManifestParseOptions = {},
): ParsedManifest {
  try {
    if (lstatSync(manifestPath).isSymbolicLink()) {
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件清单不允许是符号链接：${manifestPath}`)
    }
  } catch (error) {
    if (error instanceof InkError) throw error
  }
  let bytes: Buffer
  try {
    bytes = readFileSync(manifestPath)
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `无法读取插件清单：${manifestPath}`, error)
  }
  let parsedYaml: unknown
  try {
    parsedYaml = parseYaml(bytes.toString('utf8'))
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `插件清单 YAML 解析失败：${manifestPath}`, error)
  }
  const parsed = parsePluginManifest(parsedYaml, {
    ...options,
    baseDir: options.baseDir ?? resolve(manifestPath, '..'),
  })
  return { ...parsed, manifestDigest: computeManifestDigest(bytes) }
}

/** 对 plugin.yaml 原始字节做 sha256；安装审批与启动复核使用同一摘要。 */
export function computeManifestDigest(source: string | Buffer): string {
  return `sha256:${createHash('sha256').update(source).digest('hex')}`
}

/**
 * 清单签名载荷：只排除签名自身（trust.signature），保留 publicKey/keyId 与
 * checksum/packageChecksum，使入口与整包摘要同样受签名保护。
 */
export function manifestSignaturePayload(manifest: PluginManifest): string {
  const unsigned = { ...(manifest as unknown as Record<string, unknown>) }
  const trust = unsigned.trust
  if (trust && typeof trust === 'object' && !Array.isArray(trust)) {
    const nextTrust: Record<string, unknown> = { ...(trust as Record<string, unknown>) }
    delete nextTrust.signature
    if (Object.keys(nextTrust).length > 0) unsigned.trust = nextTrust
    else delete unsigned.trust
  } else {
    delete unsigned.trust
  }
  return stableJson(unsigned)
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

export interface ManifestSignatureResult {
  status: 'unsigned' | 'verified' | 'invalid'
  keyId?: string
  error?: string
}

/**
 * 验证插件清单的 ed25519 签名。
 *
 * `trust.publicKey` 是 SPKI DER 的 base64，`trust.signature` 是签名的 base64；
 * keyId = `ed25519:sha256:<DER 指纹>`。没有签名的本地/内置插件按 unsigned 处理，
 * 由安装审批记录中的清单摘要提供完整性。
 */
export function verifyManifestSignature(manifest: PluginManifest): ManifestSignatureResult {
  const signatureText = manifest.trust?.signature
  if (!signatureText) return { status: 'unsigned' }
  const publicKeyText = manifest.trust?.publicKey
  if (!publicKeyText) {
    return { status: 'invalid', error: '声明了 signature 但缺少 publicKey' }
  }
  if (!signatureText.startsWith('ed25519:') || !publicKeyText.startsWith('ed25519:')) {
    return { status: 'invalid', error: '仅支持 ed25519:<base64> 格式' }
  }
  try {
    const der = Buffer.from(publicKeyText.slice('ed25519:'.length), 'base64')
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' })
    const keyId = `ed25519:sha256:${createHash('sha256').update(der).digest('hex')}`
    if (manifest.trust?.keyId && manifest.trust.keyId !== keyId) {
      return { status: 'invalid', keyId, error: 'trust.keyId 与 publicKey 指纹不一致' }
    }
    const signature = Buffer.from(signatureText.slice('ed25519:'.length), 'base64')
    const valid = verifySignature(
      null,
      Buffer.from(manifestSignaturePayload(manifest), 'utf8'),
      key,
      signature,
    )
    return valid
      ? { status: 'verified', keyId }
      : { status: 'invalid', keyId, error: '插件清单签名校验失败' }
  } catch (error) {
    return {
      status: 'invalid',
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

export function verifyEntryChecksum(manifest: PluginManifest, entryPath: string): boolean {
  const checksum = manifest.trust?.checksum
  if (!checksum || checksum === 'sha256:dev-placeholder') return true
  if (!checksum.startsWith('sha256:')) return false
  const actual = createHash('sha256').update(readFileSync(entryPath)).digest('hex')
  return checksum === `sha256:${actual}`
}

const PACKAGE_ROOT_EXCLUDED = new Set([
  'node_modules',
  '.git',
  '.staging',
  '.backup',
  'plugin.yaml',
])

function packageFiles(directory: string, base = directory, isRoot = true): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    // `.DS_Store` / `*.tmp` 是编辑器或安装器临时产物，任何层级都不算发布内容。
    if (entry.name === '.DS_Store' || entry.name.endsWith('.tmp')) continue
    // 根目录的 node_modules 是安装器注入的 SDK；嵌套依赖仍属于作者发布内容。
    if (isRoot && PACKAGE_ROOT_EXCLUDED.has(entry.name)) continue
    const path = join(directory, entry.name)
    if (entry.isSymbolicLink()) {
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', `插件包不允许符号链接：${relative(base, path)}`)
    }
    if (entry.isDirectory()) {
      files.push(...packageFiles(path, base, false))
      continue
    }
    if (!entry.isFile()) continue
    // 用 POSIX 分隔符，保证 Linux/macOS/Windows 计算出的包摘要一致。
    files.push(relative(base, path).split(sep).join('/'))
  }
  return files.sort()
}

/**
 * 对整个插件包做确定性摘要。
 *
 * 排除 `plugin.yaml`（摘要字段自身会造成递归）与 `node_modules`（安装器注入的 SDK
 * 不属于作者发布内容），其余源码、资源、package.json 全部纳入。这样即使入口文件
 * 校验通过，旁路 import 的兄弟文件被替换也会被发现。
 */
export function computePackageChecksum(pluginDir: string): string {
  const hash = createHash('sha256')
  for (const file of packageFiles(pluginDir)) {
    hash.update(file)
    hash.update('\0')
    hash.update(readFileSync(join(pluginDir, file)))
    hash.update('\0')
  }
  return `sha256:${hash.digest('hex')}`
}

export function verifyPackageChecksum(manifest: PluginManifest, pluginDir: string): boolean {
  const expected = manifest.trust?.packageChecksum
  if (!expected) return true
  try {
    return computePackageChecksum(pluginDir) === expected
  } catch {
    return false
  }
}

/** 对已存在祖先做 realpath 后拼回剩余段，用于判断尚未创建的路径是否落在目录内。 */
function canonicalPath(pathInput: string): string {
  const resolved = resolve(pathInput)
  let current = resolved
  const tail: string[] = []
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return resolved
    tail.unshift(basename(current))
    current = parent
  }
  const real = realpathSync.native(current)
  return tail.length > 0 ? resolve(real, ...tail) : real
}

function pathHasSymlinkSegment(baseDir: string, target: string): boolean {
  const base = resolve(baseDir)
  const rel = relative(base, resolve(target))
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false
  let cursor = base
  for (const segment of rel.split(sep)) {
    cursor = join(cursor, segment)
    if (!existsSync(cursor)) continue
    try {
      if (lstatSync(cursor).isSymbolicLink()) return true
    } catch {
      return false
    }
  }
  return false
}

/** 目录真实路径必须仍在插件根目录内，防止符号链接把入口带到包外。 */
export function isPathInside(baseDir: string, target: string): boolean {
  const base = canonicalPath(baseDir)
  const candidate = canonicalPath(target)
  const rel = relative(base, candidate)
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}
