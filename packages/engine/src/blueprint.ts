import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { InkError, MATERIAL_LIMITS } from '@inkcube/contract'
import type {
  BlueprintReport,
  ChapterPlanInput,
  LlmThinkingSettings,
  ProjectSummary,
} from '@inkcube/contract'
import { parseModelJson } from './model-json.js'
import { buildJsonRepairPrompt, parseWithRepair } from './structured-output.js'
import type { ContextMetaV2 } from './context.js'
import type { MaterialSnapshot } from './materials.js'
import { repairThinking, type ModelBudgetHint } from './model-budget.js'
import { buildRoleRequest } from './role-context.js'
import type { ProjectSettings, WorkspaceService } from './workspace.js'

export interface BlueprintModelRequest {
  purpose: 'blueprint' | 'plans'
  system: string
  prompt: string
  maxTokens: number
  temperature: number
  contextMeta?: ContextMetaV2
  budget?: ModelBudgetHint
  /** 结构化修复使用关闭思考，降低长 JSON 修复的延迟。 */
  thinking?: LlmThinkingSettings
}

export interface BlueprintModelResponse {
  text: string
  costCents: number
  finishReason?: string | null
}

export interface BlueprintModel {
  complete(request: BlueprintModelRequest): Promise<BlueprintModelResponse>
}

export interface BlueprintGenerateOptions {
  chapterCount: number
  premise?: string
  sellingPoint?: string
  volumeCount?: number
  mainline?: string
  rhythm?: string
  targetAudience?: string
  pov?: string
  referenceWorks?: string[]
  forbidden?: string[]
  notes?: string
  tags?: string[]
  preserveEdits?: boolean
  /** 当前模型上下文预算；桌面端传入真实能力，测试可传小值验证溢出。 */
  contextTokens?: number
  /** 模型最大输出；用于在装配上下文时预留真实输出空间。 */
  maxOutputTokens?: number
  /** 作者上传的大纲/设定；缺省从项目 materials/ 读取。 */
  materials?: MaterialSnapshot[]
  onProgress?: (message: string) => void
}

interface Character {
  name: string
  role: string
  motivation: string
  locked?: string
}

interface WorldRule {
  title: string
  detail: string
}

interface Faction {
  name: string
  goal: string
}

interface Volume {
  title: string
  chapters: number
  arc: string
}

interface BlueprintPayload {
  logline: string
  themes: string[]
  worldRules: WorldRule[]
  factions: Faction[]
  characters: Character[]
  volumes: Volume[]
  foreshadows: Array<{ code: string; title: string; payoffChapter?: number }>
}

interface PlannedChapter extends ChapterPlanInput {
  no: number
}

function isFatalBlueprintError(error: unknown): boolean {
  if (error instanceof InkError) {
    return error.code === 'INK_RUN_CANCELLED' || error.code === 'INK_COST_BUDGET_EXCEEDED'
  }
  if (error instanceof DOMException && error.name === 'AbortError') return true
  if (!(error instanceof Error)) return false
  if (error.name === 'AbortError') return true
  return (error as { code?: unknown }).code === 'ABORT_ERR'
}

function costFromBlueprintError(error: unknown, fallback: number): number {
  if (error instanceof InkError) {
    const details = error.details as { costCents?: unknown } | undefined
    if (typeof details?.costCents === 'number' && Number.isFinite(details.costCents)) {
      return Math.max(0, details.costCents)
    }
  }
  return fallback
}

/**
 * P0–P2：项目/世界观/章卡生成。
 * 一次生成蓝图 + 前 N 张章卡，落盘 outline/blueprint.yaml、plans/、
 * ledger_entity，并把章节状态推进到 P2。模型失败或产物不合规时整批不落盘。
 */
export class BlueprintPipeline {
  constructor(private readonly workspace: WorkspaceService) {}

  async generate(
    root: string,
    project: ProjectSummary,
    settings: ProjectSettings,
    model: BlueprintModel,
    options: BlueprintGenerateOptions,
  ): Promise<BlueprintReport> {
    const checkpoint = this.workspace.checkpointStatus(root)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    const chapterCount = Math.max(1, Math.min(50, Math.round(options.chapterCount)))
    const progress = options.onProgress ?? (() => undefined)
    let costCents = 0
    const materials = options.materials ?? this.workspace.materialSnapshots(root)
    const materialChars = materials.reduce((sum, material) => sum + material.chars, 0)
    if (materialChars > MATERIAL_LIMITS.maxTotalChars) {
      throw new InkError(
        'INK_LLM_CONTEXT_OVERFLOW',
        `作者素材共 ${materialChars} 字，超过单次开书上限 ${MATERIAL_LIMITS.maxTotalChars} 字；请拆分文件或删减素材后重试`,
      )
    }
    if (materials.length > 0) {
      progress(`P1：读取 ${materials.length} 份作者素材（${materialChars} 字）`)
    }

    progress('P1：生成全书蓝图')
    let previous: ReturnType<WorkspaceService['blueprintDetail']> = null
    if (options.preserveEdits) {
      try {
        previous = this.workspace.blueprintDetail(root)
      } catch {
        // 旧版/损坏蓝图不阻塞重生成，直接按新蓝图落盘
        previous = null
      }
    }
    const blueprintRequest = buildRoleRequest(
      'showrunner',
      {
        project,
        chapterNo: 1,
        settings,
        previousBlueprint: previous,
        authorPreferences: blueprintPreferences(chapterCount, options),
        ...(materials.length > 0 ? { materials } : {}),
      },
      {
        reservedOut: blueprintReservedOut(options, 6000),
        ...(options.contextTokens ? { contextTokens: options.contextTokens } : {}),
      },
    )
    assertContextFits(blueprintRequest.contextMeta, 'P1 蓝图', materialChars)
    const blueprintCompletion: BlueprintModelRequest = {
      purpose: 'blueprint',
      system: blueprintRequest.system,
      prompt: blueprintRequest.prompt,
      maxTokens: 6000,
      temperature: 0.8,
      contextMeta: blueprintRequest.contextMeta,
      budget: { chapterCount },
    }
    const blueprintResponse = await model.complete(blueprintCompletion)
    const parsedBlueprint = await parseWithRepair(
      { text: blueprintResponse.text, costCents: blueprintResponse.costCents },
      parseBlueprint,
      async (error, previous) =>
        model.complete({
          ...blueprintCompletion,
          temperature: 0.2,
          thinking: repairThinking(),
          prompt: buildJsonRepairPrompt(blueprintCompletion.prompt, previous, error, {
            label: 'P1 蓝图',
          }),
        }),
      { label: 'P1 蓝图' },
    )
    costCents += parsedBlueprint.costCents
    const generated = parsedBlueprint.value
    const blueprint = previous ? mergeBlueprint(previous, generated) : generated

    // 一次性生成几十张章卡时，模型容易在长 JSON 中间写坏一个括号，导致整批作废。
    // 按批生成：每批 6 张；解析失败或数量不足时只补缺失章，最后再逐章兜底。
    const PLAN_BATCH = 6
    const plans: PlannedChapter[] = []
    for (let startNo = 1; startNo <= chapterCount; startNo += PLAN_BATCH) {
      const endNo = Math.min(chapterCount, startNo + PLAN_BATCH - 1)
      const expectedNos = Array.from({ length: endNo - startNo + 1 }, (_, index) => startNo + index)
      progress(`P2：生成章卡 ${startNo}–${endNo}/${chapterCount}`)
      const found = new Map<number, PlannedChapter>()
      let lastError: unknown = null
      for (let attempt = 1; attempt <= 3 && found.size < expectedNos.length; attempt += 1) {
        // 每个批次独立记录错误，避免上一批的可恢复错误污染本批失败信息。
        lastError = null
        const missing = expectedNos.filter((no) => !found.has(no))
        const plansRequest = buildRoleRequest(
          'outliner',
          {
            project,
            chapterNo: missing[0] ?? startNo,
            settings,
            blueprint,
            ...(materials.length > 0 ? { materials } : {}),
            extraBlocks: [planBatchBlock(startNo, endNo, missing, settings)],
          },
          {
            reservedOut: blueprintReservedOut(options, plansReservedTokens(missing.length)),
            planBatch: { startNo, endNo, count: missing.length, missing },
            ...(options.contextTokens ? { contextTokens: options.contextTokens } : {}),
          },
        )
        assertContextFits(plansRequest.contextMeta, `P2 章卡 ${startNo}–${endNo}`, materialChars)
        const plansCompletion: BlueprintModelRequest = {
          purpose: 'plans',
          system: plansRequest.system,
          prompt: plansRequest.prompt,
          maxTokens: plansReservedTokens(missing.length),
          temperature: 0.9,
          contextMeta: plansRequest.contextMeta,
          budget: { chapterCount: missing.length },
        }
        const plansResponse = await model.complete(plansCompletion)
        try {
          const parsedResult = await parseWithRepair(
            { text: plansResponse.text, costCents: plansResponse.costCents },
            (text) => parsePlansLoose(text, missing, settings),
            async (error, previous) =>
              model.complete({
                ...plansCompletion,
                temperature: 0.2,
                thinking: repairThinking(),
                prompt: buildJsonRepairPrompt(plansCompletion.prompt, previous, error, {
                  label: 'P2 章卡批次',
                }),
              }),
            { label: 'P2 章卡批次' },
          )
          costCents += parsedResult.costCents
          const parsed = parsedResult.value
          for (const plan of parsed.plans) found.set(plan.no, plan)
          lastError =
            parsed.rejected.length > 0
              ? new InkError(
                  'INK_SCHEMA_FIELD_MISSING',
                  `章卡缺少第 ${parsed.rejected.join('、')} 章`,
                )
              : lastError
        } catch (error) {
          if (isFatalBlueprintError(error)) throw error
          costCents += costFromBlueprintError(error, plansResponse.costCents)
          lastError = error
        }
        if (found.size < expectedNos.length && attempt < 3) {
          const missingNow = expectedNos.filter((no) => !found.has(no))
          progress(`P2：第 ${missingNow.join('、')} 章章卡缺失或解析失败，重试本批`)
        }
      }

      // 批量契约仍失败时，逐章单章补生成。单章模式复用同一 outliner 角色，
      // 但 system 输出契约会切成单对象，避免“批量 wrapper 缺失”反复失败。
      for (const no of expectedNos.filter((value) => !found.has(value))) {
        for (let attempt = 1; attempt <= 2 && !found.has(no); attempt += 1) {
          if (attempt === 1) progress(`P2：第 ${no} 章章卡改为单章补生成`)
          const request = buildRoleRequest(
            'outliner',
            {
              project,
              chapterNo: no,
              settings,
              blueprint,
              ...(materials.length > 0 ? { materials } : {}),
              extraBlocks: [planBatchBlock(no, no, [no], settings)],
            },
            {
              reservedOut: blueprintReservedOut(options, plansReservedTokens(1)),
              planBatch: { startNo: no, endNo: no, count: 1 },
              ...(options.contextTokens ? { contextTokens: options.contextTokens } : {}),
            },
          )
          assertContextFits(request.contextMeta, `P2 第 ${no} 章章卡`, materialChars)
          const singleCompletion: BlueprintModelRequest = {
            purpose: 'plans',
            system: request.system,
            prompt: request.prompt,
            maxTokens: plansReservedTokens(1),
            temperature: 0.9,
            contextMeta: request.contextMeta,
            budget: { chapterCount: 1 },
          }
          const response = await model.complete(singleCompletion)
          try {
            const parsedResult = await parseWithRepair(
              { text: response.text, costCents: response.costCents },
              (text) => parsePlansLoose(text, [no], settings),
              async (error, previous) =>
                model.complete({
                  ...singleCompletion,
                  temperature: 0.2,
                  thinking: repairThinking(),
                  prompt: buildJsonRepairPrompt(singleCompletion.prompt, previous, error, {
                    label: `P2 第 ${no} 章章卡`,
                  }),
                }),
              { label: `P2 第 ${no} 章章卡` },
            )
            costCents += parsedResult.costCents
            const plan = parsedResult.value.plans[0]
            if (plan) found.set(no, plan)
            else lastError = new InkError('INK_SCHEMA_FIELD_MISSING', `第 ${no} 章章卡字段不完整`)
          } catch (error) {
            if (isFatalBlueprintError(error)) throw error
            costCents += costFromBlueprintError(error, response.costCents)
            lastError = error
          }
        }
      }

      const missing = expectedNos.filter((no) => !found.has(no))
      if (missing.length > 0) {
        const detail = lastError instanceof Error ? `：${lastError.message}` : ''
        throw new InkError(
          'INK_SCHEMA_PARSE_FAILED',
          `第 ${missing.join('、')} 章章卡生成失败，已重试批量与单章模式${detail}`,
        )
      }
      for (const no of expectedNos) plans.push(found.get(no)!)
    }
    // P2 全部章卡成功后才落盘蓝图与章卡，任何失败都保持旧蓝图/旧章卡不变。
    const blueprintPath = this.workspace.saveBlueprint(root, {
      schema: 'inkcube/blueprint@1',
      generatedAt: new Date().toISOString(),
      projectId: project.id,
      ...blueprint,
    })
    for (const plan of plans) {
      const { no, ...chapterPlan } = plan
      this.workspace.saveChapterPlan(root, no, chapterPlan)
      this.workspace.savePlannedChapter(root, no, plan.title)
    }

    const existingEntities = new Map(
      this.workspace.entities(root).map((entity) => [`${entity.kind}:${entity.name}`, entity]),
    )
    const lockedFor = (kind: string, name: string, proposed?: string | null): string | null =>
      existingEntities.get(`${kind}:${name}`)?.locked ?? proposed ?? null
    for (const character of blueprint.characters) {
      this.workspace.saveEntity(root, {
        kind: '人物',
        name: character.name,
        aliases: [],
        summary: `${character.role}。动机：${character.motivation}`,
        locked: lockedFor('人物', character.name, character.locked),
        firstChapter: 1,
      })
    }
    for (const faction of blueprint.factions) {
      this.workspace.saveEntity(root, {
        kind: '势力',
        name: faction.name,
        aliases: [],
        summary: faction.goal,
        firstChapter: 1,
      })
    }
    for (const rule of blueprint.worldRules) {
      this.workspace.saveEntity(root, {
        kind: '设定规则',
        name: rule.title,
        aliases: [],
        summary: rule.detail,
        // 世界规则正文不应自动成为 locked 字段：locked 会被连续性检测当作
        // 人物身份类硬约束，整段规则文本几乎不可能逐字出现在正文段落里。
        locked: lockedFor('设定规则', rule.title),
        firstChapter: 1,
      })
    }
    const existingForeshadows = new Set(this.workspace.foreshadows(root).map((item) => item.code))
    for (const foreshadow of blueprint.foreshadows) {
      if (!/^FS-\d{3,}$/iu.test(foreshadow.code)) continue
      if (existingForeshadows.has(foreshadow.code)) continue
      this.workspace.saveForeshadow(root, {
        code: foreshadow.code,
        title: foreshadow.title,
        state: 'planted',
        plantedChapter: 1,
        plannedPayoff: foreshadow.payoffChapter ?? null,
      })
    }

    return {
      chapters: plans.length,
      entities:
        blueprint.characters.length + blueprint.factions.length + blueprint.worldRules.length,
      volumes: blueprint.volumes.length,
      costCents,
      blueprintPath,
      logline: blueprint.logline,
      ...(materials.length > 0 ? { materials: materials.length, materialChars } : {}),
    }
  }
}

function blueprintReservedOut(options: BlueprintGenerateOptions, minimum: number): number {
  if (!options.maxOutputTokens) return minimum
  const context = options.contextTokens ?? 256_000
  return Math.max(minimum, Math.min(options.maxOutputTokens, Math.max(0, context - 8000)))
}

/**
 * 素材块是 required：预算不够时装配器仍会保留并在 context_meta 标记
 * overBudget。这里在真正调用模型前失败，避免把超上下文请求发给网关。
 */
function assertContextFits(meta: ContextMetaV2, label: string, materialChars: number): void {
  const overBudget = meta.included.find((item) => item.overBudget)
  if (!overBudget && meta.budget.used <= meta.budget.total) return
  const detail = overBudget ? `块 ${overBudget.block} 需要 ${overBudget.tokens} tokens` : ''
  throw new InkError(
    'INK_LLM_CONTEXT_OVERFLOW',
    `${label} 上下文不足：已用 ${meta.budget.used} / ${meta.budget.total} tokens${
      detail ? `（${detail}）` : ''
    }；作者素材 ${materialChars} 字。请减少素材、拆分文件，或在设置页调大模型上下文上限后重试`,
    { used: meta.budget.used, total: meta.budget.total, materialChars },
  )
}

function blueprintPreferences(chapterCount: number, options: BlueprintGenerateOptions): string {
  return [
    options.premise ? `作者前提：${options.premise}` : '',
    options.sellingPoint ? `核心卖点：${options.sellingPoint}` : '',
    options.mainline ? `主线要求：${options.mainline}` : '',
    options.rhythm ? `节奏要求：${options.rhythm}` : '',
    options.targetAudience ? `目标读者：${options.targetAudience}` : '',
    options.pov ? `默认叙事视角：${options.pov}` : '',
    options.tags?.length ? `作品标签：${options.tags.join('、')}` : '',
    options.referenceWorks?.length
      ? `对标作品：${options.referenceWorks.join('、')}（只参考结构，不复制设定）`
      : '',
    options.forbidden?.length ? `创作禁忌：${options.forbidden.join('；')}` : '',
    options.notes ? `补充说明：${options.notes}` : '',
    options.volumeCount ? `卷数要求：约 ${options.volumeCount} 卷` : '',
    `本次先生成前 ${chapterCount} 章所需的世界观与卷结构。`,
  ]
    .filter(Boolean)
    .join('\n')
}

export function mergeBlueprint(
  previous: BlueprintPayload,
  generated: BlueprintPayload,
): BlueprintPayload {
  const byKey = <T>(items: T[], key: (item: T) => string): Map<string, T> =>
    new Map(items.map((item) => [key(item), item]))
  const merge = <T>(oldItems: T[], newItems: T[], key: (item: T) => string, max: number): T[] => {
    const oldMap = byKey(oldItems, key)
    const known = new Set(oldMap.keys())
    const result = oldItems.map((item) => {
      const fresh = newItems.find((entry) => key(entry) === key(item))
      return fresh ? { ...fresh, ...item } : item
    })
    for (const item of newItems) {
      if (result.length >= max) break
      if (!known.has(key(item))) {
        result.push(item)
        known.add(key(item))
      }
    }
    return result
  }
  return {
    // 作者改过的 logline 优先
    logline: previous.logline || generated.logline,
    themes: [...new Set([...previous.themes, ...generated.themes])],
    worldRules: merge(previous.worldRules, generated.worldRules, (item) => item.title, 20),
    factions: merge(previous.factions, generated.factions, (item) => item.name, 50),
    characters: merge(previous.characters, generated.characters, (item) => item.name, 12),
    volumes: merge(previous.volumes, generated.volumes, (item) => item.title, 20),
    foreshadows: merge(previous.foreshadows, generated.foreshadows, (item) => item.code, 100),
  }
}

function parseBlueprint(text: string): BlueprintPayload {
  const raw = extractJson(text) as Partial<BlueprintPayload>
  if (typeof raw.logline !== 'string' || !raw.logline.trim()) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图缺 logline')
  }
  const characters = Array.isArray(raw.characters)
    ? raw.characters
        .filter((item): item is Character => Boolean(item) && typeof item === 'object')
        .map((item) => ({
          name: String(item.name ?? '').trim(),
          role: String(item.role ?? '').trim(),
          motivation: String(item.motivation ?? '').trim(),
          locked: typeof item.locked === 'string' ? item.locked.trim() : undefined,
        }))
        .filter((item) => item.name)
    : []
  if (characters.length < 1 || characters.length > 12) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图 characters 必须 1–12 个')
  }
  const worldRules = Array.isArray(raw.worldRules)
    ? raw.worldRules
        .filter((item): item is WorldRule => Boolean(item) && typeof item === 'object')
        .map((item) => ({
          title: String(item.title ?? '').trim(),
          detail: String(item.detail ?? '').trim(),
        }))
        .filter((item) => item.title && item.detail)
    : []
  if (worldRules.length < 1 || worldRules.length > 20) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图 worldRules 必须 1–20 个')
  }
  const volumes = Array.isArray(raw.volumes)
    ? raw.volumes
        .filter((item): item is Volume => Boolean(item) && typeof item === 'object')
        .map((item) => ({
          title: String(item.title ?? '').trim(),
          chapters: Number(item.chapters ?? 0),
          arc: String(item.arc ?? '').trim(),
        }))
        .filter((item) => item.title)
    : []
  if (volumes.length < 1) throw new InkError('INK_SCHEMA_FIELD_MISSING', '蓝图至少 1 卷')
  return {
    logline: raw.logline.trim(),
    themes: Array.isArray(raw.themes) ? raw.themes.map(String).filter(Boolean) : [],
    worldRules,
    factions: Array.isArray(raw.factions)
      ? raw.factions
          .filter((item): item is Faction => Boolean(item) && typeof item === 'object')
          .map((item) => ({
            name: String(item.name ?? '').trim(),
            goal: String(item.goal ?? '').trim(),
          }))
          .filter((item) => item.name)
      : [],
    characters,
    volumes,
    foreshadows: Array.isArray(raw.foreshadows)
      ? raw.foreshadows
          .filter(
            (item): item is BlueprintPayload['foreshadows'][number] =>
              Boolean(item) && typeof item === 'object',
          )
          .map((item) => ({
            code: String(item.code ?? '').trim(),
            title: String(item.title ?? '').trim(),
            payoffChapter: typeof item.payoffChapter === 'number' ? item.payoffChapter : undefined,
          }))
          .filter((item) => item.code && item.title)
      : [],
  }
}

function planBatchBlock(
  startNo: number,
  endNo: number,
  missing: number[],
  settings: Pick<ProjectSettings, 'wordsMin' | 'wordsMax'>,
): {
  id: string
  kind: 'extra'
  priority: number
  required: boolean
  content: string
} {
  if (missing.length <= 1) {
    return {
      id: 'plan_batch',
      kind: 'extra',
      priority: 0,
      required: true,
      content: [
        `只生成第 ${missing[0] ?? startNo} 章一张章卡，按 system 的单章对象输出。`,
        `题名、pov、goal、obstacle、hook 与 5 个节拍必须完整；wordTarget 使用 ${settings.wordsMin}–${settings.wordsMax}。`,
        '不要输出 plans 数组，不要输出解释或 Markdown 代码围栏。',
      ].join('\n'),
    }
  }
  return {
    id: 'plan_batch',
    kind: 'extra',
    priority: 0,
    required: true,
    content: [
      `本批生成第 ${startNo}–${endNo} 章章卡，共 ${missing.length} 章；只补以下章号：${missing.join('、')}。`,
      '必须只输出 JSON 对象 {"plans":[...]}，plans 长度必须恰好等于缺失章数。',
      '每个 plan 必须包含 no、title、pov、goal、obstacle、beats、hook、wordTarget；no 必须与缺失章号一一对应。',
      'beats 恰好 5 个，每个 beat 的 goal/obstacle/turn 都必须非空。',
      `wordTarget 使用 ${settings.wordsMin}–${settings.wordsMax}。不要输出单章对象，不要输出解释或 Markdown 代码围栏。`,
    ].join('\n'),
  }
}

function plansReservedTokens(count: number): number {
  return Math.min(32_000, 2_400 + Math.max(1, count) * 1_200)
}

/**
 * 宽松解析批量章卡。
 *
 * 真实模型偶尔会少给/多给一张、把 plans 直接写成数组、或在批量模式返回单章
 * 对象。这里只采纳字段完整且章号在预期范围内的章卡，缺失章由调用方补生成；
 * 不再用一个“恰好 N 个”的判断废掉整批。
 */
function parsePlansLoose(
  text: string,
  expectedNos: number[],
  settings: Pick<ProjectSettings, 'wordsMin' | 'wordsMax'>,
): { plans: PlannedChapter[]; rejected: number[] } {
  const raw = extractJson(text)
  const items = (() => {
    if (Array.isArray(raw)) return raw
    if (raw && typeof raw === 'object' && Array.isArray((raw as { plans?: unknown }).plans)) {
      return (raw as { plans: unknown[] }).plans
    }
    if (raw && typeof raw === 'object' && looksLikePlan(raw)) return [raw]
    return null
  })()
  if (!items) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '章卡输出既不是 plans 数组，也不是单章对象')
  }
  if (items.length === 0) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', '章卡 plans 为空')
  }
  const remaining = new Set(expectedNos)
  // 只有候选数量恰好等于预期数量时，才允许“没有 no 就按顺序赋值”。
  // 单章兜底时若模型返回 1–4 章整段数组，绝不能把第 1 章内容当成第 4 章。
  const allowPositional = items.length === expectedNos.length
  const plans: PlannedChapter[] = []
  for (const item of items) {
    const candidate = normalizePlanCandidate(item, settings)
    if (!candidate) continue
    let no = candidate.no
    if (no === undefined) {
      if (!allowPositional) continue
      no = expectedNos.find((value) => remaining.has(value))
    }
    if (no === undefined || !remaining.has(no)) continue
    remaining.delete(no)
    const { no: _ignored, ...plan } = candidate
    plans.push({ ...plan, no })
  }
  plans.sort((left, right) => left.no - right.no)
  return { plans, rejected: [...remaining].sort((left, right) => left - right) }
}

function looksLikePlan(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.title === 'string' && Array.isArray(record.beats)
}

function parsePlanNo(value: unknown): number | null | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null
  }
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return undefined
    if (/^\d+$/u.test(text)) {
      const parsed = Number(text)
      return Number.isInteger(parsed) && parsed > 0 ? parsed : null
    }
    const chapter = /^第?\s*(\d+)\s*章?$/u.exec(text)
    if (chapter?.[1]) {
      const parsed = Number(chapter[1])
      return Number.isInteger(parsed) && parsed > 0 ? parsed : null
    }
  }
  return null
}

function normalizePlanCandidate(
  item: unknown,
  settings: Pick<ProjectSettings, 'wordsMin' | 'wordsMax'>,
): (Omit<PlannedChapter, 'no'> & { no?: number }) | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null
  const plan = item as Record<string, unknown>
  const title = typeof plan.title === 'string' ? plan.title.trim() : ''
  if (!title) return null
  const beats = Array.isArray(plan.beats)
    ? plan.beats
        .filter(
          (beat): beat is Record<string, unknown> => Boolean(beat) && typeof beat === 'object',
        )
        .map((beat) => ({
          goal: String(beat.goal ?? '').trim(),
          obstacle: String(beat.obstacle ?? '').trim(),
          turn: String(beat.turn ?? '').trim(),
        }))
    : []
  if (
    beats.length < 5 ||
    beats.length > 8 ||
    beats.some((beat) => !beat.goal || !beat.obstacle || !beat.turn)
  ) {
    return null
  }
  const no = parsePlanNo(plan.no)
  if (no === null) return null
  // 蓝图 P2 生成的章卡必须跟随项目设置。模型偶尔会把 2200–3200 缩成
  // 2400–3000；旧实现接受这种“更窄但合法”的区间，导致后续稿件台和
  // PG-03 以章卡为准，和设置页漂移。
  return {
    ...(no !== undefined ? { no } : {}),
    title,
    pov: String(plan.pov ?? '').trim(),
    goal: String(plan.goal ?? '').trim(),
    obstacle: String(plan.obstacle ?? '').trim(),
    hook: String(plan.hook ?? '').trim(),
    beats,
    wordTarget: { min: settings.wordsMin, max: settings.wordsMax },
    wordTargetSource: 'project',
  }
}

function extractJson(text: string): unknown {
  return parseModelJson(text)
}

export function readBlueprint(root: string): Record<string, unknown> | null {
  const path = join(root, 'outline', 'blueprint.yaml')
  if (!existsSync(path)) return null
  try {
    const value = parseYaml(readFileSync(path, 'utf8')) as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}
