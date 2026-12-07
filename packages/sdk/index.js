/**
 * @inkcube/sdk runtime 入口。
 *
 * 插件安装到用户目录后，Node 的类型剥离不允许执行 node_modules 下的 .ts 文件，
 * 因此运行时必须提供纯 JS；类型仍由 `src/index.ts` 提供（package.json types 条件）。
 * 这些 define* 只做契约校验与身份返回，不依赖宿主内部实现。
 */

export function definePlugin(definition) {
  if (!/^ink-plugin-[a-z0-9-]{2,40}$/.test(definition.id)) {
    throw new Error(`插件 id 不合规：${definition.id}（应为 ink-plugin-<slug>）`)
  }
  return definition
}

export function defineTool(tool) {
  return tool
}

export function defineAgent(agent) {
  return agent
}

export function defineGate(gate) {
  return gate
}

export function defineStage(stage) {
  return stage
}

export function defineUi(contribution) {
  return contribution
}
