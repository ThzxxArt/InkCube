import { ref } from 'vue'
import { defineStore } from 'pinia'
import { DEFAULT_PLUGIN_REGISTRY_SOURCE, type AppSettings } from '@inkcube/contract'

const FALLBACK: AppSettings = {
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

const STORAGE_KEY = 'inkcube.app-settings.v1'

export const useSettingsStore = defineStore('settings', () => {
  const appSettings = ref<AppSettings>({ ...FALLBACK })
  // 已持久化基线；设置页的即时预览只改 appSettings，不污染这个基线。
  const persisted = ref<AppSettings>({ ...FALLBACK })
  const loaded = ref(false)

  async function load(): Promise<void> {
    if (typeof window !== 'undefined' && window.ink) {
      try {
        appSettings.value = await window.ink.settings.get()
      } catch {
        appSettings.value = readLocal()
      }
    } else {
      appSettings.value = readLocal()
    }
    persisted.value = { ...appSettings.value }
    loaded.value = true
  }

  async function save(patch: Partial<AppSettings>): Promise<AppSettings> {
    // 部分更新（例如标题栏切换主题）基于已持久化值合并，不能把设置页未保存预览一起落盘。
    const next = { ...persisted.value, ...patch }
    if (typeof window !== 'undefined' && window.ink) {
      appSettings.value = await window.ink.settings.save(next)
    } else {
      appSettings.value = next
      writeLocal(next)
    }
    persisted.value = { ...appSettings.value }
    return appSettings.value
  }

  return { appSettings, persisted, loaded, load, save }
})

function readLocal(): AppSettings {
  if (typeof localStorage === 'undefined') return { ...FALLBACK }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? { ...FALLBACK, ...(JSON.parse(raw) as Partial<AppSettings>) } : { ...FALLBACK }
  } catch {
    return { ...FALLBACK }
  }
}

function writeLocal(value: AppSettings): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
}
