import { countChars } from './text.js'

/**
 * 章节字数的唯一口径。
 *
 * 章卡里的 wordTarget 是“本章合同”，项目设置只是缺省值。UI、门控、
 * 机检和模型提示必须使用同一个区间，否则会出现“界面超出、门控放行”
 * 或“界面没超、评分却被扣”的漂移。
 */
export interface WordTargetRange {
  min: number
  max: number
}

export interface WordTargetSettings {
  wordsMin?: number
  wordsMax?: number
}

export interface WordTargetPlan {
  wordTarget?: { min?: number; max?: number } | null
  /** manual 才是作者显式设置的本章合同；project/缺省跟随项目区间。 */
  wordTargetSource?: 'project' | 'manual'
}

export interface WordCountInspection {
  chars: number
  min: number
  max: number
  /** 允许的上下浮动（规则书 PG-03：max 的 5%）。 */
  tolerance: number
  allowedMin: number
  allowedMax: number
  /** 相对目标区间的状态。 */
  state: 'under' | 'ok' | 'over'
  /** 相对门控容差区间的状态。 */
  gateState: 'under' | 'ok' | 'over'
  /** 距离最近的目标边界还有多少字；在区间内为 0。 */
  distance: number
}

export function validWordTarget(
  target: { min?: unknown; max?: unknown } | null | undefined,
): WordTargetRange | null {
  if (!target || typeof target !== 'object') return null
  if (typeof target.min !== 'number' || typeof target.max !== 'number') return null
  const min = target.min
  const max = target.max
  if (!Number.isInteger(min) || !Number.isInteger(max)) return null
  if (min < 1 || max <= min || max > 60_000) return null
  return { min, max }
}

export function resolveWordTarget(
  plan: WordTargetPlan | null | undefined,
  settings: WordTargetSettings,
): WordTargetRange {
  const fromProject = {
    min: Math.max(1, Math.floor(settings.wordsMin ?? 1)),
    max: Math.max(2, Math.floor(settings.wordsMax ?? 2)),
  }
  // 模型/蓝图生成的章卡只带参考 target，必须跟随项目设置；否则模型把
  // 2200–3200 缩成 2600–3000 后，稿件台和 PG-03 会一起漂移。
  // 只有作者在章卡表显式保存的 wordTargetSource: manual 才作为本章合同。
  if (plan?.wordTargetSource !== 'manual') return fromProject
  return validWordTarget(plan.wordTarget) ?? fromProject
}

export function wordCountTolerance(max: number): number {
  return Math.ceil(Math.max(0, max) * 0.05)
}

export function inspectWordCount(
  textOrChars: string | number,
  target: WordTargetRange,
): WordCountInspection {
  const chars = typeof textOrChars === 'number' ? textOrChars : countChars(textOrChars)
  const min = Math.max(1, Math.floor(target.min))
  const max = Math.max(min + 1, Math.floor(target.max))
  const tolerance = wordCountTolerance(max)
  const allowedMin = Math.max(0, min - tolerance)
  const allowedMax = max + tolerance
  const state = chars < min ? 'under' : chars > max ? 'over' : 'ok'
  const gateState = chars < allowedMin ? 'under' : chars > allowedMax ? 'over' : 'ok'
  const distance = chars < min ? min - chars : chars > max ? chars - max : 0
  return { chars, min, max, tolerance, allowedMin, allowedMax, state, gateState, distance }
}

export function wordCountPasses(chars: number, target: WordTargetRange): boolean {
  return inspectWordCount(chars, target).gateState === 'ok'
}
