<script setup lang="ts">
import { computed } from 'vue'
import type { UiSlot } from '@inkcube/contract'
import { contributionAppliesToStyle, usePluginStore } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'
import { useUiStore } from '@/stores/ui'

const props = withDefaults(
  defineProps<{
    slot: UiSlot
    variant?: 'chips' | 'cards' | 'actions'
    compact?: boolean
  }>(),
  { variant: 'chips', compact: false },
)

const pluginStore = usePluginStore()
const projectStore = useProjectStore()
const ui = useUiStore()
const entries = computed(() =>
  pluginStore
    .forSlot(props.slot)
    .filter(
      (entry) =>
        entry.slot !== 'theme.tokens' &&
        contributionAppliesToStyle(entry, projectStore.activeProject?.stylePack),
    ),
)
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
      @click="ui.showContribution(entry)"
    >
      <strong>{{ entry.title }}</strong>
      <span v-if="variant !== 'actions' && entry.description" class="plugin-contribution-desc">{{
        entry.description
      }}</span>
      <span v-if="variant !== 'chips'" class="plugin-contribution-owner">{{ entry.pluginId }}</span>
    </button>
  </div>
</template>
