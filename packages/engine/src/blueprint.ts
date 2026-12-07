import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { InkError } from '@inkcube/contract'
import type { BlueprintReport, ChapterPlanInput, ProjectSummary } from '@inkcube/contract'
import { parseModelJson } from './model-json.js'
import type { ModelBudgetHint } from './model-budget.js'
import type { ProjectSettings, WorkspaceService } from './workspace.js'

export interface BlueprintModelRequest {
  purpose: 'blueprint' | 'plans'
  system: string
  prompt: string
  maxTokens: number
  temperature: number
  budget?: ModelBudgetHint
}

export interface BlueprintModelResponse {
  text: string
  costCents: number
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
    const chapterCount = Math.max(1, Math.min(50, Math.round(options.chapterCount)))
    const progress = options.onProgress ?? (() => undefined)
    let costCents = 0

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
    const blueprintResponse = await model.complete({
      purpose: 'blueprint',
      system: '你是 InkCube 的总编。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
      prompt: blueprintPrompt(project, settings, chapterCount, options, previous),
      maxTokens: 6000,
      temperature: 0.8,
      budget: { chapterCount },
    })
    costCents += blueprintResponse.costCents
    const generated = parseBlueprint(blueprintResponse.text)
    const blueprint = previous ? mergeBlueprint(previous, generated) : generated
    const blueprintPath = this.workspace.saveBlueprint(root, {
      schema: 'inkcube/blueprint@1',
      generatedAt: new Date().toISOString(),
      projectId: project.id,
      ...blueprint,
    })

    // 一次性生成几十张章卡时，模型容易在长 JSON 中间写坏一个括号，导致整批作废。
    // 按批生成：每批 6 张，单批解析失败只重试该批，避免 30 章项目被一个字符拖垮。
    const PLAN_BATCH = 6
    const plans: PlannedChapter[] = []
    for (let startNo = 1; startNo <= chapterCount; startNo += PLAN_BATCH) {
      const endNo = Math.min(chapterCount, startNo + PLAN_BATCH - 1)
      const expected = endNo - startNo + 1
      progress(`P2：生成章卡 ${startNo}–${endNo}/${chapterCount}`)
      let batchPlans: PlannedChapter[] | null = null
      let lastError: unknown = null
      for (let attempt = 1; attempt <= 2 && !batchPlans; attempt += 1) {
        const plansResponse = await model.complete({
          purpose: 'plans',
          system: '你是 InkCube 的章卡策划。只输出 JSON，不要解释，不要 Markdown 代码围栏。',
          prompt: plansPrompt(project, settings, startNo, endNo, blueprint),
          maxTokens: Math.min(16000, expected * 900),
          temperature: 0.9,
          budget: { chapterCount: expected },
        })
        costCents += plansResponse.costCents
        try {
          batchPlans = parsePlans(plansResponse.text, expected, startNo, settings)
        } catch (error) {
          lastError = error
          if (attempt < 2) {
            progress(`P2：第 ${startNo}–${endNo} 章章卡解析失败，重试本批`)
          }
        }
      }
      if (!batchPlans) {
        throw lastError instanceof Error
          ? lastError
          : new InkError('INK_SCHEMA_PARSE_FAILED', `第 ${startNo}–${endNo} 章章卡生成失败`)
      }
      plans.push(...batchPlans)
    }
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
    }
  }
}

function blueprintPrompt(
  project: ProjectSummary,
  settings: ProjectSettings,
  chapterCount: number,
  options: BlueprintGenerateOptions,
  previous: {
    logline: string
    themes: string[]
    worldRules: Array<{ title: string; detail: string }>
    factions: Array<{ name: string; goal: string }>
    characters: Array<{ name: string; role: string; motivation: string; locked?: string }>
    volumes: Array<{ title: string; chapters: number; arc: string }>
    foreshadows: Array<{ code: string; title: string; payoffChapter?: number }>
  } | null,
): string {
  const preference = [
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
  ]
    .filter(Boolean)
    .join('\n')
  const preserved = previous
    ? `\n这是重生成：以下条目是作者已确认或手工改过的内容，必须原样保留，不得改写：
${JSON.stringify(previous, null, 2)}
可以在保留条目的基础上补充新条目，但总数不得超过硬约束。`
    : ''
  return `为《${project.title}》（${project.genre}，平台 ${project.platform}，风格 ${project.stylePack}）设计全书蓝图。
目标 ${project.totalChapters} 章，单章 ${settings.wordsMin}–${settings.wordsMax} 字；先生成前 ${chapterCount} 章所需的世界观与卷结构。
${preference}${preserved}
只输出 JSON：
{"logline":"一句话故事","themes":["主题"],"worldRules":[{"title":"规则名","detail":"硬设定"}],"factions":[{"name":"势力","goal":"目标"}],"characters":[{"name":"人物","role":"角色定位","motivation":"动机","locked":""}],"volumes":[{"title":"第一卷","chapters":${chapterCount},"arc":"卷弧"}],"foreshadows":[{"code":"FS-001","title":"伏笔","payoffChapter":10}]}
硬约束：characters 1–12 个；worldRules 1–20 个；volumes 至少 1 卷；logline 非空。
locked 只在剧情确实需要不可漂移细节时填写，且必须是 20 字以内、可逐字核对的具体事实（如“左眼有疤”）；没有明确必要时留空，不要写剧情说明、身份反转或长段落，避免后续正文被模型自造锁死。`
}

function plansPrompt(
  project: ProjectSummary,
  settings: ProjectSettings,
  startNo: number,
  endNo: number,
  blueprint: BlueprintPayload,
): string {
  const count = endNo - startNo + 1
  return `为《${project.title}》生成第 ${startNo}–${endNo} 章章卡（共 ${count} 章）。
蓝图：${JSON.stringify(blueprint)}
单章目标 ${settings.wordsMin}–${settings.wordsMax} 字。
只输出 JSON：
{"plans":[{"no":${startNo},"title":"章节名","pov":"视角人物","goal":"主角目标","obstacle":"核心阻力","hook":"章末钩子","beats":[{"goal":"目标短语","obstacle":"阻力","turn":"转折"}],"wordTarget":{"min":${settings.wordsMin},"max":${settings.wordsMax}}}]}
硬约束：plans 恰好 ${count} 个且 no 从 ${startNo} 连续到 ${endNo}；每章 beats 恰好 5 个；字段不能为空。
beats 的 goal 必须是 4–8 字短语，obstacle/turn 各不超过 24 字；不要写成整句剧情梗概。
hook 必须是 8–24 字、可直接放在章末的短句；不要写成剧情摘要。
wordTarget 必须使用 ${settings.wordsMin}–${settings.wordsMax}，不得自行放大。`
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

function parsePlans(
  text: string,
  chapterCount: number,
  startNo: number,
  settings: Pick<ProjectSettings, 'wordsMin' | 'wordsMax'>,
): PlannedChapter[] {
  const raw = extractJson(text) as { plans?: unknown }
  if (!Array.isArray(raw.plans) || raw.plans.length !== chapterCount) {
    throw new InkError('INK_SCHEMA_FIELD_MISSING', `章卡必须恰好 ${chapterCount} 个`)
  }
  const defaultTarget = { min: settings.wordsMin, max: settings.wordsMax }
  return raw.plans.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `第 ${startNo + index} 个章卡不是对象`)
    }
    const plan = item as Record<string, unknown>
    const no = Number(plan.no ?? startNo + index)
    if (no !== startNo + index) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `章卡 no 必须从 ${startNo} 连续`)
    }
    if (typeof plan.title !== 'string' || !plan.title.trim()) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `第 ${no} 章缺 title`)
    }
    const beats = Array.isArray(plan.beats)
      ? plan.beats.map((beat) => {
          const value = beat as Record<string, unknown>
          return {
            goal: String(value.goal ?? '').trim(),
            obstacle: String(value.obstacle ?? '').trim(),
            turn: String(value.turn ?? '').trim(),
          }
        })
      : []
    if (
      beats.length < 5 ||
      beats.length > 8 ||
      beats.some((beat) => !beat.goal || !beat.obstacle || !beat.turn)
    ) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `第 ${no} 章节拍必须 5–8 个且字段完整`)
    }
    const rawTarget =
      plan.wordTarget && typeof plan.wordTarget === 'object'
        ? {
            min: Number((plan.wordTarget as { min?: unknown }).min),
            max: Number((plan.wordTarget as { max?: unknown }).max),
          }
        : null
    const wordTarget =
      rawTarget &&
      Number.isInteger(rawTarget.min) &&
      Number.isInteger(rawTarget.max) &&
      rawTarget.min >= settings.wordsMin &&
      rawTarget.max <= settings.wordsMax &&
      rawTarget.min < rawTarget.max
        ? rawTarget
        : defaultTarget
    return {
      no,
      title: plan.title.trim(),
      pov: String(plan.pov ?? '').trim(),
      goal: String(plan.goal ?? '').trim(),
      obstacle: String(plan.obstacle ?? '').trim(),
      hook: String(plan.hook ?? '').trim(),
      beats,
      wordTarget,
    }
  })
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
