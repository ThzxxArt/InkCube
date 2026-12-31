import type { Page } from '@playwright/test'
import type { InkBridge } from '@inkcube/contract'
import { expect, test } from './fixtures'

const STYLE_ACCENTS: Record<string, string> = {
  'cold-suspense': '#C8A15A',
  'hot-xuanhuan': '#D97A3A',
  'sweet-romance': '#D98AA6',
}

async function setProjectStyle(page: Page, style: string): Promise<void> {
  await page.evaluate((value) => {
    const win = window as unknown as {
      __setStyle?: (style: string) => void
      __emitDataChanged?: (event: unknown) => void
    }
    win.__setStyle?.(value)
    win.__emitDataChanged?.({
      channel: 'test:style',
      scopes: ['project'],
      projectId: 'demo-wugang',
      at: new Date().toISOString(),
    })
  }, style)
  const accent = STYLE_ACCENTS[style]
  if (!accent) return
  await expect
    .poll(async () =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue('--ink-accent').trim().toLowerCase(),
      ),
    )
    .toBe(accent.toLowerCase())
}

test('项目切换器从稿件台切书并刷新正文', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.page-header')
  await expect(page.locator('.page-header h1')).toContainText('雾里的第七码头')
  await expect(page.locator('.ink-editor-content')).toContainText('雾把码头吃掉了')

  await page.locator('.project-switcher-trigger').click()
  const panel = page.locator('.project-switcher-panel')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('长夜账本')
  await panel.locator('.project-switcher-item', { hasText: '长夜账本' }).click()

  await expect(page).toHaveURL(/\/p\/demo-changye\/manuscript\/11/)
  await expect(page.locator('.titlebar-project')).toContainText('长夜账本')
  await expect(page.locator('.page-header h1')).toContainText('第11章 长夜')
  await expect(page.locator('.ink-editor-content')).toContainText('长夜压在城头')
})

test('项目切换器在指挥台保持当前区块', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.locator('.project-switcher-trigger').click()
  await page.locator('.project-switcher-item', { hasText: '长夜账本' }).click()
  await expect(page).toHaveURL(/\/p\/demo-changye\/command$/)
  await expect(page.locator('.titlebar-project')).toContainText('长夜账本')
})

test('命令面板可直接切换到另一项目', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.keyboard.press('Control+K')
  await page.waitForSelector('.command-panel')
  await page.keyboard.type('长夜')
  const result = page.locator('.command-result', { hasText: '切换到《长夜账本》' })
  await expect(result).toBeVisible()
  await result.click()
  await expect(page).toHaveURL(/\/p\/demo-changye\/command$/)
  await expect(page.locator('.titlebar-project')).toContainText('长夜账本')
})

test('书架支持置顶、最近打开与筛选空态', async ({ page }) => {
  await page.goto('/#/')
  await page.waitForSelector('.project-card')
  const second = page.locator('.project-card', { hasText: '长夜账本' })
  await second.locator('.project-pin').click()
  await expect(second.locator('.project-pin')).toHaveClass(/pinned/)

  await page.reload()
  await page.waitForSelector('.project-card')
  await expect(page.locator('.project-card').first()).toContainText('长夜账本')
  await expect(page.locator('.project-card').first().locator('.project-pin')).toHaveClass(/pinned/)

  await page.getByPlaceholder('搜索书名 / 平台').fill('不存在的书')
  await expect(page.locator('.shelf-filter-empty')).toContainText('没有匹配的项目')
  await page.locator('.shelf-filter-empty').getByRole('button', { name: '清除筛选' }).click()
  await expect(page.locator('.project-card')).toHaveCount(2)
})

test('后台项目运行状态在切换器与书架可见', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-changye',
      chapterNo: 11,
      stage: 'P4',
      status: 'running',
      message: '评审与机检',
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.project-switcher-live')).toContainText('1 运行中')
  await page.locator('.project-switcher-trigger').click()
  await expect(page.locator('.project-switcher-item', { hasText: '长夜账本' })).toHaveClass(
    /running/,
  )

  await page.getByRole('link', { name: '书架' }).click()
  await page.waitForSelector('.project-card')
  await expect(page.locator('.project-card', { hasText: '长夜账本' })).toContainText('运行中')
})

test('1024 宽度下标题栏与项目切换器不横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 })
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
  await page.locator('.project-switcher-trigger').click()
  await expect(page.locator('.project-switcher-panel')).toBeVisible()
  const panelBox = await page.locator('.project-switcher-panel').boundingBox()
  expect(panelBox?.width ?? 0).toBeGreaterThan(300)
  expect((panelBox?.x ?? 0) + (panelBox?.width ?? 0)).toBeLessThanOrEqual(1024)
})

test('重载后按主进程快照恢复后台任务并可中止', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { __runtimeOperations?: unknown[] }
    state.__runtimeOperations = [
      {
        key: 'chapter:demo-wugang:4',
        projectId: 'demo-wugang',
        kind: 'chapter',
        label: '章节生成',
        chapterNo: 4,
        startedAt: '2026-12-08T01:00:00.000Z',
      },
      {
        key: 'nightrun:demo-changye',
        projectId: 'demo-changye',
        kind: 'nightrun',
        label: '夜航',
        startedAt: '2026-12-08T01:01:00.000Z',
      },
    ]
  })
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await expect(page.locator('.project-switcher-live')).toContainText('2 运行中')
  await expect(page.locator('.global-live')).toContainText('章节生成')
  await expect(page.locator('.global-live')).toContainText('后台运行')
  await expect(page.locator('.titlebar-actions')).toContainText('夜航 · 长夜账本')

  await page.locator('.project-switcher-trigger').click()
  const tasks = page.locator('.project-switcher-tasks')
  await expect(tasks).toContainText('后台任务')
  await expect(tasks).toContainText('雾港档案 · 章节生成 · 第 4 章')
  await expect(tasks).toContainText('长夜账本 · 夜航')
  await tasks.locator('.project-switcher-task').first().getByRole('button').click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __cancelledRuns?: string[] }).__cancelledRuns ?? [],
      ),
    )
    .toContain('chapter:demo-wugang:4')

  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    location.hash = '#/p/demo-wugang/command?nightrun=1'
  })
  await expect(page.locator('.nightrun-modal')).toContainText('夜航正在《长夜账本》后台运行')

  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await expect(page.locator('.ink-editor-content')).toHaveAttribute('contenteditable', 'false')
  await expect(page.getByRole('button', { name: '生成这一章' })).toBeDisabled()
})

test('重载后夜航任务在本项目内恢复并可中止', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as {
      __runtimeOperations?: unknown[]
      __cancelledRuns?: string[]
    }
    state.__runtimeOperations = [
      {
        key: 'nightrun:demo-wugang',
        projectId: 'demo-wugang',
        kind: 'nightrun',
        label: '夜航',
        startedAt: '2026-12-08T01:00:00.000Z',
      },
    ]
  })
  await page.goto('/#/p/demo-wugang/command?nightrun=1')
  await page.waitForSelector('.nightrun-modal')
  await expect(page.locator('.titlebar-actions')).toContainText('夜航 · 雾港档案')
  await expect(page.locator('.nightrun-modal')).toContainText('已从主进程恢复后台夜航状态')
  const cancel = page.locator('.nightrun-modal').getByRole('button', { name: '中止后台夜航' })
  await expect(cancel).toBeEnabled()
  await cancel.click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __cancelledRuns?: string[] }).__cancelledRuns ?? [],
      ),
    )
    .toContain('nightrun:demo-wugang')
})

test('夜航面板默认章数与预算来自契约常量', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command?nightrun=1')
  await page.waitForSelector('.nightrun-modal')
  const modal = page.locator('.nightrun-modal')
  await expect(modal.locator('.field', { hasText: '章数上限' }).locator('input')).toHaveValue('5')
  await expect(modal.locator('.field', { hasText: '预算上限' }).locator('input')).toHaveValue('8')
})

test('轨迹台展示模型请求、响应、用量与上下文装配', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/trace')
  await page.waitForSelector('.trace-run-card')
  const firstRun = page.locator('.trace-run-card', { hasText: 'run-000001' })
  await expect(firstRun).toContainText('deepseek-flash')
  await expect(firstRun).toContainText('↓1,240')
  await expect(firstRun).toContainText('¥0.03')
  await expect(page.locator('.trace-metrics-grid')).toContainText('¥0.03')
  await expect(page.locator('.trace-param-grid')).toContainText('draft')
  await expect(page.locator('.trace-message.system')).toContainText('你是 InkCube 的执笔')
  await expect(page.locator('.trace-message.user')).toContainText('雾里的第七码头')

  await page.getByRole('tab', { name: '响应' }).click()
  await expect(page.locator('.trace-response-view')).toContainText('第4章 雾里的第七码头')
  await expect(page.locator('.trace-usage-grid')).toContainText('1,240')
  await expect(page.locator('.trace-reasoning')).toContainText('推理内容')

  await page.getByRole('tab', { name: '上下文' }).click()
  await expect(page.locator('.trace-context-row', { hasText: 'ledger' })).toContainText(
    '超预算保留',
  )
  await expect(page.locator('.trace-context-row', { hasText: 'chapter_text' })).toContainText(
    'over_budget',
  )

  await page.getByRole('tab', { name: '事件流' }).click()
  await page.locator('.event-row').first().click()
  await expect(page.locator('.trace-event-payload')).toContainText('你是 InkCube 的执笔')

  await page.getByRole('tab', { name: '原始 JSON' }).click()
  await expect(page.locator('.trace-raw-grid')).toContainText('requestHash')

  const failedRun = page.locator('.trace-run-card', { hasText: 'run-000002' })
  await failedRun.click()
  await page.getByRole('tab', { name: '响应' }).click()
  await expect(page.locator('.trace-error-box')).toContainText('429')
  await expect(page.locator('.trace-error-box')).toContainText('INK_LLM_UNAVAILABLE')
})

test('轨迹台按状态与关键词筛选 run', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/trace')
  await page.waitForSelector('.trace-run-card')
  await expect(page.locator('.trace-run-card')).toHaveCount(2)
  await page.locator('.trace-toolbar input').fill('reviewer')
  await expect(page.locator('.trace-run-card')).toHaveCount(1)
  await expect(page.locator('.trace-run-card')).toContainText('run-000002')
  await page.locator('.trace-toolbar input').fill('')
  await page.locator('.trace-toolbar .n-select').first().click()
  await page.locator('.n-base-select-option', { hasText: '失败' }).click()
  await expect(page.locator('.trace-run-card')).toHaveCount(1)
  await expect(page.locator('.trace-run-card')).toContainText('run-000002')
})

test('指挥台显示后台运行任务并可跟随章节', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 6,
      stage: 'P7',
      status: 'running',
      message: '同步八类账本',
      operation: 'chapter',
      at: new Date().toISOString(),
    })
  })
  const live = page.locator('.command-live')
  await expect(live).toContainText('第 6 章')
  await expect(live).toContainText('P7')
  await expect(live).toContainText('同步八类账本')
  await live.getByRole('button', { name: '跟随到第 6 章' }).click()
  await expect(page).toHaveURL(/\/manuscript\/6/)
})

test('指挥台显示下一章驾驶舱与章节推进表', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.command-hero')
  await expect(page.locator('.command-hero')).toContainText('第 4 章')
  await expect(page.locator('.command-hero')).toContainText('继续写第 4 章')
  await expect(page.locator('.command-hero')).toContainText('目标 2600–3400 字')
  await expect(page.locator('.command-chapter-table tbody tr')).toHaveCount(6)
  await expect(page.locator('.command-chapter-table tbody tr.is-next')).toContainText('#004')
  await expect(page.locator('.command-chapter-table tbody tr.is-next')).toContainText('继续写')
  await page.locator('.command-chapter-table tbody tr', { hasText: '#004' }).click()
  await expect(page).toHaveURL(/\/manuscript\/4/)
})

test('指挥台通过 G-C 后生成下一章并推进归档', async ({ page }) => {
  await page.goto('/#/')
  await page.evaluate(() => {
    const state = window as unknown as {
      __setArchived?: (value: number) => void
      __setCheckpointPending?: (value: boolean) => void
      __emitDataChanged?: (event: unknown) => void
    }
    state.__setArchived?.(4)
    state.__setCheckpointPending?.(true)
    state.__emitDataChanged?.({
      channel: 'test:seed',
      scopes: ['project'],
      projectId: 'demo-wugang',
      at: new Date().toISOString(),
    })
    location.hash = '#/p/demo-wugang/command'
  })
  await page.waitForSelector('.command-hero')
  await expect(page.locator('.command-hero')).toContainText('第 5 章')
  await expect(page.locator('.gc-banner')).toContainText('G-C 归档抽查')
  await expect(page.locator('.command-hero')).toContainText('先处理闸门')
  await page.getByRole('button', { name: '通过 G-C' }).click()
  await expect(page.locator('.gc-banner')).toBeHidden()
  await expect(page.locator('.command-hero')).toContainText('生成第 5 章')
  await page.getByRole('button', { name: '生成第 5 章' }).click()
  await page.waitForSelector('.generate-modal')
  await expect(page.locator('.generate-modal')).toContainText('第 5 章')
  await expect(page.locator('.generate-modal')).toContainText('2600–3400 字')
  // 生成弹框是窄卡片，不能像默认 n-card 一样在 1440 宽视口里左右贴边。
  const generateBox = await page.locator('.generate-modal').boundingBox()
  expect(generateBox).not.toBeNull()
  expect(generateBox!.width).toBeLessThanOrEqual(680)
  expect(generateBox!.x).toBeGreaterThanOrEqual(24)
  expect(generateBox!.x + generateBox!.width).toBeLessThanOrEqual(1440 - 24)
  await page.getByRole('button', { name: '开始生成' }).click()
  await expect(page.locator('.command-result')).toContainText('第 5 章已归档')
  await expect(page.locator('.command-hero')).toContainText('第 6 章')
  await page.getByRole('button', { name: '继续第 6 章' }).click()
  await expect(page).toHaveURL(/\/manuscript\/6/)
})

test('稿件台空章禁用阶段动作，只保留生成入口', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/5')
  await page.waitForSelector('.ink-editor-content')
  await page.evaluate(() => {
    const state = window as unknown as {
      __setChapterText?: (no: number, text: string) => void
    }
    state.__setChapterText?.(6, '')
    location.hash = '#/p/demo-wugang/manuscript/6'
  })
  await page.waitForSelector('.ink-editor-content')
  await expect(page).toHaveURL(/\/manuscript\/6/)
  for (const name of [
    '评审 P4',
    '修订 P5',
    '去 AI 味',
    '一致性 P6',
    '语义 P6',
    '同步账本 P7',
    '定稿 P8',
  ]) {
    await expect(page.getByRole('button', { name })).toBeDisabled()
  }
  await expect(page.getByRole('button', { name: '提交 P4 门控' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '生成这一章' })).toBeEnabled()
})

test('单章流水线快速切章时旧状态不能覆盖新章', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const bridge = (window as unknown as { ink: InkBridge }).ink as unknown as {
      pipeline: { status: (projectId: string, chapterNo: number) => Promise<unknown> }
    }
    const original = bridge.pipeline.status
    bridge.pipeline.status = async (projectId: string, chapterNo: number) => {
      if (chapterNo === 5) await new Promise((resolve) => setTimeout(resolve, 600))
      const base = (await original(projectId, chapterNo)) as Record<string, unknown>
      return {
        ...base,
        projectId,
        chapterNo,
        stage: chapterNo === 4 ? 'P3' : 'P6',
      }
    }
  })
  const input = page.locator('.pipeline-board .n-input-number input')
  await input.fill('5')
  await input.press('Enter')
  await input.fill('4')
  await input.press('Enter')
  await page.waitForTimeout(900)
  await expect(input).toHaveValue('4')
  await expect(page.locator('.pipeline-board .pipeline-meta')).toContainText('阶段 P3')
})

test('单章流水线后台刷新不清空操作提示', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.getByRole('button', { name: '提交 P4 门控' }).click()
  await expect(page.locator('.pipeline-board')).toContainText('P4 门控通过')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitDataChanged?: (event: unknown) => void })
      .__emitDataChanged
    emit?.({
      channel: 'ink:pipeline:stage',
      scopes: ['pipeline'],
      projectId: 'demo-wugang',
      chapterNo: 4,
      at: new Date().toISOString(),
    })
  })
  await page.waitForTimeout(500)
  await expect(page.locator('.pipeline-board')).toContainText('P4 门控通过')
})

test('章节归档后失败任务从指挥台待处理队列消失', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.command-hero')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P4',
      status: 'failed',
      message: '第 4 章上次生成失败',
      operation: 'chapter',
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.command-tasks')).toContainText('上次生成失败')
  await page.evaluate(() => {
    const state = window as unknown as {
      __setArchived?: (value: number) => void
      __emitDataChanged?: (event: unknown) => void
    }
    state.__setArchived?.(4)
    state.__emitDataChanged?.({
      channel: 'ink:chapter:finalize',
      scopes: ['project', 'chapter', 'quality', 'pipeline'],
      projectId: 'demo-wugang',
      chapterNo: 4,
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.stat-card', { hasText: '已归档章数' })).toContainText('4')
  await expect(page.locator('.command-tasks')).not.toContainText('上次生成失败')
})

test('过期运行事件不再在稿件台显示远程生成提示', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 5,
      stage: 'P3',
      status: 'running',
      message: '已过期的旧任务',
      at: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
    })
  })
  await page.waitForTimeout(300)
  await expect(page.locator('.remote-stage-banner')).toHaveCount(0)
})

test('失败事件不会永久占用全局运行条和下一章', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P4',
      status: 'failed',
      message: '故意失败',
      operation: 'chapter',
      at: new Date().toISOString(),
    })
    location.hash = '#/p/demo-wugang/manuscript/3'
  })
  await page.waitForSelector('.ink-editor-content')
  await expect(page.locator('.global-live')).toHaveCount(0)
})

test('失败事件不能显示一个点了没反应的中止按钮', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P4',
      status: 'failed',
      message: '故意失败',
      operation: 'chapter',
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.global-live')).toContainText('失败')
  await expect(page.locator('.global-live-cancel')).toHaveCount(0)
})

test('稿件台切章后旧评审结果不能写进新章', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await page.evaluate(() => {
    const bridge = (window as unknown as { ink: InkBridge }).ink as unknown as {
      chapter: { review: (...args: unknown[]) => Promise<unknown> }
    }
    const original = bridge.chapter.review
    bridge.chapter.review = async (...args: unknown[]) => {
      await new Promise((resolve) => setTimeout(resolve, 600))
      return original(...args)
    }
  })
  await page.getByRole('button', { name: '评审 P4' }).click()
  await page.evaluate(() => {
    location.hash = '#/p/demo-wugang/manuscript/3'
  })
  await page.waitForSelector('.ink-editor-content')
  await page.waitForTimeout(900)
  await expect(page).toHaveURL(/\/manuscript\/3/)
  await expect(page.locator('.stage-toolbar')).not.toContainText('P4 评审 128 分')
})

test('稿件台切章后旧版本弹窗自动关闭', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await page.getByRole('button', { name: '查看版本' }).click()
  await page.waitForSelector('.revision-modal')
  await page.evaluate(() => {
    location.hash = '#/p/demo-wugang/manuscript/5'
  })
  await page.waitForSelector('.ink-editor-content')
  await expect(page).toHaveURL(/\/manuscript\/5/)
  await expect(page.locator('.revision-modal')).toHaveCount(0)
})

test('未归档生成结果在继续编辑后自动收起', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/5')
  await page.waitForSelector('.ink-editor-content')
  await page.evaluate(() => {
    const bridge = (window as unknown as { ink: InkBridge }).ink as unknown as {
      chapter: { generate: (...args: unknown[]) => Promise<unknown> }
    }
    bridge.chapter.generate = async () => ({
      chapterNo: 5,
      score: 95,
      archived: false,
      gatePass: false,
      costCents: 3,
      blocking: 1,
      blockingCodes: ['R-P-01'],
      status: 'skipped',
      minScore: 120,
      scorePassed: false,
      scoreAvailable: true,
      attempts: [],
      maxAttempts: 1,
      stopReason: 'score-below-threshold',
    })
  })
  await page.getByRole('button', { name: '生成这一章' }).click()
  await expect(page.locator('.generation-result')).toContainText('第 5 章未归档')
  await page.locator('.ink-editor-content').click()
  await page.keyboard.insertText('继续修改后的正文。')
  await expect(page.locator('.generation-result')).toHaveCount(0)
})

test('稿件台生成失败时保留可见错误信息', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/5')
  await page.waitForSelector('.ink-editor-content')
  await page.evaluate(() => {
    const bridge = (window as unknown as { ink: InkBridge }).ink as unknown as {
      chapter: { generate: (...args: unknown[]) => Promise<unknown> }
    }
    bridge.chapter.generate = async () => {
      throw new Error('模拟生成失败：预算不足')
    }
  })
  await page.getByRole('button', { name: '生成这一章' }).click()
  await expect(page.locator('.generation-progress')).toContainText('模拟生成失败：预算不足')
})

test('指挥台评分图显示门槛并可跳到章节', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.score-chart')
  await expect(page.locator('.score-threshold')).toContainText('门槛 120')
  await expect(page.locator('.score-bar')).toHaveCount(4)
  await page.locator('.score-bar').first().click()
  await expect(page).toHaveURL(/\/manuscript\/1/)
})

test('稿件台草稿保存、章节导航与专注模式', async ({ page }) => {
  // 关闭自动保存，确保“切章前落盘”由导航逻辑触发，而不是 800ms 防抖抢先保存。
  await page.goto('/#/settings')
  const autoSaveRow = page.locator('.switch-row', { hasText: '正文自动保存' })
  await autoSaveRow.getByRole('switch').click()
  await expect(autoSaveRow.getByRole('switch')).toHaveAttribute('aria-checked', 'false')

  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await expect(page.locator('.page-header')).toContainText('人工修订 1 轮 · 自动修订 0 轮')
  const unique = '守卫测试：这一句在切换章节前必须保存。'
  await page.locator('.ink-editor-content').click()
  await page.keyboard.insertText(unique)
  await expect(page.locator('.editor-footer')).toContainText('未保存')
  await expect(page.locator('.manuscript-save-tag')).toContainText('未保存')
  await expect(page.locator('.word-target')).toContainText('目标 2600–3400')
  await expect(page.locator('.word-target')).toContainText('低于目标')

  await page.getByRole('button', { name: '下一章' }).click()
  await expect(page).toHaveURL(/\/manuscript\/5/)
  await expect(page.locator('.manuscript-save-tag')).toContainText('已保存')
  const savedBeforeSwitch = await page.evaluate(async () => {
    const ink = (globalThis as unknown as { ink: InkBridge }).ink
    return (await ink.chapter.read('demo-wugang', 4)).text
  })
  expect(savedBeforeSwitch).toContain(unique)

  await page.getByRole('button', { name: '上一章' }).click()
  await expect(page).toHaveURL(/\/manuscript\/4/)
  await page.locator('.ink-editor-content').click()
  const second = 'Ctrl+S 测试：这一句必须立即保存。'
  await page.keyboard.insertText(second)
  await expect(page.locator('.editor-footer')).toContainText('未保存')
  await page.keyboard.press('Control+S')
  await expect(page.locator('.editor-footer')).toContainText('已保存')
  const savedByShortcut = await page.evaluate(async () => {
    const ink = (globalThis as unknown as { ink: InkBridge }).ink
    return (await ink.chapter.read('demo-wugang', 4)).text
  })
  expect(savedByShortcut).toContain(second)

  await page.getByRole('button', { name: '专注写作' }).click()
  await expect(page.locator('.manuscript-page')).toHaveClass(/manuscript-focus/)
  await expect(page.locator('.manuscript-left')).toBeHidden()
  await page.getByRole('button', { name: '退出专注' }).click()
  await expect(page.locator('.manuscript-left')).toBeVisible()
})

test('归档后单章流水线自动切到下一章', async ({ page }) => {
  await page.goto('/#/')
  await page.evaluate(() => {
    const state = window as unknown as {
      __setPipelineStage?: (value: string) => void
      __setCheckpointPending?: (value: boolean) => void
    }
    state.__setPipelineStage?.('P9')
    state.__setCheckpointPending?.(true)
    location.hash = '#/p/demo-wugang/command'
  })
  await page.waitForSelector('.pipeline-board')
  await expect(page.locator('.pipeline-board')).toContainText('阶段 P9')
  await page.getByRole('button', { name: '通过 G-C' }).click()
  await page.getByRole('button', { name: '归档并结束' }).click()
  await expect(page.locator('.pipeline-board .n-input-number input')).toHaveValue('5')
  await expect(page.locator('.pipeline-board')).toContainText('已切换到第 5 章')
})

test('命令面板搜索并跳转到章节', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.app-shell')
  await page.keyboard.press('Control+K')
  await page.waitForSelector('.command-panel')
  await page.keyboard.type('码头')
  await page.waitForSelector('.command-result')
  await expect(page.locator('.command-result').first()).toContainText('第4章')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/manuscript\/4/)
  await expect(page.locator('.page-header h1')).toContainText('雾里的第七码头')
})

test('生成中活动面板显示呼吸灯、计时与流式预览', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.page-header')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitActivity?: (activity: unknown) => void })
      .__emitActivity
    emit?.({
      scope: 'chapter',
      projectId: 'demo-wugang',
      chapterNo: 4,
      active: true,
      kind: 'text',
      stage: '正在撰写正文…',
      textTail: '雾把码头吃掉了，连灯都只剩一团黄。',
      textChars: 18,
      reasoningChars: 862,
      elapsedMs: 12_000,
    })
  })
  const panel = page.locator('.model-activity')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('正在撰写正文')
  await expect(panel).toContainText('正文 18 字')
  await expect(panel).toContainText('思考 862 字')
  await expect(page.locator('.model-activity-preview')).toContainText('雾把码头吃掉了')
  const animation = await page
    .locator('.model-activity-pulse i')
    .evaluate((element) => getComputedStyle(element).animationName)
  expect(animation).toContain('model-activity-breathe')

  await page.evaluate(() => {
    const emit = (window as unknown as { __emitActivity?: (activity: unknown) => void })
      .__emitActivity
    emit?.({
      scope: 'chapter',
      projectId: 'demo-wugang',
      chapterNo: 4,
      active: false,
      kind: 'done',
      stage: '第 4 章已归档 · 128 分',
      textTail: '雾把码头吃掉了。',
      textChars: 9,
      reasoningChars: 900,
      elapsedMs: 63_000,
    })
  })
  await expect(panel).toHaveClass(/is-done/)
  await expect(panel).toContainText('第 4 章已归档')
})

test('P0–P9 阶段事件实时更新灯带与运行条', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P7',
      status: 'running',
      message: '同步八类账本',
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.pipeline-live')).toContainText('P7')
  await expect(page.locator('.pipeline-live')).toContainText('运行中')
  await expect(page.locator('.pipeline-live')).toContainText('同步八类账本')
  await expect(page.locator('.pipeline-board .stage-node.running .stage-label')).toHaveText('P7')
  expect(await page.locator('.pipeline-board .stage-node.done').count()).toBeGreaterThanOrEqual(7)

  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P8',
      status: 'running',
      message: '摘要卡与交接',
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.pipeline-live')).toContainText('P8')
  await expect(page.locator('.pipeline-board .stage-node.running .stage-label')).toHaveText('P8')

  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P9',
      status: 'passed',
      message: '归档 · 128 分',
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.pipeline-live')).toContainText('P9')
  await expect(page.locator('.pipeline-live')).toContainText('已完成')
})

test('质量台趋势图有坐标、门槛线与说明', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/quality')
  await page.waitForSelector('.trend-chart')
  await expect(page.locator('.trend-chart .trend-dot')).toHaveCount(4)
  expect(await page.locator('.trend-chart .trend-axis-text').count()).toBeGreaterThan(4)
  await expect(page.locator('.trend-threshold-label')).toContainText('门槛 120')
  await expect(page.locator('.trend-caption')).toContainText('横轴为章节')
  const box = await page.locator('.trend-chart').boundingBox()
  expect(box?.height ?? 0).toBeGreaterThan(150)
})

test('单章流程运行时可从全局状态条中止', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P4',
      status: 'running',
      message: '评审与机检',
      operation: 'chapter',
      at: new Date().toISOString(),
    })
  })
  const cancel = page.locator('.global-live-cancel')
  await expect(cancel).toBeVisible()
  await expect(cancel).toContainText('中止')
  await cancel.click()
  await expect(cancel).toContainText('请求中')
})

test('取消中的阶段事件按已中止展示，不再误报已完成', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P4',
      status: 'cancelled',
      message: '已中止',
      operation: 'chapter',
      at: new Date().toISOString(),
    })
  })
  const live = page.locator('.pipeline-live')
  await expect(live).toHaveClass(/cancelled/)
  await expect(live).toContainText('已中止')
  await expect(live).not.toContainText('已完成')
  await expect(page.locator('.global-live')).toHaveCount(0)
})

test('流程运行中稿件台阶段按钮禁用，结束后恢复', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.stage-toolbar')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P4',
      status: 'running',
      message: '评审与机检',
      at: new Date().toISOString(),
    })
  })
  for (const name of [
    '评审 P4',
    '修订 P5',
    '去 AI 味',
    '一致性 P6',
    '语义 P6',
    '同步账本 P7',
    '定稿 P8',
  ]) {
    await expect(page.getByRole('button', { name })).toBeDisabled()
  }
  await expect(page.getByRole('button', { name: '生成这一章' })).toBeDisabled()
  await expect(page.locator('.manuscript-page')).toContainText('流程运行中')

  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P9',
      status: 'passed',
      message: '归档 · 128 分',
      at: new Date().toISOString(),
    })
  })
  await expect(page.getByRole('button', { name: '评审 P4' })).toBeEnabled()
  await expect(page.getByRole('button', { name: '生成这一章' })).toBeEnabled()
})

test('底部栏右侧文案跟随实时阶段，不与左侧灯带错位', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P6',
      status: 'running',
      message: '语义一致性校验',
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.dock')).toContainText('一致性校验第 4 章')
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P4',
      status: 'running',
      message: '评审与机检',
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.dock')).toContainText('评审第 4 章')
})

test('稿件台自动跟随下一章生成，底部栏显示生成章而不是旧路由章', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/3')
  await page.waitForSelector('.page-header')
  await expect(page).toHaveURL(/\/manuscript\/3/)
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitPipeline?: (event: unknown) => void }).__emitPipeline
    emit?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P0',
      status: 'running',
      message: '立项与项目约束',
      at: new Date().toISOString(),
    })
  })
  await expect(page).toHaveURL(/\/manuscript\/4/)
  await expect(page.locator('.global-live')).toContainText('第 4 章')
  await expect(page.locator('.dock .stage-node.running .stage-label')).toHaveText('P0')
})

test('数据变更广播会触发当前项目失效刷新', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  const before = await page.evaluate(
    () => (window as unknown as { __projectListCalls?: number }).__projectListCalls ?? 0,
  )
  await page.evaluate(() => {
    const emit = (window as unknown as { __emitDataChanged?: (event: unknown) => void })
      .__emitDataChanged
    emit?.({
      channel: 'ink:chapter:finalize',
      scopes: ['project', 'chapter', 'quality'],
      projectId: 'demo-wugang',
      chapterNo: 4,
      at: new Date().toISOString(),
    })
  })
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __projectListCalls?: number }).__projectListCalls ?? 0,
      ),
    )
    .toBeGreaterThan(before)
})

test('归档章数在侧栏与指挥台同步实时更新，无需切换页面', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await page.waitForSelector('.pipeline-board')
  await expect(page.locator('.sidebar')).toContainText('3 / 120 章')
  await page.evaluate(() => {
    ;(window as unknown as { __setArchived?: (value: number) => void }).__setArchived?.(7)
    const emit = (window as unknown as { __emitDataChanged?: (event: unknown) => void })
      .__emitDataChanged
    emit?.({
      channel: 'ink:chapter:finalize',
      scopes: ['project', 'chapter', 'quality'],
      projectId: 'demo-wugang',
      chapterNo: 7,
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.sidebar')).toContainText('7 / 120 章')
  await expect(page.locator('.stat-card', { hasText: '已归档章数' })).toContainText('7')
  await expect(page.locator('.titlebar-project')).toBeVisible()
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
  await page.goto('/#/')
  await page.evaluate(() => {
    const state = window as unknown as { __setCheckpointPending?: (value: boolean) => void }
    state.__setCheckpointPending?.(true)
    location.hash = '#/p/demo-wugang/command'
  })
  await page.waitForSelector('.pipeline-board')
  const foreshadowCard = page.locator('.stat-card', { hasText: '未回收伏笔' })
  await expect(foreshadowCard).toContainText('2')
  await expect(foreshadowCard).toContainText('1 条逾期')
  await expect(page.locator('.checkpoint-banner')).toContainText('G-C 归档抽查')
  await page.getByRole('button', { name: '抽查详情' }).click()
  const checkpointModal = page.locator('.checkpoint-modal')
  await expect(checkpointModal).toContainText('主线推进')
  await expect(checkpointModal).toContainText('实体 4')
  await expect(checkpointModal).toContainText('摘要卡')
  await expect(checkpointModal).toContainText('交接卡')
  const handoffJson = checkpointModal.getByTestId('handoff-json')
  const handoffText = await handoffJson.textContent()
  expect(handoffText).toContain('\n  "nextChapter": 4,')
  expect(handoffText).toContain('\n  "openThreads": [\n    "账本名字",\n    {')
  expect(handoffText).toContain('\n  "meta": {\n    "pov": "沈砚",')
  const riskBlock = checkpointModal
    .locator('.checkpoint-row', { hasText: '风险' })
    .locator('.json-block')
  await expect(riskBlock).toContainText('"等级": "低"')
  expect(await riskBlock.textContent()).toContain('\n  "说明": "门控通过"')
  await expect(checkpointModal.locator('.checkpoint-handoff')).toContainText('船票去向')
  await page.getByRole('button', { name: '通过并继续' }).click()
  await expect(page.locator('.checkpoint-banner')).toBeHidden()
  await expect(page.locator('.pipeline-board')).toContainText('阶段 P4')
  await page.getByRole('button', { name: '提交 P4 门控' }).click()
  await expect(page.locator('.pipeline-board')).toContainText('P4 门控通过')
  await page.getByRole('button', { name: '运行 P6 机检' }).click()
  await expect(page.locator('.pipeline-board')).toContainText('阶段 P6')
})

test('夜航遇 G-C 归档抽查挂起，通过后可继续剩余章节', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command?nightrun=1')
  await page.waitForSelector('.nightrun-modal')
  await page.evaluate(() => {
    const state = window as unknown as {
      __setNightRunPauseAtCheckpoint?: (value: boolean) => void
    }
    state.__setNightRunPauseAtCheckpoint?.(true)
  })
  const modal = page.locator('.nightrun-modal')
  await modal.getByRole('button', { name: '开始夜航' }).click()
  const gateAlert = modal.locator('.nightrun-gate-alert')
  await expect(gateAlert).toContainText('G-C 归档抽查待确认')
  await expect(gateAlert).toContainText('剩余 4 章')
  await expect(modal.locator('.nightrun-stats')).toContainText('G-C 待确认')
  await expect(modal.getByRole('button', { name: '开始夜航' })).toBeDisabled()

  await gateAlert.getByRole('button', { name: '通过 G-C 并继续夜航' }).click()
  const gateModal = page.locator('.checkpoint-modal')
  await expect(gateModal).toBeVisible()
  await expect(gateModal.getByTestId('handoff-json')).toContainText('"nextChapter": 5')
  await expect(gateModal.getByRole('button', { name: '通过并继续夜航' })).toBeVisible()
  await gateModal.getByRole('button', { name: '通过并继续夜航' }).click()
  await expect(gateModal).toBeHidden()

  await expect(modal.locator('.nightrun-stats')).toContainText('完成')
  await expect(modal.locator('.nightrun-gate-alert')).toBeVisible()
  await expect(modal.locator('.nightrun-gate-alert')).toContainText('G-C 归档抽查待确认')
  const starts = await page.evaluate(
    () =>
      (
        window as unknown as {
          __calls?: Array<{ method: string; args: unknown[] }>
        }
      ).__calls
        ?.filter((entry) => entry.method === 'nightRun.start')
        .map((entry) => (entry.args[0] as { chapters: number }).chapters) ?? [],
  )
  expect(starts).toEqual([5, 4])
})

test('设定集伏笔状态机与账本纠错可保存', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/world')
  await page.waitForSelector('.ledger-panel')
  await page.getByRole('button', { name: '改状态' }).first().click()
  await expect(page.locator('.entity-modal')).toContainText('伏笔状态机')
  await page.getByRole('button', { name: '保存伏笔状态' }).click()
  await expect(page.locator('.n-message').last()).toContainText('伏笔状态已更新')
  await page.getByRole('button', { name: '时间线' }).click()
  await page.getByRole('button', { name: '补录当前账本' }).click()
  await expect(page.locator('.entity-modal')).toContainText('账本条目纠正')
  await page.getByRole('button', { name: '保存账本纠正' }).click()
  await expect(page.locator('.n-message').last()).toContainText('账本条目已纠正')
})

test('设定集对账并标记实体冲突', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/world')
  await page.waitForSelector('.entity-card')
  await page.getByRole('button', { name: '扫描冲突' }).click()
  await expect(page.locator('.reconcile-panel')).toContainText('R-C-03')
  await expect(page.locator('.reconcile-panel')).toContainText('locked_drift')
  await expect(page.locator('.entity-card').first()).toContainText('冲突 ×1')
})

test('插件权限详情与生命周期日志', async ({ page }) => {
  await page.goto('/#/plugins')
  await page.waitForSelector('.plugin-card')
  await expect(page.locator('.plugin-runtime')).toContainText('插件运行时')
  await expect(page.locator('.plugin-runtime')).toContainText('gates 1')
  await page.getByRole('button', { name: '权限详情' }).first().click()
  await expect(page.locator('.entity-modal')).toContainText('ink-plugin-gatepack-webnovel')
  await expect(page.locator('.entity-modal')).toContainText('同名覆盖 1 个')
  await page.getByRole('button', { name: '关闭' }).click()
  await page.getByRole('button', { name: '查看日志' }).first().click()
  await expect(page.locator('.entity-modal')).toContainText('生命周期日志')
  await expect(page.locator('.entity-modal')).toContainText('install')
  await page.getByRole('button', { name: '关闭' }).click()
})

test('设置页分区导航与模型面板', async ({ page }) => {
  await page.goto('/#/settings')
  await page.waitForSelector('.settings-nav')
  await expect(page.locator('.settings-nav')).toContainText('模型与密钥')
  await expect(page.locator('.settings-model-panel')).toBeVisible()
  await expect(page.locator('.model-preset-grid')).toContainText('DeepSeek 官方')
  await expect(page.locator('.model-status-chips')).toContainText('Key 已配置')

  await page.locator('.model-tabs .n-tabs-tab', { hasText: '角色与模型' }).click()
  await expect(page.locator('.model-role-grid')).toContainText('执笔 · Drafter')
  await expect(page.locator('.model-role-grid')).toContainText('评审 · Reviewer')

  await page.locator('.model-tabs .n-tabs-tab', { hasText: '请求与容错' }).click()
  await expect(page.locator('.model-tabs')).toContainText('最大重试次数')
  await expect(page.locator('.model-tabs')).toContainText('Retry-After')

  await page.locator('.model-tabs .n-tabs-tab', { hasText: '模型目录' }).click()
  await expect(page.locator('.model-table')).toContainText('deepseek-flash')
  await expect(page.locator('.model-card', { hasText: 'deepseek-flash' })).toContainText('已选')

  await page.locator('.model-tabs .n-tabs-tab', { hasText: '连接与认证' }).click()
  await page.getByRole('button', { name: '测试连接' }).first().click()
  await expect(page.locator('.llm-test-result')).toContainText('非流式补全')
  await expect(page.locator('.llm-test-result')).toContainText('流式补全')
  await expect(page.locator('.llm-test-result')).toContainText('通过')

  await page.getByRole('button', { name: /外观与扩展/ }).click()
  await expect(page.locator('.settings-nav-item.active')).toContainText('外观与扩展')
  await expect(page.locator('#settings-appearance')).toBeVisible()
  await expect(page.locator('.settings-nav')).toContainText('数据与诊断')
})

test('模型设置支持本地无认证预设与能力覆盖', async ({ page }) => {
  await page.goto('/#/settings')
  await page.waitForSelector('.settings-model-panel')
  await page.locator('.model-tabs .n-tabs-tab', { hasText: '请求与容错' }).click()
  await expect(page.locator('.field', { hasText: '请求超时（秒）' }).locator('input')).toHaveValue(
    '2700',
  )
  await page.locator('.model-tabs .n-tabs-tab', { hasText: '模型目录' }).click()
  const card = page.locator('.model-card', { hasText: 'deepseek-flash' })
  await card.getByRole('button', { name: '覆盖' }).click()
  const modal = page.locator('.model-override-modal')
  await expect(modal).toContainText('覆盖模型能力 · deepseek-flash')
  await expect(modal.locator('input').first()).toHaveValue('deepseek-flash')
  await modal.getByRole('button', { name: '取消' }).click()

  await page.locator('.model-preset-card', { hasText: '本地 / 自建' }).click()
  await expect(page.locator('.model-status-chips')).toContainText('无认证')
  await page.locator('.model-tabs .n-tabs-tab', { hasText: '连接与认证' }).click()
  const baseUrlInput = page.getByPlaceholder('https://api.example.com/v1')
  await expect(baseUrlInput).toHaveValue('http://127.0.0.1:11434/v1')

  await page.locator('.model-preset-card', { hasText: 'OpenCode Go' }).click()
  await expect(baseUrlInput).toHaveValue('https://opencode.ai/inference/go/openai/v1')
  await expect(page.locator('.field', { hasText: 'Chat 输出上限字段' })).toBeVisible()
  const familyField = page.locator('.field', { hasText: 'OpenCode 接口族' })
  await familyField.locator('.n-select').click()
  await page.locator('.n-base-select-option', { hasText: 'Anthropic Messages' }).click()
  await expect(baseUrlInput).toHaveValue('https://opencode.ai/inference/go/anthropic/v1')
  await expect(page.locator('.field', { hasText: 'Chat 输出上限字段' })).toHaveCount(0)
  await familyField.locator('.n-select').click()
  await page.locator('.n-base-select-option', { hasText: 'OpenAI Chat' }).click()
  await expect(baseUrlInput).toHaveValue('https://opencode.ai/inference/go/openai/v1')
  await expect(page.locator('.field', { hasText: 'Chat 输出上限字段' })).toBeVisible()
})

test('开书向导铺满主舞台并实时预览创作档案', async ({ page }) => {
  await page.goto('/#/onboarding')
  await page.waitForSelector('.wizard-panel')
  const panel = await page.locator('.wizard-panel').boundingBox()
  const stage = await page.locator('.main-stage').boundingBox()
  expect(panel?.width ?? 0).toBeGreaterThan((stage?.width ?? 0) * 0.85)
  expect(
    await page
      .locator('.wizard-layout')
      .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length),
  ).toBe(2)

  await page.locator('.field', { hasText: '作者笔名' }).locator('input').fill('夜航员')
  await page
    .locator('.field', { hasText: '项目目录' })
    .getByRole('button', { name: '选择' })
    .click()
  await expect(page.locator('.wizard-preview')).toContainText('夜航员')
  await page.getByRole('button', { name: '下一步' }).click()
  await page
    .locator('.field', { hasText: '一句话 premise' })
    .locator('textarea')
    .fill('一个巡夜人在账本最后一页看见自己的名字。')
  await page.locator('.field', { hasText: '主线目标' }).locator('textarea').fill('追查妹妹失踪')
  await expect(page.locator('.wizard-preview')).toContainText(
    '一个巡夜人在账本最后一页看见自己的名字。',
  )
  await expect(page.locator('.wizard-preview')).toContainText('男频读者')
  await expect(page.locator('.wizard-preview')).toContainText('日更 4000 字')
})

test('禁用插件后侧边栏插件视图保持固定，插件页面下线', async ({ page }) => {
  await page.goto('/#/plugins')
  await page.waitForSelector('.plugin-card')
  const card = page.locator('.plugin-card', { hasText: 'ink-plugin-gatepack-webnovel' }).first()
  await card.getByRole('switch').click()
  await page.waitForTimeout(600)

  await page.evaluate(() => {
    window.location.hash = '#/p/demo-wugang/command'
  })
  await page.waitForSelector('.page-header')
  await expect(page.locator('.plugin-views-nav')).toHaveCount(1)
  await expect(page.locator('.plugin-views-nav')).toContainText('插件视图')
  await expect(page.locator('.plugin-nav-item')).toHaveCount(0)
  await expect(page.locator('.nav-item', { hasText: '平台合规' })).toHaveCount(0)

  await page.evaluate(() => {
    window.location.hash =
      '#/p/demo-wugang/plugin/ink-plugin-gatepack-webnovel/webnovel-compliance-view'
  })
  await expect(page.locator('.plugin-view-offline')).toBeVisible()
  await expect(page.locator('.plugin-view-offline')).toContainText('视图已下线')
  await expect(page.locator('.compliance-view')).toHaveCount(0)
})

test('侧边栏固定插件视图入口，插件页内导航切换页面', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/command')
  await expect(page.locator('.plugin-views-nav')).toHaveCount(1)
  await expect(page.locator('.plugin-views-nav')).toContainText('插件视图')
  await expect(page.locator('.plugin-nav-item')).toHaveCount(0)

  await page.locator('.plugin-views-nav').click()
  await expect(page).toHaveURL(/\/p\/demo-wugang\/plugin$/)
  await expect(page.locator('.plugin-view-nav')).toBeVisible()
  await expect(page.locator('.plugin-view-link')).toHaveCount(3)
  await expect(page.locator('.plugin-views-nav')).toHaveClass(/active/)

  await page.locator('.plugin-view-link', { hasText: '连续性审计' }).click()
  await expect(page).toHaveURL(/continuity-audit-view/)
  await expect(page.locator('.continuity-view')).toBeVisible()
  await expect(page.locator('.plugin-views-nav')).toHaveClass(/active/)
})

test('8 个风格包插件都存在，插件视图内只显示当前风格页', async ({ page }) => {
  await page.goto('/#/plugins')
  await page.waitForSelector('.plugin-card')
  await expect(page.locator('.plugin-card', { hasText: 'ink-plugin-style-' })).toHaveCount(8)
  await page.goto('/#/p/demo-wugang/plugin')
  await page.waitForSelector('.plugin-view-nav')
  await expect(page.locator('.plugin-view-link', { hasText: '冷硬悬疑风格' })).toHaveCount(1)
  await expect(page.locator('.plugin-view-link', { hasText: '热血玄幻风格' })).toHaveCount(0)
})

test('平台合规视图展示逐章命中与处理入口', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/plugin/ink-plugin-gatepack-webnovel/webnovel-compliance-view')
  await page.waitForSelector('.compliance-view')
  await expect(page.locator('.page-header')).toContainText('平台合规')
  await expect(page.locator('.compliance-explain')).toContainText('P3 初稿与 P5 修订')
  await expect(page.locator('.compliance-stats')).toContainText('命中章节')
  await expect(page.locator('.compliance-stats')).toContainText('平台范围')
  await expect(page.locator('.compliance-stats')).toContainText('fanqie、qidian')
  await expect(page.locator('.compliance-stats')).toContainText('清单配置')
  await expect(page.locator('.compliance-table')).toContainText('#004')
  await expect(page.locator('.compliance-table')).toContainText('R-X-01')
  await expect(page.locator('.compliance-table')).toContainText('平台禁词')
  await page.getByRole('button', { name: '打开稿件台' }).first().click()
  await expect(page.locator('.ink-editor-content')).toBeVisible()
})

test('连续性审计视图展示 R-C / SEM 命中与锁定设定', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/plugin/ink-plugin-agent-continuity/continuity-audit-view')
  await page.waitForSelector('.continuity-view')
  await expect(page.locator('.page-header')).toContainText('连续性审计')
  await expect(page.locator('.compliance-stats')).toContainText('锁定设定')
  await expect(page.locator('.compliance-explain')).toContainText('SEM-01..05')
  await expect(page.locator('.compliance-explain')).toContainText('本章最多 10 次调用')
  await expect(page.locator('.compliance-table')).toContainText('R-C-03')
  await expect(page.locator('.compliance-table')).toContainText('SEM-03')
  await expect(page.locator('.continuity-view')).toContainText('左眼有疤')
  await page.getByRole('button', { name: '打开稿件台' }).first().click()
  await expect(page.locator('.ink-editor-content')).toBeVisible()
})

test('冷硬悬疑风格视图展示目标区间与 R-S 偏差', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/plugin/ink-plugin-style-cold-suspense/cold-suspense-style-view')
  await page.waitForSelector('.style-profile-view')
  await expect(page.locator('.page-header')).toContainText('冷硬悬疑风格')
  await expect(page.locator('.compliance-stats')).toContainText('风格包')
  await expect(page.locator('.style-target-grid')).toContainText('18–26 字')
  await expect(page.locator('.style-target-grid')).toContainText('18%–28%')
  await expect(page.locator('.compliance-table')).toContainText('R-S-02')
  await expect(page.locator('.compliance-table')).toContainText('对话占比 46%')
})

test('直达非当前风格页显示明确不匹配而不是视图下线', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/plugin/ink-plugin-style-hot-xuanhuan/hot-xuanhuan-style-view')
  await page.waitForSelector('.style-profile-view')
  await expect(page.locator('.page-header')).toContainText('热血玄幻风格')
  await expect(page.locator('.style-profile-view .ink-danger')).toContainText(
    '当前项目风格是 cold-suspense',
  )
  await expect(page.locator('.style-target-grid')).toContainText('20–30 字')
  await expect(page.locator('.plugin-view-offline')).toHaveCount(0)
})

test('切换项目风格后主题与插件视图导航同步', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/plugin')
  await page.waitForSelector('.plugin-view-nav')
  await expect(page.locator('.plugin-views-nav')).toHaveCount(1)
  await expect(page.locator('.plugin-view-link', { hasText: '冷硬悬疑风格' })).toHaveCount(1)
  await expect(page.locator('.plugin-view-link', { hasText: '热血玄幻风格' })).toHaveCount(0)

  await setProjectStyle(page, 'hot-xuanhuan')
  await expect(page.locator('.plugin-view-link', { hasText: '热血玄幻风格' })).toHaveCount(1)
  await expect(page.locator('.plugin-view-link', { hasText: '冷硬悬疑风格' })).toHaveCount(0)

  await page.locator('.plugin-view-link', { hasText: '热血玄幻风格' }).click()
  await expect(page).toHaveURL(/hot-xuanhuan-style-view/)
  await page.waitForSelector('.style-profile-view')
  await expect(page.locator('.style-target-grid')).toContainText('20–30 字')
  await expect(page.locator('.style-target-grid')).toContainText('12%–22%')
  await expect(page.locator('.style-profile-view .ink-danger')).toHaveCount(0)

  await setProjectStyle(page, 'cold-suspense')
  await expect(page.locator('.plugin-view-link', { hasText: '冷硬悬疑风格' })).toHaveCount(1)
  await expect(page.locator('.plugin-view-link', { hasText: '热血玄幻风格' })).toHaveCount(0)
})

test('插件直达旧视图不会串到其它插件页', async ({ page }) => {
  await page.goto(
    '/#/p/demo-wugang/plugin/ink-plugin-gatepack-webnovel/webnovel-compliance-view-typo',
  )
  await expect(page.locator('.plugin-view-offline')).toBeVisible()
  await expect(page.locator('.plugin-view-offline')).toContainText('视图已下线')
  await expect(page.locator('.compliance-view')).toHaveCount(0)
})

test('插件市场支持搜索、分类与更新提示', async ({ page }) => {
  await page.goto('/#/plugins')
  await page.waitForSelector('.plugin-card')
  await page.locator('.plugin-tabs .n-tabs-tab', { hasText: '插件市场' }).click()
  await expect(page.getByPlaceholder('搜索市场插件、作者或标签')).toBeVisible()
  await expect(
    page.locator('.market-card', { hasText: 'ink-plugin-gatepack-webnovel' }),
  ).toContainText('内置目录')
  await expect(page.locator('.market-card', { hasText: '连续性审计 Pro' })).toContainText(
    '自定义索引',
  )
  await expect(page.locator('.market-card', { hasText: '对话节奏助手' })).toContainText(
    'GitHub 社区',
  )
  const marketCard = page.locator('.market-card', { hasText: 'ink-plugin-gatepack-webnovel' })
  await expect(marketCard).toContainText('更新到 v0.2.1')
  await marketCard.getByRole('button', { name: '更新到 v0.2.1' }).click()
  await expect(page.locator('.n-message').last()).toContainText('已更新')
  await page.getByPlaceholder('搜索市场插件、作者或标签').fill('节奏')
  await expect(page.locator('.market-card', { hasText: '对话节奏助手' })).toBeVisible()
  await expect(
    page.locator('.market-card', { hasText: 'ink-plugin-gatepack-webnovel' }),
  ).toHaveCount(0)
  await page.getByPlaceholder('搜索市场插件、作者或标签').fill('')
  await page.getByRole('button', { name: '写作辅助' }).click()
  await expect(page.locator('.market-card', { hasText: '对话节奏助手' })).toBeVisible()
  await expect(
    page.locator('.market-card', { hasText: 'ink-plugin-gatepack-webnovel' }),
  ).toHaveCount(0)
})

test('插件详情展示权限解释与校验状态', async ({ page }) => {
  await page.goto('/#/plugins')
  await page.waitForSelector('.plugin-card')
  const card = page.locator('.plugin-card', { hasText: 'ink-plugin-agent-continuity' }).first()
  await card.getByRole('button', { name: '权限详情' }).click()
  const modal = page.locator('.plugin-detail-modal')
  await expect(modal).toContainText('校验与权限')
  await expect(modal).toContainText('开发校验')
  await expect(modal).toContainText('调用模型（每章 ≤ 10 次）')
  await expect(modal).toContainText('连续性审计')
})

test('插件重载写入生命周期日志', async ({ page }) => {
  await page.goto('/#/plugins')
  await page.waitForSelector('.plugin-card')
  const card = page.locator('.plugin-card', { hasText: 'ink-plugin-agent-continuity' }).first()
  await card.getByRole('button', { name: '重载' }).click()
  await expect(page.locator('.n-message').last()).toContainText('已重载')
  await card.getByRole('button', { name: '查看日志' }).click()
  const modal = page.locator('.entity-modal')
  await expect(modal).toContainText('插件生命周期日志')
  await expect(modal).toContainText('reload')
})

test('指挥台蓝图生成完成前不提前显示 G-B 接受按钮', async ({ page }) => {
  await page.goto('/#/')
  await page.evaluate(() => {
    const state = window as unknown as { __setBlueprintExists?: (value: boolean) => void }
    state.__setBlueprintExists?.(false)
    location.hash = '#/p/demo-wugang/command'
  })
  await page.waitForSelector('.command-hero')
  await page.evaluate(() => {
    const bridge = (window as unknown as { ink: InkBridge }).ink as unknown as {
      blueprint: { generate: (...args: unknown[]) => Promise<unknown> }
    }
    const original = bridge.blueprint.generate
    bridge.blueprint.generate = async (...args: unknown[]) => {
      const report = await original(...args)
      await new Promise((resolve) => setTimeout(resolve, 700))
      return report
    }
  })
  await page.getByRole('button', { name: '生成蓝图与章卡' }).click()
  await expect(page.locator('.command-blueprint-result')).toBeVisible()
  await expect(page.locator('.gb-banner')).toHaveCount(0)
  await expect(page.locator('.gb-banner')).toContainText('G-B 蓝图确认')
})

test('指挥台切换项目后旧蓝图结果不写入新项目', async ({ page }) => {
  await page.goto('/#/')
  await page.evaluate(() => {
    const state = window as unknown as { __setBlueprintExists?: (value: boolean) => void }
    state.__setBlueprintExists?.(false)
    location.hash = '#/p/demo-wugang/command'
  })
  await page.waitForSelector('.command-hero')
  await page.evaluate(() => {
    const bridge = (window as unknown as { ink: InkBridge }).ink as unknown as {
      blueprint: { generate: (...args: unknown[]) => Promise<unknown> }
    }
    const original = bridge.blueprint.generate
    bridge.blueprint.generate = async (...args: unknown[]) => {
      const report = await original(...args)
      await new Promise((resolve) => setTimeout(resolve, 900))
      return report
    }
  })
  await page.getByRole('button', { name: '生成蓝图与章卡' }).click()
  await page.locator('.project-switcher-trigger').click()
  await page.locator('.project-switcher-item', { hasText: '长夜账本' }).click()
  await expect(page).toHaveURL(/\/p\/demo-changye\/command$/)
  await page.waitForTimeout(1400)
  await expect(page.locator('.command-blueprint-result')).toHaveCount(0)
})

test('指挥台生成蓝图并显示结果', async ({ page }) => {
  await page.goto('/#/')
  await page.evaluate(() => {
    const state = window as unknown as { __setBlueprintExists?: (value: boolean) => void }
    state.__setBlueprintExists?.(false)
    location.hash = '#/p/demo-wugang/command'
  })
  await page.waitForSelector('.page-header')
  await page.getByRole('button', { name: '生成蓝图与章卡' }).click()
  await expect(page.locator('.command-blueprint-result')).toContainText('3 卷')
  await expect(page.locator('.command-blueprint-result')).toContainText('10 张章卡')
  await expect(page.locator('.gb-banner')).toContainText('G-B 蓝图确认')
  await page.getByRole('button', { name: '就地编辑' }).click()
  await page.waitForSelector('.blueprint-modal')
  await expect(page.locator('.blueprint-editor')).toContainText('巡夜人')
  await page.getByRole('button', { name: '保存蓝图' }).click()
  await expect(page.locator('.n-message').last()).toContainText('蓝图已保存')
  await page.locator('.blueprint-modal').getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: '接受蓝图' }).click()
  await expect(page.locator('.gb-banner')).toBeHidden()
})

test('稿件台生成这一章并更新状态', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await page.getByRole('button', { name: '生成这一章' }).click()
  await expect(page.locator('.generation-result')).toContainText('第 4 章已归档')
  await expect(page.locator('.generation-result')).toContainText('继续第 5 章')
})

test('流程运行中 P3/P5 落盘后稿件台实时显示正文', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await page.evaluate(() => {
    const win = window as unknown as {
      __setChapterText?: (no: number, text: string) => void
      __emitPipeline?: (event: unknown) => void
      __emitDataChanged?: (event: unknown) => void
    }
    win.__setChapterText?.(4, '# 第4章 实时\n\nP3 落盘正文已到达。')
    win.__emitPipeline?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P3',
      status: 'running',
      operation: 'chapter',
      at: new Date().toISOString(),
    })
    win.__emitDataChanged?.({
      channel: 'ink:pipeline:stage',
      scopes: ['chapter', 'pipeline'],
      projectId: 'demo-wugang',
      chapterNo: 4,
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.ink-editor-content')).toContainText('P3 落盘正文已到达')

  await page.evaluate(() => {
    const win = window as unknown as {
      __setChapterText?: (no: number, text: string) => void
      __emitPipeline?: (event: unknown) => void
      __emitDataChanged?: (event: unknown) => void
    }
    win.__setChapterText?.(4, '# 第4章 修订\n\nP5 修订正文已到达。')
    win.__emitPipeline?.({
      projectId: 'demo-wugang',
      chapterNo: 4,
      stage: 'P5',
      status: 'passed',
      operation: 'chapter',
      at: new Date().toISOString(),
    })
    win.__emitDataChanged?.({
      channel: 'ink:pipeline:stage',
      scopes: ['chapter', 'pipeline'],
      projectId: 'demo-wugang',
      chapterNo: 4,
      at: new Date().toISOString(),
    })
  })
  await expect(page.locator('.ink-editor-content')).toContainText('P5 修订正文已到达')
})

test('稿件台阶段按钮：修订 / P6 / P7 / P8', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await expect(page.locator('.manuscript-left')).toContainText('本章章卡')
  await expect(page.locator('.beat-card')).toHaveCount(6)
  await expect(page.locator('.manuscript-right')).toContainText('本章涉及实体')
  await expect(page.locator('.manuscript-right')).toContainText('沈砚')
  await expect(page.locator('.manuscript-right .ink-chip.kind-character').first()).toContainText(
    '沈砚',
  )
  await expect(page.locator('.review-score-card')).toContainText('128')
  await expect(page.locator('.review-score-card')).toContainText('分数达标')
  await expect(page.locator('.review-score-card')).toContainText('门槛 120')
  await page.getByRole('button', { name: '评审 P4' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P4 评审')
  await page.getByRole('button', { name: '另存快照' }).click()
  await expect(page.locator('.snapshot-modal')).toBeVisible()
  await page.getByRole('button', { name: '保存快照' }).click()
  await expect(page.locator('.snapshot-modal')).toBeHidden()
  await page.getByRole('button', { name: '修订 P5' }).click()
  await expect(page.locator('.suggestion-modal')).toContainText('逐段接受')
  await expect(page.locator('.suggestion-hunk').first()).toBeVisible()
  await page.getByRole('button', { name: /接受所选/ }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P5 已接受')
  await expect(page.locator('.stage-toolbar')).toContainText('请先重新评审 P4')
  await expect(page.getByRole('button', { name: '一致性 P6' })).toBeDisabled()

  // 指挥台同步显示 P5 回归提示，且不再提供可绕过的“转到 P6/P7/...”按钮。
  await page.evaluate(() => {
    location.hash = '#/p/demo-wugang/command'
  })
  await page.waitForSelector('.pipeline-board')
  const board = page.locator('.pipeline-board')
  await expect(board).toContainText('P5 修订后正文已变化')
  await expect(board.getByRole('button', { name: '运行 P4 评审' })).toBeVisible()
  await expect(board.getByRole('button', { name: /转到 P[6-9]|转到 done/u })).toHaveCount(0)
  await page.evaluate(() => {
    location.hash = '#/p/demo-wugang/manuscript/4'
  })
  await page.waitForSelector('.stage-toolbar')

  await page.getByRole('button', { name: '评审 P4' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P4 评审')
  await expect(page.getByRole('button', { name: '一致性 P6' })).toBeEnabled()
  await page.getByRole('button', { name: '一致性 P6' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P6 通过')
  await page.getByRole('button', { name: '语义 P6' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P6 语义 5 项通过')
  await page.getByRole('button', { name: '同步账本 P7' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('势力 1')
  await page.getByRole('button', { name: '定稿 P8' }).click()
  await expect(page.locator('.stage-toolbar')).toContainText('P8 定稿完成')
})

test('稿件台去 AI 味精修：逐条勾选并应用，只改所选条目', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await page.getByRole('button', { name: '去 AI 味' }).click()
  const modal = page.locator('.polish-modal')
  await expect(modal).toBeVisible()
  await expect(modal).toContainText('逐条确认')
  await expect(modal).toContainText('修改前：套话 2')
  await expect(modal).toContainText('弱化副词 0.4/千字')
  await expect(modal).toContainText('上帝视角 1')
  await expect(modal).toContainText('短句占比 25.0%')
  await expect(modal).toContainText('修改后：套话 0')
  await expect(modal.locator('.suggestion-hunk')).toHaveCount(2)
  await expect(modal).toContainText('把泛化套话换成本场可见的具体画面')
  await page.setViewportSize({ width: 1024, height: 900 })
  const box = await modal.boundingBox()
  expect(box?.x ?? 0).toBeGreaterThanOrEqual(16)
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(1024 - 16)
  await page.setViewportSize({ width: 1440, height: 900 })
  // 取消第二处修改，只应用第一处，确保不是整章重写。
  await modal.getByRole('checkbox').nth(1).uncheck()
  await modal.getByRole('button', { name: /应用所选（1 处）/ }).click()
  await expect(modal).toBeHidden()
  await expect(page.locator('.stage-toolbar')).toContainText('去 AI 味精修已应用 1 处修改')
  await expect(page.locator('.stage-toolbar')).toContainText('请先重新评审 P4')
  await expect(page.getByRole('button', { name: '一致性 P6' })).toBeDisabled()
  await expect(page.locator('.ink-editor-content')).toContainText('雾把整座码头吞掉了')
  await expect(page.locator('.ink-editor-content')).toContainText(
    '沈砚想要找到账本，却听见身后有人喊他。',
  )
  const calls = await page.evaluate(
    () => (window as unknown as { __calls?: Array<{ method: string; args: unknown[] }> }).__calls,
  )
  const applied = calls?.filter((call) => call.method === 'chapter.applyHumanPolish') ?? []
  expect(applied).toHaveLength(1)
  expect((applied[0]?.args?.[2] as unknown[] | undefined)?.length).toBe(1)
})

test('质量台下载 Markdown 审稿报告', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/quality')
  await page.waitForSelector('.data-table')
  await expect(page.locator('.page-actions')).toContainText('成本 ¥1.06')
  await expect(page.locator('.page-actions')).toContainText('修订 6 轮')
  await expect(page.locator('.data-table tbody tr').first()).toContainText('72 / 38 / 14')
  await expect(page.locator('.data-table tbody tr').first()).toContainText('1 / 0')
  await expect(page.locator('.data-table tbody tr').first()).toContainText('¥0.16')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出审稿报告' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toContain('审稿报告')
})

test('书架导入既有稿：选择文件后预览章节边界', async ({ page }) => {
  await page.goto('/#/')
  await page.waitForSelector('.project-card')
  await page.getByRole('button', { name: '导入既有稿件' }).click()
  await page.waitForSelector('.import-modal')
  await page.locator('.import-modal').getByRole('button', { name: '选择' }).first().click()
  await expect(page.locator('.import-preview')).toContainText('第一章 雾')
  await expect(page.locator('.import-preview')).toContainText('第二章 灯')
})

test('书架恢复 .inkproject 弹窗可打开', async ({ page }) => {
  await page.goto('/#/')
  await page.waitForSelector('.project-card')
  await page.getByRole('button', { name: '恢复项目包' }).click()
  await page.waitForSelector('.entity-modal')
  await expect(page.locator('.entity-modal')).toContainText('恢复 .inkproject 项目包')
  await page.locator('.entity-modal').getByRole('button', { name: '取消' }).click()
  await expect(page.locator('.entity-modal')).toBeHidden()
})

test('质量台生成投稿包并展示 13 项自查', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/quality')
  await page.waitForSelector('.data-table')
  await page.getByRole('button', { name: '生成投稿包' }).click()
  await page.waitForSelector('.submission-modal')
  await page
    .locator('.submission-modal textarea')
    .first()
    .fill(
      '雾港的巡夜人替人跑码头，却在账本最后一页看见自己的名字。他必须在码头公会封锁全城之前，查清妹妹失踪与这本旧账的关系。浓雾一年比一年重，断电的夜里，旧船票、失踪名单与欠款账页把他推向更深的水面；天亮之前，他必须决定交出账本还是把自己的名字写进最后一页。',
    )
  await page.locator('.submission-modal').getByRole('button', { name: '生成投稿包' }).click()
  await expect(page.locator('.submit-summary')).toContainText('19/19')
  await expect(page.locator('.submission-modal')).toContainText('SC-01')
})

test('稿件台历史版本与豁免弹窗可打开', async ({ page }) => {
  await page.goto('/#/p/demo-wugang/manuscript/4')
  await page.waitForSelector('.ink-editor-content')
  await page.getByRole('button', { name: '查看版本' }).click()
  await page.waitForSelector('.revision-modal')
  await expect(page.locator('.revision-content')).toContainText('雾把码头吃掉了')
  await page.locator('.revision-modal').getByRole('button', { name: '关闭' }).click()
  await page
    .locator('.issue-card', { hasText: 'R-F-06' })
    .first()
    .getByRole('button', { name: '申请豁免' })
    .click()
  await page.waitForSelector('.snapshot-modal')
  await expect(page.locator('.snapshot-modal')).toContainText('R-F-06')
})
