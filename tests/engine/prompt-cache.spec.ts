import { describe, expect, it } from 'vitest'
import { cacheRoleForPurpose, promptCacheKey, purposeUsesJson } from '@inkcube/engine'

describe('提示词前缀缓存', () => {
  it('缓存键只包含项目与角色，跨章稳定', () => {
    expect(promptCacheKey('project-1', 'drafter')).toBe('inkcube:project-1:drafter')
    expect(promptCacheKey('project-1', 'drafter')).toBe(promptCacheKey('project-1', 'drafter'))
    expect(promptCacheKey('project-1', 'reviewer')).not.toBe(promptCacheKey('project-1', 'drafter'))
    expect(promptCacheKey('project-2', 'drafter')).not.toBe(promptCacheKey('project-1', 'drafter'))
  })

  it('空项目或角色不生成缓存键', () => {
    expect(promptCacheKey('', 'drafter')).toBeUndefined()
    expect(promptCacheKey('project-1', '  ')).toBeUndefined()
  })

  it('缓存分区跟随 system 的真实角色', () => {
    expect(cacheRoleForPurpose('blueprint')).toBe('showrunner')
    expect(cacheRoleForPurpose('plans')).toBe('outliner')
    expect(cacheRoleForPurpose('world')).toBe('worldsmith')
    expect(cacheRoleForPurpose('draft')).toBe('drafter')
    expect(cacheRoleForPurpose('polish')).toBe('humanizer')
    expect(cacheRoleForPurpose('review')).toBe('reviewer')
    expect(cacheRoleForPurpose('semantic')).toBe('continuity')
    expect(cacheRoleForPurpose('ledger')).toBe('archivist')
    expect(cacheRoleForPurpose('summary')).toBe('archivist')
  })

  it('只有结构化阶段启用 JSON 输出约束', () => {
    for (const purpose of [
      'blueprint',
      'plans',
      'plan',
      'world',
      'review',
      'semantic',
      'ledger',
      'summary',
      'polish',
    ]) {
      expect(purposeUsesJson(purpose), purpose).toBe(true)
    }
    for (const purpose of ['draft', 'revise', 'unknown']) {
      expect(purposeUsesJson(purpose), purpose).toBe(false)
    }
  })
})
