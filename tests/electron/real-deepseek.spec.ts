import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import type { InkBridge } from '@inkcube/contract'

const apiKey = process.env['DEEPSEEK_API_KEY']?.trim()
const testModel = process.env['DEEPSEEK_TEST_MODEL']?.trim() || 'deepseek-flash'
const testEffort = (process.env['DEEPSEEK_TEST_EFFORT']?.trim() || 'low') as
  'default' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
const testMinScore = Number(process.env['DEEPSEEK_TEST_MIN_SCORE'] ?? 90)
const testAutoRevise = process.env['DEEPSEEK_TEST_AUTO_REVISE'] !== '0'

/**
 * 真实 DeepSeek 回归：仅在显式提供 DEEPSEEK_API_KEY 时运行。
 * 密钥只进入主进程环境变量，不写入项目、llm.json、轨迹或测试输出。
 */
test.skip(!apiKey, '未设置 DEEPSEEK_API_KEY，跳过真实模型回归')

test('真实 DeepSeek：目录/补全/流式 + P0–P9 单章生成', async () => {
  test.setTimeout(15 * 60_000)
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-deepseek-'))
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
      async ({ projectRoot, model, effort, minScore, autoRevise }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        const project = await ink.project.create({
          title: '真实模型回归',
          genre: '悬疑',
          platform: 'fanqie',
          stylePack: 'cold-suspense',
          totalChapters: 3,
          wordsMin: 700,
          wordsMax: 1000,
          budgetCents: 5000,
          rootPath: projectRoot,
        })
        await ink.project.confirmStyle(project.id)
        await ink.llm.save({
          provider: 'deepseek',
          baseUrl: 'https://api.deepseek.com',
          modelsUrl: '',
          apiVersion: '2026-10-21',
          openaiMode: 'chat',
          opencodeFamily: 'openai',
          models: { drafter: model, reviewer: model },
          maxTokensField: 'max_tokens',
          stream: true,
          thinking: {
            mode: 'auto',
            effort,
            budgetTokens: null,
            display: 'summarized',
          },
          limits: { drafter: null, reviewer: null },
          auth: { scheme: 'bearer', header: 'authorization', prefix: 'Bearer ' },
          headers: {},
          request: {
            timeoutMs: 900_000,
            catalogTimeoutMs: 30_000,
            maxRetries: 2,
            retryDelayMs: 800,
          },
          modelOverrides: [],
        })
        const llmTest = await ink.llm.test()
        const stages: Array<{ stage: string; status: string; message?: string; attempt?: number }> =
          []
        const unsubscribe = ink.pipeline.onProgress((event) => {
          stages.push(event)
        })
        let report: Awaited<ReturnType<InkBridge['chapter']['generate']>>
        try {
          report = await ink.chapter.generate(project.id, 1, {
            minScore,
            autoRevise,
          })
        } finally {
          unsubscribe()
        }
        await new Promise((resolve) => setTimeout(resolve, 400))
        return {
          projectId: project.id,
          llmTest,
          report,
          stages,
          status: await ink.pipeline.status(project.id, 1),
          cost: await ink.cost.summary(project.id),
          quality: await ink.quality.list(project.id),
          detail: await ink.quality.detail(project.id, 1),
          issues: await ink.chapter.issues(project.id, 1),
          runs: await ink.trace.runs(project.id),
        }
      },
      {
        projectRoot: rootPath,
        model: testModel,
        effort: testEffort,
        minScore: testMinScore,
        autoRevise: testAutoRevise,
      },
    )

    console.warn(
      '[real-deepseek]',
      JSON.stringify({
        model: testModel,
        effort: testEffort,
        minScore: testMinScore,
        autoRevise: testAutoRevise,
        score: result.report.score,
        archived: result.report.archived,
        blockingCodes: result.report.blockingCodes,
        stopReason: result.report.stopReason,
        costCents: result.report.costCents,
        stages: result.stages
          .filter((event) => event.status !== 'running')
          .map((event) => `${event.stage}:${event.status}:${event.message ?? ''}`),
        issues: result.issues.map((issue) => ({
          code: (issue as { code?: string }).code,
          severity: (issue as { severity?: string }).severity,
          message: (issue as { message?: string }).message,
        })),
      }),
    )
    expect(result.llmTest.ok).toBe(true)
    expect(result.llmTest.models).toContain(testModel)
    expect(result.llmTest.completionOk).toBe(true)
    expect(result.llmTest.streamOk).toBe(true)
    expect(result.report.attempts?.length).toBeGreaterThanOrEqual(1)
    expect(result.cost.projectCents).toBeGreaterThan(0)
    expect(result.runs.length).toBeGreaterThanOrEqual(5)
    const blockingIssues = result.issues.filter(
      (issue) => (issue as { severity?: string }).severity === 'blocking',
    )
    if (result.report.archived) {
      // 归档的唯一合法前提：没有未解决的评审/门控 blocker。
      expect(result.report.score).toBeGreaterThan(0)
      expect(blockingIssues).toHaveLength(0)
      expect(result.report.status).toBe('done')
      expect(result.status.stage).toBe('done')
      expect(result.quality[0]?.status).toBe('done')
      expect(result.detail?.total).toBeGreaterThanOrEqual(testMinScore)
      const passed = new Set(
        result.stages.filter((event) => event.status === 'passed').map((event) => event.stage),
      )
      for (const stage of ['P0', 'P1', 'P2', 'P3', 'P4', 'P6', 'P7', 'P8', 'P9']) {
        expect(passed.has(stage), `缺少 ${stage} passed 事件`).toBe(true)
      }
    } else {
      // 未归档时必须有可行动原因，不能“静默失败”。
      expect(result.report.status).toBe('skipped')
      expect(result.status.stage).not.toBe('done')
      expect(result.quality[0]?.status).not.toBe('done')
      expect(
        (result.report.blockingCodes?.length ?? 0) > 0 ||
          result.report.stopReason === 'score-below-threshold',
      ).toBe(true)
    }
  } finally {
    await app.close().catch(() => undefined)
    rmSync(userData, { recursive: true, force: true })
  }
})
