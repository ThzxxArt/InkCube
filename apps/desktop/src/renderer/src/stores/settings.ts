import { reactive, watch } from 'vue'
import { defineStore } from 'pinia'

export interface InkSettings {
  drafterModel: string
  reviewerModel: string
  budget: number
  autoSave: boolean
  nightRun: boolean
}

const STORAGE_KEY = 'inkcube.settings.v1'
const defaults: InkSettings = {
  drafterModel: 'deepseek-v4-flash',
  reviewerModel: 'deepseek-v4-pro',
  budget: 30,
  autoSave: true,
  nightRun: true,
}

function load(): InkSettings {
  if (typeof localStorage === 'undefined') return { ...defaults }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<InkSettings>) } : { ...defaults }
  } catch {
    return { ...defaults }
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const settings = reactive<InkSettings>(load())
  watch(
    settings,
    (value) => {
      if (typeof localStorage !== 'undefined')
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    },
    { deep: true },
  )
  return settings
})
