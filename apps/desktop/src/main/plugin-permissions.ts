/**
 * 插件权限的纯函数层。
 *
 * 插件安装/升级时的权限确认必须可测试：哪些是新增权限、风险级别、
 * 如何展示，不依赖 Electron dialog。
 */

import { sameRepository } from '@inkcube/contract'

export const OFFICIAL_PLUGIN_REPOSITORY = 'https://github.com/ThzxxArt/InkCube'

export interface PluginPermissionInput {
  fs?: { read?: unknown; write?: unknown }
  db?: { read?: unknown; write?: unknown }
  net?: unknown
  secrets?: unknown
  llm?: unknown
  ui?: unknown
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

export function pluginPermissionKeys(permissions: PluginPermissionInput = {}): string[] {
  const keys = new Set<string>()
  for (const target of strings(permissions.fs?.read)) keys.add(`fs.read:${target}`)
  for (const target of strings(permissions.fs?.write)) keys.add(`fs.write:${target}`)
  for (const target of strings(permissions.db?.read)) keys.add(`db.read:${target}`)
  for (const target of strings(permissions.db?.write)) keys.add(`db.write:${target}`)
  for (const target of strings(permissions.net)) keys.add(`net:${target}`)
  for (const target of strings(permissions.secrets)) keys.add(`secrets:${target}`)
  if (permissions.llm) {
    const maxCalls = (permissions.llm as { budget?: { maxCallsPerChapter?: unknown } }).budget
      ?.maxCallsPerChapter
    // 预算也是权限：从 10 次提升到 1000 次必须重新确认，不能沿用旧授权。
    keys.add(
      typeof maxCalls === 'number' && Number.isInteger(maxCalls) && maxCalls >= 0
        ? `llm:maxCalls:${maxCalls}`
        : 'llm',
    )
  }
  for (const slot of strings((permissions.ui as { slots?: unknown } | undefined)?.slots)) {
    keys.add(`ui:${slot}`)
  }
  return [...keys].sort()
}

export function newPluginPermissionKeys(
  approved: readonly string[] | undefined,
  requested: readonly string[],
): string[] {
  const existing = new Set(approved ?? [])
  return requested.filter((key) => !existing.has(key))
}

export function pluginPermissionRisk(
  key: string,
): '读取' | '写入' | '网络' | '模型' | '界面' | '密钥' {
  if (key.startsWith('fs.read:') || key.startsWith('db.read:')) return '读取'
  if (key.startsWith('fs.write:') || key.startsWith('db.write:')) return '写入'
  if (key.startsWith('net:')) return '网络'
  if (key === 'llm' || key.startsWith('llm:maxCalls:')) return '模型'
  if (key.startsWith('ui:')) return '界面'
  if (key.startsWith('secrets:')) return '密钥'
  return '读取'
}

export function formatPermissionList(keys: readonly string[]): string {
  return keys.map((key) => `· [${pluginPermissionRisk(key)}] ${key}`).join('\n')
}

/**
 * 渲染进程工具桥的可信归属判断。
 *
 * - 随包内置插件直接可信；
 * - 官方内置插件通过市场升级后会以 installed 版本存在，但仓库必须仍是官方仓库；
 * - 其它第三方插件即使注册了工具，也不允许渲染进程直接调用。
 */
export function isTrustedToolOwner(
  plugin: { source?: string; repository?: string; verifiedOfficial?: boolean } | undefined,
): boolean {
  if (!plugin) return false
  if (plugin.source === 'builtin') return true
  // installed 版本必须由安装流程验证过来源仓库；仅凭清单自报 repository 可伪造。
  return (
    plugin.verifiedOfficial === true &&
    sameRepository(plugin.repository, OFFICIAL_PLUGIN_REPOSITORY)
  )
}
