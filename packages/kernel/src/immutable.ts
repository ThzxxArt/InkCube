/**
 * 深冻结插件上下文中的权威对象。
 *
 * `ctx.manifest` 同时承载 kind 与权限，插件代码不能通过修改它来绕过
 * `assertKind` 或扩大 PermissionBroker 的白名单。清单是纯 JSON 数据，
 * 先结构化克隆再冻结，避免影响宿主持有的原始 manifest。
 */
export function frozenClone<T>(value: T): T {
  const cloned = structuredClone(value)
  return deepFreeze(cloned)
}

export function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== 'object') return value
  for (const key of Object.keys(value as Record<string, unknown>)) {
    deepFreeze((value as Record<string, unknown>)[key])
  }
  return Object.freeze(value)
}
