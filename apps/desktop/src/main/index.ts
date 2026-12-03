import { join } from 'node:path'
import { readdirSync } from 'node:fs'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import {
  IPC_CHANNELS,
  RULEPACK_VERSION,
  type AppInfo,
  type ArchiveReceipt,
  type CreateProjectInput,
  type GateReport,
  type PipelineStage,
  type PipelineStatus,
  type PluginSummary,
  type ProjectSummary,
  type RunEvent,
} from '@inkcube/contract'
import { WorkspaceService, evaluateGates, sha256 } from '@inkcube/engine'
import { loadPluginManifest } from '@inkcube/kernel'

let workspace: WorkspaceService
const disabledPlugins = new Set<string>()

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0E1013',
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })

  window.on('ready-to-show', () => window.show())

  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function rootFor(projectId: string): string {
  return workspace.openByProjectId(projectId)
}

function requireProject(projectId: string): ProjectSummary {
  const summary = workspace.list().find((item) => item.id === projectId)
  if (!summary) throw new Error(`项目不存在：${projectId}`)
  return summary
}

function pluginDirectories(): string[] {
  const candidates = [
    join(process.cwd(), 'examples/plugins'),
    join(app.getAppPath(), '../../examples/plugins'),
  ]
  return [
    ...new Set(
      candidates.filter((path) => {
        try {
          readdirSync(path)
          return true
        } catch {
          return false
        }
      }),
    ),
  ]
}

function listPlugins(): PluginSummary[] {
  const result: PluginSummary[] = []
  for (const root of pluginDirectories()) {
    for (const dir of readdirSync(root, { withFileTypes: true })) {
      if (!dir.isDirectory() || dir.name === 'shared') continue
      try {
        const parsed = loadPluginManifest(join(root, dir.name, 'plugin.yaml'), {
          hostVersion: '0.3.0',
          nodeVersion: process.versions.node,
        })
        const enabled = !disabledPlugins.has(parsed.manifest.id)
        result.push({
          id: parsed.manifest.id,
          name: parsed.manifest.name,
          version: parsed.manifest.version,
          kinds: parsed.manifest.kind,
          enabled,
          status: enabled ? 'active' : 'disabled',
          permissions: parsed.manifest.permissions as Record<string, unknown>,
        })
      } catch {
        // 无效清单由契约检查单独报告，这里不阻塞书架
      }
    }
  }
  return result
}

function registerIpc(): void {
  ipcMain.handle(IPC_CHANNELS.appInfo, (): AppInfo => ({
    name: 'InkCube',
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    node: process.versions.node,
    platform: process.platform,
  }))

  ipcMain.handle(IPC_CHANNELS.projectList, (): ProjectSummary[] => workspace.list())
  ipcMain.handle(IPC_CHANNELS.projectCreate, (_event, input: CreateProjectInput) => {
    const summary = workspace.create(input)
    return { id: summary.id }
  })
  ipcMain.handle(IPC_CHANNELS.projectOpen, (_event, id: string) => {
    workspace.openByProjectId(id)
  })

  ipcMain.handle(IPC_CHANNELS.chapterRead, (_event, projectId: string, chapterNo: number) =>
    workspace.readChapter(rootFor(projectId), chapterNo),
  )
  ipcMain.handle(
    IPC_CHANNELS.chapterSaveDraft,
    (_event, projectId: string, chapterNo: number, text: string) =>
      workspace.saveDraft(rootFor(projectId), chapterNo, text),
  )
  ipcMain.handle(IPC_CHANNELS.qualityList, (_event, projectId: string) =>
    workspace.quality(rootFor(projectId)),
  )
  ipcMain.handle(IPC_CHANNELS.qualityDetail, (_event, projectId: string, chapterNo: number) =>
    workspace.reviewDetail(rootFor(projectId), chapterNo),
  )

  ipcMain.handle(IPC_CHANNELS.traceRuns, (_event, projectId: string) =>
    workspace.runs(rootFor(projectId)),
  )
  ipcMain.handle(IPC_CHANNELS.traceEvents, (_event, projectId: string, runId: string) =>
    workspace.events(rootFor(projectId), runId),
  )
  ipcMain.handle(IPC_CHANNELS.traceReplay, (_event, projectId: string, runId: string) =>
    workspace.replay(rootFor(projectId), runId),
  )
  ipcMain.handle(
    IPC_CHANNELS.traceFork,
    (_event, projectId: string, runId: string, atSeq: number) =>
      workspace.fork(rootFor(projectId), runId, atSeq),
  )

  ipcMain.handle(
    IPC_CHANNELS.pipelineStatus,
    (_event, projectId: string, chapterNo: number): PipelineStatus => {
      const chapter = workspace.readChapter(rootFor(projectId), chapterNo)
      return {
        projectId,
        chapterNo,
        stage: chapter.status as PipelineStatus['stage'],
        score: chapter.score ?? undefined,
        blockingCount: 0,
        updatedAt: new Date().toISOString(),
      }
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.pipelineSubmit,
    (_event, projectId: string, stage: string, payload: unknown): GateReport => {
      const summary = requireProject(projectId)
      const chapter = workspace.readChapter(rootFor(projectId), 1)
      const request = payload as { text?: string } | undefined
      const text = request?.text ?? chapter.text
      const hash = sha256(text)
      return evaluateGates({
        stage: stage as PipelineStage,
        chapterNo: 1,
        projectId,
        text,
        project: {
          genre: summary.genre,
          platform: summary.platform,
          stylePack: summary.stylePack,
          wordsMin: 2600,
          wordsMax: 3400,
          totalChapters: summary.totalChapters,
          minScore: 120,
          budgetCents: 3000,
          rootPath: summary.rootPath,
          schemaVersion: 1,
        },
        artifacts: {
          draft: { schema: 'inkcube/draft@1', hash },
        },
        subjectHash: hash,
        rulepackVersion: RULEPACK_VERSION,
      })
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.pipelineArchive,
    async (_event, projectId: string, chapterNo: number): Promise<ArchiveReceipt> => {
      const root = rootFor(projectId)
      const chapter = workspace.readChapter(root, chapterNo)
      return workspace.archive(
        root,
        chapterNo,
        chapter.title,
        chapter.text,
        chapter.score ?? undefined,
      )
    },
  )

  ipcMain.handle(IPC_CHANNELS.pipelineRollback, () => undefined)
  ipcMain.handle(IPC_CHANNELS.runCancel, () => undefined)
  ipcMain.handle(IPC_CHANNELS.runReplay, (_event, runId: string) => runId)
  ipcMain.handle(IPC_CHANNELS.eventsSubscribe, (): { events: RunEvent[] } => ({ events: [] }))

  ipcMain.handle(IPC_CHANNELS.pluginsList, (): PluginSummary[] => listPlugins())
  ipcMain.handle(IPC_CHANNELS.pluginsToggle, (_event, id: string) => {
    if (disabledPlugins.has(id)) disabledPlugins.delete(id)
    else disabledPlugins.add(id)
  })
  ipcMain.handle(IPC_CHANNELS.fsPickDirectory, async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('app.inkcube.desktop')
  workspace = new WorkspaceService(join(app.getPath('userData'), 'shelf.json'))

  app.on('browser-window-created', (_event, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  workspace?.closeAll()
  if (process.platform !== 'darwin') app.quit()
})
