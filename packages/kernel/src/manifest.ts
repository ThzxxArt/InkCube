import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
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

const manifestSchema = z
  .object({
    apiVersion: z.literal('inkcube/v1'),
    id: z.string().regex(/^ink-plugin-[a-z0-9-]{2,40}$/),
    name: z.string().min(1).max(40),
    version: z.string().refine((value) => semver.valid(value) !== null, '必须是 semver'),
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
        checksum: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export interface ManifestParseOptions {
  hostVersion?: string
  nodeVersion?: string
  baseDir?: string
}

export interface ParsedManifest {
  manifest: PluginManifest
  entryPath: string
  uiEntryPath?: string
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

  return { manifest, entryPath, uiEntryPath }
}

export function loadPluginManifest(
  manifestPath: string,
  options: ManifestParseOptions = {},
): ParsedManifest {
  let source: string
  try {
    source = readFileSync(manifestPath, 'utf8')
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `无法读取插件清单：${manifestPath}`, error)
  }
  return parsePluginManifest(parseYaml(source), {
    ...options,
    baseDir: options.baseDir ?? resolve(manifestPath, '..'),
  })
}

export function verifyEntryChecksum(manifest: PluginManifest, entryPath: string): boolean {
  const checksum = manifest.trust?.checksum
  if (!checksum || checksum === 'sha256:dev-placeholder') return true
  if (!checksum.startsWith('sha256:')) return false
  const actual = createHash('sha256').update(readFileSync(entryPath)).digest('hex')
  return checksum === `sha256:${actual}`
}
