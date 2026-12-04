import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import type { InkBridge } from '@inkcube/contract'

const root = process.cwd()
const pageRoot = join(root, 'test-results/electron-pages')
const meta = JSON.parse(readFileSync(join(pageRoot, 'meta.json'), 'utf8')) as {
  projectId: string
  userData: string
  title: string
}

test('真实 Electron 全页面截图与 IPC 主链路', async () => {
  const app = await electron.launch({
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-dev-shm-usage',
      `--user-data-dir=${meta.userData}`,
      join(root, 'tests/electron/wrapper'),
    ],
    chromiumSandbox: false,
    env: {
      ...process.env,
      INKCUBE_USER_DATA: meta.userData,
      INKCUBE_DISABLE_SAFE_STORAGE: '1',
      INKCUBE_SMOKE_LOG: join(pageRoot, 'main.log'),
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  app.process().stderr?.on('data', (chunk) => process.stderr.write(`[electron] ${chunk}`))
  app.process().stdout?.on('data', (chunk) => process.stdout.write(`[electron] ${chunk}`))
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    page.on('pageerror', (error) => console.error('[pageerror]', error))
    page.on('console', (message) => {
      if (message.type() === 'error') console.error('[console]', message.text())
    })
    await page.waitForSelector('.app-shell')
    const probe = await page.evaluate(async () => {
      const ink = (globalThis as unknown as { ink?: InkBridge }).ink
      if (!ink) return { hasBridge: false, projects: null, error: null }
      try {
        return { hasBridge: true, projects: await ink.project.list(), error: null }
      } catch (error) {
        return {
          hasBridge: true,
          projects: null,
          error: error instanceof Error ? error.message : String(error),
        }
      }
    })
    console.error('[project probe]', JSON.stringify(probe))
    await expect(page.locator('.titlebar-project')).toContainText(meta.title)
    const appUrl = page.url().split('#')[0]

    const screenshot = async (name: string): Promise<void> => {
      await page.waitForTimeout(350)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow, `${name} 不应横向溢出`).toBeLessThanOrEqual(1)
      await page.screenshot({
        path: join(pageRoot, `${name}.png`),
        animations: 'disabled',
        caret: 'hide',
      })
      await expect(page).toHaveScreenshot(`${name}.png`, {
        animations: 'disabled',
        caret: 'hide',
        maxDiffPixelRatio: 0.03,
      })
    }

    const go = async (route: string): Promise<void> => {
      await page.goto(`${appUrl}#${route}`)
      await page.waitForSelector('.app-shell')
      await page.waitForTimeout(250)
    }

    await go('/')
    await expect(page.locator('.project-card').first()).toContainText(meta.title)
    await expect(page.locator('.project-card').first()).toContainText('3/12')
    await screenshot('01-shelf')

    await go(`/p/${meta.projectId}/command`)
    await expect(page.locator('.pipeline-board')).toContainText('阶段 P4')
    await expect(page.locator('.stat-card', { hasText: '未回收伏笔' })).toContainText('1')
    await screenshot('02-command')

    await go(`/p/${meta.projectId}/manuscript/4`)
    await expect(page.locator('.ink-editor-content')).toContainText('雾把码头吃掉了')
    await expect(page.locator('.manuscript-right')).toContainText('沈砚')
    await expect(page.locator('.revision-select')).toBeVisible()
    await screenshot('03-manuscript')

    await go(`/p/${meta.projectId}/outline`)
    await expect(page.locator('.data-table')).toContainText('#004')
    await screenshot('04-outline')

    await go(`/p/${meta.projectId}/world`)
    await expect(page.locator('.entity-card').first()).toContainText('沈砚')
    await screenshot('05-worldbook')
    await page.getByRole('button', { name: '扫描冲突' }).click()
    await expect(page.locator('.reconcile-panel').getByText(/R-C-|未发现连续性冲突/u)).toBeVisible()
    await screenshot('12-world-reconcile')

    await go(`/p/${meta.projectId}/quality`)
    await expect(page.locator('.data-table')).toContainText('#004')
    await screenshot('06-quality')

    await go(`/p/${meta.projectId}/trace`)
    await expect(page.locator('.run-row').first()).toBeVisible()
    await screenshot('07-trace')

    await go('/plugins')
    await expect(page.locator('.plugin-runtime')).toContainText('插件运行时')
    await expect(page.locator('.plugin-runtime')).not.toContainText('没有已装载')
    await screenshot('08-plugins')
    await page.getByRole('button', { name: '权限详情' }).first().click()
    await expect(page.locator('.entity-modal')).toContainText('ink-plugin')
    await screenshot('13-plugin-detail')
    await page.getByRole('button', { name: '关闭' }).click()

    await go('/settings')
    await expect(page.locator('.page-header')).toContainText('设置')
    await expect(page.locator('.switch-row', { hasText: '每 N 章暂停抽查' })).toBeVisible()
    await screenshot('09-settings')

    await go('/onboarding')
    await expect(page.locator('.wizard-steps')).toContainText('文风层')
    await screenshot('10-onboarding')

    await go(`/p/${meta.projectId}/command`)
    await page.keyboard.press('Control+K')
    await page.waitForSelector('.command-panel')
    await page.keyboard.type('码头')
    await page.waitForSelector('.command-result')
    await expect(page.locator('.command-result').first()).toBeVisible()
    await screenshot('11-command-palette')

    const chain = await page.evaluate(
      async ({ projectId }) => {
        const ink = (
          globalThis as unknown as {
            ink: InkBridge
          }
        ).ink
        const projects = await ink.project.list()
        await ink.project.open(projectId)
        const chapter = await ink.chapter.read(projectId, 4)
        const revisions = await ink.chapter.revisions(projectId, 4)
        const snapshot = await ink.chapter.snapshot(projectId, 4, revisions[0]!.id, 'e2e')
        const entities = await ink.worldbook.entities(projectId)
        const involved = await ink.worldbook.involved(projectId, 4)
        const reconcile = await ink.worldbook.reconcile(projectId, 4)
        const foreshadows = await ink.worldbook.foreshadows(projectId)
        const outline = await ink.outline.list(projectId)
        const plan = await ink.outline.plan(projectId, 4)
        const quality = await ink.quality.list(projectId)
        const detail = await ink.quality.detail(projectId, 4)
        const runs = await ink.trace.runs(projectId)
        const events = await ink.trace.events(projectId, runs[0]!.id)
        const pipeline = await ink.pipeline.status(projectId, 4)
        const brief = await ink.pipeline.brief(projectId, 'P4')
        const submit = await ink.pipeline.submit(
          projectId,
          'P4',
          { text: chapter.text, chapterNo: 4, briefDigest: brief.digest },
          crypto.randomUUID(),
        )
        const check = await ink.chapter.check(projectId, 4)
        const checkpoint = await ink.checkpoint.status(projectId)
        const sample = await ink.checkpoint.sample(projectId, 3)
        const plugins = await ink.plugins.runtime()
        const llm = await ink.llm.status()
        const llmSaved = await ink.llm.save({
          provider: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiVersion: '2026-10-21',
          openaiMode: 'chat',
          opencodeFamily: 'openai',
          models: { drafter: 'gpt-6.1-sol', reviewer: 'gpt-6.1-sol' },
          apiKey: 'sk-e2e-12345678',
        })
        const search = await ink.search.query(projectId, '码头', 10)
        return {
          projects,
          chapter,
          revisions,
          snapshot,
          entities,
          involved,
          reconcile,
          foreshadows,
          outline,
          plan,
          quality,
          detail,
          runs,
          events,
          pipeline,
          brief,
          submit,
          check,
          checkpoint,
          sample,
          plugins,
          llm,
          llmSaved,
          search,
        }
      },
      { projectId: meta.projectId },
    )

    expect(chain.projects).toHaveLength(1)
    expect(chain.chapter.title).toContain('雾')
    expect(chain.chapter.text).toContain('雾把码头吃掉了')
    expect(chain.revisions.length).toBeGreaterThan(0)
    expect(chain.snapshot.name).toContain('e2e')
    expect(chain.entities.some((entity: { name: string }) => entity.name === '沈砚')).toBe(true)
    expect(chain.involved.some((entity: { name: string }) => entity.name === '沈砚')).toBe(true)
    expect(Array.isArray(chain.reconcile)).toBe(true)
    expect(chain.foreshadows[0]!.code).toBe('FS-001')
    expect(chain.outline.length).toBeGreaterThan(0)
    expect(chain.plan?.title).toBe('雾')
    expect(chain.quality.length).toBeGreaterThanOrEqual(6)
    expect(chain.detail?.total).toBeGreaterThan(120)
    expect(chain.runs.length).toBeGreaterThan(0)
    expect(chain.events.length).toBeGreaterThan(0)
    expect(chain.pipeline.stage).toBe('P4')
    expect(chain.brief.digest).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(typeof chain.submit.pass).toBe('boolean')
    expect(chain.submit.evaluatedAt).toBeTruthy()
    expect(chain.check.evaluatedAt).toBeTruthy()
    expect(chain.checkpoint.pending).toBe(false)
    expect(chain.sample.summary).not.toBeNull()
    expect(
      chain.plugins.plugins.some((plugin: { status: string }) => plugin.status === 'active'),
    ).toBe(true)
    expect(
      chain.plugins.plugins.filter((plugin: { status: string }) => plugin.status === 'failed'),
    ).toHaveLength(0)
    expect(chain.plugins.contributions.gates).toBeGreaterThan(0)
    expect(chain.llm.provider).toBe('deepseek')
    expect(chain.llm.models.drafter).toBeTruthy()
    expect(chain.llmSaved.provider).toBe('openai')
    expect(chain.llmSaved.configured).toBe(true)
    expect(chain.llmSaved.keyTail).toBe('5678')
    expect(chain.search.length).toBeGreaterThan(0)
  } finally {
    await app.close()
  }
})
