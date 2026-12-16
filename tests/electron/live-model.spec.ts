import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'

const DRAFT = `# 第1章 雾港来客

雾把码头吃掉了，连灯都只剩一团黄。

沈砚想要找到账本，却听见身后有人喊他。

阿棠从雾里走出来，把一张旧船票塞进他手里。

目标一：混入码头。

目标二：找到账本。

目标三：与管事对峙。

目标四：拿到账本。

……

目标五：离开雾港。

管事老刁拦住了路，沈砚必须做出选择。

沈砚向前一步，雾更浓了。

他听见铁链拖过石板的声音。

账本最后一页写着他自己的名字。

他忽然明白，这本账不是记货的。
`

interface ChatPayload {
  messages?: Array<{ role: string; content: string }>
}

function replyFor(system: string): string {
  if (system.includes('章卡策划')) {
    return JSON.stringify({
      title: '雾港来客',
      pov: '沈砚',
      goal: '找到账本',
      obstacle: '管事阻拦',
      beats: [
        { goal: '目标一', obstacle: '盘查', turn: '掩护' },
        { goal: '目标二', obstacle: '管事', turn: '引开' },
        { goal: '目标三', obstacle: '对峙', turn: '断电' },
        { goal: '目标四', obstacle: '账本', turn: '拿到' },
        { goal: '目标五', obstacle: '雾', turn: '离开' },
      ],
      hook: '账本最后一页写着他自己的名字。',
      wordTarget: { min: 100, max: 1000 },
    })
  }
  if (system.includes('评审官')) {
    return JSON.stringify({
      scores: {
        'R-W-01': 15,
        'R-W-02': 15,
        'R-W-03': 15,
        'R-W-04': 15,
        'R-W-05': 15,
        'R-W-06': 15,
        'R-W-07': 10,
        'R-W-08': 8,
        'R-W-09': 10,
        'R-W-10': 6,
        'R-W-11': 6,
        'R-W-12': 5,
        'R-W-13': 6,
        'R-W-14': 5,
        'R-W-15': 4,
      },
      issues: [],
      proofs: [
        { kind: 'opening', quote: '雾把码头吃掉了，连灯都只剩一团黄。' },
        { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
        { kind: 'ending', quote: '账本最后一页写着他自己的名字。' },
      ],
      styleReview: {
        verdict: 'aligned',
        summary: '冷硬悬疑风格贴合：短句、物证与试探性对话保持克制。',
      },
    })
  }
  if (system.includes('连续性审稿员')) {
    return JSON.stringify({
      semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
        id,
        pass: true,
        note: '',
        quote: '雾把码头吃掉了，连灯都只剩一团黄。',
      })),
    })
  }
  if (system.includes('人味编辑')) {
    return JSON.stringify({
      edits: [
        {
          category: 'ai-cliche',
          before: '他心中涌起一股难以言喻的情绪。',
          after: '他攥着筷子的手停在半空。',
          reason: '把空泛情绪落到具体动作上',
        },
        {
          category: 'weak-modifier',
          before: '门外脚步声停了。',
          after: '门外脚步停住。',
          reason: '压缩冗词，保留声音信息',
        },
      ],
    })
  }
  if (system.includes('账本整理员')) return JSON.stringify({ delta: [] })
  if (system.includes('归档整理员')) {
    return JSON.stringify({
      summary: {
        主线推进: '沈砚拿到账本',
        场景: '雾港码头',
        cast: ['沈砚', '阿棠'],
        道具变动: '账本出现',
        时间跨度: '一夜',
        伏笔动作: '名字首次出现',
        情绪曲线: '紧张',
        钩子: '账本最后一页写着他自己的名字。',
        风险: '老刁追来',
        下章接口: '沈砚离开码头',
      },
      handoff: { nextChapter: 2, openThreads: ['账本名字'], notes: '继续追查' },
    })
  }
  return DRAFT
}

test('真实 IPC 主链：本地兼容模型完成 P0–P9 生成归档', async () => {
  let calls = 0
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url?.endsWith('/models')) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [{ id: 'fake-model' }] }))
      return
    }
    if (request.method !== 'POST') {
      response.writeHead(404)
      response.end()
      return
    }
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      calls += 1
      const payload = JSON.parse(body) as ChatPayload & { stream?: boolean }
      const system = payload.messages?.find((message) => message.role === 'system')?.content ?? ''
      const content = replyFor(system)
      if (payload.stream === true) {
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
        for (const chunk of content.match(/[\s\S]{1,24}/gu) ?? [content]) {
          response.write(
            `data: ${JSON.stringify({ choices: [{ delta: { content: chunk }, finish_reason: null }] })}\n\n`,
          )
        }
        response.write(
          `data: ${JSON.stringify({
            choices: [{ delta: {}, finish_reason: 'stop' }],
            usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 },
          })}\n\n`,
        )
        response.end('data: [DONE]\n\n')
        return
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          choices: [{ message: { content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 },
        }),
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-live-main-'))
  const rootPath = join(userData, 'book')
  const app = await electron.launch({
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userData}`,
      join(process.cwd(), 'tests/electron/wrapper'),
    ],
    chromiumSandbox: false,
    env: {
      ...process.env,
      INKCUBE_USER_DATA: userData,
      INKCUBE_DISABLE_SAFE_STORAGE: '1',
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    await page.waitForSelector('.app-shell')
    const result = await page.evaluate(
      async ({ baseUrl, projectRoot }) => {
        const ink = (
          globalThis as unknown as {
            ink: {
              project: {
                create(input: unknown): Promise<{ id: string }>
                confirmStyle(id: string): Promise<unknown>
              }
              llm: { save(request: unknown): Promise<unknown> }
              model: {
                onActivity(
                  listener: (activity: {
                    kind: string
                    active: boolean
                    stage?: string
                    textChars: number
                    reasoningChars: number
                    textTail?: string
                  }) => void,
                ): () => void
              }
              sync: {
                onChanged(
                  listener: (event: {
                    channel: string
                    scopes: string[]
                    projectId?: string
                    chapterNo?: number
                  }) => void,
                ): () => void
              }
              chapter: {
                generate(
                  projectId: string,
                  chapterNo: number,
                  request: unknown,
                ): Promise<{
                  archived: boolean
                  score: number
                  status: string
                }>
                issues(projectId: string, chapterNo: number): Promise<unknown[]>
                generation(
                  projectId: string,
                  chapterNo: number,
                ): Promise<{
                  running: boolean
                  attempts: unknown[]
                  stopReason: string | null
                  log: string[]
                } | null>
              }
              pipeline: {
                status(projectId: string, chapterNo: number): Promise<{ stage: string }>
                onProgress(
                  listener: (event: {
                    stage: string
                    status: string
                    message?: string
                    attempt?: number
                  }) => void,
                ): () => void
              }
              cost: { summary(projectId: string): Promise<{ projectCents: number }> }
              trace: { runs(projectId: string): Promise<unknown[]> }
              quality: {
                list(projectId: string): Promise<Array<{ status: string; score: number | null }>>
                detail(projectId: string, chapterNo: number): Promise<{ total: number } | null>
              }
            }
          }
        ).ink
        const project = await ink.project.create({
          title: '实时主链验证',
          genre: '悬疑',
          platform: 'fanqie',
          stylePack: 'cold-suspense',
          totalChapters: 5,
          wordsMin: 100,
          wordsMax: 1000,
          budgetCents: 1000,
          rootPath: projectRoot,
        })
        await ink.project.confirmStyle(project.id)
        await ink.llm.save({
          provider: 'openai',
          baseUrl,
          apiVersion: '2026-10-21',
          openaiMode: 'chat',
          opencodeFamily: 'openai',
          models: { drafter: 'fake-model', reviewer: 'fake-model' },
          maxTokensField: 'max_tokens',
          stream: true,
          thinking: {
            mode: 'auto',
            effort: 'default',
            budgetTokens: null,
            display: 'summarized',
          },
          limits: { drafter: null, reviewer: null },
          apiKey: 'sk-local-fake-12345678',
        })
        const activities: Array<{
          kind: string
          active: boolean
          stage?: string
          textChars: number
          reasoningChars: number
          textTail?: string
        }> = []
        const changes: Array<{
          channel: string
          scopes: string[]
          projectId?: string
          chapterNo?: number
        }> = []
        const stages: Array<{ stage: string; status: string; message?: string; attempt?: number }> =
          []
        const unsubscribeActivity = ink.model.onActivity((activity) => {
          activities.push(activity)
        })
        const unsubscribeSync = ink.sync.onChanged((event) => {
          changes.push(event)
        })
        const unsubscribeStages = ink.pipeline.onProgress((event) => {
          stages.push(event)
        })
        const report = await ink.chapter.generate(project.id, 1, {
          minScore: 90,
          autoRevise: false,
        })
        await new Promise((resolve) => setTimeout(resolve, 350))
        unsubscribeActivity()
        unsubscribeSync()
        unsubscribeStages()
        return {
          projectId: project.id,
          report,
          activities,
          changes,
          stages,
          status: await ink.pipeline.status(project.id, 1),
          cost: await ink.cost.summary(project.id),
          runs: await ink.trace.runs(project.id),
          quality: await ink.quality.list(project.id),
          detail: await ink.quality.detail(project.id, 1),
          issues: await ink.chapter.issues(project.id, 1),
          generation: await ink.chapter.generation(project.id, 1),
        }
      },
      { baseUrl: `http://127.0.0.1:${port}/v1`, projectRoot: rootPath },
    )
    expect(calls).toBeGreaterThanOrEqual(6)
    expect(result.report.archived).toBe(true)
    expect(result.report.status).toBe('done')
    expect(result.report.score).toBeGreaterThanOrEqual(90)
    expect(result.status.stage).toBe('done')
    expect(result.cost.projectCents).toBeGreaterThan(0)
    expect(result.runs.length).toBeGreaterThanOrEqual(6)
    expect(result.quality[0]?.status).toBe('done')
    expect(result.detail?.total).toBeGreaterThanOrEqual(90)
    expect(
      result.issues.every((issue) => (issue as { severity?: string }).severity !== 'blocking'),
    ).toBe(true)
    expect(result.generation?.running).toBe(false)
    expect(result.generation?.attempts.length).toBeGreaterThanOrEqual(1)
    expect(result.generation?.stopReason).toBe('archived')
    // 模型活动必须真的从主进程流到渲染层：有阶段、有正文增量、有结束。
    expect(result.activities.some((activity) => activity.kind === 'stage')).toBe(true)
    expect(result.activities.some((activity) => activity.stage?.includes('撰写正文'))).toBe(true)
    const finished = result.activities.filter((activity) => activity.kind === 'done')
    expect(finished.length).toBeGreaterThanOrEqual(1)
    expect(finished.at(-1)?.active).toBe(false)
    expect(finished.at(-1)?.textChars ?? 0).toBeGreaterThan(100)
    expect(finished.at(-1)?.textTail?.length ?? 0).toBeGreaterThan(0)

    // P0–P9 结构化事件必须真实经过 IPC；数据变更也必须广播到渲染层。
    const passedStages = new Set(
      result.stages.filter((event) => event.status === 'passed').map((event) => event.stage),
    )
    expect([...passedStages]).toEqual(
      expect.arrayContaining(['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']),
    )
    expect(result.stages.some((event) => event.status === 'running')).toBe(true)
    expect(result.changes.some((event) => event.scopes.includes('cost'))).toBe(true)
    expect(result.changes.some((event) => event.scopes.includes('project'))).toBe(true)
    expect(
      result.changes.some(
        (event) => event.channel === 'ink:chapter:generate' && event.projectId === result.projectId,
      ),
    ).toBe(true)

    // 页面切换后自动修订记录必须从主进程快照恢复，而不是只剩空面板标题。
    await page.evaluate((projectId) => {
      location.hash = `#/p/${projectId}/trace`
    }, result.projectId)
    await page.waitForFunction(() => location.hash.includes('/trace'))
    await page.evaluate((projectId) => {
      location.hash = `#/p/${projectId}/manuscript/1`
    }, result.projectId)
    await page.waitForSelector('.generation-attempts', { timeout: 30_000 })
    await expect(page.locator('.generation-attempts')).toContainText('自动修订记录')
  } finally {
    try {
      await app.close()
    } finally {
      server.close()
      rmSync(userData, { recursive: true, force: true })
    }
  }
})

test('真实 IPC 主链：非流式设置不会被 onDelta 静默改成 SSE', async () => {
  const streams: boolean[] = []
  const server = createServer((request, response) => {
    if (request.method !== 'POST') {
      response.writeHead(404)
      response.end()
      return
    }
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const payload = JSON.parse(body) as ChatPayload & { stream?: boolean }
      streams.push(payload.stream === true)
      const system = payload.messages?.find((message) => message.role === 'system')?.content ?? ''
      const content = replyFor(system)
      if (payload.stream === true) {
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.write(
          `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 } })}\n\n`,
        )
        response.end('data: [DONE]\n\n')
        return
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          choices: [{ message: { content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 },
        }),
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-live-nonstream-'))
  const rootPath = join(userData, 'book')
  const app = await electron.launch({
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userData}`,
      join(process.cwd(), 'tests/electron/wrapper'),
    ],
    chromiumSandbox: false,
    env: {
      ...process.env,
      INKCUBE_USER_DATA: userData,
      INKCUBE_DISABLE_SAFE_STORAGE: '1',
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    await page.waitForSelector('.app-shell')
    const result = await page.evaluate(
      async ({ baseUrl, projectRoot }) => {
        const ink = (
          globalThis as unknown as {
            ink: {
              project: {
                create(input: unknown): Promise<{ id: string }>
                confirmStyle(id: string): Promise<unknown>
              }
              llm: { save(request: unknown): Promise<unknown> }
              chapter: {
                generate(
                  projectId: string,
                  chapterNo: number,
                  request: unknown,
                ): Promise<{ archived: boolean; score: number }>
              }
              pipeline: { status(projectId: string, chapterNo: number): Promise<{ stage: string }> }
              cost: { summary(projectId: string): Promise<{ projectCents: number }> }
            }
          }
        ).ink
        const project = await ink.project.create({
          title: '非流式主链',
          genre: '悬疑',
          platform: 'fanqie',
          stylePack: 'cold-suspense',
          totalChapters: 3,
          wordsMin: 100,
          wordsMax: 1000,
          budgetCents: 1000,
          rootPath: projectRoot,
        })
        await ink.project.confirmStyle(project.id)
        await ink.llm.save({
          provider: 'openai',
          baseUrl,
          apiVersion: '2026-10-21',
          openaiMode: 'chat',
          opencodeFamily: 'openai',
          models: { drafter: 'fake-model', reviewer: 'fake-model' },
          maxTokensField: 'max_tokens',
          stream: false,
          thinking: {
            mode: 'off',
            effort: 'none',
            budgetTokens: null,
            display: 'summarized',
          },
          limits: { drafter: null, reviewer: null },
          apiKey: 'sk-local-fake-12345678',
        })
        const report = await ink.chapter.generate(project.id, 1, {
          minScore: 90,
          autoRevise: false,
        })
        return {
          report,
          status: await ink.pipeline.status(project.id, 1),
          cost: await ink.cost.summary(project.id),
        }
      },
      { baseUrl: `http://127.0.0.1:${port}/v1`, projectRoot: rootPath },
    )
    expect(result.report.archived).toBe(true)
    expect(result.status.stage).toBe('done')
    expect(result.cost.projectCents).toBeGreaterThan(0)
    expect(streams.length).toBeGreaterThanOrEqual(5)
    expect(streams.every((value) => value === false)).toBe(true)
  } finally {
    try {
      await app.close()
    } finally {
      server.close()
      rmSync(userData, { recursive: true, force: true })
    }
  }
})

test('真实 IPC 主链：去 AI 味精修生成、选择性应用与 stale 校验', async () => {
  let calls = 0
  let requestSystem = ''
  const server = createServer((request, response) => {
    if (request.method !== 'POST') {
      response.writeHead(404)
      response.end()
      return
    }
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      calls += 1
      const payload = JSON.parse(body) as ChatPayload
      requestSystem = payload.messages?.find((message) => message.role === 'system')?.content ?? ''
      const content = replyFor(requestSystem)
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          choices: [{ message: { content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 },
        }),
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-live-polish-'))
  const rootPath = join(userData, 'book')
  const draft = [
    '# 第1章 雾',
    '',
    '他心中涌起一股难以言喻的情绪。',
    '',
    '门外脚步声停了。',
    '',
  ].join('\n')
  const app = await electron.launch({
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userData}`,
      join(process.cwd(), 'tests/electron/wrapper'),
    ],
    chromiumSandbox: false,
    env: {
      ...process.env,
      INKCUBE_USER_DATA: userData,
      INKCUBE_DISABLE_SAFE_STORAGE: '1',
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    await page.waitForSelector('.app-shell')
    const result = await page.evaluate(
      async ({ baseUrl, projectRoot, draftText }) => {
        const ink = (
          globalThis as unknown as {
            ink: {
              project: {
                create(input: unknown): Promise<{ id: string }>
                confirmStyle(id: string): Promise<unknown>
              }
              llm: { save(request: unknown): Promise<unknown> }
              chapter: {
                saveDraft(projectId: string, chapterNo: number, text: string): Promise<unknown>
                read(
                  projectId: string,
                  chapterNo: number,
                ): Promise<{ text: string; status: string }>
                humanPolish(
                  projectId: string,
                  chapterNo: number,
                  request: unknown,
                ): Promise<{
                  edits: Array<{
                    id: string
                    category: string
                    before: string
                    after: string
                    reason: string
                  }>
                  rejected: Array<{ before: string; reason: string }>
                  costCents: number
                  before: Record<string, unknown>
                  after: Record<string, unknown>
                  text: string
                }>
                applyHumanPolish(
                  projectId: string,
                  chapterNo: number,
                  edits: unknown[],
                ): Promise<{
                  applied: number
                  rejected: Array<{ before: string; reason: string }>
                  text: string
                }>
                revisions(projectId: string, chapterNo: number): Promise<unknown[]>
              }
              pipeline: { status(projectId: string, chapterNo: number): Promise<{ stage: string }> }
              cost: { summary(projectId: string): Promise<{ projectCents: number }> }
            }
          }
        ).ink
        const project = await ink.project.create({
          title: 'IPC 去 AI 味精修验证',
          genre: '悬疑',
          platform: 'fanqie',
          stylePack: 'cold-suspense',
          totalChapters: 3,
          wordsMin: 10,
          wordsMax: 2000,
          budgetCents: 1000,
          rootPath: projectRoot,
        })
        await ink.project.confirmStyle(project.id)
        await ink.llm.save({
          provider: 'openai',
          baseUrl,
          apiVersion: '2026-10-21',
          openaiMode: 'chat',
          opencodeFamily: 'openai',
          models: { drafter: 'fake-model', reviewer: 'fake-model' },
          maxTokensField: 'max_tokens',
          stream: false,
          thinking: {
            mode: 'on',
            effort: 'low',
            budgetTokens: null,
            display: 'summarized',
          },
          limits: { drafter: null, reviewer: null },
          apiKey: 'sk-local-fake-12345678',
        })
        await ink.chapter.saveDraft(project.id, 1, draftText)
        const report = await ink.chapter.humanPolish(project.id, 1, {})
        const preview = await ink.chapter.read(project.id, 1)
        const applied = await ink.chapter.applyHumanPolish(project.id, 1, [report.edits[0]])
        const after = await ink.chapter.read(project.id, 1)
        const stale = await ink.chapter.applyHumanPolish(project.id, 1, [report.edits[0]])
        let invalidIpc = ''
        try {
          await ink.chapter.applyHumanPolish(project.id, 1, [
            {
              id: 'invalid-1',
              category: 'unknown-category',
              before: '门外脚步声停了。',
              after: '门外脚步停了。',
              reason: '测试非法 IPC',
            },
          ])
        } catch (error) {
          invalidIpc = error instanceof Error ? error.message : String(error)
        }
        return {
          report,
          preview,
          applied,
          after,
          stale,
          invalidIpc,
          revisions: await ink.chapter.revisions(project.id, 1),
          status: await ink.pipeline.status(project.id, 1),
          cost: await ink.cost.summary(project.id),
        }
      },
      { baseUrl: `http://127.0.0.1:${port}/v1`, projectRoot: rootPath, draftText: draft },
    )
    expect(calls).toBeGreaterThanOrEqual(1)
    expect(requestSystem).toContain('人味编辑')
    expect(requestSystem).toContain('preservation-first')
    expect(result.report.edits).toHaveLength(2)
    expect(result.report.rejected).toEqual([])
    expect(result.report.before.aiCliche).toBe(2)
    expect(result.report.before.abstractDensity).toBe(0)
    expect(result.report.before.weakModifier).toBe(0)
    expect(result.report.before.omniscient).toBe(0)
    expect(result.report.before.parallel).toBe(0)
    expect(result.report.before.shortSentenceRun).toBeGreaterThanOrEqual(0)
    expect(result.report.before.paragraphLengthCv).toBeGreaterThanOrEqual(0)
    expect(result.report.before.singleSentenceParagraphRatio).toBeGreaterThanOrEqual(0)
    expect(result.report.after.aiCliche).toBe(0)
    expect(result.report.text).toContain('他攥着筷子的手停在半空。')
    expect(result.report.text).toContain('门外脚步停住。')
    expect(result.preview.text).toContain('他心中涌起一股难以言喻的情绪。')
    expect(result.preview.status).not.toBe('done')
    expect(result.applied.applied).toBe(1)
    expect(result.applied.text).toContain('他攥着筷子的手停在半空。')
    expect(result.applied.text).toContain('门外脚步声停了。')
    expect(result.applied.text).not.toContain('门外脚步停住。')
    expect(result.after.text).toBe(result.applied.text)
    expect(result.after.status).toBe('P5')
    expect(result.stale.applied).toBe(0)
    expect(result.stale.rejected).toHaveLength(1)
    expect(result.stale.text).toBe(result.applied.text)
    expect(result.invalidIpc).toContain('IPC 参数不合法')
    expect(result.revisions.length).toBeGreaterThanOrEqual(2)
    expect(result.status.stage).toBe('P5')
    expect(result.cost.projectCents).toBeGreaterThan(0)
  } finally {
    try {
      await app.close()
    } finally {
      server.close()
      rmSync(userData, { recursive: true, force: true })
    }
  }
})
