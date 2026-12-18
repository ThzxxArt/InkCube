import { test as base, expect } from '@playwright/test'
import { RULEPACK_VERSION } from '@inkcube/contract'

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(
      ({ rulepackVersion }) => {
        ;(window as unknown as { __INKCUBE_RULEPACK_VERSION?: string }).__INKCUBE_RULEPACK_VERSION =
          rulepackVersion
      },
      { rulepackVersion: RULEPACK_VERSION },
    )
    await page.addInitScript(() => {
      const rulepackVersion =
        (window as unknown as { __INKCUBE_RULEPACK_VERSION?: string }).__INKCUBE_RULEPACK_VERSION ??
        '—'
      const now = '2026-12-03T09:00:00+08:00'
      let checkpointChapterNo = 3
      let nightRunPauseAtCheckpoint = false
      let nightRunResumeMode = false
      const project = {
        id: 'demo-wugang',
        title: '雾港档案',
        genre: '悬疑',
        platform: 'fanqie',
        stylePack: 'cold-suspense',
        archivedChapters: 3,
        totalChapters: 120,
        averageScore: 128,
        updatedAt: now,
        createdAt: now,
        status: 'writing',
        rootPath: '/tmp/inkcube-demo',
        author: '夜航员',
        tags: ['雾港', '账本', '双时间线'],
        health: 'green',
      }
      const secondProject = {
        id: 'demo-changye',
        title: '长夜账本',
        genre: '玄幻',
        platform: 'qidian',
        stylePack: 'hot-xuanhuan',
        archivedChapters: 10,
        totalChapters: 80,
        averageScore: 116,
        updatedAt: '2026-12-02T21:00:00+08:00',
        createdAt: '2026-11-20T10:00:00+08:00',
        status: 'writing',
        rootPath: '/tmp/inkcube-changye',
        author: '沈夜',
        tags: ['长夜', '群像', '升级流'],
        health: 'yellow',
      }
      const projectOf = (id: string) => (id === secondProject.id ? secondProject : project)
      ;(window as unknown as { __setArchived?: (value: number) => void }).__setArchived = (
        value: number,
      ) => {
        project.archivedChapters = value
      }
      ;(window as unknown as { __setStyle?: (value: string) => void }).__setStyle = (
        value: string,
      ) => {
        project.stylePack = value
      }
      const chapterTexts = new Map<string, string>()
      const defaultChapterText = (projectId: string, no: number) =>
        projectId === secondProject.id
          ? `# 第${no}章 长夜

长夜压在城头，灯火一盏盏熄灭。

沈夜翻开账本，最后一页仍是空白。

……

城外传来号角，旧盟约被人撕开。

账本第一行浮出一个陌生的名字。`
          : `# 第${no}章 雾

雾把码头吃掉了，连灯都只剩一团黄。

沈砚想要找到账本，却听见身后有人喊他。

……

管事老刁拦住了路，阿棠从雾里走出来。

账本最后一页写着他自己的名字。`
      const chapter = (projectId: string, no: number) => ({
        projectId,
        chapterNo: no,
        title: projectId === secondProject.id ? `第${no}章 长夜` : `第${no}章 雾`,
        text:
          chapterTexts.get(`${projectId}:${no}`) ??
          chapterTexts.get(String(no)) ??
          defaultChapterText(projectId, no),
        status: no <= projectOf(projectId).archivedChapters ? 'done' : 'P4',
        wordCount: 2680,
        score: 118,
        contentHash: 'sha256-demo',
      })
      ;(
        window as unknown as { __setChapterText?: (no: number, text: string) => void }
      ).__setChapterText = (no: number, text: string) => {
        chapterTexts.set(`demo-wugang:${no}`, text)
      }
      const scores = {
        'R-W-01': 13,
        'R-W-02': 12,
        'R-W-03': 12,
        'R-W-04': 13,
        'R-W-05': 12,
        'R-W-06': 11,
        'R-W-07': 8,
        'R-W-08': 6,
        'R-W-09': 7,
        'R-W-10': 5,
        'R-W-11': 5,
        'R-W-12': 4,
        'R-W-13': 5,
        'R-W-14': 4,
        'R-W-15': 3,
      }
      let pipelineStage = 'P4'
      let checkpointPending = false
      let blueprintExists = true
      let blueprintPending = false
      ;(
        window as unknown as { __setCheckpointPending?: (value: boolean) => void }
      ).__setCheckpointPending = (value: boolean) => {
        checkpointPending = value
      }
      ;(
        window as unknown as { __setNightRunPauseAtCheckpoint?: (value: boolean) => void }
      ).__setNightRunPauseAtCheckpoint = (value: boolean) => {
        nightRunPauseAtCheckpoint = value
      }
      ;(
        window as unknown as { __setCheckpointChapter?: (value: number) => void }
      ).__setCheckpointChapter = (value: number) => {
        checkpointChapterNo = value
      }
      ;(
        window as unknown as { __setBlueprintExists?: (value: boolean) => void }
      ).__setBlueprintExists = (value: boolean) => {
        blueprintExists = value
        blueprintPending = false
      }
      ;(window as unknown as { __setPipelineStage?: (value: string) => void }).__setPipelineStage =
        (value: string) => {
          pipelineStage = value
        }
      const stylePluginDefs = [
        {
          id: 'cold-suspense',
          name: '冷硬悬疑风格包',
          view: '冷硬悬疑风格',
          tags: ['悬疑'],
        },
        { id: 'hot-xuanhuan', name: '热血玄幻风格包', view: '热血玄幻风格', tags: ['玄幻'] },
        { id: 'sweet-romance', name: '甜宠言情风格包', view: '甜宠言情风格', tags: ['言情'] },
        { id: 'ancient-elegant', name: '古风雅致风格包', view: '古风雅致风格', tags: ['古风'] },
        { id: 'urban-realist', name: '都市现实风格包', view: '都市现实风格', tags: ['都市'] },
        { id: 'sci-fi-hard', name: '硬科幻风格包', view: '硬科幻风格', tags: ['科幻'] },
        { id: 'wuxia-classic', name: '武侠古典风格包', view: '武侠古典风格', tags: ['武侠'] },
        { id: 'light-comedy', name: '轻喜日常风格包', view: '轻喜日常风格', tags: ['轻喜'] },
      ]
      const stylePlugins = stylePluginDefs.map((definition) => ({
        id: `ink-plugin-style-${definition.id}`,
        name: definition.name,
        version: '0.2.0',
        kinds: ['rulepack', 'theme'],
        enabled: true,
        status: 'active',
        permissions: { ui: { slots: ['quality.column', 'stage.views', 'theme.tokens'] } },
        source: 'builtin',
        description: `${definition.view}指标、逐章风格视图与主题令牌。`,
        category: '风格与主题',
        tags: definition.tags,
        trust: { status: 'placeholder', checksum: 'sha256:dev-placeholder' },
      }))
      const plugins = [
        {
          id: 'ink-plugin-gatepack-webnovel',
          name: '网文门控包',
          version: '0.2.0',
          kinds: ['gate', 'rulepack', 'ui'],
          enabled: true,
          status: 'active',
          permissions: { ui: { slots: ['quality.column', 'stage.views'] } },
          source: 'builtin',
          path: '/app/resources/plugins/ink-plugin-gatepack-webnovel',
          shadowedCopies: 1,
          description: '网文平台禁词提示、质量台合规列与逐章合规视图。',
          category: '门控与合规',
          tags: ['网文', '平台', '禁词'],
          author: 'ThzxxArt',
          license: 'MIT',
          engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' },
          trust: { status: 'placeholder', checksum: 'sha256:dev-placeholder' },
        },
        {
          id: 'ink-plugin-agent-continuity',
          name: '连续性审计',
          version: '0.2.0',
          kinds: ['agent', 'ui'],
          enabled: true,
          status: 'active',
          permissions: {
            llm: { budget: { maxCallsPerChapter: 10 } },
            ui: { slots: ['manuscript.right.tab', 'stage.views'] },
          },
          source: 'builtin',
          description: '连续性审计角色、P6 语义与账本风险仪表盘。',
          category: '智能体',
          tags: ['连续性', '账本'],
          author: 'ThzxxArt',
          license: 'MIT',
          trust: { status: 'placeholder', checksum: 'sha256:dev-placeholder' },
        },
        ...stylePlugins,
      ]
      const gatepackEnabled = (): boolean =>
        plugins.find((plugin) => plugin.id === 'ink-plugin-gatepack-webnovel')?.enabled === true
      const continuityEnabled = (): boolean =>
        plugins.find((plugin) => plugin.id === 'ink-plugin-agent-continuity')?.enabled === true
      const market = [
        {
          id: 'ink-plugin-gatepack-webnovel',
          name: '网文门控包',
          version: '0.2.1',
          description: '网文平台门控与规则包，覆盖质量列与禁词检查。',
          author: 'ThzxxArt',
          kinds: ['gate', 'rulepack', 'ui'],
          permissions: {},
          source: 'bundled',
          localPath: 'plugins/ink-plugin-gatepack-webnovel',
          category: '门控与合规',
          tags: ['网文', '禁词'],
          featured: true,
          verified: true,
          license: 'MIT',
          engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' },
          changelog: '0.2.1 · 增加平台作用域与 R-X 全码视图。',
        },
        {
          id: 'ink-plugin-market-continuity',
          name: '连续性审计 Pro',
          version: '0.2.0',
          description: '跨章人物、时间线与账本一致性审计。',
          author: 'InkCube Labs',
          kinds: ['agent', 'ui'],
          permissions: { net: [] },
          source: 'remote',
          repository: 'https://github.com/InkCubeLabs/inkcube-plugin-continuity',
          downloadUrl:
            'https://github.com/InkCubeLabs/inkcube-plugin-continuity/releases/latest/download/ink-plugin-market-continuity-0.2.0.inkpkg',
          checksum: `sha256:${'a'.repeat(64)}`,
          verified: true,
          license: 'MIT',
          engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' },
          category: '智能体',
          tags: ['连续性', '跨章'],
          downloads: 128,
        },
        {
          id: 'ink-plugin-market-rhythm',
          name: '对话节奏助手',
          version: '0.1.0',
          description: '统计对话占比与节奏曲线，提示过长独白。',
          author: 'InkCube Labs',
          kinds: ['tool', 'rulepack'],
          permissions: { fs: { read: ['$project/**'], write: [] } },
          source: 'github',
          repository: 'https://github.com/InkCubeLabs/inkcube-plugin-rhythm',
          downloadUrl:
            'https://github.com/InkCubeLabs/inkcube-plugin-rhythm/releases/latest/download/ink-plugin-market-rhythm-0.1.0.inkpkg',
          checksum: `sha256:${'b'.repeat(64)}`,
          verified: false,
          license: 'MIT',
          engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' },
          category: '写作辅助',
          tags: ['对话', '节奏'],
          downloads: 64,
        },
      ]
      const traceRuns = [
        {
          id: 'run-000001',
          projectId: 'demo-wugang',
          agentId: 'drafter',
          chapterNo: 4,
          stage: 'P3',
          model: 'deepseek-flash',
          status: 'ok',
          startedAt: '2026-12-03T09:00:00+08:00',
          endedAt: '2026-12-03T09:00:08+08:00',
          durationMs: 8420,
          traceId: 'trace-1',
          tokensIn: 1240,
          tokensOut: 860,
          cacheHitTokens: 320,
          costCents: 3,
        },
        {
          id: 'run-000002',
          projectId: 'demo-wugang',
          agentId: 'reviewer',
          chapterNo: 4,
          stage: 'P4',
          model: 'deepseek-v4-pro',
          status: 'failed',
          startedAt: '2026-12-03T09:01:00+08:00',
          endedAt: '2026-12-03T09:01:01+08:00',
          durationMs: 1320,
          traceId: 'trace-2',
          tokensIn: 980,
          tokensOut: 120,
          cacheHitTokens: 0,
          costCents: 4,
        },
      ]
      const traceEvents: Record<string, Array<Record<string, unknown>>> = {
        'run-000001': [
          {
            seq: 1,
            runId: 'run-000001',
            traceId: 'trace-1',
            at: '2026-12-03T09:00:00+08:00',
            kind: 'system',
            payload: {
              content:
                '你是 InkCube 的执笔。只输出章节 Markdown 正文；不要解释过程；不要输出 YAML 或 JSON。',
            },
          },
          {
            seq: 2,
            runId: 'run-000001',
            traceId: 'trace-1',
            at: '2026-12-03T09:00:00+08:00',
            kind: 'user',
            payload: {
              content:
                '### brief\n为《雾港档案》写第 4 章。\n\n### chapter_plan\n```json\n{"title":"雾里的第七码头","goal":"找到账本"}\n```\n\n### prev_summary\n{"主线推进":"沈砚拿到线索"}\n\n### ledger\n{"entities":3}\n\n### chapter_text\n旧稿片段：雾把码头吃掉了。',
            },
          },
          {
            seq: 3,
            runId: 'run-000001',
            traceId: 'trace-1',
            at: '2026-12-03T09:00:00+08:00',
            kind: 'inject',
            payload: {
              kind: 'request',
              model: 'deepseek-flash',
              temperature: 1.4,
              maxOutputTokens: 2600,
              stream: true,
              thinking: { mode: 'auto', effort: 'default' },
              purpose: 'draft',
              requestHash: 'b7c9e2a4f18d6c305e8a7b2d4f6a9c1e3b5d7f9a2c4e6b8d0f1a3c5e7b9d2f4a',
              context_meta: {
                version: 2,
                budget: { total: 64_000, used: 4820, reservedOut: 2600 },
                included: [
                  { block: 'brief', kind: 'brief', tokens: 42, source: 'briefs/P3.yaml' },
                  {
                    block: 'chapter_plan',
                    kind: 'chapter_plan',
                    tokens: 286,
                    source: 'plans/ch004.chapter.yaml',
                  },
                  {
                    block: 'prev_summary',
                    kind: 'prev_summary',
                    tokens: 118,
                    source: 'summaries/ch003.summary.json',
                  },
                  {
                    block: 'ledger',
                    kind: 'ledger',
                    tokens: 720,
                    source: 'ledger/state.yaml',
                    overBudget: true,
                  },
                ],
                dropped: [
                  {
                    block: 'chapter_text',
                    kind: 'chapter_text',
                    tokens: 2170,
                    reason: 'over_budget',
                    where: 'chapters/chapter-004.md',
                  },
                ],
                truncated: [
                  {
                    block: 'prev_summary',
                    fieldsDropped: ['情绪曲线', '风险'],
                    reason: 'over_budget',
                  },
                ],
              },
            },
          },
          {
            seq: 4,
            runId: 'run-000001',
            traceId: 'trace-1',
            at: '2026-12-03T09:00:08+08:00',
            kind: 'assistant',
            payload: {
              content:
                '# 第4章 雾里的第七码头\n\n雾把码头吃掉了，连灯都只剩一团黄。\n\n沈砚把账本塞进怀里，听见身后有人喊他。',
              reasoning: '先确认上一章的钩子是账本名字，再让沈砚在码头与阿棠汇合。',
              finishReason: 'stop',
              usage: {
                promptTokens: 1240,
                completionTokens: 860,
                totalTokens: 2100,
                reasoningTokens: 400,
                cachedTokens: 320,
              },
            },
          },
          {
            seq: 5,
            runId: 'run-000001',
            traceId: 'trace-1',
            at: '2026-12-03T09:00:08+08:00',
            kind: 'gate',
            payload: { gate: 'PG-07', pass: true, score: 118 },
          },
        ],
        'run-000002': [
          {
            seq: 6,
            runId: 'run-000002',
            traceId: 'trace-2',
            at: '2026-12-03T09:01:00+08:00',
            kind: 'system',
            payload: { content: '你是 InkCube 的评审官。返回 15 维评分 JSON。' },
          },
          {
            seq: 7,
            runId: 'run-000002',
            traceId: 'trace-2',
            at: '2026-12-03T09:01:00+08:00',
            kind: 'user',
            payload: { content: '请评审第 4 章：雾把码头吃掉了。' },
          },
          {
            seq: 8,
            runId: 'run-000002',
            traceId: 'trace-2',
            at: '2026-12-03T09:01:00+08:00',
            kind: 'inject',
            payload: {
              kind: 'request',
              model: 'deepseek-v4-pro',
              temperature: 0.2,
              maxOutputTokens: 1200,
              stream: false,
              purpose: 'review',
              requestHash: 'c8d0f2a4b6e8c0d2f4a6b8e0c2d4f6a8b0c2e4d6f8a0b2c4d6e8f0a2b4c6d8e0',
              context_meta: {
                version: 2,
                budget: { total: 64_000, used: 1320, reservedOut: 1200 },
                included: [{ block: 'chapter_text', kind: 'chapter_text', tokens: 1320 }],
                dropped: [],
                truncated: [],
              },
            },
          },
          {
            seq: 9,
            runId: 'run-000002',
            traceId: 'trace-2',
            at: '2026-12-03T09:01:01+08:00',
            kind: 'error',
            payload: { message: '上游模型返回 429：请求过于频繁', code: 'INK_LLM_UNAVAILABLE' },
          },
        ],
      }
      const traceDetail = (runId: string) => {
        const run = traceRuns.find((entry) => entry.id === runId)
        if (!run) throw new Error(`run 不存在：${runId}`)
        const events = traceEvents[runId] ?? []
        const inject = events.filter((event) => event.kind === 'inject').at(-1)
        const payload = (inject?.payload ?? {}) as Record<string, unknown>
        const messages = events
          .filter((event) => ['system', 'user', 'assistant', 'tool'].includes(String(event.kind)))
          .map((event) => {
            const content = String((event.payload as { content?: unknown }).content ?? '')
            return {
              role: event.kind,
              content,
              chars: content.length,
              estimatedTokens: Math.ceil(content.length / 2),
            }
          })
        const assistant = events.filter((event) => event.kind === 'assistant').at(-1)
        const error = events.filter((event) => event.kind === 'error').at(-1)
        const assistantPayload = (assistant?.payload ?? {}) as Record<string, unknown>
        const errorPayload = (error?.payload ?? {}) as Record<string, unknown>
        const text = String(assistantPayload.content ?? '')
        const reasoning = String(assistantPayload.reasoning ?? '')
        return {
          run,
          request: inject
            ? {
                messages,
                model: payload.model,
                temperature: payload.temperature,
                maxOutputTokens: payload.maxOutputTokens,
                stream: payload.stream,
                thinking: payload.thinking,
                purpose: payload.purpose,
                contextMeta: payload.context_meta,
                requestHash: payload.requestHash,
                inputChars: messages.reduce((sum, message) => sum + message.chars, 0),
                estimatedTokens: messages.reduce(
                  (sum, message) => sum + message.estimatedTokens,
                  0,
                ),
              }
            : null,
          response:
            assistant || error
              ? {
                  text,
                  reasoning,
                  finishReason: assistantPayload.finishReason,
                  responseHash: 'd1e3f5a7c9b1d3f5a7c9e1b3d5f7a9c1e3b5d7f9a1c3e5b7d9f1a3c5e7b9d1f3',
                  usage: assistantPayload.usage,
                  ...(errorPayload.message
                    ? {
                        error: {
                          message: errorPayload.message,
                          code: errorPayload.code,
                        },
                      }
                    : {}),
                  outputChars: text.length,
                  reasoningChars: reasoning.length,
                }
              : null,
          events,
        }
      }
      const appSettingsState = {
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
      }
      const calls: Array<{ method: string; args: unknown[] }> = []
      const savedMaterials: Array<Record<string, unknown>> = []
      ;(window as unknown as { __calls?: typeof calls }).__calls = calls
      const record = (method: string, ...args: unknown[]): void => {
        calls.push({ method, args })
      }
      const updateListeners: Array<(event: unknown) => void> = []
      const defaultUpdateRelease = {
        version: '0.1.50',
        tag: 'v0.1.50',
        name: 'InkCube v0.1.50',
        publishedAt: '2026-12-03T09:00:00+08:00',
        url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.50',
        notes:
          '# InkCube v0.1.50\n\n> **已是最新版本** ｜ 规则包 `1.1.1`\n\n- 界面与流程修复\n- 构建与发布稳定性提升',
        assets: [
          { name: 'inkcube-0.1.50-x64.exe', sizeBytes: 86_000_000, kind: 'windows' },
          { name: 'inkcube-0.1.50-x86_64.AppImage', sizeBytes: 92_000_000, kind: 'linux' },
        ],
      }
      const updateMock: {
        result: Record<string, unknown>
        state: Record<string, unknown>
      } = {
        result: {
          status: 'not-available',
          currentVersion: '0.1.50',
          message: '当前已是最新版本',
          canAutoUpdate: true,
          checkedAt: now,
          release: defaultUpdateRelease,
        },
        state: {
          phase: 'idle',
          currentVersion: '0.1.50',
          canAutoUpdate: false,
          platform: 'linux',
          busy: false,
        },
      }
      ;(
        window as unknown as { __setUpdateMock?: (patch: Record<string, unknown>) => void }
      ).__setUpdateMock = (patch) => {
        if (patch['result'] && typeof patch['result'] === 'object') {
          updateMock.result = patch['result'] as Record<string, unknown>
        }
        if (patch['state'] && typeof patch['state'] === 'object') {
          updateMock.state = patch['state'] as Record<string, unknown>
        }
      }
      ;(
        window as unknown as {
          __emitUpdateState?: (event: { state: unknown; open: boolean }) => void
        }
      ).__emitUpdateState = (event) => {
        updateMock.state = event.state as Record<string, unknown>
        for (const listener of updateListeners) listener(event)
      }
      ;(globalThis as unknown as { ink: unknown }).ink = {
        app: {
          info: async () => ({
            name: 'InkCube',
            version: '0.1.50',
            electron: '45.5.0',
            node: '24.9.0',
            platform: 'linux',
            migrationVersion: 2,
            rulepackVersion,
            logLevel: appSettingsState.logLevel,
          }),
          checkUpdate: async () => {
            record('app.checkUpdate')
            const result = updateMock.result as {
              status: string
              currentVersion?: string
              release?: Record<string, unknown>
              message?: string
              supportMessage?: string
              canAutoUpdate?: boolean
              checkedAt?: string
            }
            const phase =
              result.status === 'available'
                ? 'available'
                : result.status === 'not-available'
                  ? 'not-available'
                  : result.status === 'unsupported'
                    ? 'unsupported'
                    : 'error'
            updateMock.state = {
              phase,
              currentVersion: result.currentVersion ?? '0.1.50',
              ...(result.release ? { release: result.release } : {}),
              ...(result.message ? { message: result.message } : {}),
              ...(result.supportMessage ? { supportMessage: result.supportMessage } : {}),
              canAutoUpdate: result.canAutoUpdate ?? false,
              platform: 'linux',
              busy: false,
              ...(result.checkedAt ? { checkedAt: result.checkedAt } : {}),
            }
            return result
          },
          updateState: async () => updateMock.state,
          downloadUpdate: async () => {
            record('app.downloadUpdate')
            updateMock.state = {
              ...updateMock.state,
              phase: 'downloading',
              message: '正在下载更新安装包…',
              progress: { percent: 0, transferredBytes: 0, totalBytes: 0, bytesPerSecond: 0 },
            }
            return updateMock.state
          },
          installUpdate: async (mode: 'now' | 'quit') => {
            record('app.installUpdate', mode)
            updateMock.state = {
              ...updateMock.state,
              phase: 'scheduled',
              message: mode === 'now' ? '正在重启并安装更新…' : '将在退出应用时自动安装更新',
            }
            return updateMock.state
          },
          onUpdateState: (listener: (event: unknown) => void) => {
            updateListeners.push(listener)
            return () => {
              const index = updateListeners.indexOf(listener)
              if (index >= 0) updateListeners.splice(index, 1)
            }
          },
          openReleasePage: async () => {
            record('app.openReleasePage')
          },
        },
        runtime: {
          snapshot: async () => {
            const state = window as unknown as { __runtimeOperations?: unknown[] }
            return { operations: state.__runtimeOperations ?? [], at: now }
          },
        },
        model: {
          onActivity: (listener: (activity: unknown) => void) => {
            ;(
              window as unknown as { __emitActivity?: (activity: unknown) => void }
            ).__emitActivity = listener
            return () => undefined
          },
        },
        sync: {
          onChanged: (listener: (event: unknown) => void) => {
            ;(
              window as unknown as { __emitDataChanged?: (event: unknown) => void }
            ).__emitDataChanged = listener
            return () => undefined
          },
        },
        project: {
          list: async () => {
            const state = window as unknown as { __projectListCalls?: number }
            state.__projectListCalls = (state.__projectListCalls ?? 0) + 1
            // 每次返回新对象，让 __setStyle 改源对象后刷新能得到新的响应式快照。
            return [{ ...project }, { ...secondProject }]
          },
          create: async () => ({ id: project.id }),
          open: async () => undefined,
          detail: async (id: string) => {
            const selected = projectOf(id)
            return {
              ...selected,
              wordsMin: 2600,
              wordsMax: 3400,
              minScore: 120,
              budgetCents: 3000,
              totalWords: selected.archivedChapters * 2680,
              scoredChapters: selected.archivedChapters,
              health: selected.health === 'yellow' ? 'yellow' : 'green',
              recovery: { needsHumanReview: false, partial: [] },
              meta: {
                author: selected.author,
                tags: selected.tags,
                premise:
                  id === secondProject.id
                    ? '一个守夜人在长夜账本里看见王朝的第二种结局。'
                    : '一个替人跑码头的巡夜人，在账本最后一页看见自己的名字。',
                sellingPoint: '连续反转 + 账本规则。',
                targetAudience: selected.genre === '玄幻' ? '男频玄幻读者' : '男频悬疑读者',
                pov: '第三人称限制视角',
                mainline: '追查失踪与旧账。',
                rhythm: '稳健推进，每章至少一次状态变化',
                referenceWorks: ['雾中列车'],
                forbidden: ['不写系统流'],
                updateCadence: '日更 4000 字',
                notes: '所有反转必须有前文物证。',
              },
            }
          },
          update: async (id: string, settings: Record<string, unknown>) => {
            record('project.update', id, settings)
            const selected = projectOf(id)
            return {
              ...selected,
              wordsMin: 2600,
              wordsMax: 3400,
              minScore: 120,
              budgetCents: 3000,
              totalWords: selected.archivedChapters * 2680,
              scoredChapters: selected.archivedChapters,
              health: 'green',
              recovery: { needsHumanReview: false, partial: [] },
              ...settings,
            }
          },
          delete: async (input: Record<string, unknown>) => {
            record('project.delete', input)
            return { movedTo: '/tmp/inkcube-demo/backups/deleted-demo' }
          },
          copy: async (input: Record<string, unknown>) => {
            record('project.copy', input)
            return { ...project, id: 'demo-copy', title: '雾港档案·副本' }
          },
          createSample: async () => project,
          confirmStyle: async (id: string) => ({
            stylePack: projectOf(id).stylePack,
            confirmedAt: now,
          }),
          reconciliation: async () => ({ needsHumanReview: false, partial: [] }),
          acknowledgeRecovery: async () => ({ needsHumanReview: false, partial: [] }),
        },
        style: {
          profile: async (id: string) => {
            const names: Record<string, string> = {
              'cold-suspense': '冷硬悬疑',
              'hot-xuanhuan': '热血玄幻',
              'sweet-romance': '甜宠言情',
              'ancient-elegant': '古风雅致',
              'urban-realist': '都市现实',
              'sci-fi-hard': '硬科幻',
              'wuxia-classic': '武侠古典',
              'light-comedy': '轻喜日常',
              none: '不指定',
            }
            const ranges: Record<string, number[][]> = {
              'cold-suspense': [
                [18, 26],
                [0.18, 0.28],
                [2, 6],
                [3, 7],
                [0.25, 0.4],
                [60, 110],
              ],
              'hot-xuanhuan': [
                [20, 30],
                [0.12, 0.22],
                [4, 10],
                [5, 10],
                [0.3, 0.45],
                [50, 90],
              ],
              'sweet-romance': [
                [20, 30],
                [0.3, 0.45],
                [2, 6],
                [4, 9],
                [0.15, 0.3],
                [40, 80],
              ],
              'ancient-elegant': [
                [14, 24],
                [0.2, 0.32],
                [8, 18],
                [6, 12],
                [0.1, 0.25],
                [50, 100],
              ],
              'urban-realist': [
                [16, 26],
                [0.25, 0.4],
                [1, 4],
                [2, 5],
                [0.2, 0.35],
                [50, 100],
              ],
              'sci-fi-hard': [
                [22, 34],
                [0.1, 0.2],
                [0, 3],
                [2, 6],
                [0.1, 0.25],
                [80, 140],
              ],
              'wuxia-classic': [
                [16, 28],
                [0.15, 0.28],
                [6, 14],
                [4, 9],
                [0.2, 0.38],
                [60, 110],
              ],
              'light-comedy': [
                [18, 28],
                [0.35, 0.5],
                [2, 6],
                [3, 7],
                [0.15, 0.3],
                [30, 70],
              ],
            }
            const keys = [
              'avgSentenceLen',
              'dialogueRatio',
              'idiomPerK',
              'rhetoricPerK',
              'shortSentenceRun',
              'paragraphMedian',
            ]
            const values = ranges[id] ?? []
            return {
              id,
              name: names[id] ?? id,
              tolerance: 2,
              metrics: Object.fromEntries(
                keys.flatMap((key, index) =>
                  values[index] ? [[key, { min: values[index]![0], max: values[index]![1] }]] : [],
                ),
              ),
            }
          },
        },
        chapter: {
          read: async (projectId: string, no: number) => chapter(projectId, no),
          saveDraft: async (projectId: string, no: number, text: string) => {
            chapterTexts.set(`${projectId}:${no}`, text)
            return {
              ...chapter(projectId, no),
              text,
            }
          },
          generate: async (_projectId: string, no: number) => {
            const target = projectOf(_projectId)
            const emit = (
              window as unknown as {
                __emitChapterProgress?: (event: {
                  projectId: string
                  chapterNo: number
                  message: string
                  at: string
                }) => void
              }
            ).__emitChapterProgress
            emit?.({
              projectId: _projectId,
              chapterNo: no,
              message: `第 ${no} 章模拟生成中`,
              at: now,
            })
            target.archivedChapters = Math.max(target.archivedChapters, no)
            return {
              chapterNo: no,
              score: 128,
              archived: true,
              gatePass: true,
              costCents: 7,
              blocking: 0,
              status: 'done',
            }
          },
          onGenerateProgress: (listener: (event: unknown) => void) => {
            ;(
              window as unknown as { __emitChapterProgress?: (event: unknown) => void }
            ).__emitChapterProgress = listener
            return () => undefined
          },
          revise: async (projectId: string, no: number) => ({
            text: chapter(projectId, no).text,
            costCents: 5,
            issues: 1,
          }),
          review: async () => {
            pipelineStage = 'P4'
            return {
              total: 128,
              issues: 1,
              costCents: 5,
              report: {
                pass: true,
                blocking: [],
                advisory: [],
                evaluatedAt: now,
                rulepackVersion: '1.0.0',
              },
            }
          },
          worldPlan: async () => ({
            rules: 3,
            costCents: 5,
            report: {
              pass: true,
              blocking: [],
              advisory: [],
              evaluatedAt: now,
              rulepackVersion: '1.0.0',
            },
          }),
          semanticCheck: async () => {
            pipelineStage = 'P6'
            return {
              issues: 0,
              costCents: 5,
              semantic: [
                { id: 'SEM-01', pass: true, note: '' },
                { id: 'SEM-02', pass: true, note: '' },
                { id: 'SEM-03', pass: true, note: '' },
                { id: 'SEM-04', pass: true, note: '' },
                { id: 'SEM-05', pass: true, note: '' },
              ],
              report: {
                pass: true,
                blocking: [],
                advisory: [],
                evaluatedAt: now,
                rulepackVersion: '1.0.0',
              },
            }
          },
          suggest: async (projectId: string, no: number) => ({
            text: chapter(projectId, no).text.replace(
              '雾把码头吃掉了，连灯都只剩一团黄。',
              '雾把整座码头吞掉了，连灯都只剩一团昏黄。',
            ),
            costCents: 5,
            issues: 1,
          }),
          humanPolish: async (projectId: string, no: number) => {
            const textValue = chapter(projectId, no).text
            const summary = {
              chars: textValue.length,
              sentenceCount: 4,
              paragraphCount: 4,
              translationese: 0,
              aiCliche: 2,
              abstractDensity: 0,
              weakModifier: 1,
              weakModifierDensity: 0.4,
              omniscient: 1,
              parallel: 0,
              metaphorDensity: 0,
              sentenceLengthCv: 0.4,
              shortSentenceRatio: 0.25,
              shortSentenceRun: 1,
              paragraphLengthCv: 0.5,
              singleSentenceParagraphRatio: 0.25,
              dialogueRatio: 0,
              shortDialogueRatio: 0,
              signals: ['AI/文青套话 2 处'],
            }
            return {
              edits: [
                {
                  id: 'edit-1',
                  category: 'ai-cliche',
                  before: '雾把码头吃掉了，连灯都只剩一团黄。',
                  after: '雾把整座码头吞掉了，连灯只剩一团昏黄。',
                  reason: '把泛化套话换成本场可见的具体画面',
                },
                {
                  id: 'edit-2',
                  category: 'weak-modifier',
                  before: '沈砚想要找到账本，却听见身后有人喊他。',
                  after: '沈砚想找账本，身后有人喊他。',
                  reason: '删掉冗词，保留目标与突发声音',
                },
              ],
              rejected: [],
              costCents: 4,
              before: summary,
              after: { ...summary, aiCliche: 0, signals: [] },
              text: textValue
                .replace(
                  '雾把码头吃掉了，连灯都只剩一团黄。',
                  '雾把整座码头吞掉了，连灯只剩一团昏黄。',
                )
                .replace('沈砚想要找到账本，却听见身后有人喊他。', '沈砚想找账本，身后有人喊他。'),
            }
          },
          applyHumanPolish: async (
            projectId: string,
            no: number,
            edits: Array<{ before: string; after: string }>,
          ) => {
            record('chapter.applyHumanPolish', projectId, no, edits)
            let textValue = chapter(projectId, no).text
            for (const edit of edits) textValue = textValue.replace(edit.before, edit.after)
            chapterTexts.set(`${projectId}:${no}`, textValue)
            if (edits.length > 0) pipelineStage = 'P5'
            return { applied: edits.length, rejected: [], text: textValue }
          },
          applyRevision: async (projectId: string, no: number, textValue: string) => {
            pipelineStage = 'P5'
            return {
              ...chapter(projectId, no),
              text: textValue,
              status: 'P5',
            }
          },
          revisions: async (projectId: string, no: number) => [
            {
              id: 'rev-2',
              kind: 'draft',
              actor: 'human:editor',
              createdAt: now,
              contentHash: 'hash-2',
              preview: chapter(projectId, no).text.slice(0, 40),
            },
            {
              id: 'rev-1',
              kind: 'draft',
              actor: 'agent:drafter',
              createdAt: now,
              contentHash: 'hash-1',
              preview: chapter(projectId, no).text.slice(0, 40),
            },
          ],
          revisionContent: async (projectId: string, no: number) => ({
            id: 'rev-2',
            kind: 'draft',
            actor: 'human:editor',
            createdAt: now,
            contentHash: 'hash-2',
            preview: chapter(projectId, no).text.slice(0, 40),
            content: chapter(projectId, no).text,
          }),
          restoreRevision: async (projectId: string, no: number) => chapter(projectId, no),
          compare: async (_projectId: string, no: number) => ({
            chapterNo: no,
            archivedAt: now,
            archivedRevisionId: 'rev-1',
            changedCharacters: 12,
            insertedCharacters: 12,
            deletedCharacters: 0,
            changedParagraphs: 1,
            hasArchivedVersion: true,
          }),
          issues: async () => [
            {
              code: 'R-P-01',
              severity: 'blocking',
              message: '章末钩子力度不足',
              gate: 'PG-05',
              anchor: { paragraph: 4, offsetFrom: 0, offsetTo: 6, quote: '账本最后一页' },
              exempt: false,
            },
            {
              code: 'R-F-06',
              severity: 'advisory',
              message: '段首空格',
              gate: 'PG-04',
              anchor: { paragraph: 0, offsetFrom: 0, offsetTo: 2, quote: '# 第4章' },
              exempt: true,
            },
            {
              code: 'R-X-01',
              severity: 'advisory',
              message: '网文平台禁词命中：赌博',
              gate: 'XG-webnovel-platform',
              exempt: false,
            },
            {
              code: 'R-C-03',
              severity: 'blocking',
              message: '锁定字段漂移：沈砚 · 左眼有疤',
              gate: 'PG-06',
              anchor: { paragraph: 2, offsetFrom: 0, offsetTo: 4, quote: '沈砚' },
              exempt: false,
            },
            {
              code: 'SEM-03',
              severity: 'advisory',
              message: '同一人物在同一时刻出现在两处',
              gate: 'PG-06',
              exempt: true,
            },
            {
              code: 'R-S-02',
              severity: 'advisory',
              message: '对话占比 46% 偏离 18%–28%',
              gate: 'PG-14',
              exempt: true,
            },
          ],
          exemptions: async () => [],
          exempt: async (_projectId: string, input: Record<string, unknown>) => ({
            id: 'exempt-1',
            projectId: project.id,
            chapterNo: 4,
            code: String(input.code),
            reason: String(input.reason),
            actor: 'human:author',
            createdAt: now,
          }),
          reviseRounds: async () => 1,
          revisionStats: async () => ({ manual: 1, auto: 0, total: 1 }),
          rejectSuggestion: async () => undefined,
          snapshot: async (_projectId: string, no: number, _revisionId: string, name: string) => ({
            name: `ch00${no}-${name}.md`,
            path: `/tmp/inkcube-demo/snapshots/ch00${no}-${name}.md`,
            createdAt: now,
          }),
          check: async () => {
            pipelineStage = 'P6'
            return {
              pass: true,
              blocking: [],
              advisory: [],
              evaluatedAt: now,
              rulepackVersion: '1.0.0',
            }
          },
          syncLedger: async () => {
            pipelineStage = 'P7'
            return {
              entities: 1,
              items: 1,
              foreshadows: 1,
              timeline: 1,
              factions: 1,
              powers: 1,
              addresses: 1,
              deltaPath: '/tmp/inkcube-demo/ledger/ch004.delta.yaml',
              costCents: 5,
              report: {
                pass: true,
                blocking: [],
                advisory: [],
                evaluatedAt: now,
                rulepackVersion: '1.0.0',
              },
            }
          },
          finalize: async () => {
            pipelineStage = 'done'
            return {
              receipt: {
                txid: 'tx-demo',
                idempotent: false,
                committedAt: now,
              },
              costCents: 5,
              report: {
                pass: true,
                blocking: [],
                advisory: [],
                evaluatedAt: now,
                rulepackVersion: '1.0.0',
              },
            }
          },
        },
        quality: {
          list: async (projectId: string) => {
            const target = projectOf(projectId)
            const archived = target.archivedChapters
            const base = target.id === secondProject.id ? 110 : 118
            return [1, 2, 3, 4, 5, 6].map((no) => ({
              chapterNo: no,
              title: no === 4 ? '雾里的第七码头' : `第${no}章`,
              status: no <= archived ? 'done' : no === 4 ? 'P4' : no === 5 ? 'P2' : 'idle',
              wordCount: no <= 4 ? 3000 + no * 10 : 0,
              score: no <= 4 ? base + no : null,
              blockingCount: no === 4 && target.id === project.id ? 1 : 0,
              modelScore: no <= 4 ? base + no : null,
              machineTotal: no <= 4 ? 26 : null,
              groupA: no <= 4 ? 72 : null,
              groupB: no <= 4 ? 38 : null,
              groupC: no <= 4 ? 14 : null,
              manualRounds: no === 4 ? 2 : no <= 3 ? 1 : 0,
              autoRounds: no === 4 ? 1 : no <= 3 ? 0 : 0,
              costCents: no <= 4 ? 9 + no * 7 : 0,
            }))
          },
          detail: async () => ({
            chapterNo: 4,
            total: 128,
            groupA: 72,
            groupB: 38,
            groupC: 14,
            machineTotal: 26,
            dimensions: scores,
            minScore: 120,
            pass: true,
            stale: false,
            subjectHash: 'fixture-review',
            reviewedAt: now,
            issueCount: 1,
            modelTotal: 126,
            blockingReasons: [],
          }),
          report: async () => '# 雾港档案 审稿报告\n',
        },
        outline: {
          list: async (projectId: string) => {
            const target = projectOf(projectId)
            const archived = target.archivedChapters
            const base = target.id === secondProject.id ? 110 : 118
            return [1, 2, 3, 4, 5, 6].map((no) => ({
              chapterNo: no,
              title:
                projectId === secondProject.id
                  ? `第${no}章 长夜`
                  : no === 4
                    ? '雾里的第七码头'
                    : `第${no}章`,
              status: no <= archived ? 'done' : no === 4 ? 'P4' : no === 5 ? 'P2' : 'idle',
              wordCount: no <= 4 ? 3120 + no : 0,
              score: no <= 4 ? base + no : null,
              beats: no <= 4 ? 6 : 0,
            }))
          },
          plan: async (projectId: string, no: number) => ({
            title:
              projectId === secondProject.id
                ? `第${no}章 长夜`
                : no === 4
                  ? '雾里的第七码头'
                  : `第${no}章`,
            pov: '沈砚',
            goal: projectId === secondProject.id ? '守住长夜账本' : '找到账本',
            obstacle: '管事阻拦',
            hook: '账本最后一页',
            beats: Array.from({ length: 6 }, (_, index) => ({
              goal: `目标${index + 1}`,
              obstacle: '阻力',
              turn: '转折',
            })),
            wordTarget: { min: 2600, max: 3400 },
          }),
          savePlan: async (projectId: string, no: number, plan: Record<string, unknown>) => {
            // 模拟 Electron IPC 的结构化克隆：Vue reactive Proxy 会在这里抛错。
            const snapshot = structuredClone(plan)
            record('outline.savePlan', projectId, no, snapshot)
          },
        },
        worldbook: {
          entities: async () => [
            {
              id: 'e1',
              kind: '人物',
              name: '沈砚',
              aliases: ['阿砚'],
              summary: '主角。前巡夜人，现替人跑码头。动机：查清妹妹失踪。',
              locked: '左眼有疤',
              firstChapter: 1,
              status: 'alive',
            },
            {
              id: 'e2',
              kind: '人物',
              name: '阿棠',
              aliases: [],
              summary: '码头引路人，说话总留半句。',
              locked: '旧船票编号 0713',
              firstChapter: 2,
              status: 'alive',
            },
            {
              id: 'e3',
              kind: '地点',
              name: '第七码头',
              aliases: ['老码头'],
              summary: '常年浓雾，东区入夜断电。',
              locked: '分东西两区',
              firstChapter: 1,
              status: 'active',
            },
            {
              id: 'e4',
              kind: '设定规则',
              name: '雾港潮汐规则',
              aliases: [],
              summary: '雾中视觉半径 < 5 米；违背触发 R-C-10。',
              locked: '雾中视觉半径 < 5 米',
              firstChapter: 1,
              status: 'active',
            },
          ],
          save: async (_projectId: string, entity: { id?: string }) => {
            record('worldbook.save', _projectId, entity)
            return { ...entity, id: entity.id ?? 'new' }
          },
          saveForeshadow: async (
            _projectId: string,
            input: {
              code: string
              title?: string
              state: string
              plantedChapter?: number
              plannedPayoff?: number | null
              paidChapter?: number | null
              weight?: number
            },
          ) => {
            record('worldbook.saveForeshadow', _projectId, input)
            return {
              id: `fs-${input.code}`,
              code: input.code,
              title: input.title ?? input.code,
              state: input.state,
              plantedChapter: input.plantedChapter ?? 1,
              plannedPayoff: input.plannedPayoff ?? null,
              paidChapter: input.paidChapter ?? null,
              weight: input.weight ?? 1,
            }
          },
          saveLedger: async (_projectId: string, input: Record<string, unknown>) => {
            record('worldbook.saveLedger', _projectId, input)
            return {}
          },
          reconcile: async (_projectId: string, chapter: number) => [
            {
              chapterNo: chapter,
              code: 'R-C-03',
              severity: 'blocking',
              message: '锁定字段漂移：沈砚.detail',
              quote: '左眼',
              diff: { type: 'locked_drift', entity: '沈砚', field: 'detail', expected: '左眼' },
            },
          ],
          involved: async () => [
            {
              id: 'e1',
              kind: '人物',
              name: '沈砚',
              aliases: ['阿砚'],
              summary: '主角',
              locked: '左眼有疤',
              firstChapter: 1,
              status: 'alive',
            },
            {
              id: 'e2',
              kind: '人物',
              name: '阿棠',
              aliases: [],
              summary: '码头引路人',
              locked: '旧船票编号 0713',
              firstChapter: 2,
              status: 'alive',
            },
          ],
          foreshadows: async () => [
            {
              code: 'FS-001',
              title: '账本名字',
              state: 'advanced',
              plantedChapter: 1,
              plannedPayoff: 2,
              paidChapter: null,
              weight: 1,
            },
            {
              code: 'FS-002',
              title: '阿棠船票',
              state: 'planted',
              plantedChapter: 2,
              plannedPayoff: 9,
              paidChapter: null,
              weight: 1,
            },
          ],
          ledger: async () => ({
            foreshadows: [
              {
                code: 'FS-001',
                title: '账本名字',
                state: 'advanced',
                plantedChapter: 1,
                plannedPayoff: 2,
                paidChapter: null,
                weight: 1,
              },
              {
                code: 'FS-002',
                title: '阿棠船票',
                state: 'planted',
                plantedChapter: 2,
                plannedPayoff: 9,
                paidChapter: null,
                weight: 1,
              },
            ],
            timeline: [
              {
                id: 'tl-1',
                chapterNo: 1,
                storyTime: '雾港夜-01',
                summary: '沈砚拿到账本',
                location: '第七码头',
                cast: ['沈砚', '阿棠'],
              },
            ],
            factions: [
              {
                id: 'fc-1',
                a: '沈砚',
                b: '老刁',
                relation: '敌对',
                since: 1,
                evidence: '码头对峙',
              },
            ],
            powers: [
              {
                id: 'pw-1',
                owner: '沈砚',
                name: '心眼',
                level: '一阶',
                cost: '记忆',
                limits: '每日一次',
                evidence: '看穿谎话',
              },
            ],
            items: [
              {
                id: 'it-1',
                name: '账本',
                owner: '沈砚',
                state: 'holding',
                chapterNo: 3,
                evidence: '最后一页',
              },
            ],
            addresses: [
              {
                id: 'ad-1',
                from: '阿棠',
                to: '沈砚',
                term: '砚哥',
                context: '私下',
                evidence: '雾里相认',
              },
            ],
            taboos: [
              { id: 'tb-1', scope: 'world', rule: '雾中不得点燃明火', penalty: '触发巡夜人追捕' },
            ],
          }),
        },
        trace: {
          runs: async () => traceRuns,
          events: async (_projectId: string, runId: string) => traceEvents[runId] ?? [],
          detail: async (_projectId: string, runId: string) => traceDetail(runId),
          replay: async (...args: unknown[]) => {
            record('trace.replay', ...args)
            return 'run-replay'
          },
          fork: async (...args: unknown[]) => {
            record('trace.fork', ...args)
            return 'run-fork'
          },
          report: async () => '# Run 报告\n',
          verify: async () => ({ trace: true, sequence: true, transaction: true }),
        },
        plugins: {
          list: async () => plugins,
          toggle: async (id: string) => {
            const plugin = plugins.find((entry) => entry.id === id)
            if (!plugin) return
            plugin.enabled = !plugin.enabled
            plugin.status = plugin.enabled ? 'active' : 'disabled'
          },
          install: async () => plugins,
          market: async () => market,
          installMarket: async (id: string) => {
            record('plugins.installMarket', id)
            return plugins
          },
          uninstall: async (id: string) => plugins.filter((plugin) => plugin.id !== id),
          reload: async (id: string) => {
            const plugin = plugins.find((entry) => entry.id === id)
            if (plugin) {
              plugin.enabled = true
              plugin.status = 'active'
            }
            return plugins
          },
          audit: async (id: string) => [
            { at: now, action: 'install', pluginId: id, detail: 'v0.2.0' },
            { at: now, action: 'enable', pluginId: id },
            { at: now, action: 'reload', pluginId: id, detail: '运行时已重新装载' },
          ],
          runtime: async () => ({
            plugins: [
              {
                id: 'ink-plugin-gatepack-webnovel',
                version: '0.2.0',
                status: plugins.find((plugin) => plugin.id === 'ink-plugin-gatepack-webnovel')
                  ?.status,
                kinds: ['gate', 'rulepack', 'ui'],
              },
              {
                id: 'ink-plugin-agent-continuity',
                version: '0.2.0',
                status: plugins.find((plugin) => plugin.id === 'ink-plugin-agent-continuity')
                  ?.status,
                kinds: ['agent', 'ui'],
              },
              {
                id: 'ink-plugin-style-cold-suspense',
                version: '0.2.0',
                status: plugins.find((plugin) => plugin.id === 'ink-plugin-style-cold-suspense')
                  ?.status,
                kinds: ['rulepack', 'theme'],
              },
            ],
            contributions: { tools: 0, agents: 1, gates: 1, stages: 0, ui: 7 },
            details: {
              tools: [],
              agents: [
                {
                  id: 'continuity',
                  title: '连续性审计',
                  pluginId: 'ink-plugin-agent-continuity',
                },
              ],
              gates: [
                {
                  id: 'XG-webnovel-platform',
                  title: '网文平台合规附加检查',
                  pluginId: 'ink-plugin-gatepack-webnovel',
                },
              ],
              stages: [],
            },
            devMode: false,
          }),
          contributions: async () => [
            ...(gatepackEnabled()
              ? [
                  {
                    pluginId: 'ink-plugin-gatepack-webnovel',
                    slot: 'quality.column',
                    id: 'gatepack-quality',
                    title: '禁词与平台合规',
                  },
                  {
                    pluginId: 'ink-plugin-gatepack-webnovel',
                    slot: 'stage.views',
                    id: 'webnovel-compliance-view',
                    title: '平台合规',
                    description:
                      '查看 R-X-01..09 的逐章命中、目标平台范围、P3/P5 适用范围与质量台入口。',
                    kind: 'page',
                    data: {
                      panel: 'platform-compliance',
                      gate: 'XG-webnovel-platform',
                      appliesTo: 'P3 / P5',
                      severity: 'advisory',
                      platforms: 'fanqie、qidian、qimao、jinjiang',
                      extraWords: 0,
                      configSource: 'manifest',
                    },
                  },
                ]
              : []),
            ...(continuityEnabled()
              ? [
                  {
                    pluginId: 'ink-plugin-agent-continuity',
                    slot: 'manuscript.right.tab',
                    id: 'continuity-auditor',
                    title: '连续性审计',
                    description: 'P6 语义与账本审计入口。',
                    kind: 'panel',
                    data: { panel: 'continuity-audit', agent: 'continuity', stage: 'P6' },
                  },
                  {
                    pluginId: 'ink-plugin-agent-continuity',
                    slot: 'stage.views',
                    id: 'continuity-audit-view',
                    title: '连续性审计',
                    description: '按章查看 R-C-01..12 与 SEM-01..05 命中、锁定设定和账本风险。',
                    kind: 'page',
                    data: {
                      panel: 'continuity-audit',
                      agent: 'continuity',
                      stage: 'P6',
                      semantic: 'SEM-01..05',
                      maxCallsPerChapter: 10,
                    },
                  },
                ]
              : []),
            ...stylePluginDefs.flatMap((definition) => [
              {
                pluginId: `ink-plugin-style-${definition.id}`,
                slot: 'quality.column',
                id: `${definition.id}-style`,
                title: '风格偏差',
                description: `${definition.view} 8 项风格指标。`,
                kind: 'badge',
                data: { stylePack: definition.id, tolerance: 2 },
              },
              {
                pluginId: `ink-plugin-style-${definition.id}`,
                slot: 'stage.views',
                id: `${definition.id}-style-view`,
                title: definition.view,
                description: '查看 R-S-01..08 的逐章偏差与运行时风格目标区间。',
                kind: 'page',
                data: { panel: 'style-profile', stylePack: definition.id, tolerance: 2 },
              },
              {
                pluginId: `ink-plugin-style-${definition.id}`,
                slot: 'theme.tokens',
                id: `${definition.id}-theme`,
                title: `${definition.view}主题`,
                description: '风格包主题令牌。',
                kind: 'theme',
                data: { stylePack: definition.id },
                tokens: {
                  '--ink-accent':
                    definition.id === 'cold-suspense'
                      ? '#C8A15A'
                      : definition.id === 'hot-xuanhuan'
                        ? '#D97A3A'
                        : definition.id === 'sweet-romance'
                          ? '#D98AA6'
                          : '#B08A4F',
                  '--ink-accent-2':
                    definition.id === 'cold-suspense'
                      ? '#6E8FA8'
                      : definition.id === 'sci-fi-hard'
                        ? '#7A8CFF'
                        : '#7C9A8A',
                },
              },
            ]),
          ],
        },
        pipeline: {
          onProgress: (listener: (event: unknown) => void) => {
            ;(window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline =
              listener
            return () => undefined
          },
          status: async () => ({
            projectId: project.id,
            chapterNo: 4,
            stage: pipelineStage,
            score: 118,
            blockingCount: 0,
            updatedAt: now,
          }),
          brief: async (_projectId: string, stage: string) => ({
            stage,
            role: 'drafter',
            objective: `${stage} 任务书`,
            digest: 'sha256:demo',
            rulepackVersion: '1.0.0',
            stylePack: project.stylePack,
          }),
          submit: async () => ({
            pass: true,
            blocking: [],
            advisory: [],
            evaluatedAt: now,
            rulepackVersion: '1.0.0',
          }),
          archive: async () => {
            pipelineStage = 'done'
            return { txid: 'tx', idempotent: false, committedAt: now }
          },
          transition: async (_projectId: string, _chapterNo: number, to: string) => {
            pipelineStage = to
            return { stage: to, updatedAt: now }
          },
          rollback: async () => undefined,
        },
        run: {
          cancel: async (runId: string) => {
            const state = window as unknown as { __cancelledRuns?: string[] }
            state.__cancelledRuns = [...(state.__cancelledRuns ?? []), runId]
          },
          replay: async () => 'run',
        },
        events: { subscribe: async () => ({ events: [] }) },
        fs: {
          pickDirectory: async () => '/tmp/inkcube-demo',
          pickFile: async () => '/tmp/inkcube-demo/import.txt',
          reveal: async () => undefined,
        },
        materials: {
          inspect: async (files: Array<{ name: string; data: Uint8Array }>) => {
            record(
              'materials.inspect',
              files.map((file) => file.name),
            )
            return files.map((file) => {
              const token = `material-${calls.length}-${file.name}`
              const text = new TextDecoder().decode(file.data)
              return {
                token,
                name: file.name,
                kind: /设定|人物|世界/u.test(file.name) ? 'setting' : 'outline',
                format: file.name.endsWith('.md') ? 'markdown' : 'text',
                bytes: file.data.byteLength,
                chars: [...text.replace(/\s/gu, '')].length,
                tokens: [...text].length,
                digest: `sha256:${token}`,
                preview: text.slice(0, 80),
              }
            })
          },
          save: async (projectId: string, files: Array<{ token: string }>, replace?: boolean) => {
            record('materials.save', projectId, files, replace)
            const saved = files.map((file, index) => ({
              id: `mat-${String(index + 1).padStart(3, '0')}`,
              name: `素材-${index + 1}.md`,
              kind: 'outline',
              format: 'markdown',
              chars: 100,
              tokens: 100,
              digest: file.token,
              importedAt: now,
              preview: '测试素材',
            }))
            if (replace) savedMaterials.splice(0)
            savedMaterials.push(...saved)
            return {
              files: saved,
              totalChars: savedMaterials.reduce((sum, item) => sum + Number(item.chars ?? 0), 0),
              totalTokens: savedMaterials.reduce((sum, item) => sum + Number(item.tokens ?? 0), 0),
            }
          },
          list: async () => savedMaterials,
          discard: async () => undefined,
        },
        import: {
          preview: async () => ({
            filePath: '/tmp/inkcube-demo/import.txt',
            chapters: [
              { title: '第一章 雾', content: '雾里有人。', startLine: 1, chars: 6 },
              { title: '第二章 灯', content: '灯灭了。', startLine: 4, chars: 5 },
            ],
          }),
          commit: async (projectId: string, input: Record<string, unknown>) => {
            // 模拟 Electron IPC 的结构化克隆：reactive chapters 会在这里抛错。
            structuredClone(input)
            return [chapter(projectId, 1), chapter(projectId, 2)]
          },
        },
        export: {
          project: async (
            _projectId: string,
            request: { format: string; includeToc?: boolean },
          ) => {
            record('export.project', _projectId, request)
            const extension = request.format === 'bundle' ? 'inkproject' : request.format
            return {
              path: `/tmp/inkcube-demo/exports/book.${extension}`,
              bytes: 1024,
              format: request.format,
              submissionReport:
                request.format === 'submission'
                  ? {
                      checks: [
                        {
                          id: 'SC-01',
                          name: '书名与标签',
                          source: 'hybrid',
                          weight: 2,
                          passed: true,
                          note: '书名 4 字，标签 3 个',
                        },
                      ],
                      weightedScore: 19,
                      maxScore: 19,
                      passed: true,
                      machinePassed: true,
                      missing: [],
                    }
                  : undefined,
            }
          },
        },
        cost: {
          summary: async () => ({
            projectCents: 126,
            todayCents: 42,
            totalCents: 126,
            tokensIn: 120000,
            tokensOut: 48000,
            chapterUsage: [{ chapterNo: 4, costCents: 42, tokensIn: 40000, tokensOut: 16000 }],
            budgetCents: 3000,
          }),
        },
        settings: {
          get: async () => ({ ...appSettingsState }),
          save: async (settings: typeof appSettingsState) => {
            Object.assign(appSettingsState, settings)
            record('settings.save', settings)
            return { ...appSettingsState }
          },
        },
        nightRun: {
          start: async (_projectId: string, request: { chapters: number }) => {
            record('nightRun.start', request)
            if (nightRunPauseAtCheckpoint) {
              nightRunPauseAtCheckpoint = false
              nightRunResumeMode = true
              checkpointPending = true
              checkpointChapterNo = 4
              return {
                chapters: request.chapters,
                completed: 1,
                skipped: 0,
                paused: true,
                pauseReason: 'checkpoint',
                costCents: 7,
                records: [
                  {
                    chapterNo: 4,
                    score: 128,
                    words: 3000,
                    rejected: 0,
                    costCents: 7,
                    status: 'done',
                  },
                ],
              }
            }
            if (nightRunResumeMode) {
              nightRunResumeMode = false
              checkpointPending = true
              checkpointChapterNo = 4 + Math.max(1, request.chapters)
              const completed = Math.max(1, request.chapters)
              return {
                chapters: request.chapters,
                completed,
                skipped: 0,
                paused: true,
                pauseReason: 'checkpoint',
                costCents: 7 * completed,
                records: Array.from({ length: completed }, (_, index) => ({
                  chapterNo: 5 + index,
                  score: 128,
                  words: 3000,
                  rejected: 0,
                  costCents: 7,
                  status: 'done' as const,
                })),
              }
            }
            return {
              chapters: 1,
              completed: 1,
              skipped: 0,
              paused: false,
              costCents: 7,
              records: [
                {
                  chapterNo: 4,
                  score: 128,
                  words: 3000,
                  rejected: 0,
                  costCents: 7,
                  status: 'done' as const,
                },
              ],
            }
          },
          onProgress: () => () => undefined,
        },
        checkpoint: {
          status: async () => ({
            enabled: true,
            every: 10,
            pending: checkpointPending,
            chapterNo: checkpointChapterNo,
            archivedChapters: 3,
            createdAt: now,
          }),
          pass: async (projectId: string) => {
            checkpointPending = false
            const emit = (window as unknown as { __emitDataChanged?: (event: unknown) => void })
              .__emitDataChanged
            emit?.({
              channel: 'ink:checkpoint:pass',
              scopes: ['checkpoint', 'project'],
              projectId,
              at: now,
            })
            return {
              enabled: true,
              every: 10,
              pending: false,
              chapterNo: checkpointChapterNo,
              archivedChapters: 3,
              createdAt: now,
              passedAt: now,
            }
          },
          sample: async () => ({
            chapterNo: checkpointChapterNo,
            title: `第${checkpointChapterNo}章 雾`,
            status: 'done',
            score: 128,
            wordCount: 3000,
            summary: {
              主线推进: '沈砚拿到账本',
              钩子: '最后一页写着自己的名字',
              cast: ['沈砚', '阿棠'],
              风险: { 等级: '低', 说明: '门控通过' },
            },
            handoff: {
              nextChapter: checkpointChapterNo + 1,
              openThreads: ['账本名字', { 线索: '船票去向', 优先级: '高' }],
              notes: '继续追查',
              meta: { pov: '沈砚', strict: false },
            },
            entities: 4,
            foreshadows: 2,
            timeline: 3,
            items: 1,
            gate: { pass: true, blocking: 0, advisory: 1 },
          }),
          settings: async () => ({ enabled: true, every: 10 }),
          saveSettings: async (_projectId: string, settings: { enabled: boolean; every: number }) =>
            settings,
        },
        blueprint: {
          generate: async () => {
            blueprintExists = true
            blueprintPending = true
            return {
              chapters: 10,
              entities: 8,
              volumes: 3,
              costCents: 21,
              blueprintPath: '/tmp/inkcube-demo/outline/blueprint.yaml',
              logline: '一个巡夜人在账本最后一页看见自己的名字。',
            }
          },
          onProgress: () => () => undefined,
          gate: async () => ({
            exists: blueprintExists,
            pending: blueprintPending,
            digest: 'sha256:blueprint-demo',
          }),
          confirm: async () => {
            blueprintExists = true
            blueprintPending = false
            return {
              exists: true,
              pending: false,
              digest: 'sha256:blueprint-demo',
              acceptedAt: now,
            }
          },
          detail: async () => ({
            schema: 'inkcube/blueprint@1',
            logline: '一个巡夜人在账本最后一页看见自己的名字。',
            themes: ['记忆'],
            worldRules: [{ title: '雾港潮汐', detail: '雾中视觉半径不超过 5 米。' }],
            factions: [],
            characters: [{ name: '沈砚', role: '主角', motivation: '查妹妹' }],
            volumes: [{ title: '第一卷', chapters: 10, arc: '开局' }],
            foreshadows: [],
          }),
          save: async (_projectId: string, document: unknown) => {
            blueprintExists = true
            blueprintPending = true
            return document
          },
        },
        secrets: {
          status: async () => ({ configured: true, tail: '4f2a' }),
          save: async () => ({ configured: true, tail: '4f2a' }),
          clear: async () => undefined,
        },
        llm: {
          status: async () => ({
            provider: 'deepseek',
            baseUrl: 'https://api.deepseek.com',
            apiVersion: '2026-10-21',
            openaiMode: 'chat',
            opencodeFamily: 'openai',
            models: { drafter: 'deepseek-flash', reviewer: 'deepseek-v4-pro' },
            stream: false,
            thinking: {
              mode: 'auto',
              effort: 'default',
              budgetTokens: null,
              display: 'summarized',
            },
            auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
            headers: {},
            request: {
              timeoutMs: 2700000,
              catalogTimeoutMs: 30000,
              maxRetries: 2,
              retryDelayMs: 800,
            },
            modelOverrides: [],
            configured: true,
            keyTail: '4f2a',
          }),
          save: async (request: Record<string, unknown>) => ({
            ...request,
            configured: true,
            keyTail: '4f2a',
          }),
          test: async (request?: { models?: { drafter?: string } }) => ({
            ok: true,
            models: ['deepseek-flash'],
            catalogOk: true,
            catalogLatencyMs: 12,
            completionOk: true,
            completionLatencyMs: 34,
            completionText: '可用',
            streamOk: true,
            streamLatencyMs: 41,
            latencyMs: 87,
            model: request?.models?.drafter ?? 'deepseek-flash',
          }),
          capabilities: async () => ({
            source: 'config',
            defaults: { drafter: 'deepseek-flash', reviewer: 'deepseek-v4-pro' },
            models: [
              {
                id: 'deepseek-flash',
                context: 1000000,
                maxOutput: 16000,
                supportsTools: true,
                supportsJson: true,
                supportsThinking: true,
                price: { inputPerMTok: 0.7, outputPerMTok: 2.8, cacheHitPerMTok: 0.14 },
              },
            ],
          }),
          probe: async () => ({
            source: 'probe',
            probedAt: now,
            defaults: { drafter: 'deepseek-flash' },
            models: [
              {
                id: 'deepseek-flash',
                context: 1000000,
                maxOutput: 16000,
                supportsTools: true,
                supportsJson: true,
                supportsThinking: true,
                price: { inputPerMTok: 0.7, outputPerMTok: 2.8, cacheHitPerMTok: 0.14 },
              },
            ],
          }),
        },
        data: {
          backup: async (projectId: string) => {
            record('data.backup', projectId)
            return '/tmp/inkcube-demo/backups/inkcube.db'
          },
          maintain: async (projectId: string) => {
            record('data.maintain', projectId)
            return {
              integrity: 'ok',
              foreignKeys: 'ok',
              tables: 26,
              sizeBytes: 4096,
              durationMs: 12,
            }
          },
          exportAll: async () => '/tmp/inkcube-data.zip',
          openDirectory: async () => undefined,
          diagnostic: async (projectId?: string) => {
            record('data.diagnostic', projectId)
            return '/tmp/inkcube-diagnostic.zip'
          },
        },
        search: {
          query: async () => [
            {
              source: 'chapters',
              title: '第4章 雾里的第七码头',
              path: 'chapters/chapter-004.md',
              snippet: '…雾把码头吃掉了，连灯都只剩一团黄。…',
              score: 109,
            },
            {
              source: 'outline',
              title: '卷结构',
              path: 'outline/volume-01.yaml',
              snippet: '…第七码头与账本线索…',
              score: 48,
            },
          ],
        },
      }
    })
    await use(page)
  },
})

export { expect }
