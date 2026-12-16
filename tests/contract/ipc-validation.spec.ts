import { describe, expect, it } from 'vitest'
import { InkError, IPC_CHANNELS } from '@inkcube/contract'
import { validateIpcArgs } from '../../apps/desktop/src/main/ipc-validation.js'

const projectId = 'project-1'

const validSettings = {
  theme: 'dark',
  fontScale: 100,
  reducedMotion: false,
  language: 'zh-CN',
  autoSave: true,
  pluginRegistryUrl: 'github-topic:inkcube-plugin',
  autoCheckUpdates: true,
  devMode: false,
  backupRetention: 5,
  chapterBudgetCents: 1500,
  dayBudgetCents: 8000,
  nightBudgetCents: 800,
  budgetAction: 'pause',
  backupDirectory: '',
  logLevel: 'warn',
  autoReviseRounds: 2,
  unattendedMode: false,
} as const

describe('IPC 参数校验', () => {
  it('去 AI 味精修通道校验请求与逐字修改对', () => {
    expect(() => validateIpcArgs(IPC_CHANNELS.chapterHumanPolish, [projectId, 4, {}])).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.chapterHumanPolish, [projectId, 4, { drafterModel: 'm' }]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.chapterApplyHumanPolish, [
        projectId,
        4,
        [
          {
            id: 'edit-1',
            category: 'ai-cliche',
            before: '心中涌起',
            after: '手停住',
            reason: '具体化',
          },
        ],
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.chapterApplyHumanPolish, [
        projectId,
        4,
        [{ id: 'edit-1', category: 'not-a-category', before: 'a', after: 'b', reason: 'x' }],
      ]),
    ).toThrow(InkError)
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.chapterApplyHumanPolish, [projectId, 4, 'bad']),
    ).toThrow(InkError)
  })

  it('接收合法项目 / 章节 / 阶段参数', () => {
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.projectCreate, [
        {
          title: '雾港档案',
          genre: '悬疑',
          platform: 'fanqie',
          stylePack: 'cold-suspense',
          totalChapters: 120,
          wordsMin: 2600,
          wordsMax: 3400,
          budgetCents: 3000,
          rootPath: '/tmp/book',
        },
      ]),
    ).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.chapterRead, [projectId, 4])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.pipelineBrief, [projectId, 'P4'])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.pipelineArchive, [projectId, 4])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.styleProfile, ['cold-suspense'])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.appCheckUpdate, [])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.appCheckUpdate, ['extra'])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.appUpdateState, [])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.appUpdateState, ['extra'])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.appUpdateDownload, [])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.appUpdateDownload, ['extra'])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.appUpdateInstall, ['now'])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.appUpdateInstall, ['quit'])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.appUpdateInstall, ['later'])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.appUpdateInstall, [])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.appOpenReleasePage, [])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.appOpenReleasePage, ['extra'])).toThrow(InkError)
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.pluginsReload, ['ink-plugin-gatepack-webnovel']),
    ).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.pluginsMarket, [true])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.pluginsMarket, [])).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.pluginsInvokeTool, [
        { name: 'prose.radar', args: { text: '正文' }, projectId, chapterNo: 3 },
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.pluginsInvokeTool, [{ name: 'prose.radar' }]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.projectRestore, [
        { bundlePath: '/tmp/book.inkproject', targetPath: '/tmp/book-restored' },
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.pipelineSubmit, [projectId, 'P4', { chapterNo: 1 }, 'idem-1']),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.nightRunStart, [
        projectId,
        {
          chapters: 2,
          budgetCents: 3000,
          minScore: 90,
          autoRevise: true,
          maxReviseRounds: 2,
          onError: 'pause',
        },
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.settingsSave, [
        {
          theme: 'dark',
          fontScale: 100,
          reducedMotion: false,
          language: 'zh-CN',
          autoSave: true,
          pluginRegistryUrl: 'github-topic:inkcube-plugin',
          autoCheckUpdates: true,
          devMode: false,
          backupRetention: 5,
          chapterBudgetCents: 1500,
          dayBudgetCents: 8000,
          nightBudgetCents: 800,
          budgetAction: 'pause',
          backupDirectory: '',
          logLevel: 'warn',
          autoReviseRounds: 2,
          unattendedMode: false,
        },
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.settingsSave, [
        {
          theme: 'dark',
          fontScale: 100,
          reducedMotion: false,
          language: 'zh-CN',
          autoSave: true,
          pluginRegistryUrl: 'off',
          autoCheckUpdates: false,
          devMode: false,
          backupRetention: 5,
          chapterBudgetCents: 1500,
          dayBudgetCents: 8000,
          nightBudgetCents: 800,
          budgetAction: 'pause',
          backupDirectory: '',
          logLevel: 'warn',
          autoReviseRounds: 2,
          unattendedMode: false,
        },
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.blueprintSave, [
        projectId,
        {
          logline: '雾港',
          themes: [],
          worldRules: [{ title: '规则', detail: '细节' }],
          factions: [],
          characters: [{ name: '沈砚', role: '主角', motivation: '查账' }],
          volumes: [{ title: '第一卷', chapters: 10, arc: '开局' }],
          foreshadows: [],
        },
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.worldbookSaveForeshadow, [
        projectId,
        { code: 'FS-001', title: '账本名字', state: 'paid', paidChapter: 3 },
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.exportProject, [
        projectId,
        {
          format: 'submission',
          submission: {
            synopsis: '简介',
            tags: ['悬疑', '雾港', '长篇'],
            updatePlan: '每周更新 3 章',
            copyright: '作者保留全部版权',
            aiAssisted: true,
            notes: 'AI 辅助说明',
            forbiddenWords: ['禁词'],
            sensitiveFlags: ['未成年'],
          },
        },
      ]),
    ).not.toThrow()
  })

  it('拒绝非法字段 / 未知通道 / 类型错误', () => {
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.projectCreate, [
        {
          title: '',
          genre: '不存在的题材',
          platform: 'fanqie',
          stylePack: 'cold-suspense',
          totalChapters: 0,
          wordsMin: 3400,
          wordsMax: 2600,
          budgetCents: 0,
          rootPath: '',
        },
      ]),
    ).toThrow(InkError)
    expect(() => validateIpcArgs('ink:unknown', [])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.chapterRead, [projectId, 0])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.pipelineArchive, [projectId])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.pipelineBrief, [projectId, 'P99'])).toThrow(InkError)
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.pipelineSubmit, [
        projectId,
        'P4',
        { chapterNo: '1/../../../../tmp/x', briefDigest: 'digest' },
        'idem-1',
      ]),
    ).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.styleProfile, ['unknown-style'])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.appInfo, ['unexpected'])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.runtimeSnapshot, ['unexpected'])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.settingsSave, [{ theme: 'neon' }])).toThrow(InkError)
    for (const pluginRegistryUrl of [
      'file:///tmp/plugins.json',
      'github-topic:bad_topic',
      'https://github.com/topics/',
      '',
    ]) {
      expect(() =>
        validateIpcArgs(IPC_CHANNELS.settingsSave, [{ ...validSettings, pluginRegistryUrl }]),
      ).toThrow(InkError)
    }
    expect(() => validateIpcArgs(IPC_CHANNELS.pluginsMarket, ['yes'])).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.pluginsInvokeTool, [])).toThrow(InkError)
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.pluginsInvokeTool, [{ name: 'Prose Radar!' }]),
    ).toThrow(InkError)
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.pluginsInvokeTool, [{ name: 'prose.radar', chapterNo: 0 }]),
    ).toThrow(InkError)
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.materialsInspect, [
        [{ name: '设定.md', data: new Uint8Array([1, 2, 3]) }],
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.materialsInspect, [[{ name: '设定.md', data: '文本' }]]),
    ).toThrow(InkError)
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.materialsSave, [
        projectId,
        [{ token: 'token-1', kind: 'setting' }],
      ]),
    ).not.toThrow()
    expect(() =>
      validateIpcArgs(IPC_CHANNELS.materialsSave, [
        projectId,
        [{ token: 'token-1', kind: 'unknown' }],
      ]),
    ).toThrow(InkError)
    expect(() => validateIpcArgs(IPC_CHANNELS.materialsDiscard, [['token-1']])).not.toThrow()
  })

  it('可选尾参缺失时按 undefined 处理', () => {
    expect(() => validateIpcArgs(IPC_CHANNELS.projectSample, [])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.runtimeSnapshot, [])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.pluginsAudit, [])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.traceReplay, [projectId, 'run-1'])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.traceDetail, [projectId, 'run-1'])).not.toThrow()
    expect(() => validateIpcArgs(IPC_CHANNELS.dataMaintain, [projectId])).not.toThrow()
  })

  it('所有声明的 IPC 通道都登记了参数校验，不存在孤立通道', () => {
    const outboundEvents = new Set<string>([
      IPC_CHANNELS.chapterGenerateProgress,
      IPC_CHANNELS.blueprintProgress,
      IPC_CHANNELS.nightRunProgress,
      IPC_CHANNELS.modelActivity,
      IPC_CHANNELS.dataChanged,
      IPC_CHANNELS.pipelineProgress,
      IPC_CHANNELS.appUpdateStateChanged,
    ])
    const unregistered: string[] = []
    for (const channel of Object.values(IPC_CHANNELS)) {
      if (outboundEvents.has(channel)) continue
      try {
        validateIpcArgs(channel, [])
      } catch (error) {
        if (error instanceof InkError && error.code === 'INK_IPC_FORBIDDEN_CHANNEL') {
          unregistered.push(channel)
        }
      }
    }
    expect(unregistered).toEqual([])
  })
})
