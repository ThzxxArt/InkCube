<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import type { PluginUiContribution, UiSlot } from '@inkcube/contract'
import { contributionAppliesToStyle, usePluginStore } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'
import { useUiStore } from '@/stores/ui'

const props = withDefaults(
  defineProps<{
    slot: UiSlot
    variant?: 'chips' | 'cards' | 'actions'
    compact?: boolean
    /**
     * modal：打开元数据弹框；view：优先跳到同插件注册的 stage.views 页面。
     * 稿件台使用 view，让“连续性审计”入口真的能进入审计视图。
     */
    open?: 'modal' | 'view'
  }>(),
  { variant: 'chips', compact: false, open: 'modal' },
)

const pluginStore = usePluginStore()
const projectStore = useProjectStore()
const ui = useUiStore()
const router = useRouter()
const entries = computed(() =>
  pluginStore
    .forSlot(props.slot)
    .filter(
      (entry) =>
        entry.slot !== 'theme.tokens' &&
        contributionAppliesToStyle(entry, projectStore.activeProject?.stylePack),
    ),
)

function matchingView(entry: PluginUiContribution): PluginUiContribution | undefined {
  const panel = String(entry.data?.panel ?? '')
  if (!panel) return undefined
  return pluginStore
    .forSlot('stage.views')
    .find(
      (view) =>
        view.pluginId === entry.pluginId &&
        String(view.data?.panel ?? '') === panel &&
        contributionAppliesToStyle(view, projectStore.activeProject?.stylePack),
    )
}

function activate(entry: PluginUiContribution): void {
  const projectId = projectStore.activeProject?.id
  if (props.open === 'view' && projectId) {
    const view = matchingView(entry)
    if (view) {
      void router.push(
        `/p/${projectId}/plugin/${encodeURIComponent(view.pluginId)}/${encodeURIComponent(view.id)}`,
      )
      return
    }
  }
  ui.showContribution(entry)
}
</script>

<template>
  <div
    v-if="entries.length"
    class="plugin-slot"
    :class="[`plugin-slot-${variant}`, { compact }]"
    :data-slot="slot"
  >
    <button
      v-for="entry in entries"
      :key="`${entry.pluginId}:${entry.id}`"
      type="button"
      class="plugin-contribution"
      :title="entry.description || entry.title"
      @click="activate(entry)"
    >
      <strong>{{ entry.title }}</strong>
      <span v-if="variant !== 'actions' && entry.description" class="plugin-contribution-desc">{{
        entry.description
      }}</span>
      <span v-if="variant !== 'chips'" class="plugin-contribution-owner">{{ entry.pluginId }}</span>
    </button>
  </div>
</template>
