/**
 * @inkcube/sdk 运行时校验。
 *
 * 这个文件必须保持纯 JavaScript：插件安装到用户目录后只复制 `packages/sdk`
 *（包含 index.js 与 types），不会复制 TypeScript 源码，也不会执行 TS 类型剥离。
 * 因此宿主与插件作者共享同一套运行时校验，避免 TS 定义与 JS 实现漂移。
 */

const PLUGIN_ID_RE = /^ink-plugin-[a-z0-9-]{2,40}$/u
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u
const PLUGIN_KINDS = new Set([
  'provider:llm',
  'provider:store',
  'tool',
  'agent',
  'stage',
  'gate',
  'rulepack',
  'ui',
  'exporter',
  'theme',
])

function fail(message) {
  throw new TypeError(`插件 SDK：${message}`)
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function requireRecord(value, label) {
  if (!isRecord(value)) fail(`${label} 必须是对象`)
  return value
}

function requireString(value, label, max = 2000) {
  if (typeof value !== 'string' || !value.trim()) fail(`${label} 必须是非空字符串`)
  if (value.length > max) fail(`${label} 超过 ${max} 字符上限`)
  return value
}

function optionalString(value, label, max = 2000) {
  if (value === undefined) return
  requireString(value, label, max)
}

function requireStringArray(value, label, maxItems = 200) {
  if (!Array.isArray(value)) fail(`${label} 必须是数组`)
  if (value.length > maxItems) fail(`${label} 超过 ${maxItems} 项上限`)
  for (const item of value) requireString(item, `${label}[]`, 200)
  return value
}

function requireNumber(value, label, options = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} 必须是有限数字`)
  if (options.integer && !Number.isInteger(value)) fail(`${label} 必须是整数`)
  if (options.min !== undefined && value < options.min) fail(`${label} 不能小于 ${options.min}`)
  if (options.max !== undefined && value > options.max) fail(`${label} 不能大于 ${options.max}`)
  return value
}

function requireFunction(value, label) {
  if (typeof value !== 'function') fail(`${label} 必须是函数`)
  return value
}

export function validatePluginDefinition(definition) {
  requireRecord(definition, 'definePlugin(definition)')
  const id = requireString(definition.id, 'plugin.id', 80)
  if (!PLUGIN_ID_RE.test(id)) fail(`plugin.id 不合规：${id}（应为 ink-plugin-<slug>）`)
  requireString(definition.name, 'plugin.name', 40)
  const version = requireString(definition.version, 'plugin.version', 80)
  if (!SEMVER_RE.test(version)) fail(`plugin.version 不是合法 semver：${version}`)
  if (!Array.isArray(definition.kinds) || definition.kinds.length === 0) {
    fail('plugin.kinds 必须是非空数组')
  }
  for (const kind of definition.kinds) {
    if (!PLUGIN_KINDS.has(kind)) fail(`plugin.kinds 含未知值：${String(kind)}`)
  }
  requireFunction(definition.apply, 'plugin.apply')
  return definition
}

/**
 * 校验入口导出的插件定义与 plugin.yaml 是否一致。
 *
 * 清单是宿主装载与权限审批的权威来源；代码里的 definePlugin 身份若与清单不一致，
 * 说明作者改了 id/版本却漏改清单，继续装载会让日志、升级与审批指向错误对象。
 */
export function assertPluginDefinitionMatchesManifest(definition, manifest) {
  if (!isRecord(definition)) return
  if (definition.id !== undefined && definition.id !== manifest.id) {
    fail(`入口插件 id ${String(definition.id)} 与 plugin.yaml ${manifest.id} 不一致`)
  }
  if (definition.version !== undefined && definition.version !== manifest.version) {
    fail(`入口插件版本 ${String(definition.version)} 与 plugin.yaml ${manifest.version} 不一致`)
  }
  if (definition.name !== undefined && definition.name !== manifest.name) {
    fail(`入口插件名称 ${String(definition.name)} 与 plugin.yaml ${manifest.name} 不一致`)
  }
}

export function validateToolDefinition(tool) {
  requireRecord(tool, 'defineTool(tool)')
  requireString(tool.name, 'tool.name', 200)
  requireString(tool.title, 'tool.title', 200)
  requireString(tool.description, 'tool.description', 2000)
  requireStringArray(tool.scopes, 'tool.scopes', 50)
  if (tool.idempotent !== undefined && typeof tool.idempotent !== 'boolean') {
    fail('tool.idempotent 必须是布尔值')
  }
  if (tool.validate !== undefined) requireFunction(tool.validate, 'tool.validate')
  requireFunction(tool.handler, 'tool.handler')
  return tool
}

export function validateAgentDefinition(agent) {
  requireRecord(agent, 'defineAgent(agent)')
  requireString(agent.id, 'agent.id', 200)
  requireString(agent.title, 'agent.title', 200)
  requireString(agent.modelRole, 'agent.modelRole', 200)
  requireStringArray(agent.allowedTools, 'agent.allowedTools', 200)
  requireNumber(agent.temperature, 'agent.temperature', { min: 0, max: 2 })
  requireNumber(agent.maxOutputTokens, 'agent.maxOutputTokens', { integer: true, min: 0 })
  const budget = requireRecord(agent.budget, 'agent.budget')
  requireNumber(budget.maxCallsPerChapter, 'agent.budget.maxCallsPerChapter', {
    integer: true,
    min: 0,
  })
  requireNumber(budget.maxTokensPerChapter, 'agent.budget.maxTokensPerChapter', {
    integer: true,
    min: 0,
  })
  return agent
}

export function validateGateDefinition(gate) {
  requireRecord(gate, 'defineGate(gate)')
  const id = requireString(gate.id, 'gate.id', 200)
  if (!id.startsWith('XG-')) fail(`gate.id 必须以 XG- 开头：${id}`)
  requireString(gate.title, 'gate.title', 200)
  if (gate.severity !== 'blocking' && gate.severity !== 'advisory') {
    fail('gate.severity 必须是 blocking 或 advisory')
  }
  requireNumber(gate.order, 'gate.order', { integer: true, min: 0 })
  requireStringArray(gate.appliesTo, 'gate.appliesTo', 20)
  if (gate.rules !== undefined) {
    if (!Array.isArray(gate.rules)) fail('gate.rules 必须是数组')
    if (gate.rules.length > 200) fail('gate.rules 超过 200 项上限')
    for (const rule of gate.rules) {
      requireRecord(rule, 'gate.rules[]')
      requireString(rule.code, 'gate.rules[].code', 200)
      optionalString(rule.pattern, 'gate.rules[].pattern', 10_000)
      optionalString(rule.flags, 'gate.rules[].flags', 20)
      requireString(rule.message, 'gate.rules[].message', 2000)
      if (
        rule.severity !== undefined &&
        rule.severity !== 'blocking' &&
        rule.severity !== 'advisory'
      ) {
        fail('gate.rules[].severity 必须是 blocking 或 advisory')
      }
      if (rule.minMatches !== undefined) {
        requireNumber(rule.minMatches, 'gate.rules[].minMatches', { integer: true, min: 0 })
      }
      if (rule.kind !== undefined && rule.kind !== 'regex' && rule.kind !== 'pov-absent') {
        fail('gate.rules[].kind 必须是 regex 或 pov-absent')
      }
      if (rule.platforms !== undefined) {
        requireStringArray(rule.platforms, 'gate.rules[].platforms', 50)
      }
    }
  }
  return gate
}

export function validateStageDefinition(stage) {
  requireRecord(stage, 'defineStage(stage)')
  requireString(stage.id, 'stage.id', 200)
  requireString(stage.title, 'stage.title', 200)
  requireString(stage.after, 'stage.after', 200)
  requireStringArray(stage.produces, 'stage.produces', 50)
  return stage
}

export function toolArgsPass(tool, args) {
  if (!tool.validate) return true
  const result = tool.validate(args)
  if (
    result &&
    (typeof result === 'object' || typeof result === 'function') &&
    typeof result.then === 'function'
  ) {
    void Promise.resolve(result).catch(() => undefined)
    return false
  }
  return result === true
}

export function validateUiContribution(contribution) {
  requireRecord(contribution, 'defineUi(contribution)')
  requireString(contribution.id, 'ui.id', 200)
  requireString(contribution.title, 'ui.title', 200)
  optionalString(contribution.description, 'ui.description', 2000)
  optionalString(contribution.kind, 'ui.kind', 80)
  if (contribution.tokens !== undefined) {
    const tokens = requireRecord(contribution.tokens, 'ui.tokens')
    for (const [key, value] of Object.entries(tokens)) {
      requireString(key, 'ui.tokens key', 200)
      requireString(value, `ui.tokens.${key}`, 500)
    }
  }
  if (contribution.data !== undefined) {
    const data = requireRecord(contribution.data, 'ui.data')
    for (const [key, value] of Object.entries(data)) {
      requireString(key, 'ui.data key', 200)
      if (
        value !== null &&
        typeof value !== 'string' &&
        typeof value !== 'number' &&
        typeof value !== 'boolean'
      ) {
        fail(`ui.data.${key} 只能是字符串/数字/布尔/null`)
      }
      if (typeof value === 'number' && !Number.isFinite(value)) {
        fail(`ui.data.${key} 必须是有限数字`)
      }
      if (typeof value === 'string' && value.length > 2000) {
        fail(`ui.data.${key} 超过 2000 字符上限`)
      }
    }
  }
  return contribution
}
