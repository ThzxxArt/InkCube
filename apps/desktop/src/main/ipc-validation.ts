import { z } from 'zod'
import {
  GENRES,
  HUMAN_POLISH_CATEGORIES,
  IPC_CHANNELS,
  InkError,
  PIPELINE_STAGES,
  PLATFORMS,
  STAGES,
  STYLE_PACKS,
  parsePluginRegistrySource,
} from '@inkcube/contract'

const projectId = z.string().trim().min(1).max(200)
const chapterNo = z.number().int().min(1).max(100_000)
const text = z.string().max(20_000_000)
const optionalText = z.string().max(20_000).optional()
const stage = z.enum(STAGES)
const pipelineStage = z.enum(PIPELINE_STAGES)
const idemKey = z.string().trim().min(1).max(200).optional()
const modelId = z.string().trim().max(200).optional()

const genre = z.enum(GENRES)
const platform = z.enum(PLATFORMS)
const stylePack = z.enum(STYLE_PACKS)

const projectMeta = z.object({
  author: z.string().max(80).optional(),
  tags: z.array(z.string().max(32)).max(12).optional(),
  premise: z.string().max(2000).optional(),
  sellingPoint: z.string().max(1000).optional(),
  targetAudience: z.string().max(100).optional(),
  pov: z.string().max(100).optional(),
  mainline: z.string().max(2000).optional(),
  rhythm: z.string().max(500).optional(),
  referenceWorks: z.array(z.string().max(100)).max(12).optional(),
  forbidden: z.array(z.string().max(120)).max(20).optional(),
  updateCadence: z.string().max(100).optional(),
  notes: z.string().max(4000).optional(),
})

const createProject = z.object({
  title: z.string().trim().min(1).max(80),
  genre,
  platform,
  stylePack,
  totalChapters: z.number().int().min(1).max(2000),
  wordsMin: z.number().int().min(1).max(60_000),
  wordsMax: z.number().int().min(2).max(60_000),
  minScore: z.number().int().min(90).max(140).optional(),
  budgetCents: z.number().int().min(1).max(100_000_000),
  rootPath: z.string().trim().min(1).max(4096),
  meta: projectMeta.optional(),
})

const projectSettings = z.object({
  wordsMin: z.number().int().min(1).max(60_000).optional(),
  wordsMax: z.number().int().min(2).max(60_000).optional(),
  minScore: z.number().int().min(90).max(140).optional(),
  budgetCents: z.number().int().min(1).max(100_000_000).optional(),
  totalChapters: z.number().int().min(1).max(2000).optional(),
})

const chapterGenerate = z.object({
  minScore: z.number().int().min(90).max(140),
  autoRevise: z.boolean(),
  drafterModel: optionalText,
  reviewerModel: optionalText,
})

const pipelineSubmitPayload = z.object({
  chapterNo: z.number().int().min(1).max(100_000).optional(),
  text: z.string().max(20_000_000).optional(),
  briefDigest: z.string().trim().min(1).max(500).optional(),
})

const nightRun = z.object({
  chapters: z.number().int().min(1).max(200),
  budgetCents: z.number().int().min(1).max(100_000_000),
  minScore: z.number().int().min(90).max(140),
  autoRevise: z.boolean(),
  maxReviseRounds: z.number().int().min(0).max(5).optional(),
  onError: z.enum(['pause', 'skip']),
  drafterModel: optionalText,
  reviewerModel: optionalText,
})

const materialFile = z.object({
  name: z.string().trim().min(1).max(260),
  data: z.instanceof(Uint8Array),
})
const materialKind = z.enum(['outline', 'setting', 'other'])
const materialImport = z
  .array(
    z.object({
      token: z.string().min(1).max(200),
      kind: materialKind.optional(),
    }),
  )
  .max(20)

const llmLimit = z.object({
  context: z.number().int().min(1).max(10_000_000),
  maxOutput: z.number().int().min(1).max(10_000_000),
})

const llmSettings = z.object({
  provider: z.enum(['deepseek', 'openai', 'anthropic', 'opencode']),
  baseUrl: z.string().trim().min(1).max(2048),
  modelsUrl: z.string().trim().max(2048).optional(),
  apiVersion: z.string().trim().min(1).max(80),
  openaiMode: z.enum(['chat', 'responses']),
  opencodeFamily: z.enum(['openai', 'openai-responses', 'anthropic']),
  models: z.object({
    drafter: z.string().trim().min(1).max(200),
    reviewer: z.string().trim().min(1).max(200),
  }),
  maxTokensField: z.enum(['auto', 'max_tokens', 'max_completion_tokens']).optional(),
  stream: z.boolean(),
  thinking: z.object({
    mode: z.enum(['auto', 'off', 'on', 'adaptive']),
    effort: z.enum(['default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']),
    budgetTokens: z.number().int().min(1024).max(1_000_000).nullable(),
    display: z.enum(['summarized', 'omitted']),
  }),
  limits: z
    .object({
      drafter: llmLimit.nullable(),
      reviewer: llmLimit.nullable(),
    })
    .optional(),
  auth: z
    .object({
      scheme: z.enum(['bearer', 'api-key', 'x-api-key', 'none', 'custom']),
      header: z.string().trim().max(80).optional(),
      prefix: z.string().max(200).optional(),
    })
    .optional(),
  headers: z.record(z.string().max(80), z.string().max(4096)).optional(),
  request: z
    .object({
      timeoutMs: z.number().int().min(5_000).max(3_600_000),
      catalogTimeoutMs: z.number().int().min(1_000).max(120_000),
      maxRetries: z.number().int().min(0).max(5),
      retryDelayMs: z.number().int().min(100).max(10_000),
    })
    .optional(),
  modelOverrides: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(200),
        context: z.number().int().min(1).max(10_000_000).optional(),
        maxOutput: z.number().int().min(1).max(10_000_000).optional(),
        supportsTools: z.boolean().optional(),
        supportsJson: z.boolean().optional(),
        supportsThinking: z.boolean().optional(),
        reasoningEfforts: z
          .array(z.enum(['default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']))
          .max(8)
          .optional(),
        price: z
          .object({
            inputPerMTok: z.number().min(0).max(1_000_000),
            outputPerMTok: z.number().min(0).max(1_000_000),
            cacheHitPerMTok: z.number().min(0).max(1_000_000),
          })
          .optional(),
      }),
    )
    .max(200)
    .optional(),
  apiKey: z.string().trim().max(4096).optional(),
})

const appSettings = z.object({
  theme: z.enum(['dark', 'light', 'system']),
  fontScale: z.number().int().min(90).max(140),
  reducedMotion: z.boolean(),
  language: z.enum(['zh-CN', 'en-US']),
  autoSave: z.boolean(),
  pluginRegistryUrl: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine(
      (value) => parsePluginRegistrySource(value) !== undefined,
      '插件源必须是 github-topic:<topic>、off 或 http(s) 索引 URL',
    ),
  autoCheckUpdates: z.boolean(),
  devMode: z.boolean(),
  backupRetention: z.number().int().min(1).max(50),
  chapterBudgetCents: z.number().int().min(1).max(100_000_000),
  dayBudgetCents: z.number().int().min(1).max(100_000_000),
  nightBudgetCents: z.number().int().min(1).max(100_000_000),
  budgetAction: z.enum(['pause', 'warn']),
  backupDirectory: z.string().max(4096),
  logLevel: z.enum(['debug', 'info', 'warn', 'error']),
  autoReviseRounds: z.number().int().min(0).max(5),
  unattendedMode: z.boolean(),
})

const importedChapter = z.object({
  title: z.string().max(200),
  content: z.string().max(5_000_000),
  startLine: z.number().int().min(1),
  chars: z.number().int().min(0),
})

const pluginToolInvocation = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z][a-z0-9._-]*$/u),
  args: z.unknown().optional(),
  projectId: z.string().trim().min(1).max(200).optional(),
  chapterNo: z.number().int().min(1).max(100_000).optional(),
})

const blueprintDocument = z.object({
  schema: z.string().max(100).optional(),
  generatedAt: z.string().max(100).optional(),
  projectId: z.string().max(200).optional(),
  logline: z.string().trim().min(1).max(20_000),
  themes: z.array(z.string().max(200)).max(50),
  worldRules: z
    .array(z.object({ title: z.string().trim().min(1).max(200), detail: z.string().max(5000) }))
    .min(1)
    .max(20),
  factions: z.array(
    z.object({ name: z.string().trim().min(1).max(200), goal: z.string().max(5000) }),
  ),
  characters: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        role: z.string().max(500),
        motivation: z.string().max(5000),
        locked: z.string().max(5000).optional(),
      }),
    )
    .min(1)
    .max(12),
  volumes: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        chapters: z.number().int().min(1).max(2000),
        arc: z.string().max(5000),
      }),
    )
    .min(1)
    .max(20),
  foreshadows: z
    .array(
      z.object({
        code: z.string().trim().min(1).max(40),
        title: z.string().max(500),
        payoffChapter: z.number().int().min(1).optional(),
      }),
    )
    .max(100),
})

const exportRequest = z.object({
  format: z.enum(['md', 'txt', 'docx', 'epub', 'bundle', 'submission']),
  includeToc: z.boolean().optional(),
  submission: z
    .object({
      synopsis: z.string().max(10_000),
      tags: z.array(z.string().max(80)).max(20),
      updatePlan: z.string().max(1000),
      copyright: z.string().max(1000),
      aiAssisted: z.boolean(),
      notes: z.string().max(5000),
      hookScore: z.number().min(0).max(15).optional(),
      hooksVerified: z.boolean().optional(),
      coverCompliant: z.boolean().optional(),
      forbiddenWords: z.array(z.string().max(80)).max(100).optional(),
      sensitiveFlags: z.array(z.string().max(80)).max(100).optional(),
    })
    .optional(),
})

const noArgs = new Set<string>([
  IPC_CHANNELS.appInfo,
  IPC_CHANNELS.appOpenReleasePage,
  IPC_CHANNELS.appUpdateState,
  IPC_CHANNELS.appUpdateDownload,
  IPC_CHANNELS.runtimeSnapshot,
  IPC_CHANNELS.projectList,
  IPC_CHANNELS.pluginsList,
  IPC_CHANNELS.pluginsRuntime,
  IPC_CHANNELS.pluginsContributions,
  IPC_CHANNELS.pluginsInstall,
  IPC_CHANNELS.secretsStatus,
  IPC_CHANNELS.llmStatus,
  IPC_CHANNELS.llmCapabilities,
  IPC_CHANNELS.dataExportAll,
  IPC_CHANNELS.dataOpenDirectory,
  IPC_CHANNELS.settingsGet,
])

const projectIdFirst = new Set<string>([
  IPC_CHANNELS.projectOpen,
  IPC_CHANNELS.projectDetail,
  IPC_CHANNELS.projectRecovery,
  IPC_CHANNELS.projectAcknowledgeRecovery,
  IPC_CHANNELS.qualityList,
  IPC_CHANNELS.qualityReport,
  IPC_CHANNELS.outlineList,
  IPC_CHANNELS.worldbookEntities,
  IPC_CHANNELS.worldbookForeshadows,
  IPC_CHANNELS.worldbookLedger,
  IPC_CHANNELS.traceRuns,
  IPC_CHANNELS.checkpointStatus,
  IPC_CHANNELS.dataBackup,
  IPC_CHANNELS.dataMaintain,
  IPC_CHANNELS.costSummary,
  IPC_CHANNELS.blueprintDetail,
])

const projectChapterSecond = new Set<string>([
  IPC_CHANNELS.chapterRead,
  IPC_CHANNELS.chapterGenerationState,
  IPC_CHANNELS.chapterRevisions,
  IPC_CHANNELS.chapterCompare,
  IPC_CHANNELS.chapterIssues,
  IPC_CHANNELS.chapterExemptions,
  IPC_CHANNELS.chapterReviseRounds,
  IPC_CHANNELS.chapterRevisionStats,
  IPC_CHANNELS.chapterCheck,
  IPC_CHANNELS.qualityDetail,
  IPC_CHANNELS.outlinePlan,
  IPC_CHANNELS.worldbookReconcile,
  IPC_CHANNELS.worldbookInvolved,
  IPC_CHANNELS.pipelineStatus,
  IPC_CHANNELS.pipelineArchive,
  IPC_CHANNELS.checkpointSample,
])

export function validateIpcArgs(channel: string, args: unknown[]): void {
  try {
    if (noArgs.has(channel)) {
      exact(channel, args, [])
      return
    }
    if (projectIdFirst.has(channel)) {
      exact(channel, args, [projectId])
      return
    }
    if (projectChapterSecond.has(channel)) {
      exact(channel, args, [projectId, chapterNo])
      return
    }
    switch (channel) {
      case IPC_CHANNELS.projectCreate:
        exact(channel, args, [createProject])
        return
      case IPC_CHANNELS.projectUpdate:
        exact(channel, args, [projectId, projectSettings])
        return
      case IPC_CHANNELS.projectConfirmStyle:
        exact(channel, args, [projectId, z.boolean().optional()])
        return
      case IPC_CHANNELS.styleProfile:
        exact(channel, args, [z.enum(STYLE_PACKS)])
        return
      case IPC_CHANNELS.projectDelete:
        exact(channel, args, [
          z.object({
            projectId,
            confirmTitle: z.string().trim().min(1).max(80),
          }),
        ])
        return
      case IPC_CHANNELS.projectCopy:
        exact(channel, args, [
          z.object({
            projectId,
            title: z.string().trim().min(1).max(80),
            rootPath: z.string().trim().min(1).max(4096),
          }),
        ])
        return
      case IPC_CHANNELS.projectSample:
        exact(channel, args, [
          z.object({ rootPath: z.string().trim().min(1).max(4096).optional() }).optional(),
        ])
        return
      case IPC_CHANNELS.projectRestore:
        exact(channel, args, [
          z.object({
            bundlePath: z.string().trim().min(1).max(4096),
            targetPath: z.string().trim().min(1).max(4096),
          }),
        ])
        return
      case IPC_CHANNELS.chapterSaveDraft:
        exact(channel, args, [projectId, chapterNo, text])
        return
      case IPC_CHANNELS.chapterGenerate:
        exact(channel, args, [projectId, chapterNo, chapterGenerate])
        return
      case IPC_CHANNELS.chapterRevise:
      case IPC_CHANNELS.chapterReview:
      case IPC_CHANNELS.chapterWorldPlan:
      case IPC_CHANNELS.chapterSemanticCheck:
      case IPC_CHANNELS.chapterSuggest:
      case IPC_CHANNELS.chapterHumanPolish:
      case IPC_CHANNELS.chapterSyncLedger:
      case IPC_CHANNELS.chapterFinalize:
        exact(channel, args, [
          projectId,
          chapterNo,
          z.object({ drafterModel: optionalText, reviewerModel: optionalText }),
        ])
        return
      case IPC_CHANNELS.chapterApplyRevision:
        exact(channel, args, [projectId, chapterNo, text])
        return
      case IPC_CHANNELS.chapterApplyHumanPolish:
        exact(channel, args, [
          projectId,
          chapterNo,
          z
            .array(
              z.object({
                id: z.string().trim().min(1).max(80),
                category: z.enum(HUMAN_POLISH_CATEGORIES),
                before: z.string().min(1).max(4000),
                after: z.string().min(1).max(4000),
                reason: z.string().max(1000),
              }),
            )
            .max(50),
        ])
        return
      case IPC_CHANNELS.chapterRejectSuggestion:
        exact(channel, args, [projectId, chapterNo, z.string().trim().min(5).max(2000)])
        return
      case IPC_CHANNELS.chapterRevisionContent:
        exact(channel, args, [projectId, chapterNo, z.string().min(1).max(200)])
        return
      case IPC_CHANNELS.chapterRestoreRevision:
        exact(channel, args, [
          projectId,
          chapterNo,
          z.object({
            revisionId: z.string().min(1).max(200),
            reason: z.string().max(2000).optional(),
          }),
        ])
        return
      case IPC_CHANNELS.chapterSnapshot:
        exact(channel, args, [
          projectId,
          chapterNo,
          z.string().min(1).max(200),
          z.string().max(200),
        ])
        return
      case IPC_CHANNELS.chapterExempt:
        exact(channel, args, [
          projectId,
          z.object({
            chapterNo,
            code: z.string().regex(/^R-[FLPCXS]-\d{2}$/u),
            reason: z.string().trim().min(10).max(2000),
          }),
        ])
        return
      case IPC_CHANNELS.outlineSavePlan:
        exact(channel, args, [
          projectId,
          chapterNo,
          z.object({
            title: z.string().trim().min(1).max(200),
            pov: z.string().max(200).optional(),
            goal: z.string().max(2000).optional(),
            obstacle: z.string().max(2000).optional(),
            hook: z.string().max(2000).optional(),
            beats: z
              .array(
                z.object({
                  goal: z.string().max(500),
                  obstacle: z.string().max(500),
                  turn: z.string().max(500),
                }),
              )
              .min(5)
              .max(8),
            wordTarget: z
              .object({ min: z.number().int().min(1), max: z.number().int().min(2) })
              .optional(),
            wordTargetSource: z.enum(['project', 'manual']).optional(),
          }),
        ])
        return
      case IPC_CHANNELS.worldbookSave:
        exact(channel, args, [
          projectId,
          z.object({
            id: z.string().max(200).optional(),
            kind: z.string().trim().min(1).max(40),
            name: z.string().trim().min(1).max(200),
            aliases: z.array(z.string().max(200)).max(100),
            summary: z.string().max(20_000),
            locked: z.string().max(5000).nullable().optional(),
            firstChapter: z.number().int().min(1).nullable().optional(),
            status: z.string().max(40).optional(),
            reason: z.string().max(2000).optional(),
          }),
        ])
        return
      case IPC_CHANNELS.worldbookSaveForeshadow:
        exact(channel, args, [
          projectId,
          z.object({
            code: z
              .string()
              .trim()
              .regex(/^FS-\d{3,}$/iu),
            title: z.string().trim().min(1).max(500).optional(),
            state: z.enum(['planted', 'advanced', 'paid', 'abandoned']),
            plantedChapter: z.number().int().min(1).optional(),
            plannedPayoff: z.number().int().min(1).nullable().optional(),
            paidChapter: z.number().int().min(1).nullable().optional(),
            weight: z.number().int().min(1).max(100).optional(),
            reason: z.string().max(2000).optional(),
          }),
        ])
        return
      case IPC_CHANNELS.worldbookSaveLedger:
        exact(channel, args, [
          projectId,
          z.object({
            table: z.enum(['timeline', 'faction', 'power', 'item', 'address', 'taboo']),
            id: z.string().max(200).optional(),
            data: z.record(z.string(), z.unknown()),
            reason: z.string().max(2000).optional(),
          }),
        ])
        return
      case IPC_CHANNELS.traceEvents:
      case IPC_CHANNELS.traceDetail:
      case IPC_CHANNELS.traceReport:
      case IPC_CHANNELS.traceVerify:
        exact(channel, args, [projectId, z.string().min(1).max(200)])
        return
      case IPC_CHANNELS.traceReplay:
        exact(channel, args, [projectId, z.string().min(1).max(200), modelId])
        return
      case IPC_CHANNELS.traceFork:
        exact(channel, args, [
          projectId,
          z.string().min(1).max(200),
          z.number().int().min(1),
          modelId,
        ])
        return
      case IPC_CHANNELS.pipelineBrief:
        exact(channel, args, [projectId, pipelineStage])
        return
      case IPC_CHANNELS.pipelineSubmit:
        exact(channel, args, [projectId, pipelineStage, pipelineSubmitPayload, idemKey])
        return
      case IPC_CHANNELS.pipelineTransition:
        exact(channel, args, [projectId, chapterNo, stage, z.string().max(2000).optional()])
        return
      case IPC_CHANNELS.pipelineRollback:
        exact(channel, args, [
          projectId,
          chapterNo,
          pipelineStage,
          z.string().trim().min(1).max(2000),
        ])
        return
      case IPC_CHANNELS.runCancel:
      case IPC_CHANNELS.runReplay:
        exact(channel, args, [z.string().min(1).max(200), modelId])
        return
      case IPC_CHANNELS.eventsSubscribe:
        exact(channel, args, [projectId, z.number().int().min(0)])
        return
      case IPC_CHANNELS.pluginsMarket:
        exact(channel, args, [z.boolean().optional()])
        return
      case IPC_CHANNELS.pluginsToggle:
      case IPC_CHANNELS.pluginsReload:
      case IPC_CHANNELS.pluginsInstallMarket:
      case IPC_CHANNELS.pluginsUninstall:
        exact(channel, args, [z.string().min(1).max(200)])
        return
      case IPC_CHANNELS.pluginsInvokeTool:
        exact(channel, args, [pluginToolInvocation])
        return
      case IPC_CHANNELS.pluginsAudit:
        exact(channel, args, [z.string().min(1).max(200).optional()])
        return
      case IPC_CHANNELS.blueprintGenerate:
        exact(channel, args, [
          projectId,
          z.object({
            chapterCount: z.number().int().min(1).max(50),
            premise: z.string().max(20_000).optional(),
            sellingPoint: z.string().max(20_000).optional(),
            volumeCount: z.number().int().min(1).max(20).optional(),
            mainline: z.string().max(20_000).optional(),
            rhythm: z.string().max(2000).optional(),
            targetAudience: z.string().max(100).optional(),
            pov: z.string().max(100).optional(),
            referenceWorks: z.array(z.string().max(100)).max(12).optional(),
            forbidden: z.array(z.string().max(120)).max(20).optional(),
            notes: z.string().max(4000).optional(),
            tags: z.array(z.string().max(32)).max(12).optional(),
            preserveEdits: z.boolean().optional(),
            drafterModel: optionalText,
          }),
        ])
        return
      case IPC_CHANNELS.blueprintGate:
      case IPC_CHANNELS.blueprintConfirm:
        exact(channel, args, [projectId])
        return
      case IPC_CHANNELS.blueprintSave:
        exact(channel, args, [projectId, blueprintDocument])
        return
      case IPC_CHANNELS.nightRunStart:
        exact(channel, args, [projectId, nightRun])
        return
      case IPC_CHANNELS.checkpointPass:
        exact(channel, args, [projectId, z.string().max(5000).optional()])
        return
      case IPC_CHANNELS.checkpointSettings:
        exact(channel, args, [projectId])
        return
      case IPC_CHANNELS.checkpointSaveSettings:
        exact(channel, args, [
          projectId,
          z.object({
            enabled: z.boolean(),
            every: z.number().int().min(1).max(100),
          }),
        ])
        return
      case IPC_CHANNELS.secretsSave:
        exact(channel, args, [z.string().trim().min(8).max(4096)])
        return
      case IPC_CHANNELS.secretsClear:
        exact(channel, args, [])
        return
      case IPC_CHANNELS.llmSave:
        exact(channel, args, [llmSettings])
        return
      case IPC_CHANNELS.llmTest:
        exact(channel, args, [llmSettings.optional()])
        return
      case IPC_CHANNELS.llmProbe:
        exact(channel, args, [llmSettings.optional()])
        return
      case IPC_CHANNELS.diagnosticCreate:
        exact(channel, args, [projectId.optional()])
        return
      case IPC_CHANNELS.searchQuery:
        exact(channel, args, [
          projectId,
          z.string().trim().min(1).max(500),
          z.number().int().min(1).max(200).optional(),
        ])
        return
      case IPC_CHANNELS.fsPickDirectory:
        exact(channel, args, [])
        return
      case IPC_CHANNELS.fsPickFile:
        exact(channel, args, [
          z
            .array(
              z.object({
                name: z.string().max(100),
                extensions: z.array(z.string().max(30)).max(50),
              }),
            )
            .optional(),
        ])
        return
      case IPC_CHANNELS.fsReveal:
        exact(channel, args, [z.string().trim().min(1).max(4096)])
        return
      case IPC_CHANNELS.materialsInspect:
        exact(channel, args, [z.array(materialFile).max(20)])
        return
      case IPC_CHANNELS.materialsSave:
        exact(channel, args, [projectId, materialImport, z.boolean().optional()])
        return
      case IPC_CHANNELS.materialsList:
        exact(channel, args, [projectId])
        return
      case IPC_CHANNELS.materialsDiscard:
        exact(channel, args, [z.array(z.string().min(1).max(200)).max(20)])
        return
      case IPC_CHANNELS.importPreview:
        exact(channel, args, [
          z.string().trim().min(1).max(4096),
          z.string().max(500).optional(),
          z.boolean().optional(),
        ])
        return
      case IPC_CHANNELS.importCommit:
        exact(channel, args, [
          projectId,
          z.object({
            chapters: z.array(importedChapter).min(1).max(2000),
            source: z.string().max(4096).optional(),
          }),
        ])
        return
      case IPC_CHANNELS.exportProject:
        exact(channel, args, [projectId, exportRequest])
        return
      case IPC_CHANNELS.settingsSave:
        exact(channel, args, [appSettings])
        return
      case IPC_CHANNELS.appCheckUpdate:
        exact(channel, args, [])
        return
      case IPC_CHANNELS.appUpdateInstall:
        exact(channel, args, [z.enum(['now', 'quit'])])
        return
      default:
        throw new InkError('INK_IPC_FORBIDDEN_CHANNEL', `未登记 IPC 通道：${channel}`)
    }
  } catch (error) {
    if (error instanceof InkError) throw error
    throw new InkError('INK_IPC_INVALID', `IPC 参数不合法：${channel}`, error)
  }
}

function exact(channel: string, args: unknown[], schemas: z.ZodType[]): void {
  if (args.length > schemas.length) {
    throw new InkError('INK_IPC_INVALID', `IPC 参数数量不匹配：${channel}`)
  }
  for (const [index, schema] of schemas.entries()) {
    const result = schema.safeParse(args[index])
    if (!result.success) {
      throw new InkError('INK_IPC_INVALID', `IPC 参数不合法：${channel}[${index}]`, {
        issues: result.error.issues,
      })
    }
    // 把 zod 的 trim/默认值/白名单字段结果写回实际参数，不能只校验不落值。
    if (index < args.length) args[index] = result.data
  }
}
