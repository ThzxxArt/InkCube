import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AppSettings } from '@inkcube/contract'

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  fontScale: 100,
  reducedMotion: false,
  language: 'zh-CN',
  autoSave: true,
  pluginRegistryUrl: 'https://plugins.inkcube.app/index/v1.json',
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

export function loadAppSettings(path: string): AppSettings {
  if (!existsSync(path)) return { ...DEFAULT_APP_SETTINGS }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<AppSettings>
    return normalizeSettings(raw)
  } catch {
    return { ...DEFAULT_APP_SETTINGS }
  }
}

export function saveAppSettings(path: string, settings: AppSettings): AppSettings {
  const normalized = normalizeSettings(settings)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(normalized, null, 2), 'utf8')
  return normalized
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
    pluginRegistryUrl:
      typeof raw.pluginRegistryUrl === 'string' && raw.pluginRegistryUrl.trim()
        ? raw.pluginRegistryUrl.trim()
        : DEFAULT_APP_SETTINGS.pluginRegistryUrl,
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
