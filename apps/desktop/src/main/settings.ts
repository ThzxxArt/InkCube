import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import {
  DEFAULT_PLUGIN_REGISTRY_SOURCE,
  parsePluginRegistrySource,
  type AppSettings,
} from '@inkcube/contract'

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  fontScale: 100,
  reducedMotion: false,
  language: 'zh-CN',
  autoSave: true,
  pluginRegistryUrl: DEFAULT_PLUGIN_REGISTRY_SOURCE,
  autoCheckUpdates: true,
  devMode: false,
  backupRetention: 5,
  chapterBudgetCents: 1500,
  dayBudgetCents: 8000,
  nightBudgetCents: 800,
  budgetAction: 'pause',
  backupDirectory: '',
  logLevel: 'warn',
  autoReviseRounds: 2,
  unattendedMode: false,
}

function readSettingsFile(path: string): AppSettings | null {
  if (!existsSync(path)) return null
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<AppSettings>
    return normalizeSettings(raw)
  } catch {
    return null
  }
}

export function loadAppSettings(path: string): AppSettings {
  // 主文件损坏时回退到上一次成功写入的备份；两者都不可用才使用默认值。
  return readSettingsFile(path) ?? readSettingsFile(`${path}.bak`) ?? { ...DEFAULT_APP_SETTINGS }
}

export function saveAppSettings(path: string, settings: AppSettings): AppSettings {
  const normalized = normalizeSettings(settings)
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temporary, JSON.stringify(normalized, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  })
  try {
    // 备份失败不应阻塞本次保存；主文件仍通过原子替换落盘。
    try {
      if (existsSync(path)) {
        // 主文件已损坏时不能把损坏内容覆盖到健康备份上，否则用户永久丢失设置。
        JSON.parse(readFileSync(path, 'utf8'))
        copyFileSync(path, `${path}.bak`)
      }
    } catch {
      // 旧文件损坏或备份失败时保留上一份健康备份。
    }
    try {
      renameSync(temporary, path)
    } catch {
      // 某些平台不允许 rename 覆盖现有文件，退化为复制 + 清理临时文件。
      copyFileSync(temporary, path)
      rmSync(temporary, { force: true })
    }
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
  return normalized
}

function normalizeRegistryUrl(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_PLUGIN_REGISTRY_SOURCE
  const trimmed = value.trim()
  if (!trimmed) return DEFAULT_PLUGIN_REGISTRY_SOURCE
  // 0.1.34 之前内置的是一个从未解析过的占位域名；旧设置直接迁移到 GitHub topic。
  if (/^https?:\/\/plugins\.inkcube\.app\/index\/v1\.json\/?$/iu.test(trimmed)) {
    return DEFAULT_PLUGIN_REGISTRY_SOURCE
  }
  const source = parsePluginRegistrySource(trimmed)
  if (!source) return DEFAULT_PLUGIN_REGISTRY_SOURCE
  if (source.type === 'off') return 'off'
  if (source.type === 'github-topic') return `github-topic:${source.topic}`
  return source.url
}

function normalizeSettings(raw: Partial<AppSettings>): AppSettings {
  const theme = raw.theme === 'light' || raw.theme === 'system' ? raw.theme : 'dark'
  const fontScale =
    typeof raw.fontScale === 'number' && raw.fontScale >= 90 && raw.fontScale <= 140
      ? Math.round(raw.fontScale)
      : DEFAULT_APP_SETTINGS.fontScale
  const language = raw.language === 'en-US' ? 'en-US' : 'zh-CN'
  const backupRetention =
    typeof raw.backupRetention === 'number' &&
    Number.isInteger(raw.backupRetention) &&
    raw.backupRetention >= 1 &&
    raw.backupRetention <= 50
      ? raw.backupRetention
      : DEFAULT_APP_SETTINGS.backupRetention
  const cents = (value: unknown, fallback: number, max = 100_000_000): number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max
      ? value
      : fallback
  const budgetAction = raw.budgetAction === 'warn' ? 'warn' : 'pause'
  const logLevel =
    raw.logLevel === 'debug' || raw.logLevel === 'info' || raw.logLevel === 'error'
      ? raw.logLevel
      : 'warn'
  const autoReviseRounds =
    typeof raw.autoReviseRounds === 'number' &&
    Number.isInteger(raw.autoReviseRounds) &&
    raw.autoReviseRounds >= 0 &&
    raw.autoReviseRounds <= 5
      ? raw.autoReviseRounds
      : DEFAULT_APP_SETTINGS.autoReviseRounds
  return {
    theme,
    fontScale,
    reducedMotion: raw.reducedMotion === true,
    language,
    autoSave: raw.autoSave !== false,
    pluginRegistryUrl: normalizeRegistryUrl(raw.pluginRegistryUrl),
    autoCheckUpdates: raw.autoCheckUpdates !== false,
    devMode: raw.devMode === true,
    backupRetention,
    chapterBudgetCents: cents(raw.chapterBudgetCents, DEFAULT_APP_SETTINGS.chapterBudgetCents),
    dayBudgetCents: cents(raw.dayBudgetCents, DEFAULT_APP_SETTINGS.dayBudgetCents),
    nightBudgetCents: cents(raw.nightBudgetCents, DEFAULT_APP_SETTINGS.nightBudgetCents),
    budgetAction,
    backupDirectory:
      typeof raw.backupDirectory === 'string' ? raw.backupDirectory.trim().slice(0, 4096) : '',
    logLevel,
    autoReviseRounds,
    unattendedMode: raw.unattendedMode === true,
  }
}
