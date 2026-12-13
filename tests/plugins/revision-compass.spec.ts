import { describe, expect, it } from 'vitest'
import type { PluginManifest, UiSlot } from '@inkcube/contract'
import type { PluginContext, ToolDefinition, UiContribution } from '@inkcube/sdk'
import revisionCompass, {
  analyzeRevision,
  buildRevisionCompassTool,
  countGraphemes,
  diffParagraphs,
  readConfig,
  splitParagraphs,
} from '../../plugins/ink-revision-compass/src/index.js'

interface Captured {
  slot: UiSlot
  contribution: UiContribution
}

function captureContext(config: unknown): {
  ctx: PluginContext
  ui: Captured[]
  tools: ToolDefinition[]
} {
  const ui: Captured[] = []
  const tools: ToolDefinition[] = []
  const ctx = {
    pluginId: 'ink-plugin-revision-compass',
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
    registerTool: (tool: ToolDefinition) => {
      tools.push(tool)
    },
    registerAgent: () => undefined,
    registerGate: () => undefined,
    registerStage: () => undefined,
    registerUi: (slot: UiSlot, contribution: UiContribution) => {
      ui.push({ slot, contribution })
    },
    invokeTool: async () => ({ ok: true }),
  }
  return { ctx: ctx as unknown as PluginContext, ui, tools }
}

const before = [
  '# 第1章 雾',
  '沈砚把账册放在桌上。',
  '“你昨晚去过断电区。”她说。',
  '周德海没有回答。',
  '窗外雨声渐大。',
].join('\n\n')

const removedFocus = before.replace('“你昨晚去过断电区。”她说。\n\n', '沈砚没有再问。\n\n')

const unrelated = before.replace('窗外雨声渐大。', '窗外雨声停了。')

const broadBefore = [
  '# 第2章 账',
  '第一段。',
  '第二段。',
  '第三段。',
  '第四段。',
  '第五段。',
  '第六段。',
  '第七段。',
  '第八段。',
].join('\n\n')

const broadAfter = broadBefore
  .split('\n\n')
  .map((paragraph) => (paragraph.startsWith('#') ? paragraph : `${paragraph}改`))
  .join('\n\n')

describe('修订罗盘 · 基础与配置', () => {
  it('配置有边界，非法值回退默认', () => {
    expect(readConfig(undefined)).toEqual({ maxChars: 100_000, focusLimit: 50 })
    expect(readConfig({ maxChars: 1, focusLimit: 0 })).toEqual({
      maxChars: 100_000,
      focusLimit: 50,
    })
    expect(readConfig({ maxChars: 50_000, focusLimit: 10 })).toEqual({
      maxChars: 50_000,
      focusLimit: 10,
    })
  })

  it('字数、段落拆分与 LCS diff 保留相等/变更块', () => {
    expect(countGraphemes('你 好，世 界')).toBe(5)
    expect(splitParagraphs('第一段。\n\n第二段。')).toEqual(['第一段。', '第二段。'])
    const hunks = diffParagraphs(['甲。', '乙。', '丙。'], ['甲。', '新。', '丙。'])
    expect(hunks).toHaveLength(3)
    expect(hunks[0]).toEqual({ before: ['甲。'], after: ['甲。'] })
    expect(hunks[1]).toEqual({ before: ['乙。'], after: ['新。'] })
    expect(hunks[2]).toEqual({ before: ['丙。'], after: ['丙。'] })
  })
})

describe('修订罗盘 · 对比结果', () => {
  it('移除 blocker 引文时判定为针对修订', () => {
    const result = analyzeRevision(
      before,
      removedFocus,
      ['“你昨晚去过断电区。”她说。'],
      readConfig(),
    )
    expect(result.verdict).toBe('targeted')
    expect(result.changedParagraphs).toBe(1)
    expect(result.insertedParagraphs).toBe(1)
    expect(result.deletedParagraphs).toBe(1)
    expect(result.focus[0]).toMatchObject({ status: 'removed' })
    expect(result.addressed).toBe(1)
    expect(result.warnings.map((warning) => warning.code)).not.toContain('RIV-03')
  })

  it('改了别处但 blocker 引文仍在时提示未命中焦点', () => {
    const result = analyzeRevision(before, unrelated, ['“你昨晚去过断电区。”她说。'], readConfig())
    expect(result.verdict).toBe('unrelated')
    expect(result.focus[0]).toMatchObject({ status: 'still-present' })
    expect(result.addressed).toBe(0)
    expect(result.warnings.map((warning) => warning.code)).toContain('RIV-03')
  })

  it('正文未变时给出 no-change', () => {
    const result = analyzeRevision(before, before, ['“你昨晚去过断电区。”她说。'], readConfig())
    expect(result.verdict).toBe('no-change')
    expect(result.changedParagraphs).toBe(0)
    expect(result.warnings.map((warning) => warning.code)).toContain('RIV-01')
    expect(result.summary).toContain('完全一致')
  })

  it('CRLF 与空白差异不会被误判为修订', () => {
    const crlf = before.replaceAll('\n', '\r\n')
    const result = analyzeRevision(crlf, before, ['沈砚把账册放在桌上。'], readConfig())
    expect(result.verdict).toBe('no-change')
    expect(result.changedParagraphs).toBe(0)
    expect(result.focus[0]).toMatchObject({ status: 'still-present' })
  })

  it('段落数超过 LCS 预算时使用按段号兜底', () => {
    const left = Array.from({ length: 600 }, (_, index) => `第${index}段。`)
    const right = Array.from({ length: 600 }, (_, index) => `新${index}段。`)
    const hunks = diffParagraphs(left, right)
    expect(hunks).toHaveLength(600)
    expect(hunks.every((hunk) => hunk.before.length === 1 && hunk.after.length === 1)).toBe(true)
  })

  it('大范围改写给出 broad 与 RIV-02', () => {
    const result = analyzeRevision(broadBefore, broadAfter, [], readConfig())
    expect(result.verdict).toBe('broad')
    expect(result.changedRatio).toBeGreaterThanOrEqual(0.6)
    expect(result.warnings.map((warning) => warning.code)).toContain('RIV-02')
  })

  it('新增段落但无删除时提示只增不删', () => {
    const after = `${before}\n\n沈砚把窗推开。`
    const result = analyzeRevision(before, after, [], readConfig())
    expect(result.insertedParagraphs).toBe(1)
    expect(result.deletedParagraphs).toBe(0)
    expect(result.warnings.map((warning) => warning.code)).toContain('RIV-05')
  })

  it('区分新增引文与锚点失效', () => {
    const after = `${before}\n\n“新线索。”她说。`
    const introduced = analyzeRevision(before, after, ['“新线索。”她说。'], readConfig())
    expect(introduced.focus[0]).toMatchObject({ status: 'introduced' })
    const missing = analyzeRevision(before, after, ['完全不存在的引文'], readConfig())
    expect(missing.focus[0]).toMatchObject({ status: 'missing' })
    expect(missing.warnings.map((warning) => warning.code)).toContain('RIV-04')
  })
})

describe('修订罗盘 · 工具与贡献点', () => {
  it('工具拒绝空文本、非字符串、超长文本与超量引文', () => {
    const tool = buildRevisionCompassTool({ maxChars: 20_000, focusLimit: 2 })
    expect(tool.validate?.({ before: '', after: '正文' })).toBe(false)
    expect(tool.validate?.({ before: '正文', after: '' })).toBe(false)
    expect(tool.validate?.({ before: '正文', after: 123 })).toBe(false)
    expect(tool.validate?.({ before: '字'.repeat(20_001), after: '乙' })).toBe(false)
    expect(tool.validate?.({ before: '甲', after: '乙', focusQuotes: ['一', '二', '三'] })).toBe(
      false,
    )
    expect(tool.validate?.({ before: '甲', after: '乙', focusQuotes: ['一二'] })).toBe(true)
  })

  it('工具 handler 返回可渲染结果', async () => {
    const tool = buildRevisionCompassTool()
    const response = await tool.handler(
      { before, after: unrelated, focusQuotes: ['“你昨晚去过断电区。”她说。'] },
      { projectId: 'p1', traceId: 't1' },
    )
    expect(response.ok).toBe(true)
    expect(response.render).toContain('修订')
    expect(response.value).toMatchObject({ verdict: 'unrelated', addressed: 0 })
  })

  it('注册工具、稿件台页签与插件视图', async () => {
    const capture = captureContext({ focusLimit: 10 })
    await revisionCompass.apply(capture.ctx, { focusLimit: 10 })
    expect(capture.tools[0]?.name).toBe('revision.impact')
    expect(capture.ui.map((entry) => entry.slot).sort()).toEqual([
      'manuscript.right.tab',
      'stage.views',
    ])
    const view = capture.ui.find((entry) => entry.contribution.id === 'revision-compass-view')
    expect(view?.contribution.data).toMatchObject({
      panel: 'revision-compass',
      tool: 'revision.impact',
      focusLimit: 10,
    })
  })
})
