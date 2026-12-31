import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import type { InkBridge } from '@inkcube/contract'
import { deepseekSettings, deepseekTestApiKey, deepseekTestConfig } from './deepseek-settings.js'

const apiKey = deepseekTestApiKey()
const settings = deepseekSettings(deepseekTestConfig())

/**
 * 真实模型指挥台闭环：创建项目 → 生成蓝图 → 接受 G-B → 从指挥台生成第 1 章。
 * 默认跳过；需要 OPENCODE/INKCUBE 真实 Key，并设置 DEEPSEEK_TEST_PROVIDER=opencode。
 */
test.skip(!apiKey, '未设置 DEEPSEEK_API_KEY，跳过真实指挥台闭环')

test('真实模型：指挥台生成蓝图并直接续写第一章', async () => {
  test.setTimeout(20 * 60_000)
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-command-cockpit-'))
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
      INKCUBE_PLUGIN_REGISTRY: 'off',
    },
  })
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    await page.waitForSelector('.app-shell')
    const projectId = await page.evaluate(
      async ({ root, llmSettings }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        const project = await ink.project.create({
          title: '真实指挥台回归',
          genre: '悬疑',
          platform: 'fanqie',
          stylePack: 'cold-suspense',
          totalChapters: 3,
          wordsMin: 700,
          wordsMax: 1000,
          minScore: 90,
          budgetCents: 5000,
          rootPath: root,
        })
        await ink.project.confirmStyle(project.id)
        await ink.llm.save(llmSettings)
        return project.id
      },
      { root: rootPath, llmSettings: settings },
    )

    await page.evaluate((id: string) => {
      location.hash = `#/p/${id}/command`
    }, projectId)
    await page.waitForSelector('.command-hero')
    const hero = page.locator('.command-hero')
    await expect(hero).toContainText('还没有蓝图')
    await hero.getByRole('button', { name: '生成蓝图与章卡' }).click()
    await expect(page.locator('.command-blueprint-result')).toContainText('张章卡', {
      timeout: 10 * 60_000,
    })
    await expect(page.locator('.gb-banner')).toContainText('G-B 蓝图确认')
    await page.getByRole('button', { name: '接受蓝图' }).click()
    await expect(page.locator('.gb-banner')).toBeHidden()
    await expect(hero).toContainText('生成第 1 章')

    await hero.getByRole('button', { name: '生成第 1 章' }).click()
    await page.waitForSelector('.generate-modal')
    await page.getByRole('button', { name: '开始生成' }).click()
    await expect(page.locator('.command-result')).toContainText('第 1 章', {
      timeout: 10 * 60_000,
    })
    await expect(page.locator('.command-result')).toContainText(/已归档|未归档/u)
    const resultText = await page.locator('.command-result').innerText()
    if (resultText.includes('第 1 章已归档')) {
      await expect(page.locator('.command-hero')).toContainText('第 2 章')
    } else {
      await expect(page.locator('.command-hero')).toContainText('第 1 章')
    }
    await expect(page.locator('.stat-card', { hasText: '已归档章数' })).toBeVisible()
  } finally {
    await app.close().catch(() => undefined)
    rmSync(userData, { recursive: true, force: true })
  }
})
