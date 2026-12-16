import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '@inkcube/contract'
import type { InkBridge } from '@inkcube/contract'

const api: InkBridge = {
  app: {
    info: () => ipcRenderer.invoke(IPC_CHANNELS.appInfo),
    checkUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.appCheckUpdate),
    updateState: () => ipcRenderer.invoke(IPC_CHANNELS.appUpdateState),
    downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.appUpdateDownload),
    installUpdate: (mode) => ipcRenderer.invoke(IPC_CHANNELS.appUpdateInstall, mode),
    onUpdateState: (listener) => {
      const handler = (_event: unknown, event: Parameters<typeof listener>[0]): void =>
        listener(event)
      ipcRenderer.on(IPC_CHANNELS.appUpdateStateChanged, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.appUpdateStateChanged, handler)
    },
    openReleasePage: () => ipcRenderer.invoke(IPC_CHANNELS.appOpenReleasePage),
  },
  runtime: {
    snapshot: () => ipcRenderer.invoke(IPC_CHANNELS.runtimeSnapshot),
  },
  model: {
    onActivity: (listener) => {
      const handler = (_event: unknown, activity: Parameters<typeof listener>[0]): void =>
        listener(activity)
      ipcRenderer.on(IPC_CHANNELS.modelActivity, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.modelActivity, handler)
    },
  },
  sync: {
    onChanged: (listener) => {
      const handler = (_event: unknown, changed: Parameters<typeof listener>[0]): void =>
        listener(changed)
      ipcRenderer.on(IPC_CHANNELS.dataChanged, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.dataChanged, handler)
    },
  },
  project: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.projectList),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectCreate, input),
    open: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectOpen, id),
    detail: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectDetail, id),
    update: (id, settings) => ipcRenderer.invoke(IPC_CHANNELS.projectUpdate, id, settings),
    delete: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectDelete, input),
    copy: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectCopy, input),
    createSample: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectSample, input),
    restore: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectRestore, input),
    confirmStyle: (id, strict) => ipcRenderer.invoke(IPC_CHANNELS.projectConfirmStyle, id, strict),
    reconciliation: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectRecovery, id),
    acknowledgeRecovery: (id) => ipcRenderer.invoke(IPC_CHANNELS.projectAcknowledgeRecovery, id),
  },
  style: {
    profile: (stylePack) => ipcRenderer.invoke(IPC_CHANNELS.styleProfile, stylePack),
  },
  chapter: {
    read: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterRead, projectId, chapterNo),
    saveDraft: (projectId, chapterNo, text) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterSaveDraft, projectId, chapterNo, text),
    generate: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterGenerate, projectId, chapterNo, request),
    generation: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterGenerationState, projectId, chapterNo),
    onGenerateProgress: (listener) => {
      const handler = (_event: unknown, progress: Parameters<typeof listener>[0]): void =>
        listener(progress)
      ipcRenderer.on(IPC_CHANNELS.chapterGenerateProgress, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.chapterGenerateProgress, handler)
    },
    revise: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterRevise, projectId, chapterNo, request),
    review: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterReview, projectId, chapterNo, request),
    worldPlan: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterWorldPlan, projectId, chapterNo, request),
    semanticCheck: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterSemanticCheck, projectId, chapterNo, request),
    suggest: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterSuggest, projectId, chapterNo, request),
    applyRevision: (projectId, chapterNo, text) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterApplyRevision, projectId, chapterNo, text),
    humanPolish: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterHumanPolish, projectId, chapterNo, request),
    applyHumanPolish: (projectId, chapterNo, edits) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterApplyHumanPolish, projectId, chapterNo, edits),
    rejectSuggestion: (projectId, chapterNo, reason) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterRejectSuggestion, projectId, chapterNo, reason),
    revisions: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterRevisions, projectId, chapterNo),
    revisionContent: (projectId, chapterNo, revisionId) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterRevisionContent, projectId, chapterNo, revisionId),
    restoreRevision: (projectId, chapterNo, input) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterRestoreRevision, projectId, chapterNo, input),
    compare: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterCompare, projectId, chapterNo),
    issues: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterIssues, projectId, chapterNo),
    exemptions: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterExemptions, projectId, chapterNo),
    exempt: (projectId, input) => ipcRenderer.invoke(IPC_CHANNELS.chapterExempt, projectId, input),
    reviseRounds: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterReviseRounds, projectId, chapterNo),
    revisionStats: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterRevisionStats, projectId, chapterNo),
    snapshot: (projectId, chapterNo, revisionId, name) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterSnapshot, projectId, chapterNo, revisionId, name),
    check: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterCheck, projectId, chapterNo),
    syncLedger: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterSyncLedger, projectId, chapterNo, request),
    finalize: (projectId, chapterNo, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.chapterFinalize, projectId, chapterNo, request),
  },
  quality: {
    list: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.qualityList, projectId),
    detail: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.qualityDetail, projectId, chapterNo),
    report: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.qualityReport, projectId),
  },
  outline: {
    list: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.outlineList, projectId),
    plan: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.outlinePlan, projectId, chapterNo),
    savePlan: (projectId, chapterNo, plan) =>
      ipcRenderer.invoke(IPC_CHANNELS.outlineSavePlan, projectId, chapterNo, plan),
  },
  worldbook: {
    entities: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.worldbookEntities, projectId),
    save: (projectId, input) => ipcRenderer.invoke(IPC_CHANNELS.worldbookSave, projectId, input),
    saveForeshadow: (projectId, input) =>
      ipcRenderer.invoke(IPC_CHANNELS.worldbookSaveForeshadow, projectId, input),
    saveLedger: (projectId, input) =>
      ipcRenderer.invoke(IPC_CHANNELS.worldbookSaveLedger, projectId, input),
    reconcile: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.worldbookReconcile, projectId, chapterNo),
    involved: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.worldbookInvolved, projectId, chapterNo),
    foreshadows: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.worldbookForeshadows, projectId),
    ledger: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.worldbookLedger, projectId),
  },
  trace: {
    runs: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.traceRuns, projectId),
    events: (projectId, runId) => ipcRenderer.invoke(IPC_CHANNELS.traceEvents, projectId, runId),
    detail: (projectId, runId) => ipcRenderer.invoke(IPC_CHANNELS.traceDetail, projectId, runId),
    replay: (projectId, runId, model) =>
      ipcRenderer.invoke(IPC_CHANNELS.traceReplay, projectId, runId, model),
    fork: (projectId, runId, atSeq, model) =>
      ipcRenderer.invoke(IPC_CHANNELS.traceFork, projectId, runId, atSeq, model),
    report: (projectId, runId) => ipcRenderer.invoke(IPC_CHANNELS.traceReport, projectId, runId),
    verify: (projectId, runId) => ipcRenderer.invoke(IPC_CHANNELS.traceVerify, projectId, runId),
  },
  fs: {
    pickDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.fsPickDirectory),
    pickFile: (filters) => ipcRenderer.invoke(IPC_CHANNELS.fsPickFile, filters),
    reveal: (path) => ipcRenderer.invoke(IPC_CHANNELS.fsReveal, path),
  },
  materials: {
    inspect: (files) => ipcRenderer.invoke(IPC_CHANNELS.materialsInspect, files),
    save: (projectId, files, replace) =>
      ipcRenderer.invoke(IPC_CHANNELS.materialsSave, projectId, files, replace),
    list: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.materialsList, projectId),
    discard: (tokens) => ipcRenderer.invoke(IPC_CHANNELS.materialsDiscard, tokens),
  },
  import: {
    preview: (filePath, chapterRegex, includePreamble) =>
      ipcRenderer.invoke(IPC_CHANNELS.importPreview, filePath, chapterRegex, includePreamble),
    commit: (projectId, input) => ipcRenderer.invoke(IPC_CHANNELS.importCommit, projectId, input),
  },
  export: {
    project: (projectId, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.exportProject, projectId, request),
  },
  cost: {
    summary: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.costSummary, projectId),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGet),
    save: (settings) => ipcRenderer.invoke(IPC_CHANNELS.settingsSave, settings),
  },
  pipeline: {
    status: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineStatus, projectId, chapterNo),
    onProgress: (listener) => {
      const handler = (_event: unknown, progress: Parameters<typeof listener>[0]): void =>
        listener(progress)
      ipcRenderer.on(IPC_CHANNELS.pipelineProgress, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.pipelineProgress, handler)
    },
    brief: (projectId, stage) => ipcRenderer.invoke(IPC_CHANNELS.pipelineBrief, projectId, stage),
    submit: (projectId, stage, payload, idemKey) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineSubmit, projectId, stage, payload, idemKey),
    archive: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineArchive, projectId, chapterNo),
    transition: (projectId, chapterNo, to, reason) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineTransition, projectId, chapterNo, to, reason),
    rollback: (projectId, chapterNo, to, reason) =>
      ipcRenderer.invoke(IPC_CHANNELS.pipelineRollback, projectId, chapterNo, to, reason),
  },
  run: {
    cancel: (runId) => ipcRenderer.invoke(IPC_CHANNELS.runCancel, runId),
    replay: (runId, model) => ipcRenderer.invoke(IPC_CHANNELS.runReplay, runId, model),
  },
  events: {
    subscribe: (projectId, since) =>
      ipcRenderer.invoke(IPC_CHANNELS.eventsSubscribe, projectId, since),
  },
  plugins: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.pluginsList),
    toggle: (id) => ipcRenderer.invoke(IPC_CHANNELS.pluginsToggle, id),
    install: () => ipcRenderer.invoke(IPC_CHANNELS.pluginsInstall),
    market: (refresh = false) => ipcRenderer.invoke(IPC_CHANNELS.pluginsMarket, refresh),
    installMarket: (id) => ipcRenderer.invoke(IPC_CHANNELS.pluginsInstallMarket, id),
    uninstall: (id) => ipcRenderer.invoke(IPC_CHANNELS.pluginsUninstall, id),
    audit: (id) => ipcRenderer.invoke(IPC_CHANNELS.pluginsAudit, id),
    runtime: () => ipcRenderer.invoke(IPC_CHANNELS.pluginsRuntime),
    contributions: () => ipcRenderer.invoke(IPC_CHANNELS.pluginsContributions),
    reload: (id) => ipcRenderer.invoke(IPC_CHANNELS.pluginsReload, id),
    invokeTool: (request) => ipcRenderer.invoke(IPC_CHANNELS.pluginsInvokeTool, request),
  },
  nightRun: {
    start: (projectId, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.nightRunStart, projectId, request),
    onProgress: (listener) => {
      const handler = (_event: unknown, message: string): void => listener(message)
      ipcRenderer.on(IPC_CHANNELS.nightRunProgress, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.nightRunProgress, handler)
    },
  },
  checkpoint: {
    status: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.checkpointStatus, projectId),
    pass: (projectId, note) => ipcRenderer.invoke(IPC_CHANNELS.checkpointPass, projectId, note),
    sample: (projectId, chapterNo) =>
      ipcRenderer.invoke(IPC_CHANNELS.checkpointSample, projectId, chapterNo),
    settings: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.checkpointSettings, projectId),
    saveSettings: (projectId, settings) =>
      ipcRenderer.invoke(IPC_CHANNELS.checkpointSaveSettings, projectId, settings),
  },
  blueprint: {
    generate: (projectId, request) =>
      ipcRenderer.invoke(IPC_CHANNELS.blueprintGenerate, projectId, request),
    onProgress: (listener) => {
      const handler = (_event: unknown, progress: Parameters<typeof listener>[0]): void =>
        listener(progress)
      ipcRenderer.on(IPC_CHANNELS.blueprintProgress, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.blueprintProgress, handler)
    },
    gate: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.blueprintGate, projectId),
    confirm: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.blueprintConfirm, projectId),
    detail: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.blueprintDetail, projectId),
    save: (projectId, document) =>
      ipcRenderer.invoke(IPC_CHANNELS.blueprintSave, projectId, document),
  },
  secrets: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.secretsStatus),
    save: (value) => ipcRenderer.invoke(IPC_CHANNELS.secretsSave, value),
    clear: () => ipcRenderer.invoke(IPC_CHANNELS.secretsClear),
  },
  llm: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.llmStatus),
    save: (request) => ipcRenderer.invoke(IPC_CHANNELS.llmSave, request),
    test: (request) => ipcRenderer.invoke(IPC_CHANNELS.llmTest, request),
    capabilities: () => ipcRenderer.invoke(IPC_CHANNELS.llmCapabilities),
    probe: (request) => ipcRenderer.invoke(IPC_CHANNELS.llmProbe, request),
  },
  data: {
    backup: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.dataBackup, projectId),
    maintain: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.dataMaintain, projectId),
    exportAll: () => ipcRenderer.invoke(IPC_CHANNELS.dataExportAll),
    openDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.dataOpenDirectory),
    diagnostic: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.diagnosticCreate, projectId),
  },
  search: {
    query: (projectId, query, limit) =>
      ipcRenderer.invoke(IPC_CHANNELS.searchQuery, projectId, query, limit),
  },
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('ink', api)
} else {
  Object.assign(globalThis, { ink: api })
}
