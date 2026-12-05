import type { UiSlot } from '@inkcube/contract'
import type { PluginContext } from '@inkcube/sdk'

interface ExampleConfig {
  toolName?: string
  agentId?: string
  gateId?: `XG-${string}`
  stageId?: string
  uiId?: string
  uiSlot?: UiSlot
  uiDescription?: string
  uiTokens?: Record<string, string>
}

/**
 * 20 个示例插件共用的入口。
 * 每个插件通过 config.defaults 声明自己要注册的贡献点。
 */
export default {
  apply(ctx: PluginContext) {
    const config = (ctx.pluginConfig ?? {}) as ExampleConfig
    if (config.toolName) {
      ctx.registerTool({
        name: config.toolName,
        title: config.toolName,
        description: '示例工具',
        scopes: [],
        async handler(args) {
          return { ok: true, value: { tool: config.toolName, args } }
        },
      })
    }
    if (config.agentId) {
      ctx.registerAgent({
        id: config.agentId,
        title: `示例 Agent ${config.agentId}`,
        modelRole: 'drafter',
        allowedTools: [],
        temperature: 1,
        maxOutputTokens: 1000,
        budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 1000 },
      })
    }
    if (config.gateId) {
      ctx.registerGate({
        id: config.gateId,
        title: `示例门控 ${config.gateId}`,
        severity: 'advisory',
        order: 100,
        appliesTo: ['P3'],
      })
    }
    if (config.stageId) {
      ctx.registerStage({
        id: config.stageId,
        title: `示例阶段 ${config.stageId}`,
        after: 'P2',
        produces: [],
      })
    }
    if (config.uiId || config.uiTokens) {
      ctx.registerUi(config.uiSlot ?? 'drawer.cards', {
        id: config.uiId ?? 'example-theme',
        title: config.uiId ? `示例卡片 ${config.uiId}` : '示例主题令牌',
        description: config.uiDescription ?? '由示例插件注册的声明式 UI 贡献点。',
        kind: config.uiTokens ? 'theme' : 'card',
        ...(config.uiTokens ? { tokens: config.uiTokens } : {}),
      })
    }
  },
}
