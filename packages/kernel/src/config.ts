import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { z } from 'zod'
import { InkError } from '@inkcube/contract'

const pluginRowSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    config: z.record(z.string(), z.unknown()).optional(),
    disabled: z.boolean().optional(),
  })
  .strict()

const patchRowSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).optional(),
    config: z.record(z.string(), z.unknown()).optional(),
    disabled: z.boolean().optional(),
  })
  .strict()

const profileSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    description: z.string().optional(),
    nightRun: z.boolean().optional(),
    budgetCents: z.number().int().min(0).optional(),
    maxChapters: z.number().int().min(1).optional(),
    minScore: z.number().int().min(90).max(140).optional(),
    unsafeDev: z.boolean().optional(),
    traceLevel: z.enum(['info', 'debug', 'trace']).optional(),
    plugins: z.array(z.string()).default([]),
  })
  .strict()

export type PluginConfigRow = z.infer<typeof pluginRowSchema>
export type PluginConfigPatchRow = z.infer<typeof patchRowSchema>
export type KernelProfile = z.infer<typeof profileSchema>

export interface KernelConfig {
  base: PluginConfigRow[]
  patched: PluginConfigRow[]
  profiles: Record<string, KernelProfile>
}

function readYaml(path: string): unknown {
  let source: string
  try {
    source = readFileSync(path, 'utf8')
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `无法读取配置：${path}`, error)
  }
  try {
    return parseYaml(source)
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `YAML 解析失败：${path}`, error)
  }
}

function assertUniqueIds(rows: Array<{ id: string }>, source: string): void {
  const ids = new Set<string>()
  for (const row of rows) {
    if (ids.has(row.id)) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `${source} 存在重复 id：${row.id}`)
    }
    ids.add(row.id)
  }
}

export function parseConfigRows(raw: unknown, source = 'inkcube.yml'): PluginConfigRow[] {
  const parsed = z.array(pluginRowSchema).safeParse(raw)
  if (!parsed.success) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `${source} 校验失败`, parsed.error.issues)
  }
  assertUniqueIds(parsed.data, source)
  return parsed.data
}

export function parsePatchRows(raw: unknown, source = 'inkcube.patch.yml'): PluginConfigPatchRow[] {
  const parsed = z.array(patchRowSchema).safeParse(raw)
  if (!parsed.success) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `${source} 校验失败`, parsed.error.issues)
  }
  assertUniqueIds(parsed.data, source)
  return parsed.data
}

export function loadConfigFile(path: string): PluginConfigRow[] {
  return parseConfigRows(readYaml(path), path)
}

export function loadPatchFile(path: string): PluginConfigPatchRow[] {
  return parsePatchRows(readYaml(path), path)
}

export function applyPatch(
  base: PluginConfigRow[],
  patch: PluginConfigPatchRow[],
): PluginConfigRow[] {
  const result = new Map(base.map((row) => [row.id, { ...row }]))
  for (const row of patch) {
    const original = result.get(row.id)
    if (!original) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `patch 引用了不存在的插件 id：${row.id}`)
    }
    // 整行覆盖，不深合并；config 若存在则整体替换
    result.set(row.id, {
      ...original,
      ...row,
      name: row.name ?? original.name,
      config: row.config ?? original.config,
    })
  }
  return [...result.values()]
}

export function loadProfileFile(path: string): KernelProfile {
  const parsed = profileSchema.safeParse(readYaml(path))
  if (!parsed.success) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `profile 校验失败：${path}`, parsed.error.issues)
  }
  return parsed.data
}

export function loadConfigDirectory(directory: string): KernelConfig {
  const base = loadConfigFile(join(directory, 'inkcube.yml'))
  const patchPath = join(directory, 'inkcube.patch.yml')
  const patch = existsSync(patchPath) ? loadPatchFile(patchPath) : []
  const profiles: Record<string, KernelProfile> = {}
  const profilesDir = join(directory, 'profiles')
  if (existsSync(profilesDir)) {
    for (const file of readdirSync(profilesDir)) {
      if (!file.endsWith('.yml') && !file.endsWith('.yaml')) continue
      const profile = loadProfileFile(join(profilesDir, file))
      if (profiles[profile.id]) {
        throw new InkError('INK_SCHEMA_PARSE_FAILED', `profile id 重复：${profile.id}`)
      }
      profiles[profile.id] = profile
    }
  }
  return { base, patched: applyPatch(base, patch), profiles }
}

export function dumpConfig(rows: PluginConfigRow[]): string {
  return stringifyYaml(rows)
}
