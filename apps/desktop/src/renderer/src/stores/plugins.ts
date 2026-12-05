import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { PluginUiContribution, UiSlot } from '@inkcube/contract'

/**
 * 渲染侧插件贡献点缓存。
 *
 * 插件运行时通过主进程返回声明式元数据；渲染侧只负责按插槽展示，
 * 不执行第三方组件代码。插件启停或开发模式切换后调用 refresh()。
 */
export const usePluginStore = defineStore('plugins', () => {
  const contributions = ref<PluginUiContribution[]>([])
  const loaded = ref(false)
  let inflight: Promise<void> | null = null

  async function refresh(): Promise<void> {
    if (typeof window === 'undefined' || !window.ink) {
      contributions.value = []
      loaded.value = true
      return
    }
    if (inflight) return inflight
    inflight = (async () => {
      try {
        contributions.value = await window.ink.plugins.contributions()
      } catch {
        contributions.value = []
      } finally {
        loaded.value = true
        inflight = null
      }
    })()
    return inflight
  }

  function forSlot(slot: UiSlot): PluginUiContribution[] {
    return contributions.value.filter((entry) => entry.slot === slot)
  }

  const bySlot = computed(() => {
    const map = new Map<UiSlot, PluginUiContribution[]>()
    for (const entry of contributions.value) {
      const list = map.get(entry.slot) ?? []
      list.push(entry)
      map.set(entry.slot, list)
    }
    return map
  })

  return { contributions, loaded, refresh, forSlot, bySlot }
})
