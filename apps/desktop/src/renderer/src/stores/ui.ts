import { ref, watch } from 'vue'
import { defineStore } from 'pinia'

export const useUiStore = defineStore('ui', () => {
  const drawerOpen = ref(true)
  const isDark = ref(true)
  const commandOpen = ref(false)

  function applyTheme(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = isDark.value ? 'dark' : 'light'
    }
  }

  function toggleDrawer(): void {
    drawerOpen.value = !drawerOpen.value
  }

  function toggleTheme(): void {
    isDark.value = !isDark.value
  }

  watch(isDark, applyTheme, { immediate: true })

  return { drawerOpen, isDark, commandOpen, toggleDrawer, toggleTheme }
})
