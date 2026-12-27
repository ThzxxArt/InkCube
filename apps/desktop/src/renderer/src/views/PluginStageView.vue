<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { NButton } from 'naive-ui'
import ContinuityAuditView from '@/components/ContinuityAuditView.vue'
import PlatformComplianceView from '@/components/PlatformComplianceView.vue'
import ProseRadarView from '@/components/ProseRadarView.vue'
import RevisionCompassView from '@/components/RevisionCompassView.vue'
import StyleProfileView from '@/components/StyleProfileView.vue'
import { usePluginStore, contributionAppliesToStyle } from '@/stores/plugins'
import { useProjectStore } from '@/stores/project'

const route = useRoute()
const router = useRouter()
const pluginStore = usePluginStore()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const allViews = computed(() => pluginStore.forSlot('stage.views'))
const views = computed(() =>
  allViews.value.filter((entry) =>
    contributionAppliesToStyle(entry, projectStore.activeProject?.stylePack),
  ),
)
const routePluginId = computed(() =>
  typeof route.params.pluginId === 'string' ? route.params.pluginId : '',
)
const routeViewId = computed(() =>
  typeof route.params.viewId === 'string' ? route.params.viewId : '',
)
const hasRoute = computed(() => Boolean(routePluginId.value || routeViewId.value))
// 直达旧链接时必须精确匹配；不能回退到 views[0]，否则插件下线后会串到另一个页面。
// 风格不匹配的直达链接也要解析出来，让组件展示“当前项目风格不匹配”，
// 而不是误报成插件已下线。
const active = computed(() => {
  if (!routePluginId.value || !routeViewId.value) return views.value[0] ?? null
  return (
    allViews.value.find(
      (entry) => entry.pluginId === routePluginId.value && entry.id === routeViewId.value,
    ) ?? null
  )
})
const isEmpty = computed(() => !active.value && !hasRoute.value)
const pageTitle = computed(() => active.value?.title ?? (isEmpty.value ? '插件视图' : '视图已下线'))
const pageDescription = computed(
  () =>
    active.value?.description ??
    (isEmpty.value
      ? '当前项目还没有可用的插件视图。插件通过 stage.views 注册页面后会显示在这里。'
      : '该页面由插件提供。插件已禁用、卸载、尚未装载，或该视图未注册；入口和内容已下线。'),
)
const dataEntries = computed(() => Object.entries(active.value?.data ?? {}))
const panel = computed(() => String(active.value?.data?.panel ?? ''))
const isCompliance = computed(
  () =>
    panel.value === 'platform-compliance' ||
    active.value?.data?.gate === 'XG-webnovel-platform' ||
    active.value?.id === 'webnovel-compliance-view',
)
const isContinuity = computed(
  () => panel.value === 'continuity-audit' || active.value?.id === 'continuity-audit-view',
)
const isStyle = computed(
  () => panel.value === 'style-profile' || active.value?.id === 'cold-suspense-style-view',
)
const isProseRadar = computed(
  () =>
    active.value?.pluginId === 'ink-plugin-prose-radar' &&
    (panel.value === 'prose-radar' || active.value?.id === 'prose-radar-view'),
)
const isRevisionCompass = computed(
  () =>
    active.value?.pluginId === 'ink-plugin-revision-compass' &&
    (panel.value === 'revision-compass' || active.value?.id === 'revision-compass-view'),
)
</script>

<template>
  <section class="page plugin-view-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Plugin View</p>
        <h1>{{ pageTitle }}</h1>
        <p class="ink-muted">{{ pageDescription }}</p>
      </div>
      <div class="page-actions">
        <n-button secondary @click="router.push(`/p/${projectId}/command`)">返回指挥台</n-button>
      </div>
    </header>

    <div
      v-if="views.length || active"
      class="plugin-view-grid"
      :class="{ 'single-view': !views.length }"
    >
      <aside v-if="views.length" class="panel plugin-view-nav" aria-label="插件视图导航">
        <div class="panel-head">
          <h2>已注册视图</h2>
          <span class="ink-muted">{{ views.length }} 个</span>
        </div>
        <p class="plugin-view-nav-note">所有插件页面从这里进入。</p>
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
        <PlatformComplianceView
          :key="`${projectId}:${active.pluginId}:${active.id}`"
          :view="active"
        />
      </section>
      <section v-else-if="isContinuity && active" class="compliance-shell">
        <ContinuityAuditView :key="`${projectId}:${active.pluginId}:${active.id}`" :view="active" />
      </section>
      <section v-else-if="isStyle && active" class="compliance-shell">
        <StyleProfileView :key="`${projectId}:${active.pluginId}:${active.id}`" :view="active" />
      </section>
      <section v-else-if="isProseRadar && active" class="compliance-shell">
        <ProseRadarView :key="`${projectId}:${active.pluginId}:${active.id}`" :view="active" />
      </section>
      <section v-else-if="isRevisionCompass && active" class="compliance-shell">
        <RevisionCompassView :key="`${projectId}:${active.pluginId}:${active.id}`" :view="active" />
      </section>
      <section v-else-if="active" class="panel">
        <div class="panel-head">
          <h2>{{ active.title }}</h2>
          <span class="ink-muted">{{ active.pluginId }}</span>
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
      <section v-else class="panel plugin-view-offline">
        <div class="panel-head">
          <h2>视图已下线</h2>
        </div>
        <p class="panel-note">
          请求的插件视图未注册，或提供它的插件已禁用、卸载、尚未装载。
          该插件视图已下线；重新启用插件后会自动恢复。
        </p>
        <div class="page-actions wrap">
          <n-button type="primary" @click="router.push(`/p/${projectId}/command`)"
            >返回指挥台</n-button
          >
          <n-button secondary @click="router.push('/plugins')">打开插件台</n-button>
        </div>
      </section>
    </div>
    <div v-else-if="!isEmpty" class="panel plugin-view-offline">
      <div class="panel-head">
        <h2>视图已下线</h2>
      </div>
      <p class="panel-note">
        该页面由插件通过 <code>stage.views</code> 提供。插件已禁用、卸载或尚未装载，
        因此该插件视图已下线。重新启用插件后会自动恢复。
      </p>
      <div class="page-actions wrap">
        <n-button type="primary" @click="router.push(`/p/${projectId}/command`)"
          >返回指挥台</n-button
        >
        <n-button secondary @click="router.push('/plugins')">打开插件台</n-button>
      </div>
    </div>
    <div v-else class="panel plugin-view-empty">
      <div class="panel-head">
        <h2>插件视图</h2>
        <span class="ink-muted">0 个</span>
      </div>
      <p class="panel-note">
        当前项目还没有可用的插件视图。插件通过 <code>stage.views</code> 注册页面后，
        会统一出现在这里；侧边栏只保留固定的“插件视图”入口。
      </p>
      <div class="page-actions wrap">
        <n-button type="primary" @click="router.push('/plugins')">打开插件台</n-button>
        <n-button secondary @click="router.push(`/p/${projectId}/command`)">返回指挥台</n-button>
      </div>
    </div>
  </section>
</template>
