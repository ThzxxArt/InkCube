import { createHash, createPrivateKey, createPublicKey, sign as cryptoSign } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import JSZip from 'jszip'
import { parseDocument } from 'yaml'
import {
  computePackageChecksum,
  loadPluginManifest,
  manifestSignaturePayload,
  verifyEntryChecksum,
  verifyManifestSignature,
  verifyPackageChecksum,
} from '../packages/kernel/src/index.js'

const root = resolve(import.meta.dirname, '..')
const PACKAGE_ROOT_EXCLUDED = new Set(['node_modules', '.git', '.staging', '.backup'])
const PLACEHOLDER = 'sha256:dev-placeholder'

function hostVersion(): string {
  try {
    return String(
      (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown })
        .version ?? '0.0.0',
    )
  } catch {
    return '0.0.0'
  }
}

function walk(directory: string, base = directory, isRoot = true): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || entry.name.endsWith('.tmp')) continue
    if (isRoot && PACKAGE_ROOT_EXCLUDED.has(entry.name)) continue
    const path = join(directory, entry.name)
    if (entry.isSymbolicLink()) throw new Error(`不允许符号链接：${relative(base, path)}`)
    if (entry.isDirectory()) {
      files.push(...walk(path, base, false))
      continue
    }
    if (entry.isFile()) files.push(relative(base, path).split(sep).join('/'))
  }
  return files.sort()
}

function sha256(data: Buffer | string): string {
  return `sha256:${createHash('sha256').update(data).digest('hex')}`
}

interface ValidationResult {
  directory: string
  id: string
  version: string
  entryChecksum?: string
  packageChecksum: string
  packageChecksumDeclared?: string
  entryChecksumVerified: boolean
  packageChecksumVerified: boolean
  warnings: string[]
  errors: string[]
}

function validate(
  directoryInput: string,
  strict = false,
  enforceContainment = true,
  options: { skipDigestErrors?: boolean } = {},
): ValidationResult {
  const directory = resolve(directoryInput)
  const warnings: string[] = []
  const errors: string[] = []
  let id = ''
  let version = ''
  let entryChecksum: string | undefined
  let packageChecksum = ''
  let packageChecksumDeclared: string | undefined
  let entryChecksumVerified = true
  let packageChecksumVerified = true
  try {
    const parsed = loadPluginManifest(join(directory, 'plugin.yaml'), {
      hostVersion: hostVersion(),
      nodeVersion: process.versions.node,
      baseDir: directory,
      enforceEntryContainment: enforceContainment,
    })
    id = parsed.manifest.id
    version = parsed.manifest.version
    entryChecksum = parsed.manifest.trust?.checksum
    packageChecksumDeclared = parsed.manifest.trust?.packageChecksum
    const signature = verifyManifestSignature(parsed.manifest)
    if (signature.status === 'invalid') {
      errors.push(`清单签名校验失败：${signature.error ?? '未知原因'}`)
    }
    if (!existsSync(parsed.entryPath)) {
      errors.push(`入口不存在：${relative(directory, parsed.entryPath)}`)
    } else {
      entryChecksumVerified = verifyEntryChecksum(parsed.manifest, parsed.entryPath)
      if (!entryChecksumVerified && !options.skipDigestErrors)
        errors.push('entry checksum 校验失败')
    }
    if (parsed.uiEntryPath && !existsSync(parsed.uiEntryPath)) {
      errors.push(`UI 入口不存在：${relative(directory, parsed.uiEntryPath)}`)
    }
    if (!entryChecksum || entryChecksum === PLACEHOLDER) {
      warnings.push('entry checksum 未声明或仍是 dev-placeholder')
    }
    packageChecksum = computePackageChecksum(directory)
    if (packageChecksumDeclared) {
      packageChecksumVerified = verifyPackageChecksum(parsed.manifest, directory)
      if (!packageChecksumVerified && !options.skipDigestErrors) {
        errors.push('packageChecksum 校验失败')
      }
    } else if (strict) {
      errors.push('缺少 trust.packageChecksum；发布包必须声明包级摘要')
    } else {
      warnings.push('未声明 trust.packageChecksum；建议发布前补上')
    }
    const packagePath = join(directory, 'package.json')
    if (existsSync(packagePath)) {
      try {
        const pkg = JSON.parse(readFileSync(packagePath, 'utf8')) as { version?: unknown }
        if (pkg.version !== undefined && pkg.version !== version) {
          errors.push(`package.json 版本 ${String(pkg.version)} 与 plugin.yaml ${version} 不一致`)
        }
      } catch {
        errors.push('package.json 无法解析')
      }
    } else {
      warnings.push('缺少 package.json')
    }
    if (!parsed.manifest.author?.name) warnings.push('缺少 author.name')
    if (!parsed.manifest.license) warnings.push('缺少 license')
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error))
  }
  return {
    directory,
    id,
    version,
    entryChecksum,
    packageChecksum,
    packageChecksumDeclared,
    entryChecksumVerified,
    packageChecksumVerified,
    warnings,
    errors,
  }
}

function printResult(result: ValidationResult, strict = false): void {
  const status = result.errors.length === 0 ? 'ok' : 'failed'
  console.log(
    JSON.stringify(
      {
        status,
        strict,
        id: result.id,
        version: result.version,
        directory: result.directory,
        entryChecksum: result.entryChecksum,
        packageChecksum: result.packageChecksum,
        packageChecksumDeclared: result.packageChecksumDeclared,
        warnings: result.warnings,
        errors: result.errors,
      },
      null,
      2,
    ),
  )
}

async function buildArchive(result: ValidationResult): Promise<Buffer> {
  const zip = new JSZip()
  for (const file of walk(result.directory)) {
    zip.file(file, readFileSync(join(result.directory, file)))
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

async function pack(directoryInput: string, output?: string, strict = false): Promise<void> {
  const result = validate(directoryInput, strict)
  if (result.errors.length > 0) {
    printResult(result, strict)
    process.exitCode = 1
    return
  }
  const buffer = await buildArchive(result)
  const target = resolve(output ?? join(root, 'dist', `${result.id}-${result.version}.inkpkg`))
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, buffer)
  console.log(
    JSON.stringify(
      {
        status: 'ok',
        archive: target,
        bytes: statSync(target).size,
        checksum: sha256(buffer),
        packageChecksum: result.packageChecksum,
        entryChecksum: result.entryChecksum,
        warnings: result.warnings,
      },
      null,
      2,
    ),
  )
}

function githubRepository(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return undefined
    const parts = url.pathname
      .replace(/\/+$/u, '')
      .replace(/\.git$/iu, '')
      .replace(/^\//u, '')
      .split('/')
    if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined
    return `https://github.com/${parts[0]}/${parts[1]}`
  } catch {
    return undefined
  }
}

async function release(directoryInput: string, output?: string): Promise<void> {
  const result = validate(directoryInput, true)
  if (result.errors.length > 0) {
    printResult(result, true)
    process.exitCode = 1
    return
  }
  const parsed = loadPluginManifest(join(result.directory, 'plugin.yaml'), {
    hostVersion: hostVersion(),
    nodeVersion: process.versions.node,
    baseDir: result.directory,
    enforceEntryContainment: true,
  })
  const manifest = parsed.manifest
  if (!manifest.description) {
    throw new Error('plugin.yaml 缺少 description；GitHub 市场元数据必须包含一句话说明')
  }
  const repository = githubRepository(manifest.repository)
  if (!repository) {
    throw new Error('plugin.yaml.repository 必须是 https://github.com/<owner>/<repo>')
  }
  const buffer = await buildArchive(result)
  const checksum = sha256(buffer)
  const targetDirectory = resolve(output ?? join(root, 'dist', 'market', result.id))
  mkdirSync(targetDirectory, { recursive: true })
  const archive = join(targetDirectory, `${result.id}-${result.version}.inkpkg`)
  writeFileSync(archive, buffer)
  const metadata = {
    schema: 'inkcube/plugin-release@1',
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    author: manifest.author?.name,
    kinds: manifest.kind,
    permissions: manifest.permissions,
    license: manifest.license,
    engines: manifest.engines,
    category: manifest.category,
    tags: manifest.tags,
    homepage: manifest.homepage,
    repository,
    changelog: process.env['INKCUBE_PLUGIN_CHANGELOG']?.trim().slice(0, 5000) || undefined,
    checksum,
    publishedAt: new Date().toISOString(),
  }
  const metadataPath = join(targetDirectory, 'inkplugin.json')
  writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8')
  const sumsPath = join(targetDirectory, 'SHA256SUMS.txt')
  writeFileSync(sumsPath, `${checksum.slice('sha256:'.length)}  ${basename(archive)}\n`, 'utf8')
  console.log(
    JSON.stringify(
      {
        status: 'released',
        archive,
        metadata: metadataPath,
        sums: sumsPath,
        bytes: statSync(archive).size,
        checksum,
        packageChecksum: result.packageChecksum,
        repository,
        tag: `v${manifest.version}`,
        warnings: result.warnings,
      },
      null,
      2,
    ),
  )
}

function seal(directoryInput: string): void {
  const directory = resolve(directoryInput)
  // 源码变更后旧 checksum/packageChecksum 必然过期；seal 的职责正是重算并写回。
  const result = validate(directory, false, true, { skipDigestErrors: true })
  if (result.errors.length > 0) {
    printResult(result, false)
    process.exitCode = 1
    return
  }
  const manifestPath = join(directory, 'plugin.yaml')
  const parsed = loadPluginManifest(manifestPath, {
    hostVersion: hostVersion(),
    nodeVersion: process.versions.node,
    baseDir: directory,
    enforceEntryContainment: true,
  })
  const entryChecksum = sha256(readFileSync(parsed.entryPath))
  const document = parseDocument(readFileSync(manifestPath, 'utf8'))
  document.setIn(['trust', 'checksum'], entryChecksum)
  document.setIn(['trust', 'packageChecksum'], result.packageChecksum)
  writeFileSync(manifestPath, document.toString(), 'utf8')
  console.log(
    JSON.stringify(
      {
        status: 'sealed',
        directory,
        entryChecksum,
        packageChecksum: result.packageChecksum,
      },
      null,
      2,
    ),
  )
}

function signManifest(directoryInput: string): void {
  const directory = resolve(directoryInput)
  const keySource = process.env['INKCUBE_PLUGIN_SIGNING_KEY']?.trim()
  if (!keySource) {
    throw new Error(
      '缺少 INKCUBE_PLUGIN_SIGNING_KEY；请提供 ed25519 PKCS8 DER 的 base64 或 PEM 文件路径',
    )
  }
  const manifestPath = join(directory, 'plugin.yaml')
  const parsed = loadPluginManifest(manifestPath, {
    hostVersion: hostVersion(),
    nodeVersion: process.versions.node,
    baseDir: directory,
    enforceEntryContainment: true,
  })
  const key = existsSync(keySource)
    ? createPrivateKey(readFileSync(keySource, 'utf8'))
    : createPrivateKey({
        key: Buffer.from(keySource, 'base64'),
        format: 'der',
        type: 'pkcs8',
      })
  const publicDer = createPublicKey(key).export({ type: 'spki', format: 'der' })
  const keyId = `ed25519:sha256:${createHash('sha256').update(publicDer).digest('hex')}`
  // 签名载荷包含 checksum/packageChecksum 与 publicKey/keyId，只排除 signature 自身。
  const signingManifest = {
    ...parsed.manifest,
    trust: {
      ...(parsed.manifest.trust ?? {}),
      publicKey: `ed25519:${publicDer.toString('base64')}`,
      keyId,
    },
  }
  const signature = cryptoSign(
    null,
    Buffer.from(manifestSignaturePayload(signingManifest), 'utf8'),
    key,
  )
  const document = parseDocument(readFileSync(manifestPath, 'utf8'))
  document.setIn(['trust', 'signature'], `ed25519:${signature.toString('base64')}`)
  document.setIn(['trust', 'publicKey'], `ed25519:${publicDer.toString('base64')}`)
  document.setIn(['trust', 'keyId'], keyId)
  writeFileSync(manifestPath, document.toString(), 'utf8')
  console.log(
    JSON.stringify(
      {
        status: 'signed',
        directory,
        keyId,
        signatureBytes: signature.length,
      },
      null,
      2,
    ),
  )
}

function checkAll(strict: boolean): void {
  const groups: Array<[string, string]> = []
  for (const [label, directory] of [
    ['plugins', join(root, 'plugins')],
    ['examples/plugins', join(root, 'examples/plugins')],
    ['examples/market-plugins', join(root, 'examples/market-plugins')],
  ] as const) {
    if (!existsSync(directory)) continue
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'shared') continue
      groups.push([label, join(directory, entry.name)])
    }
  }
  let failed = 0
  for (const [group, directory] of groups) {
    // examples/plugins 是受信任的开发夹具，允许共享 ../shared 入口；
    // 正式 plugins/ 与市场示例按第三方发布规则校验。
    const result = validate(directory, strict, group !== 'examples/plugins')
    if (result.errors.length > 0) {
      failed += 1
      console.error(`[FAIL] ${group}/${basename(directory)} (${result.id || 'unknown'})`)
      for (const error of result.errors) console.error(`  - ${error}`)
    } else if (result.warnings.length > 0) {
      console.warn(`[WARN] ${group}/${basename(directory)} (${result.id})`)
      for (const warning of result.warnings) console.warn(`  - ${warning}`)
    }
  }
  console.log(
    `plugin check: ${groups.length - failed}/${groups.length} valid${strict ? ' (strict)' : ''}`,
  )
  if (failed > 0) process.exitCode = 1
}

const [command, target, output] = process.argv.slice(2)
const strict = process.argv.includes('--strict')
switch (command) {
  case 'validate':
    if (!target) throw new Error('用法：plugin.ts validate <目录> [--strict]')
    {
      const result = validate(target, strict)
      printResult(result, strict)
      if (result.errors.length > 0) process.exitCode = 1
    }
    break
  case 'checksum':
    if (!target) throw new Error('用法：plugin.ts checksum <目录>')
    {
      const result = validate(target, false)
      if (result.errors.length > 0) {
        printResult(result, false)
        process.exitCode = 1
      } else {
        console.log(
          JSON.stringify(
            {
              directory: result.directory,
              entryChecksum: result.entryChecksum,
              packageChecksum: result.packageChecksum,
            },
            null,
            2,
          ),
        )
      }
    }
    break
  case 'pack':
    if (!target) throw new Error('用法：plugin.ts pack <目录> [输出.inkpkg] [--strict]')
    await pack(target, output?.startsWith('--') ? undefined : output, strict)
    break
  case 'release':
    if (!target) throw new Error('用法：plugin.ts release <目录> [输出目录]')
    await release(target, output?.startsWith('--') ? undefined : output)
    break
  case 'seal':
    if (!target) throw new Error('用法：plugin.ts seal <目录>')
    seal(target)
    break
  case 'sign':
    if (!target) throw new Error('用法：plugin.ts sign <目录>（设置 INKCUBE_PLUGIN_SIGNING_KEY）')
    signManifest(target)
    break
  case 'check-all':
    checkAll(strict)
    break
  default:
    console.error(
      '用法：plugin.ts <validate|checksum|seal|sign|pack|release|check-all> <目录> [输出] [--strict]',
    )
    process.exitCode = 1
}
