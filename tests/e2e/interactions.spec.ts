import { expect, test } from './fixtures'

test('命令面板搜索并跳转到章节', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.app-shell')
  await page.keyboard.press('Control+K')
  await page.waitForSelector('.command-panel')
  await page.keyboard.type('码头')
  await page.waitForSelector('.command-result')
  await expect(page.locator('.command-result').first()).toContainText('第4章')
  await page.locator('.command-result').first().click()
  await expect(page).toHaveURL(/\/manuscript\/4/)
  await expect(page.locator('.page-header h1')).toContainText('雾里的第七码头')
})

test('设定集编辑实体并保存', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/world')
  await page.waitForSelector('.entity-card')
  await page.getByRole('button', { name: '编辑' }).first().click()
  await page.waitForSelector('.entity-modal')
  const name = page.locator('.entity-modal').getByPlaceholder('沈砚')
  await name.fill('沈砚')
  await page.getByRole('button', { name: '保存实体' }).click()
  await expect(page.locator('.entity-modal')).toBeHidden()
})

test('章卡编辑弹窗保存节拍', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/outline')
  await page.waitForSelector('.data-table')
  await page.getByRole('button', { name: '编辑章卡' }).first().click()
  await page.waitForSelector('.entity-modal')
  await expect(page.locator('.entity-modal')).toContainText('节拍（5–8）')
  await page.getByRole('button', { name: '保存章卡' }).click()
  await expect(page.locator('.entity-modal')).toBeHidden()
})

test('指挥台人工推进 P4 门控并迁移到 P6', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  const foreshadowCard = page.locator('.stat-card', { hasText: '未回收伏笔' })
  await expect(foreshadowCard).toContainText('2')
  await expect(foreshadowCard).toContainText('1 条逾期')
  await expect(page.locator('.pipeline-board')).toContainText('阶段 P4')
  await page.getByRole('button', { name: '提交 P4 门控' }).click()
  await expect(page.locator('.pipeline-board')).toContainText('P4 门控通过')
  await page.getByRole('button', { name: '转到 P6' }).click()
  await expect(page.locator('.pipeline-board')).toContainText('阶段 P6')
})

test('设定集对账并标记实体冲突', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/world')
  await page.waitForSelector('.entity-card')
  await page.getByRole('button', { name: '扫描冲突' }).click()
  await expect(page.locator('.reconcile-panel')).toContainText('R-C-03')
  await expect(page.locator('.entity-card').first()).toContainText('冲突 ×1')
})

test('指挥台生成蓝图并显示结果', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.page-header')
  await page.getByRole('button', { name: '生成蓝图' }).click()
  await expect(page.locator('.next-panel')).toContainText('3 卷')
  await expect(page.locator('.next-panel')).toContainText('10 张章卡')
})

test('稿件台生成这一章并更新状态', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await page.getByRole('button', { name: '生成这一章' }).click()
  await expect(page.locator('.generation-progress')).toContainText('已归档')
})

test('稿件台阶段按钮：修订 / P6 / P7 / P8', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await expect(page.locator('.manuscript-right')).toContainText('本章涉及实体')
  await expect(page.locator('.manuscript-right')).toContainText('沈砚')
  await page.getByRole('button', { name: '修订 P5' }).click()
  await expect(page.locator('.suggestion-modal')).toContainText('逐段接受')
  await expect(page.locator('.suggestion-hunk')).toHaveCount(1)
  await page.getByRole('button', { name: /接受所选/ }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P5 已接受')
  await page.getByRole('button', { name: '一致性 P6' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P6 通过')
  await page.getByRole('button', { name: '同步账本 P7' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('势力 1')
  await page.getByRole('button', { name: '定稿 P8' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P8 定稿完成')
})

test('质量台下载 Markdown 审稿报告', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/quality')
  await page.waitForSelector('.data-table')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出审稿报告' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toContain('审稿报告')
})
