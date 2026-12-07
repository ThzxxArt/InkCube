import type { PluginUiContribution } from '@inkcube/contract'

/**
 * 风格包插件按项目 `stylePack` 互斥展示。
 * 非风格贡献点不带 `data.stylePack`，对所有项目可见。
 */
export function contributionAppliesToStyle(
  entry: PluginUiContribution,
  stylePack?: string,
): boolean {
  const scoped = typeof entry.data?.stylePack === 'string' ? entry.data.stylePack : undefined
  if (!scoped) return true
  return Boolean(stylePack) && scoped === stylePack
}
