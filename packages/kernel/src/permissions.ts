import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import picomatch from 'picomatch'
import { InkError } from '@inkcube/contract'
import type {
  PermissionScope,
  PluginAuditEntry,
  PluginAuditResult,
  PluginManifest,
  PluginPermissions,
} from '@inkcube/contract'
import type { NetRequestOptions } from '@inkcube/sdk'

const NET_METHODS = new Set<NonNullable<NetRequestOptions['method']>>([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
])
const MAX_NET_BODY_BYTES = 1024 * 1024
const MAX_NET_HEADERS = 20
const MAX_HEADER_NAME = 100
const MAX_HEADER_VALUE = 2000
const HEADER_NAME_RE = /^[A-Za-z0-9-]+$/u

interface NormalizedNetOptions {
  method: NonNullable<NetRequestOptions['method']>
  headers: Record<string, string>
  body?: string
  secretRef?: string
  secretHeader: string
  secretPrefix: string
}

function normalizeNetOptions(raw: unknown): NormalizedNetOptions {
  if (raw === undefined || raw === null) {
    return { method: 'GET', headers: {}, secretHeader: 'Authorization', secretPrefix: '' }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InkError('INK_PERMISSION_DENIED', '网络请求参数必须是对象')
  }
  const record = raw as Record<string, unknown>
  const rawMethod = record['method']
  if (rawMethod !== undefined && typeof rawMethod !== 'string') {
    throw new InkError('INK_PERMISSION_DENIED', 'HTTP 方法必须是字符串')
  }
  const method = typeof rawMethod === 'string' ? rawMethod.toUpperCase() : 'GET'
  if (!NET_METHODS.has(method as NormalizedNetOptions['method'])) {
    throw new InkError('INK_PERMISSION_DENIED', `不支持的 HTTP 方法：${method}`)
  }
  const body = record['body']
  if (body !== undefined && typeof body !== 'string') {
    throw new InkError('INK_PERMISSION_DENIED', '网络请求体必须是字符串')
  }
  if (typeof body === 'string' && Buffer.byteLength(body, 'utf8') > MAX_NET_BODY_BYTES) {
    throw new InkError('INK_PERMISSION_DENIED', '网络请求体超过 1MB 上限')
  }
  if ((method === 'GET' || method === 'HEAD') && body !== undefined) {
    throw new InkError('INK_PERMISSION_DENIED', `${method} 请求不能携带请求体`)
  }
  const headers: Record<string, string> = {}
  if (record['headers'] !== undefined) {
    if (
      !record['headers'] ||
      typeof record['headers'] !== 'object' ||
      Array.isArray(record['headers'])
    ) {
      throw new InkError('INK_PERMISSION_DENIED', '网络请求头必须是对象')
    }
    const entries = Object.entries(record['headers'] as Record<string, unknown>)
    if (entries.length > MAX_NET_HEADERS) {
      throw new InkError('INK_PERMISSION_DENIED', `网络请求头超过 ${MAX_NET_HEADERS} 项上限`)
    }
    for (const [name, value] of entries) {
      if (
        name.length > MAX_HEADER_NAME ||
        !HEADER_NAME_RE.test(name) ||
        typeof value !== 'string' ||
        value.length > MAX_HEADER_VALUE ||
        value.includes('\r') ||
        value.includes('\n')
      ) {
        throw new InkError('INK_PERMISSION_DENIED', `非法网络请求头：${name}`)
      }
      headers[name] = value
    }
  }
  const secretRef = record['secretRef']
  if (
    secretRef !== undefined &&
    (typeof secretRef !== 'string' || !secretRef.trim() || secretRef.length > 500)
  ) {
    throw new InkError('INK_PERMISSION_DENIED', 'secretRef 必须是非空字符串且不超过 500 字符')
  }
  if (record['secretHeader'] !== undefined && typeof record['secretHeader'] !== 'string') {
    throw new InkError('INK_PERMISSION_DENIED', 'secretHeader 必须是字符串')
  }
  const secretHeader =
    record['secretHeader'] === undefined ? 'Authorization' : (record['secretHeader'] as string)
  if (secretHeader && !HEADER_NAME_RE.test(secretHeader)) {
    throw new InkError('INK_PERMISSION_DENIED', `非法密钥头名称：${secretHeader}`)
  }
  const secretPrefix = record['secretPrefix']
  if (
    secretPrefix !== undefined &&
    (typeof secretPrefix !== 'string' ||
      secretPrefix.length > 100 ||
      secretPrefix.includes('\r') ||
      secretPrefix.includes('\n'))
  ) {
    throw new InkError('INK_PERMISSION_DENIED', 'secretPrefix 非法')
  }
  return {
    method: method as NormalizedNetOptions['method'],
    headers,
    ...(typeof body === 'string' ? { body } : {}),
    ...(typeof secretRef === 'string' ? { secretRef: secretRef.trim() } : {}),
    secretHeader,
    secretPrefix: typeof secretPrefix === 'string' ? secretPrefix : '',
  }
}

export interface AuditSink {
  record(entry: PluginAuditEntry): void
}

export class MemoryAuditSink implements AuditSink {
  readonly entries: PluginAuditEntry[] = []

  record(entry: PluginAuditEntry): void {
    this.entries.push(entry)
  }
}

export interface SecretHandle {
  readonly ref: string
  readonly redacted: true
}

export interface SecretStore {
  getHandle(ref: string): SecretHandle
  getValue(ref: string): string
  has(ref: string): boolean
}

export class InMemorySecretStore implements SecretStore {
  private readonly values = new Map<string, string>()

  set(ref: string, value: string): void {
    this.values.set(ref, value)
  }

  getHandle(ref: string): SecretHandle {
    if (!this.values.has(ref)) throw new InkError('INK_PERMISSION_DENIED', `密钥不存在：${ref}`)
    return { ref, redacted: true }
  }

  getValue(ref: string): string {
    const value = this.values.get(ref)
    if (value === undefined) throw new InkError('INK_PERMISSION_DENIED', `密钥不存在：${ref}`)
    return value
  }

  has(ref: string): boolean {
    return this.values.has(ref)
  }
}

export class PermissionSet {
  readonly scopes: readonly PermissionScope[]
  readonly permissions: PluginPermissions

  constructor(permissions: PluginPermissions) {
    this.permissions = permissions
    this.scopes = Object.freeze(compileScopes(permissions))
  }

  has(scope: PermissionScope): boolean {
    return this.scopes.includes(scope)
  }

  assert(scope: PermissionScope): void {
    if (!this.has(scope)) {
      throw new InkError('INK_PERMISSION_DENIED', `未授权能力：${scope}`)
    }
  }
}

function compileScopes(permissions: PluginPermissions): PermissionScope[] {
  const scopes = new Set<PermissionScope>()
  for (const pattern of permissions.fs?.read ?? []) {
    assertSafePattern(pattern, 'fs.read')
    scopes.add(`fs:read:${pattern}`)
  }
  for (const pattern of permissions.fs?.write ?? []) {
    assertSafePattern(pattern, 'fs.write')
    assertWritablePath(pattern)
    scopes.add(`fs:write:${pattern}`)
  }
  for (const host of permissions.net ?? []) {
    if (!/^(\*\.)?[a-z0-9.-]+$/i.test(host)) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `非法 net 域名：${host}`)
    }
    scopes.add(`net:${host}`)
  }
  for (const table of permissions.db?.read ?? []) {
    assertTableName(table)
    scopes.add(`db:read:${table}`)
  }
  for (const table of permissions.db?.write ?? []) {
    assertTableName(table)
    if (table !== 'plugin_state' && !table.startsWith('plugin_')) {
      throw new InkError('INK_PERMISSION_DENIED', `db.write 仅允许 plugin_state/plugin_*：${table}`)
    }
    scopes.add(`db:write:${table}`)
  }
  if (permissions.llm) {
    scopes.add('llm:invoke')
    const maxCalls = permissions.llm.budget?.maxCallsPerChapter
    if (maxCalls !== undefined) scopes.add(`llm:budget:${maxCalls}`)
  }
  for (const slot of permissions.ui?.slots ?? []) {
    scopes.add(`ui:inject:${slot}`)
  }
  for (const ref of permissions.secrets ?? []) {
    scopes.add(`secrets:read:${ref}`)
  }
  return [...scopes]
}

function assertSafePattern(pattern: string, field: string): void {
  if (pattern.includes('..') || isAbsolute(pattern)) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `${field} 不得包含 .. 或绝对路径：${pattern}`)
  }
}

/**
 * 插件不能直接写正文与账本，即使写权限声明成 `**`、`./chapters/**`
 * 或 `foo/../chapters/**` 这类变体。这里同时做路径段检查与 picomatch
 * 实际匹配检查，避免只按字符串前缀判断被绕过。
 */
function assertWritablePath(pattern: string): void {
  const normalizedPattern = pattern.replaceAll('\\', '/')
  // 先剥掉 $project/ 与 ./ 前缀再检查否定 glob，避免 `!$project/**` 只是换了个写法。
  const withoutRoot = normalizedPattern.replace(/^\$project\//u, '').replace(/^\.\//u, '')
  if (normalizedPattern.startsWith('!') || withoutRoot.startsWith('!')) {
    throw new InkError('INK_PERMISSION_DENIED', `fs.write 不允许否定模式：${pattern}`)
  }
  if (normalizedPattern.startsWith('$plugin/')) return
  if (withoutRoot.includes('!')) {
    throw new InkError('INK_PERMISSION_DENIED', `fs.write 不允许否定/extglob 模式：${pattern}`)
  }
  const normalized = withoutRoot
  if (/(^|\/)(chapters|ledger)(\/|$)/iu.test(normalized)) {
    throw new InkError('INK_PERMISSION_DENIED', `插件不得直接写 ${pattern}；必须经 ctx.pipeline`)
  }
  // 首段必须是字面目录名：花括号/字符类/通配符/括号都可能改变路径段边界
  // （如 chapters{/chapter-002.md,x}），不允许用它们伪装首段。
  const firstSegment = normalized.split('/')[0] ?? ''
  if (
    firstSegment &&
    (firstSegment.toLowerCase() === 'chapters' || firstSegment.toLowerCase() === 'ledger')
  ) {
    throw new InkError('INK_PERMISSION_DENIED', `插件不得直接写 ${pattern}；必须经 ctx.pipeline`)
  }
  if (firstSegment && /[!*?[\]{}()]/u.test(firstSegment)) {
    throw new InkError(
      'INK_PERMISSION_DENIED',
      `fs.write 首段路径必须是字面目录名，不能包含通配/花括号：${pattern}`,
    )
  }
  const matches = picomatch(normalized, { dot: true, nocase: true, nonegate: true })
  if (
    matches('chapters') ||
    matches('chapters/chapter-001.md') ||
    matches('chapters/chapter-002.md') ||
    matches('ledger') ||
    matches('ledger/entities.yaml')
  ) {
    throw new InkError('INK_PERMISSION_DENIED', `插件不得直接写 ${pattern}；必须经 ctx.pipeline`)
  }
}

function assertTableName(table: string): void {
  if (!/^[a-z][a-z0-9_]*$/.test(table)) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `非法表名：${table}`)
  }
}

export interface PathGuardOptions {
  projectRoot: string
  pluginRoot?: string
}

export class PathGuard {
  private readonly projectRoot: string
  private readonly pluginRoot: string | null

  constructor(
    private readonly permissions: PermissionSet,
    options: PathGuardOptions,
  ) {
    this.projectRoot = realpathIfExists(options.projectRoot)
    // 没有显式插件私有根时绝不回退到项目根；$plugin 路径在 resolve 时直接拒绝。
    this.pluginRoot = options.pluginRoot ? realpathIfExists(options.pluginRoot) : null
  }

  resolve(userPath: string, mode: 'read' | 'write'): string {
    if (isAbsolute(userPath)) {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', `不允许绝对路径：${userPath}`)
    }
    const { root, relativePath, kind } = this.splitRoot(userPath)
    const candidate = resolve(root, relativePath)
    this.assertInside(root, candidate)
    this.assertPattern(relativePath, mode, kind)
    this.assertNotProtectedWrite(root, candidate, mode, kind)

    const realRoot = realpathIfExists(root)
    const existingAncestor = nearestExisting(candidate)
    if (existingAncestor) {
      const realAncestor = realpathSync.native(existingAncestor)
      // 目标文件尚未创建时，最近存在的祖先可能就是根目录本身。
      if (realAncestor !== realRoot) {
        this.assertInside(realRoot, realAncestor)
        this.assertPattern(relative(realRoot, realAncestor).split(sep).join('/'), mode, kind)
        this.assertNotProtectedWrite(realRoot, realAncestor, mode, kind)
      }
    }
    if (existsSync(candidate)) {
      const realTarget = realpathSync.native(candidate)
      this.assertInside(realRoot, realTarget)
      this.assertPattern(relative(realRoot, realTarget).split(sep).join('/'), mode, kind)
      this.assertNotProtectedWrite(realRoot, realTarget, mode, kind)
    }
    return candidate
  }

  /** 写模式按解析后的真实路径再次封锁 chapters/ledger，覆盖 glob 展开与内部 symlink。 */
  private assertNotProtectedWrite(
    root: string,
    target: string,
    mode: 'read' | 'write',
    kind: 'project' | 'plugin',
  ): void {
    if (mode !== 'write' || kind !== 'project') return
    const rel = relative(root, target).split(sep).join('/')
    const first = rel.split('/')[0]?.toLowerCase() ?? ''
    if (first === 'chapters' || first === 'ledger') {
      throw new InkError(
        'INK_PERMISSION_DENIED',
        '插件不得直接写 chapters/ledger；必须经 ctx.pipeline',
      )
    }
  }

  private splitRoot(userPath: string): {
    root: string
    relativePath: string
    kind: 'project' | 'plugin'
  } {
    if (userPath.startsWith('$plugin/')) {
      if (!this.pluginRoot) {
        throw new InkError('INK_PATH_OUT_OF_SCOPE', '未配置插件私有根目录，拒绝访问 $plugin 路径')
      }
      return {
        root: this.pluginRoot,
        relativePath: userPath.slice('$plugin/'.length),
        kind: 'plugin',
      }
    }
    if (userPath.startsWith('$project/')) {
      return {
        root: this.projectRoot,
        relativePath: userPath.slice('$project/'.length),
        kind: 'project',
      }
    }
    return { root: this.projectRoot, relativePath: userPath, kind: 'project' }
  }

  private assertInside(root: string, candidate: string): void {
    const rel = relative(root, candidate)
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new InkError('INK_PATH_OUT_OF_SCOPE', `路径越界：${candidate}`)
    }
  }

  private assertPattern(
    relativePath: string,
    mode: 'read' | 'write',
    kind: 'project' | 'plugin',
  ): void {
    const patterns =
      mode === 'read'
        ? this.permissions.permissions.fs?.read
        : this.permissions.permissions.fs?.write
    const normalized = relativePath.split(sep).join('/')
    const allowed = (patterns ?? []).some((pattern) => {
      // $plugin 模式只匹配插件自身目录，$project/裸模式只匹配项目根；
      // 否则 `$plugin/**` 会被剥成 `**`，从而跨根写到项目文件。
      const patternKind: 'project' | 'plugin' = pattern.startsWith('$plugin/')
        ? 'plugin'
        : 'project'
      if (patternKind !== kind) return false
      const normalizedPattern = pattern.replace(/^\$(project|plugin)\//, '')
      return picomatch(normalizedPattern, { dot: true, nonegate: true })(normalized)
    })
    if (!allowed) {
      throw new InkError('INK_PERMISSION_DENIED', `未授权 ${mode} 路径：${relativePath}`)
    }
  }
}

export class NetGuard {
  constructor(private readonly permissions: PermissionSet) {}

  assertUrl(url: string): URL {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new InkError('INK_PERMISSION_DENIED', `非法 URL：${url}`)
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new InkError('INK_PERMISSION_DENIED', `仅允许 http(s)：${url}`)
    }
    const host = parsed.hostname.toLowerCase()
    const allowed = (this.permissions.permissions.net ?? []).some((pattern) => {
      const normalized = pattern.toLowerCase()
      if (normalized.startsWith('*.')) return host.endsWith(normalized.slice(1))
      return host === normalized
    })
    if (!allowed) throw new InkError('INK_PERMISSION_DENIED', `未授权域名：${host}`)
    return parsed
  }
}

/**
 * 读取插件网络响应，并在流式读取阶段限制字节数。
 *
 * 不能只依赖 `Content-Length`：服务端可以省略它或伪造小值。这里在
 * 每次 chunk 到达时累计，超过上限立即 cancel，避免大响应把主进程内存打满。
 */
export async function readResponseText(
  response: Response,
  maxBytes = DEFAULT_MAX_FETCH_BYTES,
): Promise<string> {
  const limit =
    Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : DEFAULT_MAX_FETCH_BYTES
  const declared = Number(response.headers?.get?.('content-length') ?? 0)
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel?.().catch(() => undefined)
    throw new InkError('INK_PERMISSION_DENIED', `响应体超过 ${limit} 字节上限`)
  }
  if (!response.body) {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > limit) {
      throw new InkError('INK_PERMISSION_DENIED', `响应体超过 ${limit} 字节上限`)
    }
    return text
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > limit) {
        await reader.cancel().catch(() => undefined)
        throw new InkError('INK_PERMISSION_DENIED', `响应体超过 ${limit} 字节上限`)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8')
}

export class DbGuard {
  constructor(private readonly permissions: PermissionSet) {}

  assertRead(table: string): void {
    if (!(this.permissions.permissions.db?.read ?? []).includes(table)) {
      throw new InkError('INK_PERMISSION_DENIED', `未授权读取表：${table}`)
    }
  }

  assertWrite(table: string): void {
    const allowed = (this.permissions.permissions.db?.write ?? []).includes(table)
    if (!allowed || (table !== 'plugin_state' && !table.startsWith('plugin_'))) {
      throw new InkError('INK_PERMISSION_DENIED', `未授权写入表：${table}`)
    }
  }
}

export interface PermissionBrokerOptions {
  manifest: PluginManifest
  projectRoot: string
  pluginRoot?: string
  audit?: AuditSink
  secrets?: SecretStore
  fetchImpl?: typeof fetch
  /** 单次插件网络响应最大字节数；默认 4MB。 */
  maxFetchBytes?: number
  /** 单次插件网络请求超时；默认 15s。 */
  fetchTimeoutMs?: number
}

const DEFAULT_MAX_FETCH_BYTES = 4 * 1024 * 1024
const DEFAULT_FETCH_TIMEOUT_MS = 15_000

export class PermissionBroker {
  readonly permissions: PermissionSet
  readonly pathGuard: PathGuard
  readonly netGuard: NetGuard
  readonly dbGuard: DbGuard
  private readonly audit: AuditSink
  private readonly secrets: SecretStore
  private readonly fetchImpl: typeof fetch
  private readonly maxFetchBytes: number
  private readonly fetchTimeoutMs: number

  constructor(private readonly options: PermissionBrokerOptions) {
    this.permissions = new PermissionSet(options.manifest.permissions)
    this.pathGuard = new PathGuard(this.permissions, options)
    this.netGuard = new NetGuard(this.permissions)
    this.dbGuard = new DbGuard(this.permissions)
    this.audit = options.audit ?? new MemoryAuditSink()
    this.secrets = options.secrets ?? new InMemorySecretStore()
    this.fetchImpl = options.fetchImpl ?? fetch
    this.maxFetchBytes = options.maxFetchBytes ?? DEFAULT_MAX_FETCH_BYTES
    this.fetchTimeoutMs = options.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS
  }

  readFile(path: string): string {
    return this.track('fs:read', path, () => {
      const resolved = this.pathGuard.resolve(path, 'read')
      return readFileSync(resolved, 'utf8')
    })
  }

  exists(path: string): boolean {
    return this.track('fs:read', path, () => {
      const resolved = this.pathGuard.resolve(path, 'read')
      return existsSync(resolved)
    })
  }

  writeFile(path: string, content: string): void {
    this.track('fs:write', path, () => {
      const resolved = this.pathGuard.resolve(path, 'write')
      mkdirSync(dirname(resolved), { recursive: true })
      const temporary = `${resolved}.${randomUUID()}.tmp`
      writeFileSync(temporary, content, 'utf8')
      renameSync(temporary, resolved)
    })
  }

  async fetchText(url: string, options?: NetRequestOptions): Promise<string> {
    return this.trackAsync('net', url, async () => {
      this.netGuard.assertUrl(url)
      const normalized = normalizeNetOptions(options)
      const headers = { ...normalized.headers }
      if (normalized.secretRef) {
        if (!normalized.secretHeader) {
          throw new InkError('INK_PERMISSION_DENIED', '使用 secretRef 时必须指定密钥头名称')
        }
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === normalized.secretHeader.toLowerCase()) delete headers[key]
        }
        const secretValue = `${normalized.secretPrefix}${this.resolveSecret(normalized.secretRef)}`
        if (Buffer.byteLength(secretValue, 'utf8') > 8 * 1024) {
          throw new InkError('INK_PERMISSION_DENIED', '密钥请求头超过 8KB 上限')
        }
        headers[normalized.secretHeader] = secretValue
      }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), this.fetchTimeoutMs)
      timer.unref?.()
      try {
        const response = await this.fetchImpl(url, {
          method: normalized.method,
          headers,
          ...(normalized.body !== undefined ? { body: normalized.body } : {}),
          signal: controller.signal,
          // 不自动跟随重定向：白名单域名不能 302 到内网或未授权域名。
          redirect: 'manual',
        })
        if (response.status >= 300 && response.status < 400) {
          await response.body?.cancel?.().catch(() => undefined)
          throw new InkError('INK_PERMISSION_DENIED', `不允许自动重定向：${url}`)
        }
        if (!response.ok) {
          await response.body?.cancel?.().catch(() => undefined)
          throw new InkError('INK_LLM_UNAVAILABLE', `请求失败：${response.status}`)
        }
        return await readResponseText(response, this.maxFetchBytes)
      } catch (error) {
        if (controller.signal.aborted) {
          throw new InkError('INK_LLM_UNAVAILABLE', `请求超时：${url}`, error)
        }
        throw error
      } finally {
        clearTimeout(timer)
      }
    })
  }

  private resolveSecret(ref: string): string {
    return this.track('secrets:read', ref, () => {
      this.permissions.assert(`secrets:read:${ref}`)
      return this.secrets.getValue(ref)
    })
  }

  hasSecret(ref: string): boolean {
    return this.track('secrets:read', ref, () => {
      this.permissions.assert(`secrets:read:${ref}`)
      return this.secrets.has(ref)
    })
  }

  getSecret(ref: string): SecretHandle {
    return this.track('secrets:read', ref, () => {
      this.permissions.assert(`secrets:read:${ref}`)
      return this.secrets.getHandle(ref)
    })
  }

  /** 初始化沙箱可用密钥清单；不写审计（插件真正读取/代填时才记录）。 */
  listExistingSecrets(refs: readonly string[]): string[] {
    return refs.filter(
      (ref) => this.permissions.has(`secrets:read:${ref}`) && this.secrets.has(ref),
    )
  }

  private track<T>(scope: PermissionScope, target: string, work: () => T): T {
    try {
      const result = work()
      this.record(scope, target, 'allowed')
      return result
    } catch (error) {
      this.record(
        scope,
        target,
        error instanceof InkError && error.code === 'INK_PERMISSION_DENIED' ? 'denied' : 'error',
      )
      throw error
    }
  }

  private async trackAsync<T>(
    scope: PermissionScope,
    target: string,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      const result = await work()
      this.record(scope, target, 'allowed')
      return result
    } catch (error) {
      this.record(
        scope,
        target,
        error instanceof InkError && error.code === 'INK_PERMISSION_DENIED' ? 'denied' : 'error',
      )
      throw error
    }
  }

  private record(scope: PermissionScope, target: string, result: PluginAuditResult): void {
    this.audit.record({
      id: randomUUID(),
      pluginId: this.options.manifest.id,
      scope,
      target,
      result,
      at: new Date().toISOString(),
    })
  }
}

function realpathIfExists(path: string): string {
  return existsSync(path) ? realpathSync.native(path) : resolve(path)
}

function nearestExisting(path: string): string | null {
  let current = path
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
  return current
}
