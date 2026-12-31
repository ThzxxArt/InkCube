/**
 * @inkcube/sdk runtime 入口。
 *
 * 插件安装到用户目录后，Node 的类型剥离不允许执行 node_modules 下的 .ts 文件，
 * 因此运行时必须提供纯 JS；类型仍由 `src/index.ts` 提供（package.json types 条件）。
 * 校验集中在 validation.js，确保 TS 定义与运行时行为不漂移。
 */

import {
  validateAgentDefinition,
  validateGateDefinition,
  validatePluginDefinition,
  validateStageDefinition,
  validateToolDefinition,
  validateUiContribution,
} from './validation.js'

export function definePlugin(definition) {
  validatePluginDefinition(definition)
  return definition
}

export function defineTool(tool) {
  validateToolDefinition(tool)
  return tool
}

export function defineAgent(agent) {
  validateAgentDefinition(agent)
  return agent
}

export function defineGate(gate) {
  validateGateDefinition(gate)
  return gate
}

export function defineStage(stage) {
  validateStageDefinition(stage)
  return stage
}

export function defineUi(contribution) {
  validateUiContribution(contribution)
  return contribution
}

export { assertPluginDefinitionMatchesManifest, toolArgsPass } from './validation.js'
