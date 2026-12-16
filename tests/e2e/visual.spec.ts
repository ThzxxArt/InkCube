import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

// 视觉基线只依赖截图差异；关闭 trace 可避开 Playwright 在
// retain-on-failure 模式下偶发的 trace 文件 ENOENT 清理竞态。
test.use({ trace: 'off' })

async function stabilize(page: Page): Promise<void> {
  await page.waitForSelector('.app-shell')
  await page.addStyleTag({
    content: `:root {
      --ink-font-ui: 'WenQuanYi Zen Hei', sans-serif;
      --ink-font-serif: 'WenQuanYi Zen Hei', serif;
      --ink-font-mono: 'WenQuanYi Zen Hei', monospace;
    }`,
  })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(700)
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  expect(overflow, '页面不应出现横向溢出').toBeLessThanOrEqual(1)
}

const pages = [
  { name: 'shelf', path: '/#/' },
  { name: 'command', path: '/#/p/demo-wugang/command' },
  { name: 'manuscript', path: '/#/p/demo-wugang/manuscript/4' },
  { name: 'quality', path: '/#/p/demo-wugang/quality' },
  { name: 'outline', path: '/#/p/demo-wugang/outline' },
  { name: 'worldbook', path: '/#/p/demo-wugang/world' },
  { name: 'trace', path: '/#/p/demo-wugang/trace' },
  { name: 'plugins', path: '/#/plugins' },
  { name: 'settings', path: '/#/settings' },
  { name: 'onboarding', path: '/#/onboarding' },
] as const

for (const item of pages) {
  test(`视觉基线 · ${item.name}`, async ({ page }) => {
    await page.goto(item.path)
    await stabilize(page)
    await assertNoHorizontalOverflow(page)
    await expect(page).toHaveScreenshot(`${item.name}.png`, {
      fullPage: false,
      animations: 'disabled',
    })
  })
}

test('视觉基线 · 命令面板', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await stabilize(page)
  await page.keyboard.press('Control+K')
  await page.waitForSelector('.command-panel')
  await page.keyboard.type('码头')
  await page.waitForTimeout(400)
  await assertNoHorizontalOverflow(page)
  await expect(page).toHaveScreenshot('command-palette.png', {
    fullPage: false,
    animations: 'disabled',
  })
})

test('视觉基线 · 更新中心', async ({ page }) => {
  await page.goto('/#/settings')
  await page.waitForSelector('.app-update-panel')
  await page.evaluate(() => {
    const state = window as unknown as {
      __setUpdateMock?: (patch: Record<string, unknown>) => void
    }
    state.__setUpdateMock?.({
      result: {
        status: 'available',
        currentVersion: '0.1.50',
        version: '0.1.66',
        canAutoUpdate: true,
        checkedAt: '2026-12-16T12:00:00Z',
        release: {
          version: '0.1.66',
          tag: 'v0.1.66',
          name: 'InkCube v0.1.66 · 更新中心与发布说明渲染',
          publishedAt: '2026-12-16T12:00:00Z',
          url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.66',
          notes: [
            '# InkCube v0.1.66 · 更新中心与发布说明渲染',
            '',
            '> **功能发行版** ｜ 规则包 `1.1.1` ｜ 应用内更新中心',
            '',
            '## 更新中心',
            '',
            '- 富文本 Release Notes 渲染',
            '  - 标题、表格、代码块与链接',
            '- [x] 原生弹框替换为应用内更新中心',
            '',
            '| 场景 | 结果 |',
            '| --- | ---: |',
            '| 下载进度 | **实时** |',
            '',
            '```ts',
            'const phase = "available"',
            '```',
          ].join('\n'),
          assets: [
            { name: 'inkcube-0.1.66-x64.exe', sizeBytes: 86 * 1024 * 1024, kind: 'windows' },
            {
              name: 'inkcube-0.1.66-x86_64.AppImage',
              sizeBytes: 92 * 1024 * 1024,
              kind: 'linux',
            },
            { name: 'latest.yml', sizeBytes: 1024, kind: 'metadata' },
          ],
        },
      },
    })
  })
  await page.locator('.app-update-panel').getByRole('button', { name: '检查更新' }).click()
  await page.waitForSelector('.update-center-modal')
  await stabilize(page)
  await assertNoHorizontalOverflow(page)
  await expect(page).toHaveScreenshot('update-center.png', {
    fullPage: false,
    animations: 'disabled',
  })
})

test('视觉基线 · 设置更新面板', async ({ page }) => {
  await page.goto('/#/settings')
  await page.waitForSelector('.app-update-panel')
  await page.evaluate(() => {
    const state = window as unknown as {
      __setUpdateMock?: (patch: Record<string, unknown>) => void
    }
    state.__setUpdateMock?.({
      result: {
        status: 'available',
        currentVersion: '0.1.50',
        version: '0.1.66',
        canAutoUpdate: true,
        checkedAt: '2026-12-16T12:00:00Z',
        release: {
          version: '0.1.66',
          tag: 'v0.1.66',
          name: 'InkCube v0.1.66 · 更新中心与发布说明渲染',
          publishedAt: '2026-12-16T12:00:00Z',
          url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.66',
          notes:
            '# InkCube v0.1.66\n\n> **功能发行版**\n\n- 富文本 Release Notes 渲染\n- 更新中心内下载与安装确认',
          assets: [
            { name: 'inkcube-0.1.66-x64.exe', sizeBytes: 86 * 1024 * 1024, kind: 'windows' },
            { name: 'latest.yml', sizeBytes: 1024, kind: 'metadata' },
          ],
        },
      },
    })
  })
  await page.locator('.app-update-panel').getByRole('button', { name: '检查更新' }).click()
  const modal = page.locator('.update-center-modal')
  await expect(modal).toBeVisible()
  await modal.getByRole('button', { name: '稍后' }).click()
  await expect(modal).toBeHidden()
  await page.locator('.app-update-panel').scrollIntoViewIfNeeded()
  await stabilize(page)
  await assertNoHorizontalOverflow(page)
  await expect(page.locator('.app-update-panel')).toHaveScreenshot('update-panel.png', {
    animations: 'disabled',
  })
})

test('视觉基线 · 项目切换器', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await stabilize(page)
  await page.locator('.project-switcher-trigger').click()
  await page.waitForSelector('.project-switcher-panel')
  await page.waitForTimeout(300)
  await assertNoHorizontalOverflow(page)
  await expect(page).toHaveScreenshot('project-switcher.png', {
    fullPage: false,
    animations: 'disabled',
  })
})

test('视觉基线 · 亮色书架', async ({ page }) => {
  await page.goto('/#/')
  await page.waitForSelector('.app-shell')
  await page.getByRole('button', { name: '亮色' }).click()
  await page.waitForSelector('html[data-theme="light"]')
  await stabilize(page)
  await assertNoHorizontalOverflow(page)
  await expect(page).toHaveScreenshot('shelf-light.png', {
    fullPage: false,
    animations: 'disabled',
  })
})

test('底部阶段与门控标签保持可读字号', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await stabilize(page)
  const stageSize = await page
    .locator('.stage-label')
    .first()
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))
  const gateSize = await page
    .locator('.gate-pill')
    .first()
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))
  expect(stageSize).toBeGreaterThanOrEqual(11)
  expect(gateSize).toBeGreaterThanOrEqual(10)
})

test('主舞台可交互：书架进入项目', async ({ page }) => {
  await page.goto('/#/')
  await page.waitForSelector('.project-card')
  await page.locator('.project-card').first().click()
  await expect(page).toHaveURL(/\/p\/demo-wugang\/command/)
  await expect(page.locator('h1')).toContainText('指挥台')
})
