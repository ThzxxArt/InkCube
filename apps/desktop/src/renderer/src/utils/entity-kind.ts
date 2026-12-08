export type EntityKindTone = 'character' | 'location' | 'faction' | 'item' | 'rule' | 'muted'

/**
 * 账本实体类型的统一色语义。
 * 稿件台、全景抽屉、设定集共用，避免同一种实体在不同页面颜色不一致。
 */
export function entityKindTone(kind: string): EntityKindTone {
  switch (kind) {
    case '人物':
      return 'character'
    case '地点':
      return 'location'
    case '势力':
      return 'faction'
    case '道具':
      return 'item'
    case '设定规则':
    case '设定':
      return 'rule'
    default:
      return 'muted'
  }
}

export function entityKindClass(kind: string): string {
  return `kind-${entityKindTone(kind)}`
}

export function entityKindTagType(
  kind: string,
): 'info' | 'success' | 'warning' | 'error' | 'default' {
  switch (entityKindTone(kind)) {
    case 'character':
      return 'info'
    case 'location':
      return 'success'
    case 'faction':
      return 'error'
    case 'item':
      return 'warning'
    case 'rule':
      return 'warning'
    default:
      return 'default'
  }
}
