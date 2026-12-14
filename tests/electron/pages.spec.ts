import { readFileSync, writeFileSync } from 'node:fs'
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
  writeFileSync(
    join(pageRoot, 'import-fixture.txt'),
    ['第一章 雾', '雾里有人。', '', '第二章 灯', '灯灭了。'].join('\n'),
    'utf8',
  )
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
      // 自动化测试不访问真实 GitHub；市场回退到随包官方目录。
      INKCUBE_PLUGIN_REGISTRY: 'off',
      // 自动化测试绕过原生文件选择器；生产环境不设置此变量。
      INKCUBE_IMPORT_ROOTS: pageRoot,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  app.process().stderr?.on('data', (chunk) => process.stderr.write(`[electron] ${chunk}`))
  app.process().stdout?.on('data', (chunk) => process.stdout.write(`[electron] ${chunk}`))
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    await page.setViewportSize({ width: 1280, height: 900 })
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

    const screenshot = async (name: string, resetScroll = true): Promise<void> => {
      if (resetScroll) {
        await page.evaluate(() => {
          document.querySelector<HTMLElement>('.main-stage')?.scrollTo({ top: 0, left: 0 })
        })
      }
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

    const assertModalFraming = async (selector: string, maxWidth?: number): Promise<void> => {
      const framing = await page.evaluate((modalSelector) => {
        const modal = document.querySelector<HTMLElement>(modalSelector)
        if (!modal) return null
        const rect = modal.getBoundingClientRect()
        const content = modal.querySelector<HTMLElement>('.n-card-content')
        return {
          top: rect.top,
          bottom: window.innerHeight - rect.bottom,
          left: rect.left,
          right: window.innerWidth - rect.right,
          width: rect.width,
          viewportWidth: window.innerWidth,
          contentScrollable: content ? content.scrollHeight > content.clientHeight : false,
          contentOverflowY: content ? getComputedStyle(content).overflowY : '',
        }
      }, selector)
      expect(framing, `${selector} 应存在`).not.toBeNull()
      if (!framing) return
      expect(framing.top, `${selector} 顶部安全边距`).toBeGreaterThanOrEqual(16)
      expect(framing.bottom, `${selector} 底部安全边距`).toBeGreaterThanOrEqual(16)
      expect(framing.left, `${selector} 左侧安全边距`).toBeGreaterThanOrEqual(16)
      expect(framing.right, `${selector} 右侧安全边距`).toBeGreaterThanOrEqual(16)
      expect(framing.width, `${selector} 不应铺满窗口`).toBeLessThanOrEqual(
        framing.viewportWidth - 32,
      )
      if (maxWidth !== undefined) {
        expect(framing.width, `${selector} 宽度上限`).toBeLessThanOrEqual(maxWidth + 1)
      }
      if (framing.contentScrollable) {
        expect(framing.contentOverflowY, `${selector} 超高内容应内部滚动`).toBe('auto')
      }
    }

    const assertLayout = async (name: string): Promise<void> => {
      const layout = await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('.main-stage')
        const pageNode = document.querySelector<HTMLElement>('.page')
        const dock = document.querySelector<HTMLElement>('.dock')
        const drawer = document.querySelector<HTMLElement>('.drawer')
        const sidebar = document.querySelector<HTMLElement>('.sidebar')
        if (!main || !pageNode || !dock || !sidebar) {
          return { missing: true }
        }
        const pageRect = pageNode.getBoundingClientRect()
        const dockRect = dock.getBoundingClientRect()
        const dockChildren = [...dock.children].map((child) => child.getBoundingClientRect())
        const drawerRect = drawer?.getBoundingClientRect()
        const boundary =
          drawerRect && drawerRect.width > 0
            ? drawerRect.left
            : document.documentElement.clientWidth
        return {
          missing: false,
          documentOverflow:
            document.documentElement.scrollWidth - document.documentElement.clientWidth,
          mainOverflow: main.scrollWidth - main.clientWidth,
          pageOverflow: pageNode.scrollWidth - pageNode.clientWidth,
          dockOverflowX: dock.scrollWidth - dock.clientWidth,
          dockOverflowY: dock.scrollHeight - dock.clientHeight,
          rightGap: boundary - pageRect.right,
          leftGap: pageRect.left - sidebar.getBoundingClientRect().right,
          bottomGap:
            document.documentElement.clientHeight -
            Math.max(...dockChildren.map((rect) => rect.bottom)),
          dockHeight: dockRect.height,
        }
      })
      expect(layout.missing, `${name} 缺少布局节点`).toBe(false)
      if (layout.missing) return
      expect(layout.documentOverflow, `${name} 文档横向溢出`).toBeLessThanOrEqual(1)
      expect(layout.mainOverflow, `${name} 主舞台横向溢出`).toBeLessThanOrEqual(1)
      expect(layout.pageOverflow, `${name} 页面横向溢出`).toBeLessThanOrEqual(1)
      expect(layout.dockOverflowX, `${name} 底栏横向溢出`).toBeLessThanOrEqual(1)
      expect(layout.dockOverflowY, `${name} 底栏纵向溢出`).toBeLessThanOrEqual(1)
      expect(layout.leftGap, `${name} 左侧安全边距`).toBeGreaterThanOrEqual(16)
      expect(layout.rightGap, `${name} 右侧安全边距`).toBeGreaterThanOrEqual(16)
      expect(layout.rightGap, `${name} 右侧边距不应过宽`).toBeLessThanOrEqual(40)
      expect(layout.bottomGap, `${name} 底部安全边距`).toBeGreaterThanOrEqual(8)
    }

    const go = async (route: string): Promise<void> => {
      await page.goto(`${appUrl}#${route}`)
      await page.waitForSelector('.app-shell')
      await page.waitForTimeout(250)
      await assertLayout(route)
    }

    await go('/')
    await expect(page.locator('.project-card').first()).toContainText(meta.title)
    await expect(page.locator('.project-card').first()).toContainText('3/12')
    await screenshot('01-shelf')

    await go(`/p/${meta.projectId}/command`)
    await expect(page.locator('.pipeline-board')).toContainText('阶段 P4')
    await expect(page.locator('.command-hero')).toContainText('第 4 章')
    await expect(page.locator('.command-chapter-table')).toContainText('#004')
    await expect(page.locator('.stat-card', { hasText: '未回收伏笔' })).toContainText('1')
    await screenshot('02-command')
    const lowContrastButtons = await page.evaluate(() => {
      const parse = (value: string): number[] => (value.match(/\d+(\.\d+)?/g) ?? []).map(Number)
      const luminance = (color: string): number => {
        const [r = 0, g = 0, b = 0] = parse(color)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      return [...document.querySelectorAll<HTMLButtonElement>('.n-button--primary-type')]
        .filter((button) => button.offsetParent !== null)
        .map((button) => {
          const style = getComputedStyle(button)
          const alpha = parse(style.backgroundColor)[3] ?? 1
          return {
            text: button.textContent?.trim().slice(0, 30) ?? '',
            background: style.backgroundColor,
            color: style.color,
            contrast: Math.abs(luminance(style.backgroundColor) - luminance(style.color)),
            transparent: alpha === 0,
          }
        })
        .filter((button) => button.transparent || button.contrast < 60)
    })
    expect(lowContrastButtons).toEqual([])
    await page.getByRole('button', { name: '查看/编辑蓝图' }).click()
    await expect(page.locator('.blueprint-modal')).toContainText('G-B 蓝图编辑')
    await expect(page.locator('.blueprint-editor')).toContainText('巡夜人')
    await assertModalFraming('.blueprint-modal')
    await screenshot('17-blueprint-editor')
    await page.locator('.blueprint-modal').getByRole('button', { name: '取消' }).click()

    await page.getByRole('button', { name: '重新生成整章' }).click()
    await page.waitForSelector('.generate-modal')
    for (const width of [1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      await assertModalFraming('.generate-modal', 680)
    }
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.locator('.generate-modal').getByRole('button', { name: '取消' }).click()

    await go(`/p/${meta.projectId}/manuscript/4`)
    await expect(page.locator('.ink-editor-content')).toContainText('雾把码头吃掉了')
    await expect(page.locator('.manuscript-commandbar')).toContainText('生成这一章')
    await expect(page.locator('.manuscript-commandbar')).toContainText('自动修订')
    await expect(page.locator('.manuscript-right')).toContainText('沈砚')
    await expect(page.locator('.revision-select')).toBeVisible()
    await screenshot('03-manuscript')
    await page.getByRole('button', { name: '查看版本' }).click()
    await page.waitForSelector('.revision-modal')
    await assertModalFraming('.revision-modal')
    await screenshot('14-manuscript-revision')
    await page.locator('.revision-modal').getByRole('button', { name: '关闭' }).click()

    await go(`/p/${meta.projectId}/outline`)
    await expect(page.locator('.data-table')).toContainText('#004')
    await screenshot('04-outline')

    await go(`/p/${meta.projectId}/world`)
    await expect(page.locator('.entity-card').first()).toContainText('沈砚')
    await screenshot('05-worldbook')
    await page.getByRole('button', { name: '改状态' }).first().click()
    await expect(page.locator('.entity-modal')).toContainText('伏笔状态机')
    await assertModalFraming('.entity-modal')
    await screenshot('18-foreshadow-state')
    await page.locator('.entity-modal').getByRole('button', { name: '取消' }).click()
    await page.getByRole('button', { name: '时间线' }).click()
    await page.getByRole('button', { name: '补录当前账本' }).click()
    await expect(page.locator('.entity-modal')).toContainText('账本条目纠正')
    await assertModalFraming('.entity-modal')
    await screenshot('19-ledger-correction')
    await page.locator('.entity-modal').getByRole('button', { name: '取消' }).click()
    await page.getByRole('button', { name: '扫描冲突' }).click()
    await expect(page.locator('.reconcile-panel').getByText(/R-C-|未发现连续性冲突/u)).toBeVisible()
    await page
      .locator('.n-message')
      .first()
      .waitFor({ state: 'hidden', timeout: 5000 })
      .catch(() => undefined)
    await screenshot('12-world-reconcile')
    await page
      .locator('.n-message')
      .first()
      .waitFor({ state: 'hidden', timeout: 5000 })
      .catch(() => undefined)

    await go(`/p/${meta.projectId}/quality`)
    await expect(page.locator('.data-table')).toContainText('#004')
    await screenshot('06-quality')
    await page.getByRole('button', { name: '生成投稿包' }).first().click()
    await page.waitForSelector('.submission-modal')
    await assertModalFraming('.submission-modal')
    await screenshot('15-submission-modal')
    await page.locator('.submission-modal').getByRole('button', { name: '生成投稿包' }).click()
    await expect(page.locator('.submit-summary')).toContainText('/19')
    await assertModalFraming('.submission-modal')
    await page
      .locator('.n-message')
      .first()
      .waitFor({ state: 'hidden', timeout: 5000 })
      .catch(() => undefined)
    await screenshot('16-submission-report')
    await page.locator('.submission-modal').getByRole('button', { name: '关闭' }).click()

    await go(`/p/${meta.projectId}/trace`)
    await expect(page.locator('.trace-run-card').first()).toBeVisible()
    await expect(page.locator('.trace-param-grid')).toContainText('deepseek-flash')
    await expect(page.locator('.trace-message.system')).toContainText('执笔')
    await screenshot('07-trace')
    await page.getByRole('button', { name: '响应' }).click()
    await expect(page.locator('.trace-response-view')).toContainText('第 4 章初稿已生成')
    await page.getByRole('button', { name: '上下文' }).click()
    await expect(page.locator('.trace-context-budget')).toContainText('上下文装配')

    await go('/plugins')
    await expect(page.locator('.plugin-runtime')).toContainText('插件运行时')
    await expect(page.locator('.plugin-runtime')).not.toContainText('没有已装载')
    await screenshot('08-plugins')
    await page.getByRole('button', { name: '权限详情' }).first().click()
    await expect(page.locator('.entity-modal')).toContainText('ink-plugin')
    await assertModalFraming('.entity-modal')
    await screenshot('13-plugin-detail')
    await page.getByRole('button', { name: '关闭' }).click()

    await go(`/p/${meta.projectId}/plugin/ink-plugin-agent-continuity/continuity-audit-view`)
    await expect(page.locator('.continuity-view')).toContainText('连续性审计')
    await expect(page.locator('.continuity-view')).toContainText('锁定设定')
    await screenshot('21-continuity-audit')

    await go(`/p/${meta.projectId}/plugin/ink-plugin-style-cold-suspense/cold-suspense-style-view`)
    await expect(page.locator('.style-profile-view')).toContainText('18–26 字')
    await screenshot('22-style-profile')

    await go(`/p/${meta.projectId}/plugin/ink-plugin-prose-radar/prose-radar-view`)
    await expect(page.locator('.prose-radar-view')).toContainText('不调用模型')
    await expect(page.locator('.prose-radar-toolbar .n-select').first()).toContainText('第 4 章')
    await page
      .locator('.prose-radar-view textarea')
      .first()
      .fill('他缓缓抬头，微微皱眉，淡淡开口，轻轻叹气。他突然停下。他突然回头。他突然笑了。')
    await page.getByRole('button', { name: '分析文本' }).click()
    await expect(page.locator('.prose-radar-score')).toBeVisible()
    await expect(page.locator('.prose-radar-score')).toContainText('分')
    const radar = await page.evaluate(async (projectId) => {
      const ink = (globalThis as unknown as { ink?: InkBridge }).ink
      if (!ink) return { ok: false, score: 0, codes: [] as string[] }
      const response = await ink.plugins.invokeTool({
        name: 'prose.radar',
        args: {
          text: '他缓缓抬头，微微皱眉，淡淡开口，轻轻叹气。他突然停下。他突然回头。他突然笑了。他突然走了。突然，灯灭了。突然，门开了。他突然坐下。',
        },
        projectId,
        chapterNo: 1,
      })
      const value = response.value as
        { score?: number; warnings?: Array<{ code?: string }> } | undefined
      return {
        ok: response.ok,
        score: value?.score ?? 0,
        codes: (value?.warnings ?? []).map((warning) => warning.code ?? ''),
      }
    }, meta.projectId)
    expect(radar.ok).toBe(true)
    expect(radar.score).toBeLessThan(100)
    expect(radar.codes).toContain('RHY-07')

    await go(`/p/${meta.projectId}/plugin/ink-plugin-revision-compass/revision-compass-view`)
    await expect(page.locator('.revision-compass-view')).toContainText('修订罗盘')
    await expect(page.locator('.revision-compass-toolbar .n-select').first()).toContainText(
      '第 4 章',
    )
    await expect(page.getByRole('button', { name: '对比当前正文' })).toBeEnabled()
    await page.getByRole('button', { name: '对比当前正文' }).click()
    await expect(page.locator('.revision-compass-view')).toContainText('改动段落')
    const revisionProbe = await page.evaluate(async (projectId) => {
      const ink = (globalThis as unknown as { ink?: InkBridge }).ink
      if (!ink) return { ok: false, changedParagraphs: 0, verdict: '' }
      const revisions = await ink.chapter.revisions(projectId, 3)
      if (revisions.length === 0) return { ok: false, changedParagraphs: 0, verdict: '' }
      const detail = await ink.chapter.revisionContent(projectId, 3, revisions[0]!.id)
      const current = await ink.chapter.read(projectId, 3)
      const response = await ink.plugins.invokeTool({
        name: 'revision.impact',
        args: {
          before: detail.content,
          after: `${current.text}\n\n修订罗盘测试新增段落。`,
          focusQuotes: [],
        },
        projectId,
        chapterNo: 3,
      })
      const value = response.value as { changedParagraphs?: number; verdict?: string } | undefined
      return {
        ok: response.ok,
        changedParagraphs: value?.changedParagraphs ?? 0,
        verdict: value?.verdict ?? '',
      }
    }, meta.projectId)
    expect(revisionProbe.ok).toBe(true)
    expect(revisionProbe.changedParagraphs).toBeGreaterThan(0)
    expect(revisionProbe.verdict).not.toBe('no-change')
    const toolErrors = await page.evaluate(async (projectId) => {
      const ink = (globalThis as unknown as { ink?: InkBridge }).ink
      if (!ink) return { missing: '', invalid: '' }
      const missing = await ink.plugins.invokeTool({
        name: 'missing.tool',
        args: {},
        projectId,
      })
      const invalid = await ink.plugins.invokeTool({
        name: 'revision.impact',
        args: { before: '', after: '' },
        projectId,
      })
      return {
        missing: missing.error?.code ?? '',
        invalid: invalid.error?.code ?? '',
      }
    }, meta.projectId)
    expect(toolErrors.missing).toBe('INK_TOOL_NOT_FOUND')
    expect(toolErrors.invalid).toBe('INK_SCHEMA_FIELD_MISSING')

    await go('/settings')
    await expect(page.locator('.page-header')).toContainText('设置')
    await expect(page.locator('.switch-row', { hasText: '每 N 章暂停抽查' })).toBeVisible()
    await screenshot('09-settings')
    await page.locator('.model-tabs .n-tabs-tab', { hasText: '模型目录' }).click()
    await page.locator('.model-table-wrap').scrollIntoViewIfNeeded()
    await expect(page.locator('.model-table')).toContainText('deepseek-flash')
    await screenshot('20-settings-models', false)

    await go('/onboarding')
    await expect(page.locator('.wizard-steps')).toContainText('文风层')
    await screenshot('10-onboarding')

    const layoutRoutes = [
      '/',
      '/onboarding',
      '/plugins',
      '/settings',
      `/p/${meta.projectId}/command`,
      `/p/${meta.projectId}/manuscript/4`,
      `/p/${meta.projectId}/outline`,
      `/p/${meta.projectId}/world`,
      `/p/${meta.projectId}/quality`,
      `/p/${meta.projectId}/trace`,
    ]
    for (const width of [1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      for (const route of layoutRoutes) await go(route)
    }
    await page.setViewportSize({ width: 1280, height: 900 })

    await go(`/p/${meta.projectId}/command`)
    await page.keyboard.press('Control+K')
    await page.waitForSelector('.command-panel')
    await page.keyboard.type('码头')
    await page.waitForSelector('.command-result')
    await expect(page.locator('.command-result').first()).toBeVisible()
    await screenshot('11-command-palette')

    const chain = await page.evaluate(
      async ({ projectId, userData, pageRoot: fixtureRoot }) => {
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
          maxTokensField: 'max_tokens',
          limits: {
            drafter: { context: 500_000, maxOutput: 64_000 },
            reviewer: null,
          },
          stream: false,
          thinking: {
            mode: 'auto',
            effort: 'default',
            budgetTokens: null,
            display: 'summarized',
          },
          apiKey: 'sk-e2e-12345678',
        })
        const search = await ink.search.query(projectId, '码头', 10)
        const projectDetail = await ink.project.detail(projectId)
        const issues = await ink.chapter.issues(projectId, 4)
        const compare = await ink.chapter.compare(projectId, 3)
        const reviseRounds = await ink.chapter.reviseRounds(projectId, 4)
        const revisionStats = await ink.chapter.revisionStats(projectId, 4)
        const ledger = await ink.worldbook.ledger(projectId)
        const blueprint = await ink.blueprint.detail(projectId)
        const blueprintSaved = await ink.blueprint.save(projectId, {
          ...blueprint!,
          logline: '作者编辑后的 logline',
        })
        const blueprintGate = await ink.blueprint.confirm(projectId)
        const foreshadow = await ink.worldbook.saveForeshadow(projectId, {
          code: 'FS-001',
          state: 'paid',
          paidChapter: 4,
          reason: 'E2E 手动回收',
        })
        const ledgerAfter = await ink.worldbook.saveLedger(projectId, {
          table: 'item',
          data: { name: '账本', owner: '阿棠', state: 'transferred', chapterNo: 4 },
        })
        const capabilities = await ink.llm.capabilities()
        const cost = await ink.cost.summary(projectId)
        const settings = await ink.settings.get()
        const contributions = await ink.plugins.contributions()
        await ink.secrets.clear()
        const llmCleared = await ink.llm.status()
        const copy = await ink.project.copy({
          projectId,
          title: '雾港档案·副本',
          rootPath: `${userData}/copy`,
        })
        const importPreview = await ink.import.preview(`${fixtureRoot}/import-fixture.txt`)
        const imported = await ink.import.commit(copy.id, {
          chapters: importPreview.chapters,
          source: importPreview.filePath,
        })
        const exported = await ink.export.project(projectId, { format: 'md' })
        const bundle = await ink.export.project(projectId, { format: 'bundle' })
        const restored = await ink.project.restore({
          bundlePath: bundle.path,
          targetPath: `${userData}/restored`,
        })
        const restoredDetail = await ink.project.detail(restored.id)
        await ink.project.delete({ projectId: restored.id, confirmTitle: restored.title })
        const projectsAfterRestoreDelete = await ink.project.list()
        const submission = await ink.export.project(projectId, {
          format: 'submission',
          submission: {
            synopsis:
              '雾港的巡夜人沈砚替人跑码头，却在账本最后一页看见自己的名字。他必须在码头公会封锁全城之前，查清妹妹失踪与这本账的关系。',
            tags: ['悬疑', '雾港', '长篇'],
            updatePlan: '每周更新 3 章',
            copyright: '作者保留全部版权',
            aiAssisted: true,
            notes: '本书使用 AI 辅助，最终由作者审核。',
            hooksVerified: true,
            coverCompliant: true,
          },
        })
        await ink.project.delete({ projectId: copy.id, confirmTitle: '雾港档案·副本' })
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
          projectDetail,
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
          issues,
          compare,
          reviseRounds,
          revisionStats,
          ledger,
          blueprint,
          blueprintSaved,
          blueprintGate,
          foreshadow,
          ledgerAfter,
          capabilities,
          cost,
          settings,
          contributions,
          llmCleared,
          copy,
          importPreview,
          imported,
          restored,
          restoredDetail,
          projectsAfterRestoreDelete,
          exported,
          submission,
        }
      },
      {
        projectId: meta.projectId,
        userData: meta.userData,
        pageRoot,
      },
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
    expect(chain.llmSaved.maxTokensField).toBe('max_tokens')
    expect(chain.llmSaved.auth).toMatchObject({ scheme: 'bearer', header: 'authorization' })
    expect(chain.llmSaved.request).toMatchObject({ maxRetries: 2, retryDelayMs: 800 })
    expect(chain.llmSaved.modelOverrides).toEqual([])
    expect(chain.llmSaved.limits).toEqual({
      drafter: { context: 500_000, maxOutput: 64_000 },
      reviewer: null,
    })
    expect(chain.search.length).toBeGreaterThan(0)
    expect(chain.projectDetail.totalWords).toBeGreaterThan(0)
    expect(chain.projectDetail.wordsMin).toBeGreaterThan(0)
    expect(chain.issues.length).toBeGreaterThanOrEqual(0)
    expect(chain.compare.hasArchivedVersion).toBe(true)
    expect(chain.reviseRounds).toBe(0)
    expect(chain.revisionStats).toEqual({ manual: 0, auto: 0, total: 0 })
    expect(chain.ledger.foreshadows[0]!.code).toBe('FS-001')
    expect(chain.ledger.timeline.length).toBeGreaterThan(0)
    expect(chain.quality[0]!.groupA).toBeGreaterThan(0)
    expect(chain.blueprint?.logline).toContain('巡夜人')
    expect(chain.blueprintSaved.logline).toBe('作者编辑后的 logline')
    expect(chain.blueprintGate.pending).toBe(false)
    expect(chain.foreshadow.state).toBe('paid')
    expect(chain.ledgerAfter.items.some((item: { owner: string }) => item.owner === '阿棠')).toBe(
      true,
    )
    expect(chain.capabilities.models.length).toBeGreaterThan(0)
    expect(chain.cost.budgetCents).toBeGreaterThan(0)
    expect(chain.settings.theme).toBe('dark')
    expect(Array.isArray(chain.contributions)).toBe(true)
    expect(chain.llmCleared.configured).toBe(false)
    expect(chain.llmCleared.keyTail).toBeNull()
    expect(chain.copy.title).toBe('雾港档案·副本')
    expect(chain.importPreview.chapters.length).toBe(2)
    expect(chain.imported.length).toBe(2)
    expect(chain.restored.title).toBe(meta.title)
    expect(chain.restored.id).not.toBe(meta.projectId)
    expect(chain.restoredDetail.archivedChapters).toBe(3)
    expect(
      chain.projectsAfterRestoreDelete.some(
        (project: { id: string }) => project.id === meta.projectId,
      ),
    ).toBe(true)
    expect(chain.exported.bytes).toBeGreaterThan(0)
    expect(chain.submission.submissionReport).toBeTruthy()
  } finally {
    await app.close()
  }
})
