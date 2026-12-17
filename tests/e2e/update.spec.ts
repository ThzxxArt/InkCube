import { expect, test } from './fixtures'

const release = {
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
    '普通段落 **加粗**、*斜体*、`inline` 与[发布说明](https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.66)。',
    '',
    '- 富文本 Release Notes 渲染',
    '  - 标题、表格与代码块',
    '- [x] 原生弹框替换为应用内更新中心',
    '- [ ] 下载进度实时同步',
    '',
    '| 场景 | 结果 |',
    '| --- | ---: |',
    '| 下载进度 | **实时** |',
    '| Release Notes | **已渲染** |',
    '',
    '```ts',
    'const phase = "available"',
    '```',
    '',
    '<img src=x onerror=alert(1)>',
  ].join('\n'),
  assets: [
    { name: 'inkcube-0.1.66-x64.exe', sizeBytes: 86 * 1024 * 1024, kind: 'windows' },
    { name: 'inkcube-0.1.66-x86_64.AppImage', sizeBytes: 92 * 1024 * 1024, kind: 'linux' },
    { name: 'latest.yml', sizeBytes: 1024, kind: 'metadata' },
  ],
}

test('更新中心：Release 描述富文本渲染、XSS 转义与链接拦截', async ({ page }) => {
  await page.goto('/#/settings')
  await page.waitForSelector('.app-update-panel')
  await page.evaluate((payload) => {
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
        release: payload,
      },
    })
  }, release)

  await page.locator('.app-update-panel').getByRole('button', { name: '检查更新' }).click()
  const modal = page.locator('.update-center-modal')
  await expect(modal).toBeVisible()
  await expect(modal).toContainText('发现新版本')
  await expect(modal.locator('.update-hero')).toContainText('v0.1.66')
  await expect(modal.locator('.update-hero')).toContainText(release.name)
  await expect(modal).toContainText('3 个发布资产')

  const notes = modal.locator('.release-notes')
  await expect(notes.locator('h1')).toContainText('InkCube v0.1.66')
  await expect(notes.locator('h2')).toHaveText('更新中心')
  await expect(notes.locator('blockquote')).toContainText('功能发行版')
  await expect(notes.locator('table')).toContainText('Release Notes')
  await expect(notes.locator('table')).toContainText('已渲染')
  await expect(notes.locator('pre.release-code')).toContainText('const phase = "available"')
  await expect(notes.locator('.release-task.is-done')).toHaveCount(1)
  await expect(notes).toContainText('<img src=x onerror=alert(1)>')
  await expect(modal.locator('img[src="x"]')).toHaveCount(0)

  await notes.locator('a[data-release-link]').click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __calls?: Array<{ method: string }> }).__calls ?? [],
      ),
    )
    .toContainEqual(expect.objectContaining({ method: 'app.openReleasePage' }))
  expect(page.url()).toContain('/#/settings')

  const assets = modal.locator('.update-assets-card')
  await expect(assets).toContainText('inkcube-0.1.66-x64.exe')
  await expect(assets).toContainText('86.0 MB')
  await expect(assets).toContainText('latest.yml')
})

test('更新中心：下载进度事件、下载完成与忙碌时安装保护', async ({ page }) => {
  await page.goto('/#/settings')
  await page.waitForSelector('.app-update-panel')
  await page.evaluate((payload) => {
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
        release: payload,
      },
    })
  }, release)

  await page.locator('.app-update-panel').getByRole('button', { name: '检查更新' }).click()
  const modal = page.locator('.update-center-modal')
  await expect(modal).toBeVisible()
  await modal.getByRole('button', { name: '下载更新' }).click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __calls?: Array<{ method: string }> }).__calls ?? [],
      ),
    )
    .toContainEqual(expect.objectContaining({ method: 'app.downloadUpdate' }))
  await expect(modal.locator('.update-progress-panel')).toContainText('正在下载更新安装包')
  await expect(modal.locator('[role="progressbar"]')).toHaveAttribute('aria-valuenow', '0')

  await page.evaluate((payload) => {
    const state = window as unknown as {
      __emitUpdateState?: (event: unknown) => void
    }
    state.__emitUpdateState?.({
      open: true,
      state: {
        phase: 'downloading',
        currentVersion: '0.1.50',
        canAutoUpdate: true,
        platform: 'linux',
        busy: false,
        message: '正在下载更新安装包…',
        release: payload,
        progress: {
          percent: 42.5,
          transferredBytes: 40 * 1024 * 1024,
          totalBytes: 92 * 1024 * 1024,
          bytesPerSecond: 5 * 1024 * 1024,
        },
      },
    })
  }, release)
  await expect(modal.locator('[role="progressbar"]')).toHaveAttribute('aria-valuenow', '43')
  await expect(modal.locator('.update-progress-panel')).toContainText('43%')
  await expect(modal.locator('.update-progress-panel')).toContainText('40.0 MB / 92.0 MB')
  await expect(modal.locator('.update-progress-panel')).toContainText('5.0 MB/s')

  await page.evaluate((payload) => {
    const state = window as unknown as {
      __emitUpdateState?: (event: unknown) => void
    }
    state.__emitUpdateState?.({
      open: true,
      state: {
        phase: 'downloaded',
        currentVersion: '0.1.50',
        canAutoUpdate: true,
        platform: 'linux',
        busy: true,
        message: '更新已下载完成；当前仍有生成/夜航任务在运行，建议退出时安装',
        release: payload,
        progress: {
          percent: 100,
          transferredBytes: 92 * 1024 * 1024,
          totalBytes: 92 * 1024 * 1024,
          bytesPerSecond: 0,
        },
      },
    })
  }, release)
  await expect(modal).toContainText('更新已下载完成')
  await expect(modal).toContainText('任务运行中')
  await expect(modal.getByRole('button', { name: '立即重启安装' })).toBeDisabled()
  await expect(modal.getByRole('button', { name: '退出时安装' })).toBeEnabled()

  await page.evaluate((payload) => {
    const state = window as unknown as {
      __emitUpdateState?: (event: unknown) => void
    }
    state.__emitUpdateState?.({
      open: true,
      state: {
        phase: 'downloaded',
        currentVersion: '0.1.50',
        canAutoUpdate: true,
        platform: 'linux',
        busy: false,
        message: '更新已下载完成，可立即重启安装',
        release: payload,
        progress: {
          percent: 100,
          transferredBytes: 92 * 1024 * 1024,
          totalBytes: 92 * 1024 * 1024,
          bytesPerSecond: 0,
        },
      },
    })
  }, release)
  await expect(modal.getByRole('button', { name: '立即重启安装' })).toBeEnabled()
  await modal.getByRole('button', { name: '立即重启安装' }).click()
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __calls?: Array<{ method: string; args: unknown[] }> }).__calls ??
          [],
      ),
    )
    .toContainEqual({ method: 'app.installUpdate', args: ['now'] })
  await expect(modal).toContainText('已安排安装')
  await expect(modal.getByRole('button', { name: '完成' })).toBeVisible()
})

test('更新中心：不支持自动更新的平台显示说明与手动下载入口', async ({ page }) => {
  await page.goto('/#/settings')
  await page.waitForSelector('.app-update-panel')
  await page.evaluate((payload) => {
    const state = window as unknown as {
      __setUpdateMock?: (patch: Record<string, unknown>) => void
    }
    state.__setUpdateMock?.({
      result: {
        status: 'available',
        currentVersion: '0.1.50',
        version: '0.1.66',
        canAutoUpdate: false,
        supportMessage: 'Linux 仅 AppImage 支持自动更新；deb 或源码包请手动下载新版本',
        message: '发现新版本 v0.1.66，可打开发布页手动下载',
        checkedAt: '2026-12-16T12:00:00Z',
        release: payload,
      },
    })
  }, release)

  await page.locator('.app-update-panel').getByRole('button', { name: '检查更新' }).click()
  const modal = page.locator('.update-center-modal')
  await expect(modal).toBeVisible()
  await expect(modal).toContainText('Linux 仅 AppImage 支持自动更新')
  await expect(modal.locator('.update-meta-chip.is-warn')).toContainText('手动下载安装包')
  await expect(modal.getByRole('button', { name: '下载更新' })).toHaveCount(0)
  await modal.getByRole('button', { name: '打开发布页下载' }).click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __calls?: Array<{ method: string }> }).__calls ?? [],
      ),
    )
    .toContainEqual(expect.objectContaining({ method: 'app.openReleasePage' }))
})

test('更新中心：兼容 GitHub Atom / electron-updater 返回的 HTML 发布说明', async ({ page }) => {
  const htmlRelease = {
    version: '0.1.68',
    tag: 'v0.1.68',
    name: 'InkCube v0.1.68 · HTML 发布说明兼容',
    publishedAt: '2026-12-17T12:00:00Z',
    url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.68',
    notes: [
      '<h1>InkCube v0.1.68 · <code>Release Notes</code> 修复</h1>',
      '<blockquote><p><strong>修复发行版</strong> ｜ 来自 GitHub Atom 的 HTML 正文</p></blockquote>',
      '<h2>更新内容</h2>',
      '<p>普通段落 <strong>加粗</strong> 与 <code>inline</code>。</p>',
      '<ul><li>第一项</li><li>第二项<ul><li>子项</li></ul></li>',
      '<li class="task-list-item"><input type="checkbox" checked disabled> 已完成</li></ul>',
      '<table><thead><tr><th align="left">来源</th><th align="right">状态</th></tr></thead>',
      '<tbody><tr><td align="left">releases.atom</td><td align="right"><strong>已渲染</strong></td></tr></tbody></table>',
      '<pre lang="ts"><code>const notes = &quot;html&quot;</code></pre>',
      '<p><a href="https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.68?x=1&amp;y=2">发布说明</a></p>',
      '<img src="https://evil.example/x.png" onerror="alert(1)" alt="远端图">',
      '<script>window.__htmlNotesXss = 1</script>',
    ].join(''),
    assets: [
      { name: 'inkcube-0.1.68-x64.exe', sizeBytes: 86 * 1024 * 1024, kind: 'windows' },
      { name: 'latest.yml', sizeBytes: 1024, kind: 'metadata' },
    ],
  }
  await page.goto('/#/settings')
  await page.waitForSelector('.app-update-panel')
  await page.evaluate((payload) => {
    const state = window as unknown as {
      __setUpdateMock?: (patch: Record<string, unknown>) => void
    }
    state.__setUpdateMock?.({
      result: {
        status: 'available',
        currentVersion: '0.1.50',
        version: '0.1.68',
        canAutoUpdate: true,
        checkedAt: '2026-12-17T12:00:00Z',
        release: payload,
      },
    })
  }, htmlRelease)

  await page.locator('.app-update-panel').getByRole('button', { name: '检查更新' }).click()
  const modal = page.locator('.update-center-modal')
  await expect(modal).toBeVisible()
  await expect(page.locator('.app-update-panel .app-update-release-card')).not.toContainText('<h1>')
  const notes = modal.locator('.release-notes')
  await expect(notes.locator('h1')).toContainText('InkCube v0.1.68 · Release Notes 修复')
  await expect(notes.locator('h2')).toHaveText('更新内容')
  await expect(notes.locator('blockquote')).toContainText('来自 GitHub Atom 的 HTML 正文')
  await expect(notes.locator('ul.release-list:not(.release-list-nested)')).toHaveCount(1)
  await expect(notes.locator('ul.release-list-nested')).toContainText('子项')
  await expect(notes.locator('.release-task.is-done')).toHaveCount(1)
  await expect(notes.locator('table')).toContainText('releases.atom')
  await expect(notes.locator('table')).toContainText('已渲染')
  await expect(notes.locator('pre.release-code')).toContainText('const notes = "html"')
  await expect(notes).toContainText('图片：远端图')
  await expect(modal.locator('img[src="https://evil.example/x.png"]')).toHaveCount(0)
  await expect(notes).not.toContainText('<h1>')
  expect(
    await page.evaluate(() => (window as unknown as { __htmlNotesXss?: number }).__htmlNotesXss),
  ).toBeUndefined()

  await notes.locator('a[data-release-link]').click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __calls?: Array<{ method: string }> }).__calls ?? [],
      ),
    )
    .toContainEqual(expect.objectContaining({ method: 'app.openReleasePage' }))
  expect(page.url()).toContain('/#/settings')
})

test('更新中心：主进程推送事件可全局打开弹框', async ({ page }) => {
  await page.goto('/#/')
  await page.waitForSelector('.app-shell')
  await page.evaluate((payload) => {
    const state = window as unknown as {
      __emitUpdateState?: (event: unknown) => void
    }
    state.__emitUpdateState?.({
      open: true,
      state: {
        phase: 'available',
        currentVersion: '0.1.50',
        canAutoUpdate: true,
        platform: 'win32',
        busy: false,
        message: '发现新版本 v0.1.66',
        checkedAt: '2026-12-16T12:00:00Z',
        release: payload,
      },
    })
  }, release)
  const modal = page.locator('.update-center-modal')
  await expect(modal).toBeVisible()
  await expect(modal).toContainText('InkCube v0.1.66 · 更新中心与发布说明渲染')
  await expect(modal.getByRole('button', { name: '下载更新' })).toBeVisible()
})
