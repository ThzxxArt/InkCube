import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { AppSettings, PluginUiContribution, ThemeMode } from '@inkcube/contract'
import { i18n } from '@/i18n'

export const useUiStore = defineStore('ui', () => {
  const drawerOpen = ref(true)
  const themeMode = ref<ThemeMode>('dark')
  const systemDark = ref(true)
  const fontScale = ref(100)
  const reducedMotion = ref(false)
  const systemReducedMotion = ref(false)
  const language = ref<'zh-CN' | 'en-US'>('zh-CN')
  const commandOpen = ref(false)
  const projectSwitcherOpen = ref(false)
  const nightRunRunning = ref(false)
  const nightRunProjectId = ref<string | null>(null)
  const pluginContribution = ref<PluginUiContribution | null>(null)

  const isDark = computed(
    () => themeMode.value === 'dark' || (themeMode.value === 'system' && systemDark.value),
  )

  function applyTheme(): void {
    if (typeof document === 'undefined') return
    document.documentElement.dataset.theme = isDark.value ? 'dark' : 'light'
    document.documentElement.dataset.motion =
      reducedMotion.value || systemReducedMotion.value ? 'reduced' : 'full'
    document.documentElement.lang = language.value
    document.documentElement.style.setProperty('--ink-font-scale', String(fontScale.value / 100))
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', isDark.value ? '#0E1013' : '#FBFAF7')
  }

  function applySettings(settings: AppSettings): void {
    themeMode.value = settings.theme
    fontScale.value = settings.fontScale
    reducedMotion.value = settings.reducedMotion
    language.value = settings.language
    i18n.global.locale.value = settings.language
    applyTheme()
  }

  function toggleDrawer(): void {
    drawerOpen.value = !drawerOpen.value
  }

  function toggleTheme(): void {
    themeMode.value = isDark.value ? 'light' : 'dark'
    applyTheme()
  }

  function showContribution(entry: PluginUiContribution): void {
    pluginContribution.value = entry
  }

  function closeContribution(): void {
    pluginContribution.value = null
  }

  if (typeof window !== 'undefined' && window.matchMedia) {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    systemDark.value = media.matches
    media.addEventListener('change', (event) => {
      systemDark.value = event.matches
      applyTheme()
    })
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    systemReducedMotion.value = media.matches
    media.addEventListener('change', (event) => {
      systemReducedMotion.value = event.matches
      applyTheme()
    })
  }

  watch([themeMode, fontScale, reducedMotion, systemReducedMotion, language], applyTheme, {
    immediate: true,
  })

  return {
    drawerOpen,
    themeMode,
    isDark,
    fontScale,
    reducedMotion,
    language,
    commandOpen,
    projectSwitcherOpen,
    nightRunRunning,
    nightRunProjectId,
    pluginContribution,
    applySettings,
    toggleDrawer,
    toggleTheme,
    showContribution,
    closeContribution,
  }
})
