<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import {
  NButton,
  NConfigProvider,
  NMessageProvider,
  NModal,
  NTag,
  darkTheme,
  dateEnUS,
  dateZhCN,
  enUS,
  zhCN,
} from 'naive-ui'
import { useI18n } from 'vue-i18n'
import type {
  CostSummary,
  ForeshadowLedgerRow,
  PipelineStatus,
  PluginUiContribution,
} from '@inkcube/contract'
import CommandPalette from './components/CommandPalette.vue'
import GateStrip from './components/GateStrip.vue'
import NextStepCard from './components/NextStepCard.vue'
import PluginSlot from './components/PluginSlot.vue'
import ProjectSwitcher from './components/ProjectSwitcher.vue'
import StageRail from './components/StageRail.vue'
import { useProjectStore } from './stores/project'
import { useGateStore } from './stores/gates'
import { contributionAppliesToStyle, usePluginStore } from './stores/plugins'
import { useRuntimeStore } from './stores/runtime'
import { useSettingsStore } from './stores/settings'
import { useSyncStore } from './stores/sync'
import { useUiStore } from './stores/ui'
import { createThemeOverrides } from './theme'
import { entityKindClass } from './utils/entity-kind'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const projectStore = useProjectStore()
const gateStore = useGateStore()
const pluginStore = usePluginStore()
const runtimeStore = useRuntimeStore()
const settingsStore = useSettingsStore()
const sync = useSyncStore()
const ui = useUiStore()
const appVersion = ref('')
const rulepackVersion = ref('')
const stage = ref('idle')
const cost = ref<CostSummary | null>(null)
const foreshadows = ref<ForeshadowLedgerRow[]>([])
const involved = ref<Array<{ id: string; name: string; kind: string }>>([])
const qualityAverage = ref<number | null>(null)
const appliedTokenKeys = new Set<string>()
const acknowledged = ref(false)
const PIPELINE_STAGES = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'] as const

const projectId = computed(() => projectStore.activeProject?.id ?? '')
const activeStylePack = computed(() => projectStore.activeProject?.stylePack ?? '')
const runtimeOperation = computed(() => runtimeStore.operationForProject(projectId.value))
const routeProjectId = computed(() =>
  typeof route.params.projectId === 'string' ? route.params.projectId : '',
)
const activePipelineChapter = computed<number | null>(() => {
  const active = Object.values(sync.pipelineByChapter)
    .filter(
      (event) =>
        event.projectId === projectId.value &&
        (event.status === 'running' || event.status === 'failed'),
    )
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
  return active[0]?.chapterNo ?? runtimeOperation.value?.chapterNo ?? null
})
const manuscriptChapter = computed(() => {
  if (route.name === 'manuscript') return Number(route.params.chapterNo ?? 1)
  return (
    activePipelineChapter.value ??
    Math.max(
      1,
      Math.min(
        projectStore.activeProject?.totalChapters ?? 1,
        (projectStore.activeProject?.archivedChapters ?? 0) + 1,
      ),
    )
  )
})
// 底部栏/门控灯带永远跟随“正在生成的章节”，而不是当前路由停留的旧章节。
const dockChapter = computed(() => activePipelineChapter.value ?? manuscriptChapter.value)
const operationRunning = computed(() => (projectId.value ? sync.isBusy(projectId.value) : false))
const cancelling = ref(false)

async function cancelActiveOperation(): Promise<void> {
  const event = liveProgress.value
  const runtime = runtimeOperation.value
  if (!runtime && (!event || event.status !== 'running')) return
  if (!window.ink) return
  const key = runtime
    ? runtime.key
    : event?.operation === 'nightrun'
      ? `nightrun:${projectId.value}`
      : event?.operation === 'blueprint'
        ? `blueprint:${projectId.value}`
        : `chapter:${projectId.value}:${event?.chapterNo}`
  cancelling.value = true
  try {
    await window.ink.run.cancel(key)
  } finally {
    window.setTimeout(() => {
      cancelling.value = false
    }, 1500)
  }
}
const liveProgress = computed(() =>
  projectId.value ? sync.progressFor(projectId.value, dockChapter.value) : null,
)
const shellStage = computed(() => liveProgress.value?.stage ?? stage.value)
const liveStageLabel = computed(() => {
  const event = liveProgress.value
  if (!event || (event.status !== 'running' && event.status !== 'failed')) return ''
  return `第 ${event.chapterNo} 章 · ${event.stage} ${
    event.status === 'failed' ? '失败' : (event.message ?? '运行中')
  }${event.status === 'running' ? ' · 写操作锁定' : ''}`
})
const runtimeLiveLabel = computed(() => {
  const operation = runtimeOperation.value
  if (!operation || liveStageLabel.value) return ''
  return `${operation.label}${
    operation.chapterNo ? ` · 第 ${operation.chapterNo} 章` : ''
  } · 后台运行 · 写操作锁定`
})
const shellStageStatuses = computed<Record<string, 'running' | 'passed' | 'failed' | 'cancelled'>>(
  () => {
    const event = liveProgress.value
    if (!event) return {}
    const statuses: Record<string, 'running' | 'passed' | 'failed' | 'cancelled'> = {}
    if (event.stage === 'done') {
      for (const item of PIPELINE_STAGES) statuses[item] = 'passed'
      return statuses
    }
    const index = PIPELINE_STAGES.indexOf(event.stage as (typeof PIPELINE_STAGES)[number])
    for (let cursor = 0; cursor < index; cursor += 1) statuses[PIPELINE_STAGES[cursor]!] = 'passed'
    statuses[event.stage] = event.status
    return statuses
  },
)
function projectTo(suffix: string): string {
  return projectId.value ? `/p/${projectId.value}/${suffix}` : '/onboarding'
}
const navItems = computed(() => [
  { key: 'shelf', labelKey: 'nav.shelf', to: '/' },
  { key: 'command', labelKey: 'nav.command', to: projectTo('command') },
  {
    key: 'manuscript',
    labelKey: 'nav.manuscript',
    to: projectTo(`manuscript/${dockChapter.value}`),
  },
  { key: 'outline', labelKey: 'nav.outline', to: projectTo('outline') },
  { key: 'world', labelKey: 'nav.world', to: projectTo('world') },
  { key: 'quality', labelKey: 'nav.quality', to: projectTo('quality') },
  { key: 'trace', labelKey: 'nav.trace', to: projectTo('trace') },
  ...(projectId.value
    ? [{ key: 'plugin-views', labelKey: 'nav.pluginViews', to: projectTo('plugin') }]
    : []),
  { key: 'plugins', labelKey: 'nav.plugins', to: '/plugins' },
  { key: 'settings', labelKey: 'nav.settings', to: '/settings' },
])
const isPluginViewRoute = computed(
  () => Boolean(projectId.value) && route.path.startsWith(`/p/${projectId.value}/plugin`),
)
const activeForeshadows = computed(() =>
  foreshadows.value
    .filter((item) => item.state === 'planted' || item.state === 'advanced')
    .sort((left, right) => {
      const leftOverdue =
        left.plannedPayoff !== null &&
        left.plannedPayoff < (projectStore.activeProject?.archivedChapters ?? 0)
      const rightOverdue =
        right.plannedPayoff !== null &&
        right.plannedPayoff < (projectStore.activeProject?.archivedChapters ?? 0)
      if (leftOverdue !== rightOverdue) return leftOverdue ? -1 : 1
      return (left.plannedPayoff ?? 999) - (right.plannedPayoff ?? 999)
    })
    .slice(0, 5),
)
const overdueCount = computed(
  () =>
    activeForeshadows.value.filter(
      (item) =>
        item.plannedPayoff !== null &&
        item.plannedPayoff < (projectStore.activeProject?.archivedChapters ?? 0),
    ).length,
)
const onManuscriptRoute = computed(() => /\/manuscript\//u.test(route.path))
// 稿件台自带右侧批注/实体栏；进入稿件台时收起全局全景，避免 1440/1280
// 宽度下抽屉把稿件台挤成单列、把章卡和评分推到首屏之外。离开稿件台后
// 恢复作者原来的全景开关，不把一次页面切换变成永久偏好。
let drawerBeforeManuscript: boolean | null = null
watch(
  onManuscriptRoute,
  (value, previous) => {
    if (value) {
      if (previous !== true) {
        drawerBeforeManuscript = ui.drawerOpen
        ui.drawerOpen = false
      }
      return
    }
    if (previous === true && drawerBeforeManuscript !== null) {
      ui.drawerOpen = drawerBeforeManuscript
      drawerBeforeManuscript = null
    }
  },
  { immediate: true },
)

const drawerCards = computed(() =>
  pluginStore
    .forSlot('drawer.cards')
    .filter((entry) => contributionAppliesToStyle(entry, activeStylePack.value)),
)
const drawerTabs = computed(() =>
  pluginStore
    .forSlot('drawer.tabs')
    .filter((entry) => contributionAppliesToStyle(entry, activeStylePack.value)),
)
const isEnglish = computed(() => ui.language === 'en-US')
const themeOverrides = computed(() => createThemeOverrides(ui.isDark, ui.fontScale))
const runtimeNightRun = computed(
  () => runtimeStore.operations.find((operation) => operation.kind === 'nightrun') ?? null,
)
const nightRunRunning = computed(() => Boolean(runtimeNightRun.value) || ui.nightRunRunning)
const nightRunProject = computed(
  () =>
    projectStore.projects.find(
      (project) => project.id === (runtimeNightRun.value?.projectId ?? ui.nightRunProjectId),
    )?.title ?? '其他项目',
)
const contributionData = computed(
  () => Object.entries(ui.pluginContribution?.data ?? {}) as Array<[string, unknown]>,
)
const nextStep = computed(() => {
  if (!projectId.value) {
    return {
      title: '先创建一本书',
      description: '5 步开书向导会创建项目目录、SQLite 索引，并可选生成蓝图与章卡。',
      actionLabel: '打开开书向导',
      to: '/onboarding',
    }
  }
  const chapter = dockChapter.value
  switch (shellStage.value) {
    case 'idle':
      return {
        title: '开始 P0 立项检查',
        description: '检查预算、规则包与目录可写；失败在花费 token 之前发生。',
        actionLabel: '打开指挥台',
        to: `/p/${projectId.value}/command`,
      }
    case 'P0':
      return {
        title: '提交 P0 门控',
        description: '立项完备性通过后进入 P1 世界观约束。',
        actionLabel: '提交 P0',
        to: `/p/${projectId.value}/command`,
      }
    case 'P1':
      return {
        title: '生成第 ' + chapter + ' 章世界规则',
        description: '从账本切片生成本章硬规则、地点与禁止项。',
        actionLabel: '打开流水线',
        to: `/p/${projectId.value}/command`,
      }
    case 'P2':
      return {
        title: '确认章卡节拍',
        description: '章卡必须 5–8 拍，每拍含 goal / obstacle / turn。',
        actionLabel: '打开章卡表',
        to: `/p/${projectId.value}/outline`,
      }
    case 'P3':
      return {
        title: '写第 ' + chapter + ' 章初稿',
        description: '可手动编辑，或由执笔智能体按章卡生成后自动过门控。',
        actionLabel: '打开稿件台',
        to: `/p/${projectId.value}/manuscript/${chapter}`,
      }
    case 'P4':
      return {
        title: '评审第 ' + chapter + ' 章',
        description: '15 维评分 + 3 段阅读证明；机检覆盖模型自评。',
        actionLabel: '去评审',
        to: `/p/${projectId.value}/manuscript/${chapter}`,
      }
    case 'P5':
      return {
        title: '处理修订建议',
        description: '逐段接受或拒绝；人工修订不设硬上限，自动修订轮数按设置执行。',
        actionLabel: '打开修订',
        to: `/p/${projectId.value}/manuscript/${chapter}`,
      }
    case 'P6':
      return {
        title: '一致性校验第 ' + chapter + ' 章',
        description: '67 条机检 + 5 项语义检查，阻断清零后才能同步账本。',
        actionLabel: '去校验',
        to: `/p/${projectId.value}/manuscript/${chapter}`,
      }
    case 'P7':
      return {
        title: '同步八类账本',
        description: '实体、伏笔、时间线、势力、能力、物品、称谓、禁忌。',
        actionLabel: '同步账本',
        to: `/p/${projectId.value}/manuscript/${chapter}`,
      }
    case 'P8':
      return {
        title: '终审并生成摘要卡',
        description: 'P8 定稿 10 字段摘要卡与 handoff，P9 只落盘。',
        actionLabel: '定稿',
        to: `/p/${projectId.value}/manuscript/${chapter}`,
      }
    case 'P9':
      return {
        title: '归档第 ' + chapter + ' 章',
        description: '七步事务提交；G-C 抽查通过后才能继续下一章。',
        actionLabel: '归档',
        to: `/p/${projectId.value}/manuscript/${chapter}`,
      }
    case 'done':
      return {
        title: '第 ' + chapter + ' 章已归档',
        description: '继续下一章，或到质量台查看趋势与异常章。',
        actionLabel: '打开质量台',
        to: `/p/${projectId.value}/quality`,
      }
    default:
      return {
        title: '打开指挥台',
        description: '查看阶段轨、门控灯带与下一步。',
        actionLabel: '打开',
        to: `/p/${projectId.value}/command`,
      }
  }
})

function isSafeTokenValue(value: string): boolean {
  if (value.length > 200) return false
  // 主题令牌只能是颜色/字体等值，不能夹带 url()、@import 或 CSS 块边界。
  return !/url\s*\(|@import|expression\s*\(|[;{}]/iu.test(value)
}

function applyContributionTokens(list: readonly PluginUiContribution[]): void {
  if (typeof document === 'undefined') return
  const nextKeys = new Set<string>()
  for (const contribution of list) {
    if (contribution.slot !== 'theme.tokens' || !contribution.tokens) continue
    if (!contributionAppliesToStyle(contribution, activeStylePack.value)) continue
    for (const [key, value] of Object.entries(contribution.tokens)) {
      if (!key.startsWith('--ink-') || key.length > 64 || typeof value !== 'string') continue
      if (!isSafeTokenValue(value)) continue
      document.documentElement.style.setProperty(key, value)
      nextKeys.add(key)
    }
  }
  for (const key of appliedTokenKeys) {
    if (!nextKeys.has(key)) document.documentElement.style.removeProperty(key)
  }
  appliedTokenKeys.clear()
  for (const key of nextKeys) appliedTokenKeys.add(key)
}

let shellToken = 0
async function loadShell(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const targetProject = projectId.value
  const chapter = dockChapter.value
  const token = ++shellToken
  try {
    const [nextCost, nextForeshadows, nextInvolved, rows, status, issues] = await Promise.all([
      window.ink.cost.summary(targetProject),
      window.ink.worldbook.foreshadows(targetProject),
      window.ink.worldbook.involved(targetProject, chapter),
      window.ink.quality.list(targetProject),
      window.ink.pipeline.status(targetProject, chapter),
      window.ink.chapter.issues(targetProject, chapter),
      pluginStore.refresh(),
    ])
    // 切项目/切章后，旧项目的慢请求不能把成本、伏笔、实体与阶段写回新页面。
    if (token !== shellToken || projectId.value !== targetProject) return
    if (dockChapter.value !== chapter) {
      scheduleShellRefresh()
      return
    }
    cost.value = nextCost
    foreshadows.value = nextForeshadows
    involved.value = nextInvolved
    gateStore.applyIssues(issues)
    const scored = rows.filter((row) => row.score !== null)
    qualityAverage.value =
      scored.length === 0
        ? null
        : Math.round(scored.reduce((sum, row) => sum + (row.score ?? 0), 0) / scored.length)
    stage.value = (status as PipelineStatus).stage
    applyContributionTokens(pluginStore.contributions)
    acknowledged.value = projectStore.detail?.recovery.needsHumanReview === false
  } catch {
    // 项目尚未打开或刚被删除时，保持上一条壳层状态，不把轮询错误抛到窗口。
  }
}

async function acknowledgeRecovery(): Promise<void> {
  if (!window.ink || !projectId.value) return
  await window.ink.project.acknowledgeRecovery(projectId.value)
  acknowledged.value = true
  await projectStore.loadDetail()
}

async function loadSettings(): Promise<void> {
  await settingsStore.load()
  ui.applySettings(settingsStore.appSettings)
}

async function toggleTheme(): Promise<void> {
  const next = ui.isDark ? 'light' : 'dark'
  try {
    await settingsStore.save({ theme: next })
    ui.applySettings(settingsStore.appSettings)
  } catch {
    ui.applySettings({ ...settingsStore.appSettings, theme: next })
  }
}

onMounted(() => {
  sync.bind()
  void runtimeStore.refresh()
  void pluginStore.refresh().then(() => applyContributionTokens(pluginStore.contributions))
  void projectStore
    .load()
    .then(loadShell)
    .catch(() => undefined)
  void window.ink?.app.info().then((info) => {
    appVersion.value = info.version
    rulepackVersion.value = info.rulepackVersion
  })
  void loadSettings().catch(() => undefined)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('inkcube:plugins-changed', onPluginsChanged)
  let tick = 0
  timer = setInterval(() => {
    tick += 1
    // 有阶段事件时 5 秒兜底刷新；空闲时 20 秒一次，避免无意义拉库。
    const active = liveProgress.value?.status === 'running'
    if (active || tick % 4 === 0) void loadShell()
  }, 5_000)
})

function onPluginsChanged(): void {
  void pluginStore.refresh(true).then(() => applyContributionTokens(pluginStore.contributions))
}

// 项目切换或风格包变化后必须重新应用主题令牌，否则会残留上一个项目的风格色。
watch(activeStylePack, () => applyContributionTokens(pluginStore.contributions))

let timer: ReturnType<typeof setInterval> | undefined
let shellRefreshTimer: ReturnType<typeof setTimeout> | undefined
let projectRefreshTimer: ReturnType<typeof setTimeout> | undefined

function scheduleShellRefresh(): void {
  if (shellRefreshTimer) clearTimeout(shellRefreshTimer)
  shellRefreshTimer = setTimeout(() => void loadShell(), 180)
}

watch(
  () => {
    const scoped = projectId.value ? sync.versionsByProject[projectId.value] : undefined
    return `${projectId.value}:${scoped?.project ?? 0}`
  },
  () => {
    if (projectRefreshTimer) clearTimeout(projectRefreshTimer)
    projectRefreshTimer = setTimeout(() => {
      void projectStore.refresh()
      scheduleShellRefresh()
    }, 180)
  },
)

watch(() => {
  const scoped = projectId.value ? sync.versionsByProject[projectId.value] : undefined
  return [
    projectId.value,
    scoped?.chapter ?? 0,
    scoped?.quality ?? 0,
    scoped?.cost ?? 0,
    scoped?.worldbook ?? 0,
    scoped?.checkpoint ?? 0,
    scoped?.pipeline ?? 0,
  ].join(':')
}, scheduleShellRefresh)

watch(
  () => sync.versions.runtime,
  () => {
    void runtimeStore.refresh()
  },
)

watch(
  () => sync.versions.plugins,
  () => {
    // 插件启停会改变侧边栏一级入口；强制刷新，避免复用启停前的旧请求。
    void pluginStore.refresh(true).then(() => applyContributionTokens(pluginStore.contributions))
  },
)

watch(
  () => sync.versions.settings,
  () => {
    void settingsStore.load().then(() => ui.applySettings(settingsStore.appSettings))
  },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('inkcube:plugins-changed', onPluginsChanged)
  if (timer) clearInterval(timer)
  if (shellRefreshTimer) clearTimeout(shellRefreshTimer)
  if (projectRefreshTimer) clearTimeout(projectRefreshTimer)
})

watch(
  () => [projectId.value, route.name, route.params.chapterNo],
  () => {
    void loadShell()
  },
)

// 直接打开 /p/:projectId/... 时，以 URL 中的项目为准，避免页面显示书架默认项目。
watch(
  [routeProjectId, () => projectStore.projects.length],
  ([id]) => {
    if (!id || id === projectStore.activeId) return
    if (projectStore.projects.some((project) => project.id === id)) {
      projectStore.select(id)
      return
    }
    if (projectStore.projects.length > 0) {
      void router.replace('/')
    }
  },
  { immediate: true },
)

watch(
  () => route.fullPath,
  async () => {
    await nextTick()
    document.querySelector<HTMLElement>('.main-stage')?.scrollTo({ top: 0, left: 0 })
  },
)

function onKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'p') {
    event.preventDefault()
    ui.commandOpen = false
    ui.projectSwitcherOpen = !ui.projectSwitcherOpen
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    ui.projectSwitcherOpen = false
    ui.commandOpen = !ui.commandOpen
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 't') {
    event.preventDefault()
    if (projectId.value) void router.push(`/p/${projectId.value}/trace`)
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key === '.') {
    event.preventDefault()
    ui.toggleDrawer()
    return
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    event.altKey &&
    event.key.toLowerCase() === 'n' &&
    projectId.value
  ) {
    event.preventDefault()
    void router.push({ path: `/p/${projectId.value}/command`, query: { nightrun: '1' } })
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && route.name !== 'manuscript') {
    event.preventDefault()
    window.dispatchEvent(new CustomEvent('inkcube:submit-stage'))
    return
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey &&
    event.key.toLowerCase() === 'r' &&
    route.name !== 'manuscript' &&
    projectId.value
  ) {
    event.preventDefault()
    void router.push({
      path: `/p/${projectId.value}/manuscript/${dockChapter.value}`,
      query: { review: '1' },
    })
  }
}
</script>

<template>
  <n-config-provider
    :theme="ui.isDark ? darkTheme : null"
    :theme-overrides="themeOverrides"
    :locale="isEnglish ? enUS : zhCN"
    :date-locale="isEnglish ? dateEnUS : dateZhCN"
  >
    <n-message-provider>
      <div
        class="app-shell"
        :class="{
          'drawer-closed': !ui.drawerOpen,
          'manuscript-shell': onManuscriptRoute,
        }"
        :data-ai-busy="operationRunning ? 'true' : 'false'"
      >
        <header class="titlebar">
          <div class="brand">
            <span class="brand-mark">墨</span>
            <div>
              <strong>InkCube</strong>
              <span class="brand-sub">{{ t('app.tagline') }}</span>
            </div>
          </div>

          <project-switcher />

          <span
            v-if="liveStageLabel || runtimeLiveLabel"
            class="global-live"
            :class="{ 'is-failed': liveProgress?.status === 'failed' }"
          >
            <i aria-hidden="true" />
            {{ liveStageLabel || runtimeLiveLabel }}
            <button
              type="button"
              class="global-live-cancel"
              :disabled="cancelling"
              title="第一次点击等待当前阶段完成后中止；再次点击强制中止"
              @click.stop="cancelActiveOperation"
            >
              {{ cancelling ? '请求中…' : '中止' }}
            </button>
          </span>

          <div class="titlebar-actions">
            <n-button quaternary size="small" @click="ui.commandOpen = !ui.commandOpen">
              {{ t('app.command') }} <kbd>Ctrl K</kbd>
            </n-button>
            <span class="cost-chip">
              ¥ {{ ((cost?.projectCents ?? 0) / 100).toFixed(2) }} / ¥
              {{ ((cost?.budgetCents ?? 0) / 100).toFixed(2) }}
            </span>
            <n-tag
              size="small"
              :bordered="false"
              :type="nightRunRunning ? 'warning' : 'success'"
              :title="nightRunRunning ? `夜航正在《${nightRunProject}》运行` : '夜航待机'"
            >
              {{ nightRunRunning ? `夜航 · ${nightRunProject}` : '夜航待机' }}
            </n-tag>
            <n-button quaternary size="small" @click="toggleTheme">
              {{ ui.isDark ? '亮色' : '暗色' }}
            </n-button>
            <n-button quaternary size="small" @click="ui.toggleDrawer()">全景</n-button>
            <plugin-slot slot="titlebar.actions" variant="actions" compact />
          </div>
          <plugin-slot slot="titlebar.status" variant="chips" compact />
        </header>

        <aside class="sidebar">
          <div class="sidebar-caption">工作台</div>
          <nav class="nav-list">
            <router-link
              v-for="item in navItems"
              :key="item.key"
              :to="item.to"
              class="nav-item"
              :class="{
                active: item.key === 'plugin-views' && isPluginViewRoute,
                'plugin-views-nav': item.key === 'plugin-views',
              }"
              active-class="active"
            >
              <span class="nav-dot" />
              {{ t(item.labelKey) }}
            </router-link>
          </nav>
          <div class="sidebar-caption">项目</div>
          <div class="sidebar-project">
            <strong>{{ projectStore.activeProject?.title ?? '无项目' }}</strong>
            <span class="ink-muted">
              {{ projectStore.activeProject?.archivedChapters ?? 0 }} /
              {{ projectStore.activeProject?.totalChapters ?? 0 }} 章
            </span>
          </div>
          <div class="sidebar-footer">
            <n-button size="tiny" secondary block @click="$router.push('/onboarding')">
              + 新建项目
            </n-button>
            <plugin-slot slot="sidebar.footer" variant="chips" compact />
            <span class="ink-muted"
              >v{{ appVersion || '—' }} · rulepack {{ rulepackVersion || '—' }}</span
            >
          </div>
        </aside>

        <main class="main-stage">
          <section
            v-if="projectStore.detail?.recovery.needsHumanReview && !acknowledged"
            class="panel checkpoint-banner recovery-banner"
          >
            <div>
              <strong>半归档恢复 · 需要人工复核</strong>
              <span class="ink-muted">
                检测到 {{ projectStore.detail.recovery.partial.length }} 个 partial
                事务，已用备份回滚。
              </span>
            </div>
            <n-button size="small" type="warning" @click="acknowledgeRecovery">已复核</n-button>
          </section>
          <router-view />
        </main>

        <aside v-if="ui.drawerOpen" class="drawer">
          <div class="drawer-header">
            <strong>全景</strong>
            <span class="ink-muted">随主舞台联动</span>
          </div>
          <section class="drawer-card">
            <div class="drawer-card-title">
              活跃线索
              <span v-if="overdueCount" class="badge-warn">{{ overdueCount }} 逾期</span>
            </div>
            <ul v-if="activeForeshadows.length" class="clue-list">
              <li
                v-for="item in activeForeshadows"
                :key="item.code"
                @click="router.push(`/p/${projectId}/world`)"
              >
                <span
                  class="clue-dot"
                  :class="
                    item.plannedPayoff !== null &&
                    item.plannedPayoff < (projectStore.activeProject?.archivedChapters ?? 0)
                      ? 'danger'
                      : 'warn'
                  "
                />
                {{ item.code }} · {{ item.title }}
              </li>
            </ul>
            <p v-else class="panel-note">暂无活跃伏笔；P7 同步后出现。</p>
          </section>
          <section class="drawer-card">
            <div class="drawer-card-title">本章实体</div>
            <div v-if="involved.length" class="entity-chip-row">
              <span
                v-for="entity in involved"
                :key="entity.id"
                class="ink-chip"
                :class="entityKindClass(entity.kind)"
                @click="router.push(`/p/${projectId}/world`)"
              >
                {{ entity.name }} · {{ entity.kind }}
              </span>
            </div>
            <p v-else class="panel-note">本章还没有匹配到账本实体。</p>
          </section>
          <section class="drawer-card">
            <div class="drawer-card-title">质量摘要</div>
            <p class="ink-muted">
              全项目均分 {{ qualityAverage ?? '—' }}；当前第 {{ dockChapter }} 章阶段
              {{ shellStage }}。
            </p>
            <n-button size="tiny" secondary @click="router.push(`/p/${projectId}/quality`)"
              >打开质量台</n-button
            >
          </section>
          <section v-for="card in drawerCards" :key="card.pluginId + card.id" class="drawer-card">
            <div class="drawer-card-title">{{ card.title }}</div>
            <p v-if="card.description" class="ink-muted">{{ card.description }}</p>
            <p class="ink-muted mono">{{ card.pluginId }}</p>
          </section>
          <section v-if="drawerTabs.length" class="drawer-card">
            <div class="drawer-card-title">插件面板</div>
            <div class="drawer-tab-list">
              <button
                v-for="tab in drawerTabs"
                :key="tab.pluginId + tab.id"
                type="button"
                class="plugin-contribution"
                @click="ui.showContribution(tab)"
              >
                <strong>{{ tab.title }}</strong>
                <span v-if="tab.description">{{ tab.description }}</span>
              </button>
            </div>
          </section>
        </aside>

        <footer class="dock">
          <stage-rail :current="shellStage" :statuses="shellStageStatuses" />
          <gate-strip :chapter-no="dockChapter" />
          <next-step-card
            :title="nextStep.title"
            :description="nextStep.description"
            :action-label="nextStep.actionLabel"
            @action="router.push(nextStep.to)"
          >
            <template #panels>
              <plugin-slot slot="dock.panels" variant="chips" compact />
            </template>
          </next-step-card>
        </footer>
        <command-palette />
        <n-modal
          :show="Boolean(ui.pluginContribution)"
          preset="card"
          :title="ui.pluginContribution?.title ?? '插件贡献点'"
          class="entity-modal"
          :bordered="false"
          @update:show="(value: boolean) => !value && ui.closeContribution()"
        >
          <template v-if="ui.pluginContribution">
            <p class="ink-muted">
              {{ ui.pluginContribution.description || '该插件没有提供说明。' }}
            </p>
            <p class="mono ink-muted">
              {{ ui.pluginContribution.slot }} · {{ ui.pluginContribution.pluginId }}
            </p>
            <table v-if="contributionData.length" class="data-table">
              <tbody>
                <tr v-for="[key, value] in contributionData" :key="key">
                  <th>{{ key }}</th>
                  <td class="mono">{{ value }}</td>
                </tr>
              </tbody>
            </table>
            <div class="page-actions wrap">
              <n-button @click="ui.closeContribution()">关闭</n-button>
            </div>
          </template>
        </n-modal>
      </div>
    </n-message-provider>
  </n-config-provider>
</template>
