import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { IPC_CHANNELS, RULEPACK_VERSION } from '@inkcube/contract'
import type {
  AppInfo,
  ArchiveReceipt,
  CreateProjectInput,
  GateReport,
  PipelineStatus,
  PluginSummary,
  ProjectSummary,
  RunEvent,
} from '@inkcube/contract'

const sampleProjects: ProjectSummary[] = [
  {
    id: 'demo-wugang',
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    archivedChapters: 3,
    totalChapters: 120,
    averageScore: 128,
    updatedAt: '2026-12-03T09:00:00+08:00',
  },
]

const statuses = new Map<string, PipelineStatus>()

const plugins: PluginSummary[] = [
  {
    id: 'ink-plugin-gatepack-webnovel',
    name: '网文门控包',
    version: '0.1.0',
    kinds: ['gate', 'rulepack'],
    enabled: true,
    status: 'active',
    permissions: { fs: { read: [], write: [] }, net: [] },
  },
  {
    id: 'ink-plugin-agent-continuity',
    name: '连续性审计',
    version: '0.1.0',
    kinds: ['agent'],
    enabled: true,
    status: 'active',
    permissions: { llm: { budget: { maxCallsPerChapter: 1 } } },
  },
  {
    id: 'ink-plugin-style-cold-suspense',
    name: '冷硬悬疑风格包',
    version: '0.1.0',
    kinds: ['rulepack', 'theme'],
    enabled: true,
    status: 'active',
    permissions: {},
  },
]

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

function registerIpc(): void {
  ipcMain.handle(IPC_CHANNELS.appInfo, (): AppInfo => ({
    name: 'InkCube',
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    node: process.versions.node,
    platform: process.platform,
  }))

  ipcMain.handle(IPC_CHANNELS.projectList, (): ProjectSummary[] => sampleProjects)

  ipcMain.handle(IPC_CHANNELS.projectCreate, (_event, input: CreateProjectInput) => ({
    id: randomUUID(),
    title: input.title,
  }))

  ipcMain.handle(IPC_CHANNELS.projectOpen, () => undefined)

  ipcMain.handle(
    IPC_CHANNELS.pipelineStatus,
    (_event, projectId: string, chapterNo: number): PipelineStatus => {
      const key = `${projectId}:${chapterNo}`
      const existing = statuses.get(key)
      if (existing) return existing
      return {
        projectId,
        chapterNo,
        stage: chapterNo <= 3 ? 'done' : 'idle',
        score: chapterNo <= 3 ? 128 : undefined,
        blockingCount: 0,
        updatedAt: new Date().toISOString(),
      }
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.pipelineSubmit,
    (_event, projectId: string, stage: string, _payload: unknown): GateReport => {
      statuses.set(`${projectId}:0`, {
        projectId,
        chapterNo: 0,
        stage: stage as PipelineStatus['stage'],
        blockingCount: 0,
        updatedAt: new Date().toISOString(),
      })
      return {
        pass: true,
        blocking: [],
        advisory: [],
        evaluatedAt: new Date().toISOString(),
        rulepackVersion: RULEPACK_VERSION,
      }
    },
  )

  ipcMain.handle(IPC_CHANNELS.pipelineArchive, (): ArchiveReceipt => ({
    txid: randomUUID(),
    idempotent: false,
    committedAt: new Date().toISOString(),
  }))

  ipcMain.handle(IPC_CHANNELS.pipelineRollback, () => undefined)
  ipcMain.handle(IPC_CHANNELS.runCancel, () => undefined)
  ipcMain.handle(IPC_CHANNELS.runReplay, () => randomUUID())
  ipcMain.handle(IPC_CHANNELS.eventsSubscribe, (): { events: RunEvent[] } => ({ events: [] }))

  ipcMain.handle(IPC_CHANNELS.pluginsList, (): PluginSummary[] => plugins)
  ipcMain.handle(IPC_CHANNELS.pluginsToggle, (_event, id: string) => {
    const plugin = plugins.find((item) => item.id === id)
    if (plugin) plugin.enabled = !plugin.enabled
  })
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('app.inkcube.desktop')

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
  if (process.platform !== 'darwin') app.quit()
})
