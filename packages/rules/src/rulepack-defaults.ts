import type { GateSeverity } from '@inkcube/contract'

/**
 * 规则包编译期断言的默认码表镜像。
 *
 * `RULE_CODES` 在规则引擎模块里保留完整标题与机检身份；运行时规则包 loader
 * 不能反向 import `index.ts`（会形成循环依赖），因此在这里用同一套组区间构造
 * 默认码与默认严重度，供 owner 唯一性、引用完整性与“只升不降”断言使用。
 * `tests/rules/rulepack.spec.ts` 会校验这份镜像与 `RULE_CODES` 完全一致。
 */
const CODE_GROUPS = [
  ['F', 12],
  ['L', 14],
  ['P', 12],
  ['C', 12],
  ['X', 9],
  ['S', 8],
] as const

const DEFAULT_BLOCKING = new Set([
  'R-F-01',
  'R-F-02',
  'R-F-03',
  'R-F-05',
  'R-F-07',
  'R-F-08',
  'R-F-10',
  'R-L-01',
  'R-L-02',
  'R-L-11',
  'R-P-01',
  'R-P-03',
  'R-P-04',
  'R-P-05',
  'R-P-08',
  'R-P-11',
  'R-C-02',
  'R-C-03',
  'R-C-04',
  'R-C-05',
  'R-C-06',
  'R-C-07',
  'R-C-10',
  'R-C-11',
  'R-X-03',
  'R-X-06',
])

export const RULE_CODE_IDS: readonly string[] = CODE_GROUPS.flatMap(([group, count]) =>
  Array.from({ length: count }, (_, index) => `R-${group}-${String(index + 1).padStart(2, '0')}`),
)

export const DEFAULT_RULE_SEVERITIES: Readonly<Record<string, GateSeverity>> = Object.freeze(
  Object.fromEntries(
    RULE_CODE_IDS.map((code): [string, GateSeverity] => [
      code,
      DEFAULT_BLOCKING.has(code) ? 'blocking' : 'advisory',
    ]),
  ) as Record<string, GateSeverity>,
)

const KNOWN_RULE_CODES = new Set(RULE_CODE_IDS)

export function isKnownRuleCode(code: string): boolean {
  return KNOWN_RULE_CODES.has(code)
}

export function defaultRuleSeverity(code: string): GateSeverity | undefined {
  return DEFAULT_RULE_SEVERITIES[code]
}
