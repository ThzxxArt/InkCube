import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'

test('真实 Electron：更新中心渲染本地 Release feed 返回的 GitHub HTML 发布说明', async () => {
  const feed = {
    tag_name: 'v9.9.10',
    name: 'InkCube v9.9.10 · HTML Release Notes',
    body:
      '<h1>InkCube v9.9.10 · <code>Release Notes</code> 修复</h1>' +
      '<blockquote><p><strong>修复发行版</strong> ｜ GitHub Atom HTML</p></blockquote>' +
      '<h2>更新内容</h2>' +
      '<ul><li>第一项</li><li class="task-list-item"><input type="checkbox" checked disabled> 已完成</li></ul>' +
      '<table><thead><tr><th align="left">来源</th><th align="right">状态</th></tr></thead>' +
      '<tbody><tr><td align="left">API fallback</td><td align="right"><strong>已渲染</strong></td></tr></tbody></table>' +
      '<pre lang="ts"><code>const notes = &quot;html&quot;</code></pre>' +
      '<script>window.__htmlUpdateXss = 1</script>',
    html_url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v9.9.10',
    published_at: '2026-12-17T12:00:00Z',
    prerelease: false,
    draft: false,
    assets: [{ name: 'inkcube-9.9.10-x64.exe', size: 86_000_000 }],
  }
  const server = createServer((request, response) => {
    if (request.url !== '/release-html') {
      response.writeHead(404)
      response.end()
      return
    }
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(feed))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-update-html-'))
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
      INKCUBE_PLUGIN_REGISTRY: 'off',
      INKCUBE_UPDATE_FEED_URL: `http://127.0.0.1:${port}/release-html`,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.waitForSelector('.app-shell')
    const appUrl = page.url().split('#')[0]
    await page.goto(`${appUrl}#/settings`)
    await page.waitForSelector('.app-update-panel')
    await page.locator('.app-update-panel').getByRole('button', { name: '检查更新' }).click()
    const modal = page.locator('.update-center-modal')
    await expect(modal).toBeVisible()
    await expect(page.locator('.app-update-panel .app-update-release-card')).not.toContainText(
      '<h1>',
    )
    const notes = modal.locator('.release-notes')
    await expect(notes.locator('h1')).toContainText('InkCube v9.9.10 · Release Notes 修复')
    await expect(notes.locator('h2')).toHaveText('更新内容')
    await expect(notes.locator('blockquote')).toContainText('GitHub Atom HTML')
    await expect(notes.locator('.release-task.is-done')).toContainText('✓')
    await expect(notes.locator('table')).toContainText('API fallback')
    await expect(notes.locator('table')).toContainText('已渲染')
    await expect(notes.locator('pre.release-code')).toContainText('const notes = "html"')
    await expect(notes).not.toContainText('<h1>')
    expect(
      await page.evaluate(
        () => (window as unknown as { __htmlUpdateXss?: number }).__htmlUpdateXss,
      ),
    ).toBeUndefined()
  } finally {
    try {
      await app.close()
    } finally {
      server.close()
      rmSync(userData, { recursive: true, force: true })
    }
  }
})

test('真实 Electron：更新中心读取本地 Release feed、渲染 Markdown 且不再弹原生框', async () => {
  let feedRequests = 0
  const feed = {
    tag_name: 'v9.9.9',
    name: 'InkCube v9.9.9 · 更新中心真实链路',
    body: [
      '# InkCube v9.9.9 · 更新中心真实链路',
      '',
      '> **测试版** ｜ 规则包 `1.1.1` ｜ 真实 Electron 更新中心',
      '',
      '## Release 描述渲染',
      '',
      '- 标题、引用、表格与代码块均由应用内渲染',
      '  - 渲染器转义原始 HTML',
      '- [x] 原生弹框替换为应用内更新中心',
      '',
      '| 场景 | 结果 |',
      '| --- | ---: |',
      '| Release feed | **本地 HTTP** |',
      '',
      '```ts',
      'const update = "rendered"',
      '```',
      '',
      '<script>window.__updateXss = 1</script>',
    ].join('\n'),
    html_url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v9.9.9',
    published_at: '2026-12-16T12:00:00Z',
    prerelease: false,
    draft: false,
    assets: [
      { name: 'inkcube-9.9.9-x64.exe', size: 86_000_000 },
      { name: 'inkcube-9.9.9-x86_64.AppImage', size: 92_000_000 },
      { name: 'latest.yml', size: 1024 },
    ],
  }
  const server = createServer((request, response) => {
    feedRequests += 1
    if (request.url !== '/release') {
      response.writeHead(404)
      response.end()
      return
    }
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(feed))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-update-center-'))
  const root = process.cwd()
  const app = await electron.launch({
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userData}`,
      join(root, 'tests/electron/wrapper'),
    ],
    chromiumSandbox: false,
    env: {
      ...process.env,
      INKCUBE_USER_DATA: userData,
      INKCUBE_DISABLE_SAFE_STORAGE: '1',
      INKCUBE_PLUGIN_REGISTRY: 'off',
      INKCUBE_UPDATE_FEED_URL: `http://127.0.0.1:${port}/release`,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.waitForSelector('.app-shell')
    // 更新流程不能再调用 Electron 原生 MessageBox。
    await app.evaluate(({ dialog }) => {
      const state = globalThis as unknown as { __updateDialogCalls?: number }
      state.__updateDialogCalls = 0
      dialog.showMessageBox = (async () => {
        state.__updateDialogCalls = (state.__updateDialogCalls ?? 0) + 1
        return { response: 1, checkboxChecked: false }
      }) as typeof dialog.showMessageBox
    })
    const appUrl = page.url().split('#')[0]
    await page.goto(`${appUrl}#/settings`)
    await page.waitForSelector('.app-update-panel')
    await page.locator('.app-update-panel').getByRole('button', { name: '检查更新' }).click()
    const modal = page.locator('.update-center-modal')
    await expect(modal).toBeVisible()
    await expect(modal.locator('.update-hero')).toContainText('v9.9.9')
    await expect(modal.locator('.update-hero')).toContainText('InkCube v9.9.9 · 更新中心真实链路')
    await expect(modal.locator('.update-banner.is-info')).toContainText('开发模式')
    await expect(modal.locator('.update-meta-chip.is-warn')).toContainText('手动下载安装包')
    await expect(modal.getByRole('button', { name: '下载更新' })).toHaveCount(0)
    const notes = modal.locator('.release-notes')
    await expect(notes.locator('h2')).toHaveText('Release 描述渲染')
    await expect(notes.locator('blockquote')).toContainText('真实 Electron 更新中心')
    await expect(notes.locator('table')).toContainText('本地 HTTP')
    await expect(notes.locator('.release-task.is-done')).toHaveCount(1)
    await expect(notes.locator('pre.release-code')).toContainText('const update = "rendered"')
    await expect(notes).toContainText('<script>window.__updateXss = 1</script>')
    expect(
      await page.evaluate(() => (window as unknown as { __updateXss?: number }).__updateXss),
    ).toBeUndefined()
    await expect(modal.locator('.update-assets-card')).toContainText('inkcube-9.9.9-x64.exe')

    expect(feedRequests).toBeGreaterThanOrEqual(1)
    const dialogCalls = await app.evaluate(
      () => (globalThis as unknown as { __updateDialogCalls?: number }).__updateDialogCalls ?? 0,
    )
    expect(dialogCalls).toBe(0)
    const state = await page.evaluate(async () => {
      const ink = (globalThis as unknown as { ink: { app: { updateState(): Promise<unknown> } } })
        .ink
      return ink.app.updateState()
    })
    expect(state).toMatchObject({
      phase: 'available',
      canAutoUpdate: false,
    })
    expect((state as { currentVersion: string }).currentVersion).toMatch(/^0\.1\.\d+$/u)
    const invalid = await page.evaluate(async () => {
      const ink = (
        globalThis as unknown as {
          ink: { app: { installUpdate(mode: never): Promise<unknown> } }
        }
      ).ink
      try {
        await ink.app.installUpdate('later' as never)
        return ''
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })
    expect(invalid).toContain('IPC 参数不合法')

    await page.setViewportSize({ width: 1024, height: 900 })
    const framing = await page.evaluate(() => {
      const modalNode = document.querySelector<HTMLElement>('.update-center-modal')
      if (!modalNode) return null
      const rect = modalNode.getBoundingClientRect()
      return {
        left: rect.left,
        right: window.innerWidth - rect.right,
        width: rect.width,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    expect(framing).not.toBeNull()
    expect(framing?.left ?? 0).toBeGreaterThanOrEqual(16)
    expect(framing?.right ?? 0).toBeGreaterThanOrEqual(16)
    expect(framing?.width ?? 9999).toBeLessThanOrEqual(960)
    expect(framing?.overflow ?? 99).toBeLessThanOrEqual(1)
  } finally {
    try {
      await app.close()
    } finally {
      server.close()
      rmSync(userData, { recursive: true, force: true })
    }
  }
})
