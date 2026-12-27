import { describe, expect, it } from 'vitest'
import type { PluginManifest, UiSlot } from '@inkcube/contract'
import type { PluginContext, UiContribution } from '@inkcube/sdk'
import gatepack, { buildWebnovelGate } from '../../plugins/ink-gatepack-webnovel/src/index.js'
import continuity, { buildContinuityAgent } from '../../plugins/ink-agent-continuity/src/index.js'
import proseRadar, { buildProseRadarGate } from '../../plugins/ink-prose-radar/src/index.js'
import revisionCompass from '../../plugins/ink-revision-compass/src/index.js'
import ancientElegant from '../../plugins/ink-style-ancient-elegant/src/index.js'
import coldSuspense from '../../plugins/ink-style-cold-suspense/src/index.js'
import hotXuanhuan from '../../plugins/ink-style-hot-xuanhuan/src/index.js'
import lightComedy from '../../plugins/ink-style-light-comedy/src/index.js'
import sciFiHard from '../../plugins/ink-style-sci-fi-hard/src/index.js'
import sweetRomance from '../../plugins/ink-style-sweet-romance/src/index.js'
import urbanRealist from '../../plugins/ink-style-urban-realist/src/index.js'
import wuxiaClassic from '../../plugins/ink-style-wuxia-classic/src/index.js'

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

  it('网文门控包按转义后长度截断附加词表，不生成会被宿主跳过的超长正则', () => {
    const extraWords = Array.from({ length: 40 }, (_, index) =>
      `${String.fromCharCode(0x4e00 + index)}`.repeat(19),
    )
    const { gate, config } = buildWebnovelGate({ extraWords })
    const pattern = gate.rules?.[0]?.pattern ?? ''
    expect(pattern.length).toBeLessThanOrEqual(400)
    expect(config.extraWords.length).toBeGreaterThan(0)
    expect(config.extraWords.length).toBeLessThan(extraWords.length)
    expect(pattern).toContain(extraWords[0] ?? '')
    const omitted = extraWords[config.extraWords.length]
    if (omitted) expect(pattern).not.toContain(omitted)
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

  it('文风雷达注册工具、附加门控、质量列与视图', async () => {
    const { gate } = buildProseRadarGate({ extraPhrases: ['代写'] })
    expect(gate.id).toBe('XG-prose-radar')
    expect(gate.rules?.at(-1)?.code).toBe('PHR-07')
    const capture = captureContext({ sensitivity: 'strict' })
    await proseRadar.apply(capture.ctx, { sensitivity: 'strict' })
    expect(
      capture.ui.find((entry) => entry.contribution.id === 'prose-radar-view')?.contribution.data,
    ).toMatchObject({ panel: 'prose-radar', tool: 'prose.radar', gate: 'XG-prose-radar' })
  })

  it('修订罗盘注册工具、稿件台页签与插件视图', async () => {
    const capture = captureContext({ focusLimit: 12 })
    await revisionCompass.apply(capture.ctx, { focusLimit: 12 })
    expect(
      capture.ui.find((entry) => entry.contribution.id === 'revision-compass-view')?.contribution
        .data,
    ).toMatchObject({ panel: 'revision-compass', tool: 'revision.impact', focusLimit: 12 })
    expect(
      capture.ui.some(
        (entry) =>
          entry.slot === 'manuscript.right.tab' && entry.contribution.id === 'revision-compass-tab',
      ),
    ).toBe(true)
  })

  it('8 个风格包插件都注册风格列、视图与主题，并按清单容差工作', async () => {
    const styles = [
      ['cold-suspense', coldSuspense],
      ['hot-xuanhuan', hotXuanhuan],
      ['sweet-romance', sweetRomance],
      ['ancient-elegant', ancientElegant],
      ['urban-realist', urbanRealist],
      ['sci-fi-hard', sciFiHard],
      ['wuxia-classic', wuxiaClassic],
      ['light-comedy', lightComedy],
    ] as const
    for (const [stylePack, module] of styles) {
      const capture = captureContext({ tolerance: 2.5 })
      await module.apply(capture.ctx, { tolerance: 2.5 })
      const view = capture.ui.find((entry) => entry.contribution.id === `${stylePack}-style-view`)
      expect(view?.contribution.data, stylePack).toMatchObject({
        panel: 'style-profile',
        stylePack,
        tolerance: 2.5,
      })
      const column = capture.ui.find(
        (entry) =>
          entry.slot === 'quality.column' && entry.contribution.id === `${stylePack}-style`,
      )
      expect(column?.contribution.data, stylePack).toMatchObject({ stylePack, tolerance: 2.5 })
      const theme = capture.ui.find(
        (entry) =>
          entry.slot === 'theme.tokens' && entry.contribution.data?.stylePack === stylePack,
      )
      expect(theme, stylePack).toBeDefined()
      expect(theme?.contribution.tokens?.['--ink-accent'], stylePack).toMatch(/^#/u)
    }
  })
})
