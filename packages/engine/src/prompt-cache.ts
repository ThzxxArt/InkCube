/**
 * 稳定前缀缓存的请求标识。
 *
 * 缓存命中取决于消息前缀是否逐字一致；`cacheKey` 只帮助网关把同一本书、
 * 同一角色的请求路由到同一缓存分区。章号、正文、问题清单都不得进入 key，
 * 否则每章都会变成新前缀，缓存永远命中不了。
 */
export function promptCacheKey(projectId: string, role: string): string | undefined {
  const project = projectId.trim()
  const agent = role.trim()
  if (!project || !agent) return undefined
  return `inkcube:${project}:${agent}`
}

/**
 * 缓存分区按 system prompt 的真实角色划分。
 *
 * 主进程的 agent 映射服务于 Agent 配置（例如蓝图复用 outliner 的执行参数），
 * 但蓝图 system 的真实角色是 showrunner；缓存键必须跟 system 角色一致，
 * 否则不同前缀会被塞进同一分区。
 */
export function cacheRoleForPurpose(purpose: string): string {
  switch (purpose) {
    case 'blueprint':
      return 'showrunner'
    case 'plan':
    case 'plans':
      return 'outliner'
    case 'world':
      return 'worldsmith'
    case 'draft':
    case 'revise':
      return 'drafter'
    case 'polish':
      return 'humanizer'
    case 'review':
      return 'reviewer'
    case 'semantic':
      return 'continuity'
    case 'ledger':
    case 'summary':
      return 'archivist'
    default:
      return purpose
  }
}

const JSON_PURPOSES = new Set([
  'blueprint',
  'plans',
  'plan',
  'world',
  'review',
  'semantic',
  'ledger',
  'summary',
  'polish',
])

/** 结构化阶段启用 JSON 输出约束；正文生成与修订保持 Markdown。 */
export function purposeUsesJson(purpose: string): boolean {
  return JSON_PURPOSES.has(purpose)
}
