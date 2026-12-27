import { defineGate, definePlugin, type PluginContext } from '@inkcube/sdk'

interface WebnovelConfig {
  platforms?: unknown
  extraWords?: unknown
}

const ALL_PLATFORMS = ['fanqie', 'qidian', 'qimao', 'jinjiang']
const BASE_WORDS = ['政治', '色情', '赌博', '毒品']

function fitExtraWords(extraWords: string[]): string[] {
  const fitted: string[] = []
  let length = BASE_WORDS.map(escapeRegExp).join('|').length
  for (const word of extraWords) {
    const escaped = escapeRegExp(word)
    if (length + escaped.length + 1 > 400) break
    fitted.push(word)
    length += escaped.length + 1
  }
  return fitted
}

function readConfig(value: unknown): { platforms: string[]; extraWords: string[] } {
  const config = (value && typeof value === 'object' ? value : {}) as WebnovelConfig
  const platforms = Array.isArray(config.platforms)
    ? config.platforms
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
    : []
  const rawWords = Array.isArray(config.extraWords)
    ? config.extraWords
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && item.length <= 20)
        .slice(0, 100)
    : []
  return {
    platforms: platforms.length > 0 ? [...new Set(platforms)] : ALL_PLATFORMS,
    // 宿主会跳过超过 500 字符的插件门控正则；提前按转义后长度截断，避免整条 XG 规则静默失效。
    extraWords: fitExtraWords([...new Set(rawWords)]),
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

export function buildWebnovelGate(rawConfig: unknown = {}) {
  const config = readConfig(rawConfig)
  const words = [...BASE_WORDS, ...config.extraWords].map(escapeRegExp).join('|')
  const gate = defineGate({
    id: 'XG-webnovel-platform',
    title: '网文平台合规附加检查',
    severity: 'advisory',
    order: 100,
    appliesTo: ['P3', 'P5'],
    rules: [
      {
        code: 'R-X-01',
        pattern: words,
        flags: 'u',
        message: '网文平台禁词命中',
        severity: 'advisory',
        platforms: config.platforms,
      },
    ],
  })
  return { gate, config }
}

export const webnovelGate = buildWebnovelGate().gate

export default definePlugin({
  id: 'ink-plugin-gatepack-webnovel',
  name: '网文门控包',
  version: '0.2.0',
  kinds: ['gate', 'rulepack', 'ui'],
  apply(ctx: PluginContext, rawConfig?: unknown) {
    const { gate, config } = buildWebnovelGate(rawConfig)
    const scope = {
      gate: 'XG-webnovel-platform',
      appliesTo: 'P3 / P5',
      severity: 'advisory',
      panel: 'platform-compliance',
      platforms: config.platforms.join('、'),
      extraWords: config.extraWords.length,
      configSource: rawConfig && typeof rawConfig === 'object' ? 'manifest' : 'builtin',
    }
    ctx.registerGate(gate)
    ctx.registerUi('quality.column', {
      id: 'webnovel-compliance',
      title: '平台合规',
      description: `R-X 平台禁词与网文规则包；当前平台范围：${scope.platforms}。`,
      kind: 'badge',
      data: scope,
    })
    ctx.registerUi('stage.views', {
      id: 'webnovel-compliance-view',
      title: '平台合规',
      description: '查看 R-X-01..09 的逐章命中、目标平台范围、P3/P5 适用范围与质量台入口。',
      kind: 'page',
      data: scope,
    })
    ctx.log(
      `webnovel advisory gate registered: platforms=${scope.platforms} extraWords=${scope.extraWords}`,
    )
  },
})
