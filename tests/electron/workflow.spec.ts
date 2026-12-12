import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import type { InkBridge } from '@inkcube/contract'

const root = process.cwd()
const wrapper = join(root, 'tests/electron/wrapper')

test('真实 Electron：开书向导 → 编辑自动保存 → 全 IPC 工作流 → 导出恢复 → 清理', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-workflow-'))
  const projectRoot = join(userData, 'book')
  const logPath = join(userData, 'main.log')
  const app = await electron.launch({
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userData}`,
      wrapper,
    ],
    chromiumSandbox: false,
    env: {
      ...process.env,
      INKCUBE_USER_DATA: userData,
      INKCUBE_DISABLE_SAFE_STORAGE: '1',
      INKCUBE_SMOKE_LOG: logPath,
      // 自动化测试不访问真实 GitHub；市场回退到随包官方目录。
      INKCUBE_PLUGIN_REGISTRY: 'off',
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  app.process().stderr?.on('data', (chunk) => process.stderr.write(`[electron] ${chunk}`))
  app.process().stdout?.on('data', (chunk) => process.stdout.write(`[electron] ${chunk}`))
  const pageErrors: string[] = []
  try {
    const page = await app.firstWindow({ timeout: 60_000 })
    await page.setViewportSize({ width: 1280, height: 900 })
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(message.text())
    })
    await page.waitForSelector('.app-shell')
    const appUrl = page.url().split('#')[0]

    // 单实例锁：同 userData 的第二次启动必须立即退出，并把焦点交回已有窗口。
    const secondLog = join(userData, 'second-instance.log')
    const second = spawn(
      app.process().spawnfile,
      ['--no-sandbox', '--disable-gpu', `--user-data-dir=${userData}`, wrapper],
      {
        env: {
          ...process.env,
          INKCUBE_USER_DATA: userData,
          INKCUBE_DISABLE_SAFE_STORAGE: '1',
          INKCUBE_SMOKE_LOG: secondLog,
          ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
        },
        stdio: 'ignore',
      },
    )
    const secondExit = await Promise.race([
      new Promise<number | null>((resolve) => second.once('exit', resolve)),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 20_000)),
    ])
    if (secondExit === 'timeout') second.kill('SIGKILL')
    expect(secondExit).toBe(0)
    expect(readFileSync(secondLog, 'utf8')).toContain('another instance is already running')

    // 固定原生目录选择器的返回值，让真实 UI 走完整 IPC。
    await app.evaluate(async ({ dialog }, selected) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] })
    }, projectRoot)

    await page.goto(`${appUrl}#/onboarding`)
    await page.waitForSelector('.wizard-panel')
    await page
      .locator('.field', { hasText: '项目目录' })
      .getByRole('button', { name: '选择' })
      .click()
    await expect(page.locator('.field', { hasText: '项目目录' }).locator('input')).toHaveValue(
      projectRoot,
    )
    await page.locator('.field', { hasText: '作者笔名' }).locator('input').fill('夜航员')
    await page.getByRole('button', { name: '下一步' }).click()
    await page
      .locator('.field', { hasText: '一句话 premise' })
      .locator('textarea')
      .fill('一个巡夜人在账本最后一页看见自己的名字。')
    await page.getByRole('button', { name: '下一步' }).click()
    await page.locator('.switch-row .n-checkbox').click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.locator('.material-file-input').setInputFiles({
      name: '开书设定.md',
      mimeType: 'text/markdown',
      buffer: readFileSync(join(root, 'tests/fixtures/materials/world-setting.md')),
    })
    await expect(page.locator('.material-row')).toContainText('开书设定.md')
    await expect(page.locator('.material-summary')).toContainText('共 1 份')
    await page.getByRole('button', { name: '下一步' }).click()
    await page.locator('.field', { hasText: '评分门槛' }).locator('input').fill('133')
    await page.getByRole('button', { name: '创建项目并生成蓝图' }).click()
    await page.waitForFunction(() => location.hash.includes('/command'), undefined, {
      timeout: 30_000,
    })
    const projectId = (page.url().split('#')[1] ?? '').split('/')[2]!
    expect(projectId).toMatch(/^[0-9a-f-]{36}$/u)
    const projectMeta = await page.evaluate(async (id) => {
      const ink = (globalThis as unknown as { ink: InkBridge }).ink
      return (await ink.project.detail(id)).meta
    }, projectId)
    expect(projectMeta?.author).toBe('夜航员')
    expect(projectMeta?.premise).toContain('账本最后一页')
    expect(projectMeta?.tags).toEqual([])
    const projectDetail = await page.evaluate(async (id) => {
      const ink = (globalThis as unknown as { ink: InkBridge }).ink
      return ink.project.detail(id)
    }, projectId)
    expect(projectDetail.minScore).toBe(133)
    await expect(page.locator('.page-header')).toContainText('指挥台')
    expect(existsSync(join(projectRoot, 'inkcube.db'))).toBe(true)

    // 开书素材真实 IPC：解析 -> 保存到 materials/ -> 回读清单。
    const materialResult = await page.evaluate(
      async ({ id, text }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        const [candidate] = await ink.materials.inspect([
          { name: '补充设定.md', data: new TextEncoder().encode(text) },
        ])
        if (!candidate) throw new Error('素材解析失败')
        const saved = await ink.materials.save(id, [{ token: candidate.token, kind: 'setting' }])
        const listed = await ink.materials.list(id)
        return { candidate, saved, listed }
      },
      { id: projectId, text: '雾港硬规则：雾灯必须以鲸油为燃料。' },
    )
    expect(materialResult.candidate.chars).toBeGreaterThan(0)
    expect(materialResult.saved.files[0]?.kind).toBe('setting')
    expect(materialResult.listed.map((item) => item.name)).toEqual(
      expect.arrayContaining(['开书设定.md', '补充设定.md']),
    )
    expect(
      readdirSync(join(projectRoot, 'materials')).some((name) => name.startsWith('mat-')),
    ).toBe(true)

    // 设置页真实表单保存 + 顶栏主题切换持久化。
    await page.goto(`${appUrl}#/settings`)
    await page.waitForSelector('.settings-grid')
    await page.locator('.field', { hasText: '语言' }).locator('.n-select').click()
    await page.getByText('English（骨架）', { exact: true }).click()
    await page.getByRole('button', { name: '保存全部设置' }).click()
    await expect(page.locator('.n-message').last()).toContainText('设置已保存')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
    await page.getByRole('button', { name: '亮色' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    const themeAfterToggle = await page.evaluate(async () => {
      const ink = (globalThis as unknown as { ink: InkBridge }).ink
      return (await ink.settings.get()).theme
    })
    expect(themeAfterToggle).toBe('light')

    // 多项目：真实创建第二本书，再从顶栏切换器进入并切回。
    const secondProjectRoot = join(userData, 'book-two')
    const secondProjectId = await page.evaluate(
      async ({ rootPath, title }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        const created = await ink.project.create({
          title,
          genre: '玄幻',
          platform: 'qidian',
          stylePack: 'hot-xuanhuan',
          totalChapters: 80,
          wordsMin: 1000,
          wordsMax: 5000,
          budgetCents: 5000,
          rootPath,
        })
        const projects = await ink.project.list()
        return { id: created.id, count: projects.length }
      },
      { rootPath: secondProjectRoot, title: '系统测试乙书' },
    )
    expect(secondProjectId.count).toBe(2)
    await page.goto(`${appUrl}#/p/${projectId}/command`)
    await page.reload()
    await page.waitForSelector('.pipeline-board')
    await page.locator('.project-switcher-trigger').click()
    await expect(page.locator('.project-switcher-panel')).toContainText('系统测试乙书')
    await page.locator('.project-switcher-item', { hasText: '系统测试乙书' }).click()
    await expect(page).toHaveURL(new RegExp(`/p/${secondProjectId.id}/command`))
    await expect(page.locator('.titlebar-project')).toContainText('系统测试乙书')
    await page.locator('.project-switcher-trigger').click()
    await page.locator('.project-switcher-item', { hasText: '雾港档案' }).click()
    await expect(page).toHaveURL(new RegExp(`/p/${projectId}/command`))
    await page.evaluate(
      async ({ id, title }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        await ink.project.delete({ projectId: id, confirmTitle: title })
      },
      { id: secondProjectId.id, title: '系统测试乙书' },
    )

    // 真实编辑器：输入 → 防抖自动保存 → 重载仍在。
    await page.goto(`${appUrl}#/p/${projectId}/manuscript/1`)
    await page.waitForSelector('.ink-editor-content')
    const unique = '系统测试：雾从码头尽头漫上来，沈砚把账本塞进怀里。'
    await page.locator('.ink-editor-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText(unique)
    await page.waitForTimeout(1_200)
    await page.locator('.page-header h1').click()
    await page.waitForTimeout(300)
    await page.goto(`${appUrl}#/p/${projectId}/manuscript/1`)
    await page.waitForSelector('.ink-editor-content')
    await expect(page.locator('.ink-editor-content')).toContainText('系统测试：雾从码头尽头漫上来')

    // 跨章切换：上一章尚未到 800ms 防抖窗口的输入必须写回上一章，不能写进新章。
    const crossChapter = '跨章保存：这句话属于第一章。'
    await page.locator('.ink-editor-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText(crossChapter)
    await page.evaluate(
      ({ id }) => {
        location.hash = `#/p/${id}/manuscript/2`
      },
      { id: projectId },
    )
    await page.waitForFunction(() => location.hash.includes('/manuscript/2'))
    await page.waitForTimeout(400)
    const crossSaved = await page.evaluate(async (id) => {
      const ink = (globalThis as unknown as { ink: InkBridge }).ink
      return (await ink.chapter.read(id, 1)).text
    }, projectId)
    expect(crossSaved).toContain(crossChapter)
    const chapterTwo = await page.evaluate(async (id) => {
      const ink = (globalThis as unknown as { ink: InkBridge }).ink
      return (await ink.chapter.read(id, 2)).text
    }, projectId)
    expect(chapterTwo).not.toContain(crossChapter)

    const chain = await page.evaluate(
      async ({ projectId: id, projectRoot: bookRoot, uniqueText }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        const capture = async (work: () => Promise<unknown>): Promise<unknown> => {
          try {
            await work()
            return null
          } catch (error) {
            return { message: error instanceof Error ? error.message : String(error) }
          }
        }
        const detailBefore = await ink.project.detail(id)
        const updated = await ink.project.update(id, {
          wordsMin: 1000,
          wordsMax: 5000,
          minScore: 125,
          budgetCents: 4000,
          totalChapters: 20,
        })
        const chapter = await ink.chapter.read(id, 1)
        const revisions = await ink.chapter.revisions(id, 1)
        const revisionContent = await ink.chapter.revisionContent(id, 1, revisions[0]!.id)
        const snapshot = await ink.chapter.snapshot(id, 1, revisions[0]!.id, '系统测试快照')
        const restored = await ink.chapter.restoreRevision(id, 1, {
          revisionId: revisions[0]!.id,
          reason: '系统测试恢复原因',
        })
        const compare = await ink.chapter.compare(id, 1)
        const issues = await ink.chapter.issues(id, 1)
        const exempt = await ink.chapter.exempt(id, {
          chapterNo: 1,
          code: 'R-F-06',
          reason: '系统测试显式豁免原因',
        })
        const exemptions = await ink.chapter.exemptions(id, 1)
        await ink.chapter.rejectSuggestion(id, 1, '系统测试拒绝建议原因')
        const reviseRounds = await ink.chapter.reviseRounds(id, 1)
        const revisionStats = await ink.chapter.revisionStats(id, 1)
        await ink.outline.savePlan(id, 1, {
          title: '系统测试章',
          pov: '沈砚',
          goal: '找到账本',
          obstacle: '管事阻拦',
          hook: '最后一页',
          beats: Array.from({ length: 5 }, (_, index) => ({
            goal: `目标${index + 1}`,
            obstacle: '阻力',
            turn: '转折',
          })),
          wordTarget: { min: 1000, max: 5000 },
        })
        const plan = await ink.outline.plan(id, 1)
        const outline = await ink.outline.list(id)
        const entity = await ink.worldbook.save(id, {
          kind: '人物',
          name: '系统测试角色',
          aliases: ['测试别名'],
          summary: '由真实 IPC 写入的人物。',
          firstChapter: 1,
          status: 'active',
        })
        const foreshadow = await ink.worldbook.saveForeshadow(id, {
          code: 'FS-001',
          title: '系统测试伏笔',
          state: 'planted',
          plantedChapter: 1,
          plannedPayoff: 9,
        })
        const ledger = await ink.worldbook.ledger(id)
        const pipeline = await ink.pipeline.status(id, 1)
        const archiveError = await capture(() => ink.pipeline.archive(id, 1))
        const detailAfterArchive = await ink.project.detail(id)
        const checkpoint = await ink.checkpoint.status(id)
        const checkpointSettings = await ink.checkpoint.saveSettings(id, {
          enabled: true,
          every: 5,
        })
        const settings = await ink.settings.get()
        const savedSettings = await ink.settings.save({
          ...settings,
          theme: 'light',
          language: 'en-US',
          logLevel: 'debug',
        })
        const info = await ink.app.info()
        const plugins = await ink.plugins.runtime()
        const pluginId =
          plugins.plugins.find((plugin) => plugin.id === 'ink-plugin-gatepack-webnovel')?.id ??
          plugins.plugins[0]!.id
        await ink.plugins.toggle(pluginId)
        const pluginsOff = await ink.plugins.list()
        const contributionsOff = await ink.plugins.contributions()
        const audit = await ink.plugins.audit(pluginId)
        await ink.plugins.toggle(pluginId)
        const pluginsOn = await ink.plugins.runtime()
        const contributions = await ink.plugins.contributions()
        const pluginsReloaded = await ink.plugins.reload(pluginId)
        const contributionsReloaded = await ink.plugins.contributions()
        const market = await ink.plugins.market()
        const search = await ink.search.query(id, '沈砚', 10)
        const backup = await ink.data.backup(id)
        const maintenance = await ink.data.maintain(id)
        const secret = 'system-test-secret-value-0123456789abcdef'
        await ink.secrets.save(secret)
        const diagnostic = await ink.data.diagnostic(id)
        const exportAll = await ink.data.exportAll()
        const exportedMd = await ink.export.project(id, { format: 'md' })
        const exportedDocx = await ink.export.project(id, { format: 'docx' })
        const exportedBundle = await ink.export.project(id, { format: 'bundle' })
        const restoredProject = await ink.project.restore({
          bundlePath: exportedBundle.path,
          targetPath: `${bookRoot}-restored`,
        })
        const restoredDetail = await ink.project.detail(restoredProject.id)
        await ink.project.delete({
          projectId: restoredProject.id,
          confirmTitle: restoredProject.title,
        })
        const invalidChapter = await capture(() => ink.chapter.read(id, 0))
        const invalidSettings = await capture(() =>
          ink.settings.save({ ...settings, theme: 'neon' } as never),
        )
        const invalidProject = await capture(() => ink.project.create({ title: '' } as never))
        await ink.secrets.clear()
        const sample = await ink.project.createSample({ rootPath: `${bookRoot}-sample` })
        const sampleDetail = await ink.project.detail(sample.id)
        await ink.project.delete({ projectId: sample.id, confirmTitle: sample.title })
        const remainingProjects = await ink.project.list()
        return {
          detailBefore,
          updated,
          chapter,
          uniqueText,
          revisions,
          revisionContent,
          snapshot,
          restored,
          compare,
          issues,
          exempt,
          exemptions,
          reviseRounds,
          revisionStats,
          plan,
          outline,
          entity,
          foreshadow,
          ledger,
          pipeline,
          archiveError,
          detailAfterArchive,
          checkpoint,
          checkpointSettings,
          savedSettings,
          info,
          plugins,
          pluginsOff,
          contributionsOff,
          pluginsOn,
          contributions,
          pluginsReloaded,
          contributionsReloaded,
          audit,
          market,
          search,
          backup,
          maintenance,
          secret,
          diagnostic,
          exportAll,
          exportedMd,
          exportedDocx,
          exportedBundle,
          restoredProject,
          restoredDetail,
          invalidChapter,
          invalidSettings,
          invalidProject,
          sample,
          sampleDetail,
          remainingProjects,
        }
      },
      { projectId, projectRoot, uniqueText: unique },
    )

    expect(chain.detailBefore.archivedChapters).toBe(0)
    expect(chain.updated.wordsMin).toBe(1000)
    expect(chain.updated.totalChapters).toBe(20)
    expect(chain.chapter.text).toContain('系统测试：雾从码头尽头漫上来')
    expect(chain.revisions.length).toBeGreaterThan(0)
    expect(chain.revisionContent.content).toContain('系统测试')
    expect(chain.snapshot.path).toContain('snapshots')
    expect(chain.restored.chapterNo).toBe(1)
    expect(chain.compare.hasArchivedVersion).toBe(false)
    expect(Array.isArray(chain.issues)).toBe(true)
    expect(chain.exempt.code).toBe('R-F-06')
    expect(chain.exemptions.some((item) => item.code === 'R-F-06')).toBe(true)
    expect(chain.reviseRounds).toBeGreaterThanOrEqual(0)
    expect(chain.revisionStats.manual).toBeGreaterThanOrEqual(0)
    expect(chain.revisionStats.auto).toBeGreaterThanOrEqual(0)
    expect(chain.revisionStats.total).toBe(chain.revisionStats.manual + chain.revisionStats.auto)
    expect(chain.plan?.title).toBe('系统测试章')
    expect(chain.outline.some((row) => row.chapterNo === 1)).toBe(true)
    expect(chain.entity.name).toBe('系统测试角色')
    expect(chain.foreshadow.code).toBe('FS-001')
    expect(chain.ledger.foreshadows.some((item) => item.code === 'FS-001')).toBe(true)
    expect(chain.pipeline.chapterNo).toBe(1)
    expect(chain.archiveError).toBeTruthy()
    expect((chain.archiveError as { message: string }).message).toMatch(/P8|门控|阶段/u)
    expect(chain.detailAfterArchive.archivedChapters).toBe(0)
    expect(chain.checkpointSettings).toEqual({ enabled: true, every: 5 })
    expect(chain.savedSettings.theme).toBe('light')
    expect(chain.savedSettings.language).toBe('en-US')
    expect(chain.info.logLevel).toBe('debug')
    expect(chain.plugins.plugins.some((plugin) => plugin.status === 'active')).toBe(true)
    expect(
      chain.pluginsOff.find((plugin) => plugin.id === 'ink-plugin-gatepack-webnovel')?.status,
    ).toBe('disabled')
    expect(
      chain.pluginsOn.plugins.find((plugin) => plugin.id === 'ink-plugin-gatepack-webnovel')
        ?.status,
    ).toBe('active')
    expect(chain.audit.length).toBeGreaterThan(0)
    expect(chain.contributions.some((entry) => entry.slot === 'quality.column')).toBe(true)
    expect(chain.contributions.some((entry) => entry.slot === 'stage.views')).toBe(true)
    expect(
      chain.pluginsReloaded.find((plugin) => plugin.id === 'ink-plugin-gatepack-webnovel')?.status,
    ).toBe('active')
    expect(chain.contributionsReloaded.some((entry) => entry.slot === 'stage.views')).toBe(true)
    expect(
      chain.contributionsOff.some((entry) => entry.pluginId === 'ink-plugin-gatepack-webnovel'),
    ).toBe(false)
    // 禁用网文包不应影响其它内置插件：风格包仍保留质量列与一级视图。
    expect(
      chain.contributionsOff.some(
        (entry) =>
          entry.pluginId === 'ink-plugin-style-cold-suspense' && entry.slot === 'quality.column',
      ),
    ).toBe(true)
    expect(
      chain.contributionsOff.some(
        (entry) =>
          entry.pluginId === 'ink-plugin-style-cold-suspense' && entry.slot === 'stage.views',
      ),
    ).toBe(true)
    expect(chain.pluginsOn.details?.gates.length).toBeGreaterThan(0)
    expect(chain.market.length).toBeGreaterThan(0)
    expect(chain.search.length).toBeGreaterThan(0)
    const backupDir = join(projectRoot, 'backups')
    const backupListing = existsSync(backupDir) ? readdirSync(backupDir).join(',') : 'no-dir'
    expect(existsSync(chain.backup), `${chain.backup} :: ${backupListing}`).toBe(true)
    expect(chain.maintenance.integrity).toBe('ok')
    expect(chain.maintenance.foreignKeys).toBe(0)
    expect(statSync(chain.diagnostic).size).toBeGreaterThan(0)
    expect(statSync(chain.exportAll).size).toBeGreaterThan(0)
    expect(existsSync(chain.exportedMd.path)).toBe(true)
    expect(readFileSync(chain.exportedDocx.path).subarray(0, 2).toString('utf8')).toBe('PK')
    expect(chain.restoredProject.id).not.toBe(projectId)
    expect(chain.restoredDetail.archivedChapters).toBe(0)
    expect((chain.invalidChapter as { message: string }).message).toContain('IPC 参数不合法')
    expect((chain.invalidSettings as { message: string }).message).toContain('IPC 参数不合法')
    expect((chain.invalidProject as { message: string }).message).toContain('IPC 参数不合法')
    expect(chain.sampleDetail.archivedChapters).toBe(3)
    expect(chain.remainingProjects.map((project) => project.id)).toEqual([projectId])

    const diagnosticZip = await JSZip.loadAsync(readFileSync(chain.diagnostic))
    const diagnosticJson = await diagnosticZip.file('diagnostic.json')!.async('string')
    expect(diagnosticJson).toContain('inkcube/diagnostic@1')
    expect(diagnosticJson).toContain('"logs"')
    expect(diagnosticJson).not.toContain(chain.secret)
    expect(diagnosticJson).not.toContain(projectRoot)
    expect(existsSync(join(userData, 'logs', 'inkcube.log'))).toBe(true)
    expect(readFileSync(join(userData, 'logs', 'inkcube.log'), 'utf8')).toContain(
      '"msg":"settings.saved"',
    )
    const diagnosticLogs = await diagnosticZip.file('logs.txt')!.async('string')
    expect(diagnosticLogs).toContain('"msg":"settings.saved"')
    expect(diagnosticLogs).not.toContain(userData)

    const exportZip = await JSZip.loadAsync(readFileSync(chain.exportAll))
    expect(Object.keys(exportZip.files)).toContain(`projects/${projectId}.inkproject`)
    for (const name of Object.keys(exportZip.files)) {
      const file = exportZip.file(name)
      if (!file) continue
      expect(await file.async('string'), name).not.toContain(chain.secret)
    }

    await page.goto(`${appUrl}#/`)
    await page.waitForSelector('.app-shell')
    const remaining = await page.evaluate(
      async ({ id, title }) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        await ink.project.delete({ projectId: id, confirmTitle: title })
        return (await ink.project.list()).map((project) => project.id)
      },
      { id: projectId, title: '雾港档案' },
    )
    expect(remaining).toEqual([])

    const secondOpen = await page.evaluate(
      async (path) => {
        const ink = (globalThis as unknown as { ink: InkBridge }).ink
        try {
          await ink.project.open(path)
          return null
        } catch (error) {
          return error instanceof Error ? error.message : String(error)
        }
      },
      join(projectRoot, 'missing'),
    )
    expect(secondOpen).toBeTruthy()
    expect(pageErrors.filter((message) => !message.includes('ERR_FILE_NOT_FOUND'))).toEqual([])
  } finally {
    await app.close()
    rmSync(userData, { recursive: true, force: true })
  }
})
