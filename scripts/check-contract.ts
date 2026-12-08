import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { PLUGIN_KINDS, STYLE_PACKS } from '@inkcube/contract'
import { loadPluginManifest } from '@inkcube/kernel'
import { NARRATIVE_RULES, RULE_CODES, RULE_CONSUMERS, RULE_GUIDANCE } from '@inkcube/rules'

const root = resolve(import.meta.dirname, '..')
const errors: string[] = []

function readYaml(path: string): Record<string, unknown> {
  const value = parseYaml(readFileSync(path, 'utf8')) as unknown
  if (!value || typeof value !== 'object') throw new Error(`YAML 不是对象：${path}`)
  return value as Record<string, unknown>
}

function requireFields(value: Record<string, unknown>, fields: string[], label: string): void {
  for (const field of fields) {
    if (!(field in value)) errors.push(`${label} 缺字段 ${field}`)
  }
}

const pluginDirs = readdirSync(resolve(root, 'plugins'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

const exampleRoot = resolve(root, 'examples/plugins')
const exampleDirs = readdirSync(exampleRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== 'shared')
  .map((entry) => entry.name)
if (exampleDirs.length !== 20)
  errors.push(`examples/plugins 应为 20 个，实际 ${exampleDirs.length}`)
for (const dir of exampleDirs) {
  try {
    const parsed = loadPluginManifest(resolve(exampleRoot, dir, 'plugin.yaml'), {
      hostVersion: '0.1.0',
      nodeVersion: process.versions.node,
    })
    if (parsed.manifest.id !== dir) errors.push(`示例插件目录与 id 不一致：${dir}`)
  } catch (error) {
    errors.push(
      `示例插件 ${dir} 校验失败：${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

for (const dir of pluginDirs) {
  const manifestPath = resolve(root, 'plugins', dir, 'plugin.yaml')
  const manifest = readYaml(manifestPath)
  const label = `plugin ${dir}`
  requireFields(
    manifest,
    ['apiVersion', 'id', 'name', 'version', 'kind', 'engines', 'entry', 'permissions'],
    label,
  )
  if (manifest.apiVersion !== 'inkcube/v1') errors.push(`${label} apiVersion 必须为 inkcube/v1`)
  if (typeof manifest.id !== 'string' || !/^ink-plugin-[a-z0-9-]{2,40}$/.test(manifest.id)) {
    errors.push(`${label} id 不合规`)
  }
  try {
    const pkg = JSON.parse(readFileSync(resolve(root, 'plugins', dir, 'package.json'), 'utf8')) as {
      version?: unknown
    }
    if (pkg.version !== manifest.version) {
      errors.push(`${label} package.json 版本 ${String(pkg.version)} 与 plugin.yaml 不一致`)
    }
  } catch (error) {
    errors.push(`${label} package.json 无法解析：${String(error)}`)
  }
  const kinds = manifest.kind
  if (!Array.isArray(kinds)) errors.push(`${label} kind 必须是数组`)
  else {
    for (const kind of kinds) {
      if (!PLUGIN_KINDS.includes(kind as (typeof PLUGIN_KINDS)[number])) {
        errors.push(`${label} 未知 kind: ${String(kind)}`)
      }
    }
  }
}

const marketExampleRoot = resolve(root, 'examples/market-plugins')
if (existsSync(marketExampleRoot)) {
  const dirs = readdirSync(marketExampleRoot, { withFileTypes: true }).filter((entry) =>
    entry.isDirectory(),
  )
  if (dirs.length !== 3) errors.push(`examples/market-plugins 应为 3 个，实际 ${dirs.length}`)
  for (const dir of dirs) {
    try {
      const parsed = loadPluginManifest(resolve(marketExampleRoot, dir.name, 'plugin.yaml'), {
        hostVersion: '0.1.0',
        nodeVersion: process.versions.node,
        baseDir: resolve(marketExampleRoot, dir.name),
      })
      const expectedId = dir.name.startsWith('ink-plugin-')
        ? dir.name
        : `ink-plugin-${dir.name.replace(/^ink-/u, '')}`
      if (parsed.manifest.id !== expectedId) {
        errors.push(`市场示例目录与 id 不一致：${dir.name} → ${parsed.manifest.id}`)
      }
    } catch (error) {
      errors.push(
        `市场示例 ${dir.name} 校验失败：${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
}

const registryPath = resolve(root, 'resources/plugin-registry.json')
if (existsSync(registryPath)) {
  try {
    const registry = JSON.parse(readFileSync(registryPath, 'utf8')) as {
      schema?: unknown
      generatedAt?: unknown
      plugins?: unknown
    }
    if (registry.schema !== 'inkcube/registry@1')
      errors.push('市场索引 schema 必须为 inkcube/registry@1')
    if (
      typeof registry.generatedAt !== 'string' ||
      !Number.isFinite(Date.parse(registry.generatedAt))
    ) {
      errors.push('市场索引 generatedAt 不是合法时间')
    }
    const entries = Array.isArray(registry.plugins) ? registry.plugins : []
    const seen = new Set<string>()
    for (const raw of entries) {
      if (!raw || typeof raw !== 'object') {
        errors.push('市场索引存在非对象条目')
        continue
      }
      const entry = raw as Record<string, unknown>
      const id = typeof entry.id === 'string' ? entry.id : ''
      if (!id || seen.has(id)) errors.push(`市场索引 id 缺失或重复：${id || 'unknown'}`)
      seen.add(id)
      if (typeof entry.version !== 'string' || !/^\d+\.\d+\.\d+/u.test(entry.version)) {
        errors.push(`市场条目 ${id} version 非法`)
      }
      if (
        typeof entry.checksum !== 'string' ||
        !/^sha256:[0-9a-f]{64}$|^sha256:dev-placeholder$/u.test(entry.checksum)
      ) {
        errors.push(`市场条目 ${id} checksum 非法`)
      }
      if (typeof entry.verified !== 'boolean') errors.push(`市场条目 ${id} 缺 verified`)
      const localPath = typeof entry.localPath === 'string' ? entry.localPath : ''
      if (localPath) {
        const normalizedLocalPath = localPath.replaceAll('\\', '/')
        if (
          normalizedLocalPath.startsWith('/') ||
          /^[a-z]:/iu.test(normalizedLocalPath) ||
          normalizedLocalPath.split('/').includes('..')
        ) {
          errors.push(`市场条目 ${id} localPath 越界`)
          continue
        }
        const pluginDir = resolve(root, normalizedLocalPath)
        try {
          const parsed = loadPluginManifest(resolve(pluginDir, 'plugin.yaml'), {
            hostVersion: '0.1.0',
            nodeVersion: process.versions.node,
            baseDir: pluginDir,
          })
          if (parsed.manifest.id !== id) errors.push(`市场条目 ${id} 与清单 id 不一致`)
          if (parsed.manifest.version !== entry.version) {
            errors.push(`市场条目 ${id} 版本与清单不一致`)
          }
          if (parsed.manifest.name !== entry.name) errors.push(`市场条目 ${id} 名称与清单不一致`)
          const kinds = new Set(parsed.manifest.kind)
          if (
            !Array.isArray(entry.kinds) ||
            entry.kinds.some((kind) => !kinds.has(kind as (typeof PLUGIN_KINDS)[number]))
          ) {
            errors.push(`市场条目 ${id} kinds 与清单不一致`)
          }
          if (typeof entry.license === 'string' && parsed.manifest.license !== entry.license) {
            errors.push(`市场条目 ${id} license 与清单不一致`)
          }
        } catch (error) {
          errors.push(
            `市场条目 ${id} 清单校验失败：${error instanceof Error ? error.message : String(error)}`,
          )
        }
      } else if (
        typeof entry.downloadUrl !== 'string' ||
        !/^https?:\/\//u.test(entry.downloadUrl) ||
        entry.checksum === 'sha256:dev-placeholder'
      ) {
        errors.push(`远端市场条目 ${id} 必须有 http(s) downloadUrl 与真实 checksum`)
      }
    }
  } catch (error) {
    errors.push(`市场索引无法解析：${error instanceof Error ? error.message : String(error)}`)
  }
}

const agentFiles = readdirSync(resolve(root, 'resources/agents')).filter((file) =>
  file.endsWith('.yaml'),
)
if (agentFiles.length !== 8) errors.push(`agents 应为 8 个，实际 ${agentFiles.length}`)
for (const file of agentFiles) {
  const agent = readYaml(resolve(root, 'resources/agents', file))
  requireFields(
    agent,
    [
      'schema',
      'id',
      'title',
      'modelRole',
      'allowedTools',
      'temperature',
      'maxOutputTokens',
      'budget',
    ],
    `agent ${file}`,
  )
}

const briefFiles = readdirSync(resolve(root, 'resources/briefs')).filter((file) =>
  /^P\d\.yaml$/.test(file),
)
if (briefFiles.length !== 10) errors.push(`briefs 应为 10 个，实际 ${briefFiles.length}`)
for (const file of briefFiles) {
  const brief = readYaml(resolve(root, 'resources/briefs', file))
  requireFields(
    brief,
    ['schema', 'stage', 'role', 'objective', 'inputs', 'constraints', 'output', 'budget', 'digest'],
    `brief ${file}`,
  )
}

const styleFiles = readdirSync(resolve(root, 'resources/styles')).filter((file) =>
  file.endsWith('.yaml'),
)
const styleIds = new Set<string>()
for (const file of styleFiles) {
  const style = readYaml(resolve(root, 'resources/styles', file))
  requireFields(style, ['schema', 'id', 'name', 'metrics', 'tolerance'], `style ${file}`)
  if (typeof style.id === 'string') styleIds.add(style.id)
}
const expectedStyles = STYLE_PACKS.filter((id) => id !== 'none')
for (const id of expectedStyles) {
  if (!styleIds.has(id)) errors.push(`缺少风格包：${id}`)
}

const rulepack = readYaml(resolve(root, 'resources/rulepacks/zh-base.rulepack.yaml'))
const codes = rulepack.codes
if (!codes || typeof codes !== 'object') errors.push('rulepack.codes 缺失')
else {
  const entries = Object.values(codes as Record<string, { severity?: string }>)
  if (entries.length !== 67) errors.push(`rulepack codes 应为 67，实际 ${entries.length}`)
  const blocking = entries.filter((entry) => entry.severity === 'blocking').length
  if (blocking !== 29) errors.push(`rulepack blocking 应为 29，实际 ${blocking}`)
  const yamlCodes = Object.keys(codes as Record<string, unknown>).sort()
  const tsCodes = RULE_CODES.map((code) => code.code).sort()
  if (JSON.stringify(yamlCodes) !== JSON.stringify(tsCodes)) {
    errors.push('rulepack YAML 与 RULE_CODES 不一致')
  }
  for (const code of yamlCodes) {
    if (!RULE_GUIDANCE[code]) errors.push(`规则 ${code} 缺详细说明`)
    if (!RULE_CONSUMERS[code]?.length) errors.push(`规则 ${code} 没有消费方`)
    if (!RULE_CONSUMERS[code]?.includes('engine')) errors.push(`规则 ${code} 缺 engine 消费方`)
  }
}
for (const rule of NARRATIVE_RULES) {
  if (rule.consumers.length === 0) errors.push(`叙事规则 ${rule.id} 没有消费方`)
}

for (const schemaFile of readdirSync(resolve(root, 'resources/schemas'))) {
  if (!schemaFile.endsWith('.json')) continue
  const schema = JSON.parse(
    readFileSync(resolve(root, 'resources/schemas', schemaFile), 'utf8'),
  ) as {
    $schema?: string
    title?: string
  }
  if (!schema.$schema || !schema.title) errors.push(`schema ${schemaFile} 缺少 $schema/title`)
}

if (errors.length > 0) {
  console.error('[FAIL] contract issues:')
  for (const error of errors) console.error(`  ${error}`)
  throw new Error(`${errors.length} 个契约问题`)
}

console.log(
  `contract OK: ${pluginDirs.length} plugins + ${exampleDirs.length} examples / ${agentFiles.length} agents / ${briefFiles.length} briefs / ${styleFiles.length} styles / 67 rule codes`,
)
