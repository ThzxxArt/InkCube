import { createRouter, createWebHashHistory } from 'vue-router'
import ShelfView from '@/views/ShelfView.vue'
import CommandView from '@/views/CommandView.vue'
import ManuscriptView from '@/views/ManuscriptView.vue'
import OutlineView from '@/views/OutlineView.vue'
import WorldbookView from '@/views/WorldbookView.vue'
import QualityView from '@/views/QualityView.vue'
import TraceView from '@/views/TraceView.vue'
import PluginsView from '@/views/PluginsView.vue'
import SettingsView from '@/views/SettingsView.vue'
import OnboardingView from '@/views/OnboardingView.vue'
import PluginStageView from '@/views/PluginStageView.vue'
import { useProjectStore } from '@/stores/project'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'shelf', component: ShelfView },
    { path: '/p/:projectId/command', name: 'command', component: CommandView },
    { path: '/p/:projectId/manuscript/:chapterNo', name: 'manuscript', component: ManuscriptView },
    { path: '/p/:projectId/outline', name: 'outline', component: OutlineView },
    { path: '/p/:projectId/world', name: 'world', component: WorldbookView },
    { path: '/p/:projectId/quality', name: 'quality', component: QualityView },
    { path: '/p/:projectId/trace', name: 'trace', component: TraceView },
    {
      path: '/p/:projectId/plugin',
      name: 'plugin-views',
      component: PluginStageView,
    },
    {
      path: '/p/:projectId/plugin/:pluginId/:viewId',
      name: 'plugin-view',
      component: PluginStageView,
    },
    { path: '/plugins', name: 'plugins', component: PluginsView },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/onboarding', name: 'onboarding', component: OnboardingView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

/**
 * 深链进入 /p/:projectId/... 时，视图会在 onMounted 里读取当前项目。
 * 如果此时 Pinia 尚未加载书架，activeProject 还是空，页面会先渲染空态，
 * 且不会因为后续书架加载而自动重取数据。这里在导航守卫内先完成书架加载
 * 与项目选择，保证任何直达页面都拿到正确的 activeProject。
 */
router.beforeEach(async (to) => {
  const routeProjectId = typeof to.params.projectId === 'string' ? to.params.projectId : ''
  if (!routeProjectId) return true
  const projectStore = useProjectStore()
  if (projectStore.projects.length === 0) await projectStore.load()
  if (!projectStore.projects.some((project) => project.id === routeProjectId)) {
    // 书架可能是旧快照（例如项目刚被恢复/外部创建）；先强制刷新一次再决定。
    await projectStore.refresh()
  }
  if (!projectStore.projects.some((project) => project.id === routeProjectId)) {
    return { path: '/', replace: true }
  }
  if (projectStore.activeId !== routeProjectId) projectStore.select(routeProjectId)
  if (to.name === 'manuscript') {
    const raw = Array.isArray(to.params.chapterNo) ? to.params.chapterNo[0] : to.params.chapterNo
    const chapter = typeof raw === 'string' && /^\d+$/u.test(raw) ? Number(raw) : Number.NaN
    if (!Number.isInteger(chapter) || chapter < 1 || chapter > 100_000) {
      return { path: `/p/${routeProjectId}/manuscript/1`, replace: true }
    }
  }
  return true
})
