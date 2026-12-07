import { describe, expect, it } from 'vitest'
import type { PluginManifest, UiSlot } from '@inkcube/contract'
import type { PluginContext, UiContribution } from '@inkcube/sdk'
import gatepack, { buildWebnovelGate } from '../../plugins/ink-gatepack-webnovel/src/index.js'
import continuity, { buildContinuityAgent } from '../../plugins/ink-agent-continuity/src/index.js'
import stylePack from '../../plugins/ink-style-cold-suspense/src/index.js'

interface Captured {
  slot: UiSlot
  contribution: UiContribution
}

function captureContext(config: unknown): {
  ctx: PluginContext
  ui: Captured[]
  gates: Array<Record<string, unknown>>
  agents: Array<Record<string, unknown>>
} {
  const ui: Captured[] = []
  const gates: Array<Record<string, unknown>> = []
  const agents: Array<Record<string, unknown>> = []
  const ctx = {
    pluginId: 'ink-plugin-test-01',
    manifest: {} as PluginManifest,
    permissions: [],
    fs: {
      readFile: async () => '',
      writeFile: async () => undefined,
    },
    net: { fetchText: async () => '' },
    secrets: { get: () => ({ ref: 'keychain://test', redacted: true as const }) },
    pluginConfig: config,
    effect: () => undefined,
    log: () => undefined,
    registerTool: () => undefined,
    registerAgent: (agent: Record<string, unknown>) => {
      agents.push(agent)
    },
    registerGate: (gate: Record<string, unknown>) => {
      gates.push(gate)
    },
    registerStage: () => undefined,
    registerUi: (slot: UiSlot, contribution: UiContribution) => {
      ui.push({ slot, contribution })
    },
    invokeTool: async () => ({ ok: true }),
  }
  return { ctx: ctx as unknown as PluginContext, ui, gates, agents }
}

describe('内置插件包', () => {
  it('网文门控包使用清单配置生成平台作用域与安全词表', async () => {
    const { gate } = buildWebnovelGate({
      platforms: ['fanqie'],
      extraWords: ['代写', '(测试)'],
    })
    expect(gate.rules?.[0]?.platforms).toEqual(['fanqie'])
    expect(gate.rules?.[0]?.pattern).toContain('代写')
    expect(gate.rules?.[0]?.pattern).toContain('\\(测试\\)')

    const capture = captureContext({ platforms: ['fanqie'], extraWords: ['代写'] })
    await gatepack.apply(capture.ctx, { platforms: ['fanqie'], extraWords: ['代写'] })
    expect(capture.gates[0]?.id).toBe('XG-webnovel-platform')
    const view = capture.ui.find((entry) => entry.contribution.id === 'webnovel-compliance-view')
    expect(view?.contribution.data).toMatchObject({
      panel: 'platform-compliance',
      platforms: 'fanqie',
      configSource: 'manifest',
      extraWords: 1,
    })
  })

  it('连续性审计使用清单预算', async () => {
    const agent = buildContinuityAgent({
      maxCallsPerChapter: 3,
      maxTokensPerChapter: 50_000,
      temperature: 0.1,
    })
    expect(agent.budget).toEqual({ maxCallsPerChapter: 3, maxTokensPerChapter: 50_000 })
    expect(agent.temperature).toBe(0.1)

    const capture = captureContext({
      maxCallsPerChapter: 3,
      maxTokensPerChapter: 50_000,
      temperature: 0.1,
    })
    await continuity.apply(capture.ctx, {
      maxCallsPerChapter: 3,
      maxTokensPerChapter: 50_000,
      temperature: 0.1,
    })
    expect(capture.agents[0]?.id).toBe('continuity')
    const view = capture.ui.find((entry) => entry.contribution.id === 'continuity-audit-view')
    expect(view?.contribution.data).toMatchObject({
      panel: 'continuity-audit',
      maxCallsPerChapter: 3,
      maxTokensPerChapter: 50_000,
    })
  })

  it('冷硬悬疑风格包注册目标区间、容差与主题', async () => {
    const capture = captureContext({ tolerance: 2.5 })
    await stylePack.apply(capture.ctx, { tolerance: 2.5 })
    const view = capture.ui.find((entry) => entry.contribution.id === 'cold-suspense-style-view')
    expect(view?.contribution.data).toMatchObject({
      panel: 'style-profile',
      stylePack: 'cold-suspense',
      tolerance: 2.5,
      sentenceMin: 18,
      sentenceMax: 26,
      dialogueMin: 0.18,
      dialogueMax: 0.28,
    })
    expect(capture.ui.some((entry) => entry.slot === 'quality.column')).toBe(true)
    expect(capture.ui.some((entry) => entry.slot === 'theme.tokens')).toBe(true)
  })
})
