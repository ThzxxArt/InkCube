import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type Page } from 'playwright'
import { expect, test } from '@playwright/test'
import type { InkBridge, LlmSaveRequest } from '@inkcube/contract'

const apiKey = process.env['DEEPSEEK_API_KEY']?.trim()

/**
 * 真实 DeepSeek 夜航回归：仅在显式提供 DEEPSEEK_API_KEY 时运行。
 * 密钥只进主进程环境变量，不写入项目、llm.json、轨迹或测试输出。
 */
test.skip(!apiKey, '未设置 DEEPSEEK_API_KEY，跳过真实夜航回归')

const deepseekSettings: LlmSaveRequest = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com',
  modelsUrl: '',
  apiVersion: '2026-10-21',
  openaiMode: 'chat',
  opencodeFamily: 'openai',
  models: { drafter: 'deepseek-flash', reviewer: 'deepseek-flash' },
  maxTokensField: 'max_tokens',
  stream: true,
  thinking: {
    mode: 'auto',
    effort: 'low',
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
}

async function launchApp(userData: string): Promise<{ app: ElectronApplication; page: Page }> {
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
  const page = await app.firstWindow({ timeout: 60_000 })
  await page.waitForSelector('.app-shell')
  return { app, page }
}

type ElectronApplication = Awaited<ReturnType<typeof electron.launch>>

test('真实 DeepSeek 夜航：连续 3 章生成与归档', async () => {
  test.setTimeout(40 * 60_000)
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-nightrun-'))
  const rootPath = join(userData, 'book')
  const { app, page } = await launchApp(userData)
  try {
    const result = await page.evaluate(
      async ({ projectRoot, settings }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        const project = await ink.project.create({
          title: '真实夜航回归',
          genre: '悬疑',
          platform: 'fanqie',
          stylePack: 'cold-suspense',
          totalChapters: 4,
          wordsMin: 700,
          wordsMax: 1000,
          budgetCents: 5000,
          rootPath: projectRoot,
        })
        await ink.project.confirmStyle(project.id)
        await ink.llm.save(settings)
        const report = await ink.nightRun.start(project.id, {
          chapters: 3,
          budgetCents: 3000,
          minScore: 90,
          autoRevise: true,
          maxReviseRounds: 2,
          onError: 'pause',
        })
        const statuses = await Promise.all(
          [1, 2, 3].map(async (chapterNo) => ({
            chapterNo,
            status: await ink.pipeline.status(project.id, chapterNo),
            chapter: await ink.chapter.read(project.id, chapterNo),
          })),
        )
        const quality = await ink.quality.list(project.id)
        const cost = await ink.cost.summary(project.id)
        const runs = await ink.trace.runs(project.id)
        return { projectId: project.id, report, statuses, quality, cost, runs }
      },
      { projectRoot: rootPath, settings: deepseekSettings },
    )

    console.warn(
      '[real-nightrun]',
      JSON.stringify({
        completed: result.report.completed,
        skipped: result.report.skipped,
        paused: result.report.paused,
        costCents: result.report.costCents,
        records: result.report.records.map((record) => ({
          chapterNo: record.chapterNo,
          status: record.status,
          score: record.score,
          costCents: record.costCents,
          attempts: record.attempts,
        })),
        stages: result.statuses.map((entry) => ({
          chapterNo: entry.chapterNo,
          stage: entry.status.stage,
          score: entry.status.score,
          status: entry.chapter.status,
        })),
        quality: result.quality.map((row) => ({ chapterNo: row.chapterNo, status: row.status })),
        cost: result.cost.projectCents,
        runs: result.runs.length,
      }),
    )

    expect(result.report.completed).toBe(3)
    expect(result.report.skipped).toBe(0)
    expect(result.report.paused).toBe(false)
    expect(result.report.records.map((record) => record.chapterNo)).toEqual([1, 2, 3])
    expect(result.report.records.every((record) => record.status === 'done')).toBe(true)
    expect(result.report.costCents).toBeGreaterThan(0)
    for (const entry of result.statuses) {
      expect(entry.status.stage, `第 ${entry.chapterNo} 章夜航未完成`).toBe('done')
      expect(entry.chapter.status).toBe('done')
      expect(entry.chapter.text.trim().length).toBeGreaterThan(0)
    }
    expect(result.quality.filter((row) => row.status === 'done')).toHaveLength(3)
    expect(result.cost.projectCents).toBeGreaterThan(0)
    expect(result.runs.length).toBeGreaterThanOrEqual(15)
  } finally {
    await app.close().catch(() => undefined)
    rmSync(userData, { recursive: true, force: true })
  }
})

test('真实 DeepSeek 夜航：中断第 3 章后从未完成章续跑', async () => {
  test.setTimeout(40 * 60_000)
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-nightrun-resume-'))
  const rootPath = join(userData, 'book')
  const { app, page } = await launchApp(userData)
  try {
    const result = await page.evaluate(
      async ({ projectRoot, settings }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        const project = await ink.project.create({
          title: '真实夜航中断恢复',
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
        await ink.llm.save(settings)

        let requested = false
        const unsubscribe = ink.nightRun.onProgress((message) => {
          if (!requested && message.includes('第 3 章：生成初稿')) {
            requested = true
            void ink.run.cancel(`nightrun:${project.id}`)
          }
        })
        let firstReport: Awaited<ReturnType<InkBridge['nightRun']['start']>>
        try {
          firstReport = await ink.nightRun.start(project.id, {
            chapters: 3,
            budgetCents: 3000,
            minScore: 90,
            autoRevise: true,
            maxReviseRounds: 2,
            onError: 'pause',
          })
        } finally {
          unsubscribe()
        }
        const afterInterrupt = await Promise.all(
          [1, 2, 3].map(async (chapterNo) => ({
            chapterNo,
            status: await ink.pipeline.status(project.id, chapterNo),
            chapter: await ink.chapter.read(project.id, chapterNo),
          })),
        )
        const chaptersBefore = afterInterrupt.map((entry) => entry.chapter.text)

        const secondReport = await ink.nightRun.start(project.id, {
          chapters: 1,
          budgetCents: 3000,
          minScore: 90,
          autoRevise: true,
          maxReviseRounds: 2,
          onError: 'pause',
        })
        const final = await Promise.all(
          [1, 2, 3].map(async (chapterNo) => ({
            chapterNo,
            status: await ink.pipeline.status(project.id, chapterNo),
            chapter: await ink.chapter.read(project.id, chapterNo),
          })),
        )
        const quality = await ink.quality.list(project.id)
        const cost = await ink.cost.summary(project.id)
        return {
          requested,
          firstReport,
          secondReport,
          afterInterrupt,
          chaptersBefore,
          final,
          quality,
          cost,
        }
      },
      { projectRoot: rootPath, settings: deepseekSettings },
    )

    console.warn(
      '[real-nightrun-resume]',
      JSON.stringify({
        requested: result.requested,
        interrupted: {
          completed: result.firstReport.completed,
          paused: result.firstReport.paused,
          costCents: result.firstReport.costCents,
          records: result.firstReport.records,
          stages: result.afterInterrupt.map((entry) => ({
            chapterNo: entry.chapterNo,
            stage: entry.status.stage,
            status: entry.chapter.status,
          })),
        },
        resumed: {
          completed: result.secondReport.completed,
          paused: result.secondReport.paused,
          costCents: result.secondReport.costCents,
          records: result.secondReport.records,
        },
        final: result.final.map((entry) => ({
          chapterNo: entry.chapterNo,
          stage: entry.status.stage,
          score: entry.status.score,
          status: entry.chapter.status,
        })),
        quality: result.quality.map((row) => ({ chapterNo: row.chapterNo, status: row.status })),
        cost: result.cost.projectCents,
      }),
    )

    expect(result.requested).toBe(true)
    expect(result.firstReport.completed).toBe(2)
    expect(result.firstReport.paused).toBe(true)
    expect(result.firstReport.records.map((record) => record.chapterNo)).toEqual([1, 2, 3])
    expect(result.firstReport.records[0]?.status).toBe('done')
    expect(result.firstReport.records[1]?.status).toBe('done')
    expect(result.firstReport.records[2]?.status).toBe('paused')
    expect(result.firstReport.records[2]?.costCents).toBeGreaterThan(0)
    expect(result.afterInterrupt[0]?.chapter.status).toBe('done')
    expect(result.afterInterrupt[1]?.chapter.status).toBe('done')
    expect(result.afterInterrupt[2]?.chapter.status).not.toBe('done')

    expect(result.secondReport.completed).toBe(1)
    expect(result.secondReport.paused).toBe(false)
    expect(result.secondReport.records[0]?.chapterNo).toBe(3)
    expect(result.final[0]?.chapter.text).toBe(result.chaptersBefore[0])
    expect(result.final[1]?.chapter.text).toBe(result.chaptersBefore[1])
    expect(result.final[0]?.chapter.status).toBe('done')
    expect(result.final[1]?.chapter.status).toBe('done')
    expect(result.final[2]?.chapter.status).toBe('done')
    expect(result.final[2]?.chapter.text.trim().length).toBeGreaterThan(0)
    expect(result.quality.filter((row) => row.status === 'done')).toHaveLength(3)
    expect(result.cost.projectCents).toBeGreaterThan(0)
  } finally {
    await app.close().catch(() => undefined)
    rmSync(userData, { recursive: true, force: true })
  }
})
