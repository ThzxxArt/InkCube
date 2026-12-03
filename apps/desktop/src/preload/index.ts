import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '@inkcube/contract'
import type { InkBridge } from '@inkcube/contract'

const api: InkBridge = {
  app: {
    info: () => ipcRenderer.invoke(IPC_CHANNELS.appInfo),
  },
  project: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.projectList),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectCreate, input),
    open: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectOpen, id),
  },
  chapter: {
    read: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterRead, projectId, chapterNo),
    saveDraft: (projectId, chapterNo, text) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterSaveDraft, projectId, chapterNo, text),
  },
  quality: {
    list: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.qualityList, projectId),
    detail: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.qualityDetail, projectId, chapterNo),
  },
  trace: {
    runs: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.traceRuns, projectId),
    events: (projectId, runId) => ipcRenderer.invoke(IPC_CHANNELS.traceEvents, projectId, runId),
    replay: (projectId, runId) => ipcRenderer.invoke(IPC_CHANNELS.traceReplay, projectId, runId),
    fork: (projectId, runId, atSeq) =>
      ipcRenderer.invoke(IPC_CHANNELS.traceFork, projectId, runId, atSeq),
  },
  fs: {
    pickDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.fsPickDirectory),
  },
  pipeline: {
    status: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineStatus, projectId, chapterNo),
    submit: (projectId, stage, payload, idemKey) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineSubmit, projectId, stage, payload, idemKey),
    archive: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineArchive, projectId, chapterNo),
    rollback: (projectId, to, reason) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineRollback, projectId, to, reason),
  },
  run: {
    cancel: (runId) => ipcRenderer.invoke(IPC_CHANNELS.runCancel, runId),
    replay: (runId, model) => ipcRenderer.invoke(IPC_CHANNELS.runReplay, runId, model),
  },
  events: {
    subscribe: (since) => ipcRenderer.invoke(IPC_CHANNELS.eventsSubscribe, since),
  },
  plugins: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.pluginsList),
    toggle: (id) => ipcRenderer.invoke(IPC_CHANNELS.pluginsToggle, id),
  },
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('ink', api)
} else {
  Object.assign(globalThis, { ink: api })
}
