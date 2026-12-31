import { expect, test } from './fixtures'

const routes = [
  ['书架', '/#/'],
  ['指挥台', '/#/p/demo-wugang/command'],
  ['稿件台', '/#/p/demo-wugang/manuscript/4'],
  ['章卡表', '/#/p/demo-wugang/outline'],
  ['设定集', '/#/p/demo-wugang/world'],
  ['质量台', '/#/p/demo-wugang/quality'],
  ['轨迹台', '/#/p/demo-wugang/trace'],
  ['插件视图', '/#/p/demo-wugang/plugin'],
  ['插件台', '/#/plugins'],
  ['设置', '/#/settings'],
  ['开书向导', '/#/onboarding'],
] as const

test('全部页面可直达且没有运行时错误', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  for (const [label, route] of routes) {
    await page.goto(route)
    await expect(page.locator('.app-shell'), `${label} 应渲染应用壳`).toBeVisible()
    await expect(page.locator('.page-header h1'), `${label} 应渲染页面标题`).toBeVisible()
  }
  expect(errors).toEqual([])
})

test('非法章号深链重定向到第 1 章，夜航 query 打开后即被消费', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/abc')
  await expect(page).toHaveURL(/#\/p\/demo-wugang\/manuscript\/1$/)
  await expect(page.locator('.ink-editor-content')).toBeVisible()

  await page.goto('/#/p/demo-wugang/command?nightrun=1')
  await page.waitForSelector('.nightrun-modal')
  await expect(page).not.toHaveURL(/nightrun=1/)
})

test('书架：删除必须输入完整书名，复制与导出携带真实参数', async ({ page }) => {
  await page.goto('/#/')
  const card = page.locator('.project-card', { hasText: '雾港档案' })
  await expect(card).toBeVisible()

  await card.getByRole('button', { name: '删除' }).click()
  const deleteModal = page.locator('.n-modal', { hasText: '删除项目' })
  await expect(deleteModal).toBeVisible()
  const deleteButton = deleteModal.getByRole('button', { name: '移入回收区' })
  await expect(deleteButton).toBeDisabled()
  await deleteModal.getByPlaceholder('雾港档案').fill('雾港')
  await expect(deleteButton).toBeDisabled()
  await deleteModal.getByPlaceholder('雾港档案').fill('雾港档案')
  await expect(deleteButton).toBeEnabled()
  await deleteButton.click()
  await expect(page.locator('.n-message').last()).toContainText('已移入回收区')
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __calls?: Array<{ method: string }> }).__calls ?? [],
      ),
    )
    .toContainEqual(
      expect.objectContaining({
        method: 'project.delete',
        args: [expect.objectContaining({ projectId: 'demo-wugang', confirmTitle: '雾港档案' })],
      }),
    )

  await card.getByRole('button', { name: '复制' }).click()
  const copyModal = page.locator('.n-modal', { hasText: '复制项目' })
  await expect(copyModal.locator('input').first()).toHaveValue('雾港档案·副本')
  await copyModal.getByRole('button', { name: '选择' }).click()
  await copyModal.getByRole('button', { name: '复制' }).click()
  await expect(page.locator('.n-message').last()).toContainText('项目已复制')

  await card.getByRole('button', { name: '导出' }).click()
  const exportModal = page.locator('.n-modal', { hasText: '导出项目' })
  const formatCards = exportModal.locator('.export-format-card')
  await expect(formatCards).toHaveCount(5)
  await expect(exportModal.locator('.n-select')).toHaveCount(0)
  for (const label of ['Markdown', '纯文本', 'DOCX', 'EPUB 3', '.inkproject 整包']) {
    await expect(exportModal.locator('.export-format-card', { hasText: label })).toBeVisible()
  }
  await exportModal.locator('.export-format-card', { hasText: 'EPUB 3' }).click()
  await expect(exportModal.locator('.switch-row', { hasText: '生成目录' })).toBeHidden()
  await exportModal.getByRole('button', { name: '导出' }).click()
  await expect(exportModal).toContainText('/tmp/inkcube-demo/exports/book.epub')
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __calls?: Array<{ method: string; args: unknown[] }> }).__calls ??
        [],
    ),
  ).toContainEqual(
    expect.objectContaining({
      method: 'export.project',
      args: ['demo-wugang', expect.objectContaining({ format: 'epub', includeToc: true })],
    }),
  )

  const bundleCard = exportModal.locator('.export-format-card', { hasText: '.inkproject 整包' })
  await expect(bundleCard).toBeInViewport()
  await bundleCard.click()
  await expect(bundleCard).toHaveAttribute('aria-checked', 'true')
  await expect(exportModal.locator('.export-format-card', { hasText: 'Markdown' })).toHaveAttribute(
    'aria-checked',
    'false',
  )
  await exportModal.getByRole('button', { name: '导出' }).click()
  await expect(exportModal).toContainText('/tmp/inkcube-demo/exports/book.inkproject')
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __calls?: Array<{ method: string; args: unknown[] }> }).__calls ??
        [],
    ),
  ).toContainEqual(
    expect.objectContaining({
      method: 'export.project',
      args: ['demo-wugang', expect.objectContaining({ format: 'bundle' })],
    }),
  )
})

test('设置：主题即时生效、数据维护与项目参数保存走真实 IPC', async ({ page }) => {
  await page.goto('/#/settings')
  await expect(page.locator('.page-header h1')).toHaveText('设置')
  await expect(page.locator('.settings-nav-item')).toHaveCount(4)
  // 版本号来自运行时 AppInfo，而不是界面写死。
  await expect(page.locator('.sidebar-footer')).toContainText('rulepack 1.1.1')
  await expect(page.locator('.entity-chip-row', { hasText: 'rulepack' })).toContainText(
    'rulepack 1.1.1',
  )

  const themeRow = page.locator('.settings-section', { hasText: '外观与语言' }).locator('.field', {
    hasText: '主题',
  })
  await themeRow.locator('.n-select').click()
  await page.locator('.n-base-select-option', { hasText: '亮色' }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light')

  await page.getByRole('button', { name: '校验并压缩数据库' }).click()
  await expect(page.locator('.n-message').last()).toContainText('数据库完整')
  await page.getByRole('button', { name: '立即备份' }).click()
  await expect(page.locator('.n-message').last()).toContainText('已备份')
  await page.getByRole('button', { name: '导出全部数据' }).click()
  await expect(page.locator('.n-message').last()).toContainText('全部数据：/tmp/inkcube-data.zip')
  await page.getByRole('button', { name: '生成诊断包' }).click()
  await expect(page.locator('.n-message').last()).toContainText(
    '诊断包：/tmp/inkcube-diagnostic.zip',
  )
  await page.getByRole('button', { name: '检查更新' }).click()
  const updateModal = page.locator('.update-center-modal')
  await expect(updateModal).toBeVisible()
  await expect(updateModal).toContainText('已是最新版本')
  await expect(updateModal.locator('.release-notes')).toContainText('InkCube v0.1.50')
  await updateModal.getByRole('button', { name: '稍后' }).click()
  await expect(updateModal).toBeHidden()

  const projectPanel = page.locator('#settings-project')
  await projectPanel.locator('input').first().fill('45')
  await page.getByRole('button', { name: '保存全部设置' }).click()
  await expect(page.locator('.n-message').last()).toContainText('设置已保存')
  const calls = await page.evaluate(
    () => (window as unknown as { __calls?: Array<{ method: string; args: unknown[] }> }).__calls,
  )
  expect(calls).toContainEqual(
    expect.objectContaining({
      method: 'project.update',
      args: [
        'demo-wugang',
        expect.objectContaining({
          budgetCents: 4500,
          minScore: 120,
          wordsMin: 2600,
          wordsMax: 3400,
        }),
      ],
    }),
  )
  expect(calls).toContainEqual(
    expect.objectContaining({
      method: 'settings.save',
      args: [expect.objectContaining({ theme: 'light' })],
    }),
  )
})

test('指挥台：切换项目后旧项目的慢看板请求不会覆盖新项目', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const ink = (
      globalThis as unknown as {
        ink: { worldbook: { foreshadows: unknown } }
      }
    ).ink
    const row = (code: string) => ({
      id: `fs-${code}`,
      code,
      title: code,
      state: 'planted',
      plantedChapter: 1,
      plannedPayoff: null,
      paidChapter: null,
      weight: 1,
    })
    ink.worldbook.foreshadows = async (projectId: string) => {
      if (projectId === 'demo-wugang') {
        await new Promise((resolve) => setTimeout(resolve, 600))
        return ['FS-001', 'FS-002', 'FS-003', 'FS-004', 'FS-005'].map(row)
      }
      return [row('FS-900')]
    }
  })
  await page.locator('.project-switcher-trigger').click()
  await page.locator('.project-switcher-item', { hasText: '长夜账本' }).click()
  await expect(page).toHaveURL(/\/p\/demo-changye\/command/)
  const card = page.locator('.stat-card', { hasText: '未回收伏笔' })
  await expect(card).toContainText('1')
  await page.waitForTimeout(700)
  await expect(card).toContainText('1')
})

test('命令面板：慢检索返回时不会覆盖更新的查询结果', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.app-shell')
  await page.evaluate(() => {
    const ink = (globalThis as unknown as { ink: { search: { query: unknown } } }).ink
    const hit = (title: string) => [
      {
        source: 'chapters',
        title,
        path: `chapters/${title}.md`,
        snippet: title,
        score: 1,
      },
    ]
    ink.search.query = async (_projectId: string, query: string) => {
      if (query === '旧') {
        await new Promise((resolve) => setTimeout(resolve, 500))
        return hit('旧结果')
      }
      return hit('新结果')
    }
  })
  await page.keyboard.press('Control+K')
  await expect(page.locator('.command-panel')).toBeVisible()
  const input = page.getByPlaceholder('搜索正文 / 设定 / 账本 / 摘要…')
  await input.fill('旧')
  await expect(page.locator('.command-panel')).toBeVisible()
  await page.waitForTimeout(220)
  await expect(page.locator('.command-panel')).toBeVisible()
  await input.fill('新')
  await expect(page.locator('.command-panel')).toBeVisible()
  await expect(page.locator('.command-result', { hasText: '新结果' })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.locator('.command-result', { hasText: '新结果' })).toBeVisible()
  await expect(page.locator('.command-result', { hasText: '旧结果' })).toHaveCount(0)
})

test('章卡表：筛选、新建与保存节拍写入真实项目', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/outline')
  await expect(page.locator('.data-table tbody tr')).toHaveCount(6)
  const search = page.getByPlaceholder('按标题 / 章号 / 状态筛选')
  await search.fill('P4')
  await expect(page.locator('.data-table tbody tr')).toHaveCount(1)
  await expect(page.locator('.data-table tbody tr').first()).toContainText('雾里的第七码头')
  await search.fill('不存在')
  await expect(page.locator('.data-table tbody')).toContainText('没有符合条件的章卡')

  await search.clear()
  await page.getByRole('button', { name: '新建章卡' }).click()
  const modal = page.locator('.entity-modal', { hasText: '章卡编辑' })
  await expect(modal.locator('input').first()).toHaveValue('第7章')
  await modal.getByRole('button', { name: '加一拍' }).click()
  await expect(modal.locator('.beat-row')).toHaveCount(7)
  const targetField = modal.locator('.field', { hasText: '目标字数区间' })
  await targetField.locator('input').nth(0).fill('2300')
  await targetField.locator('input').nth(1).fill('3100')
  await modal.getByRole('button', { name: '保存章卡' }).click()
  await expect(page.locator('.n-message').last()).toContainText('第 7 章章卡已保存')
  const calls = await page.evaluate(
    () => (window as unknown as { __calls?: Array<{ method: string; args: unknown[] }> }).__calls,
  )
  expect(calls).toContainEqual(
    expect.objectContaining({
      method: 'outline.savePlan',
      args: [
        'demo-wugang',
        7,
        expect.objectContaining({
          beats: expect.any(Array),
          wordTarget: { min: 2300, max: 3100 },
          wordTargetSource: 'manual',
        }),
      ],
    }),
  )
})

test('设定集：实体校验、伏笔终态理由与账本 JSON 错误处理', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/world')
  await expect(page.locator('.entity-card')).toHaveCount(4)

  await page.getByRole('button', { name: '新增实体' }).click()
  const entityModal = page.locator('.entity-modal', { hasText: '实体卡' })
  await entityModal.getByRole('button', { name: '保存实体' }).click()
  await expect(page.locator('.n-message').last()).toContainText('实体名称不能为空')
  await entityModal.getByPlaceholder('沈砚').fill('老刁')
  await entityModal.getByPlaceholder('阿砚、小沈').fill('刁叔')
  await entityModal.getByPlaceholder('左眼有疤').fill('左手缺一指')
  await entityModal.getByPlaceholder('例如：作者确认左眼伤疤改为右眼').fill('新增角色首次录入')
  await entityModal.locator('textarea').fill('码头管事，负责封锁东区。')
  await entityModal.getByRole('button', { name: '保存实体' }).click()
  await expect(page.locator('.n-message').last()).toContainText('实体已保存')

  await page.getByRole('button', { name: '新增伏笔' }).click()
  const foreshadowModal = page.locator('.entity-modal', { hasText: '伏笔状态机' })
  await foreshadowModal.getByPlaceholder('FS-001').fill('FS-003')
  await foreshadowModal
    .locator('label.field', { hasText: '标题' })
    .locator('input')
    .fill('失踪名单')
  await foreshadowModal.locator('.n-select').click()
  await page.locator('.n-base-select-option', { hasText: 'abandoned' }).click()
  await foreshadowModal.getByRole('button', { name: '保存伏笔状态' }).click()
  await expect(page.locator('.n-message').last()).toContainText('至少 10 个字')
  await foreshadowModal.locator('textarea').fill('作者决定删除这条线索，避免与主线冲突')
  await foreshadowModal.getByRole('button', { name: '保存伏笔状态' }).click()
  await expect(page.locator('.n-message').last()).toContainText('伏笔状态已更新')

  await page.getByRole('button', { name: '时间线' }).click()
  await page.getByRole('button', { name: '补录当前账本' }).click()
  const ledgerModal = page.locator('.entity-modal', { hasText: '账本条目纠正' })
  await ledgerModal.locator('textarea').first().fill('{bad json')
  await ledgerModal.getByRole('button', { name: '保存账本纠正' }).click()
  await expect(ledgerModal).toContainText('JSON')
  await ledgerModal
    .locator('textarea')
    .first()
    .fill(
      JSON.stringify(
        {
          chapterNo: 5,
          storyTime: '雾港夜-05',
          summary: '沈砚找到名单',
          location: '东区',
          cast: ['沈砚'],
        },
        null,
        2,
      ),
    )
  await ledgerModal.getByRole('button', { name: '保存账本纠正' }).click()
  await expect(page.locator('.n-message').last()).toContainText('账本条目已纠正')
})

test('夜航：从控制台启动并展示真实逐章报告', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command?nightrun=1')
  const modal = page.locator('.nightrun-modal')
  await expect(modal).toBeVisible()
  await expect(modal.locator('.field', { hasText: '章数上限' }).locator('input')).toHaveValue('5')
  await modal.getByRole('button', { name: '开始夜航' }).click()
  await expect(modal.locator('.nightrun-stats')).toContainText('完成')
  await expect(modal.locator('.nightrun-stats')).toContainText('1')
  await expect(modal.locator('.nightrun-stats')).toContainText('¥0.07')
  await expect(modal.locator('.data-table tbody tr')).toHaveCount(1)
  await expect(modal.locator('.data-table tbody tr')).toContainText('已归档')
})

test('插件市场：可安装条目发起真实安装并刷新贡献点', async ({ page }) => {
  await page.goto('/#/plugins')
  await page.locator('.plugin-tabs .n-tabs-tab', { hasText: '插件市场' }).click()
  const card = page.locator('.market-card', { hasText: '连续性审计 Pro' })
  await expect(card).toContainText('SHA256 已声明')
  await card.getByRole('button', { name: '安装' }).click()
  await expect(page.locator('.n-message').last()).toContainText('已安装 连续性审计 Pro')
  const calls = await page.evaluate(
    () => (window as unknown as { __calls?: Array<{ method: string; args: unknown[] }> }).__calls,
  )
  expect(calls).toContainEqual(
    expect.objectContaining({
      method: 'plugins.installMarket',
      args: ['ink-plugin-market-continuity'],
    }),
  )
})

test('质量台：筛选、导出报告与投稿包自查', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/quality')
  await expect(page.locator('.data-table tbody tr')).toHaveCount(6)
  const filter = page.locator('.quality-toolbar .n-select')
  await filter.click()
  await page.locator('.n-base-select-option', { hasText: '低于门槛' }).click()
  await expect(page.locator('.data-table tbody tr')).toHaveCount(1)
  await page.locator('.data-table tbody tr').first().click()
  await expect(page.locator('.quality-page')).toContainText('15 维详情')

  await filter.click()
  await page.locator('.n-base-select-option', { hasText: '已归档' }).click()
  await expect(page.locator('.data-table tbody tr')).toHaveCount(3)

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出审稿报告' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toContain('审稿报告.md')
  await expect(page.locator('.n-message').last()).toContainText('审稿报告已生成')

  await page.getByRole('button', { name: '生成投稿包' }).click()
  const submission = page.locator('.submission-modal')
  await expect(submission).toBeVisible()
  const synopsisInput = submission.locator('textarea').first()
  await synopsisInput.fill(
    '雾港的巡夜人替人跑码头，却在账本最后一页看见自己的名字。他必须在码头公会封锁全城之前，查清妹妹失踪与这本旧账的关系。浓雾一年比一年重，断电的夜里，旧船票、失踪名单与欠款账页把他推向更深的水面；天亮之前，他必须决定交出账本还是把自己的名字写进最后一页。',
  )
  await submission.getByRole('button', { name: '生成投稿包' }).click()
  await expect(submission.locator('.submit-summary')).toContainText('19/19')
  await expect(submission).toContainText('书名与标签')
  await expect(submission).toContainText('可投稿')
})

test('轨迹台：筛选、不变量、回放与报告', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/trace')
  await expect(page.locator('.trace-run-card')).toHaveCount(2)
  const status = page.locator('.trace-toolbar .n-select').first()
  await status.click()
  await page.locator('.n-base-select-option', { hasText: '失败' }).click()
  await expect(page.locator('.trace-run-card')).toHaveCount(1)
  await expect(page.locator('.trace-run-card')).toContainText('run-000002')

  await page.getByRole('tab', { name: '事件流', exact: true }).click()
  await expect(page.locator('.event-list')).toContainText('429')
  await page.getByRole('button', { name: '校验不变量' }).click()
  await expect(page.locator('.n-message').last()).toContainText('INV-TRACE / INV-SEQ / INV-TX 通过')
  await page.getByRole('button', { name: '回放', exact: true }).click()
  await expect(page.locator('.n-message').last()).toContainText('已重放为 run run-repl')

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 run 报告' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('run-000002-run-report.md')
})

test('稿件台：review=1 自动评审、定位批注并申请豁免', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4?review=1')
  await expect(page.locator('.review-score-card')).toContainText('分数达标')
  await expect(page).not.toHaveURL(/review=1/)

  const issue = page.locator('.issue-card', { hasText: 'R-F-06' })
  await expect(issue).toContainText('锚点有效')
  await issue.getByRole('button', { name: '申请豁免' }).click()
  const modal = page.locator('.n-modal', { hasText: '单条门控豁免' })
  await expect(modal).toBeVisible()
  await modal.locator('textarea').fill('这条是旧稿遗留的段首空格')
  await modal.getByRole('button', { name: '记录豁免' }).click()
  await expect(page.locator('.n-message').last()).toContainText('已记录单条豁免')
})

test('稿件台：P5 修订、历史版本、快照与 P6–P8 阶段动作', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.stage-toolbar')

  await page.getByRole('button', { name: '修订 P5' }).click()
  const suggestion = page.locator('.suggestion-modal')
  await expect(suggestion).toBeVisible()
  await expect(suggestion.locator('.suggestion-hunk')).toHaveCount(1)
  const accept = suggestion.getByRole('button', { name: /接受所选/ })
  await expect(accept).toBeEnabled()
  await suggestion.locator('.suggestion-hunk .n-checkbox').click()
  await expect(accept).toBeDisabled()
  await suggestion.locator('.suggestion-hunk .n-checkbox').click()
  await accept.click()
  await expect(page.locator('.n-message').last()).toContainText('修订建议已写入草稿')
  await expect(page.locator('.stage-toolbar')).toContainText('P5 修订后正文已变化')
  await expect(page.getByRole('button', { name: '一致性 P6' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '同步账本 P7' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '定稿 P8' })).toBeDisabled()

  await page.getByRole('button', { name: '查看版本' }).click()
  const revision = page.locator('.revision-modal')
  await expect(revision.locator('.revision-content')).toContainText('第4章 雾')
  await revision.getByRole('button', { name: '载入编辑器（不保存）' }).click()
  await expect(revision).toBeHidden()

  await page.getByRole('button', { name: '另存快照' }).click()
  const snapshot = page.locator('.snapshot-modal', { hasText: '另存修订快照' })
  await snapshot.locator('input').fill('回归快照')
  await snapshot.getByRole('button', { name: '保存快照' }).click()
  await expect(page.locator('.n-message').last()).toContainText('快照已保存')

  await page.getByRole('button', { name: '评审 P4' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P4 评审')
  await expect(page.getByRole('button', { name: '一致性 P6' })).toBeEnabled()
  await page.getByRole('button', { name: '一致性 P6' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P6 通过')
  await page.getByRole('button', { name: '语义 P6' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P6 语义 5 项通过')
  await page.getByRole('button', { name: '同步账本 P7' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P7 同步')
  await page.getByRole('button', { name: '定稿 P8' }).click()
  await expect(page.locator('.n-message').last()).toContainText('本章已定稿归档')
})

test('开书向导：目录与风格确认是硬校验，完整流程可创建项目', async ({ page }) => {
  await page.goto('/#/onboarding')
  await expect(page.locator('.wizard-step')).toHaveCount(5)
  await page.getByRole('button', { name: '下一步' }).click()
  await expect(page.locator('.ink-danger')).toContainText('请先选择项目目录')

  await page.getByRole('button', { name: '选择' }).click()
  await page.getByRole('button', { name: '下一步' }).click()
  await expect(page.locator('.wizard-step.active')).toContainText('故事定位')
  await page.getByRole('button', { name: '雾港账本' }).click()
  await expect(page.locator('.wizard-preview-premise')).toContainText('账本最后一页看见自己的名字')
  await page.getByRole('button', { name: '下一步' }).click()

  await page.getByRole('button', { name: '下一步' }).click()
  await expect(page.locator('.ink-danger')).toContainText('请先确认并锁定风格包')
  await page
    .locator('.switch-row', { hasText: '我确认并锁定该风格包' })
    .getByRole('checkbox')
    .click()
  await page.getByRole('button', { name: '下一步' }).click()
  const chooserPromise = page.waitForEvent('filechooser')
  await page.locator('.material-drop').click()
  const chooser = await chooserPromise
  await chooser.setFiles({
    name: '雾港总大纲.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('主角必须叫沈雾舟。\n第1章 借灯\n第2章 还灯'),
  })
  await expect(page.locator('.material-row')).toContainText('雾港总大纲.md')
  await expect(page.locator('.material-summary')).toContainText('共 1 份')
  await page.getByRole('button', { name: '下一步' }).click()
  await expect(page.locator('.wizard-step.active')).toContainText('预算与确认')
  const threshold = page.locator('.field', { hasText: '评分门槛' }).locator('input')
  await threshold.fill('128')
  await expect(page.locator('.wizard-preview-stats')).toContainText('128 / 150')
  await page.getByRole('button', { name: '创建项目并生成蓝图' }).click()
  await expect(page).toHaveURL(/\/p\/demo-wugang\/command/)
  await expect(page.locator('.n-message').last()).toContainText('蓝图已生成')
  const materialCalls = await page.evaluate(() =>
    ((window as unknown as { __calls?: Array<{ method: string }> }).__calls ?? []).filter((call) =>
      call.method.startsWith('materials.'),
    ),
  )
  expect(materialCalls.some((call) => call.method === 'materials.save')).toBe(true)
  const savedMaterials = await page.evaluate(async () => {
    const ink = (
      globalThis as unknown as { ink: { materials: { list(id: string): Promise<unknown[]> } } }
    ).ink
    return ink.materials.list('demo-wugang')
  })
  expect(savedMaterials).toHaveLength(1)
})
