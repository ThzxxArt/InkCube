<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { NButton } from 'naive-ui'
import PlatformComplianceView from '@/components/PlatformComplianceView.vue'
import { usePluginStore } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'

const route = useRoute()
const router = useRouter()
const pluginStore = usePluginStore()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const views = computed(() => pluginStore.forSlot('stage.views'))
const active = computed(
  () =>
    views.value.find(
      (entry) =>
        entry.pluginId === route.params.pluginId && entry.id === String(route.params.viewId),
    ) ??
    views.value[0] ??
    null,
)
const dataEntries = computed(() => Object.entries(active.value?.data ?? {}))
const isCompliance = computed(
  () =>
    active.value?.data?.gate === 'XG-webnovel-platform' ||
    active.value?.id === 'webnovel-compliance-view',
)
</script>

<template>
  <section class="page plugin-view-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Plugin View</p>
        <h1>{{ active?.title ?? '插件视图' }}</h1>
        <p class="ink-muted">
          {{ active?.description || '由 stage.views 插槽注册的一级页面；渲染侧只读展示。' }}
        </p>
      </div>
      <div class="page-actions">
        <n-button secondary @click="router.push(`/p/${projectId}/command`)">返回指挥台</n-button>
      </div>
    </header>

    <div v-if="views.length" class="plugin-view-grid">
      <aside class="panel">
        <div class="panel-head"><h2>已注册视图</h2></div>
        <button
          v-for="entry in views"
          :key="`${entry.pluginId}:${entry.id}`"
          type="button"
          class="plugin-view-link"
          :class="{ active: entry === active }"
          @click="
            router.push(
              `/p/${projectId}/plugin/${encodeURIComponent(entry.pluginId)}/${encodeURIComponent(entry.id)}`,
            )
          "
        >
          <strong>{{ entry.title }}</strong>
          <span>{{ entry.pluginId }}</span>
        </button>
      </aside>
      <section v-if="isCompliance && active" class="compliance-shell">
        <PlatformComplianceView :view="active" />
      </section>
      <section v-else class="panel">
        <div class="panel-head">
          <h2>{{ active?.title ?? '未选择视图' }}</h2>
          <span class="ink-muted">{{ active?.pluginId }}</span>
        </div>
        <p class="panel-note">
          该页面由插件通过
          <code>stage.views</code> 贡献点声明。插件运行时只提供标题、说明与只读数据，
          不会在渲染进程执行第三方代码。
        </p>
        <table v-if="dataEntries.length" class="data-table">
          <tbody>
            <tr v-for="[key, value] in dataEntries" :key="key">
              <th>{{ key }}</th>
              <td class="mono">{{ value }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="panel-note">
          该视图没有附加数据；可继续使用指挥台、稿件台与质量台完成本章工作。
        </p>
      </section>
    </div>
    <div v-else class="empty-panel">
      当前没有插件注册一级视图。开发模式下启用包含 <code>stage.views</code> 权限的插件后出现。
    </div>
  </section>
</template>
