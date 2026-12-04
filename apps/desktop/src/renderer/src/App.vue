<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, RouterView } from 'vue-router'
import { NButton, NConfigProvider, NMessageProvider, NTag, darkTheme } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import CommandPalette from './components/CommandPalette.vue'
import GateStrip from './components/GateStrip.vue'
import NextStepCard from './components/NextStepCard.vue'
import StageRail from './components/StageRail.vue'
import { useProjectStore } from './stores/project'
import { useUiStore } from './stores/ui'
import { themeOverrides } from './theme'

const { t } = useI18n()
const projectStore = useProjectStore()
const ui = useUiStore()
const appVersion = ref('0.1.0')

const projectId = computed(() => projectStore.activeProject?.id ?? 'demo-wugang')
const navItems = computed(() => [
  { key: 'shelf', labelKey: 'nav.shelf', to: '/' },
  { key: 'command', labelKey: 'nav.command', to: `/p/${projectId.value}/command` },
  { key: 'manuscript', labelKey: 'nav.manuscript', to: `/p/${projectId.value}/manuscript/4` },
  { key: 'outline', labelKey: 'nav.outline', to: `/p/${projectId.value}/outline` },
  { key: 'world', labelKey: 'nav.world', to: `/p/${projectId.value}/world` },
  { key: 'quality', labelKey: 'nav.quality', to: `/p/${projectId.value}/quality` },
  { key: 'trace', labelKey: 'nav.trace', to: `/p/${projectId.value}/trace` },
  { key: 'plugins', labelKey: 'nav.plugins', to: '/plugins' },
  { key: 'settings', labelKey: 'nav.settings', to: '/settings' },
])

onMounted(() => {
  void projectStore.load()
  if (window.ink) {
    void window.ink.app.info().then((info) => {
      appVersion.value = info.version
    })
  }
})

function onKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    ui.commandOpen = !ui.commandOpen
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <n-config-provider :theme="ui.isDark ? darkTheme : null" :theme-overrides="themeOverrides">
    <n-message-provider>
      <div class="app-shell" :class="{ 'drawer-closed': !ui.drawerOpen }">
        <header class="titlebar">
          <div class="brand">
            <span class="brand-mark">墨</span>
            <div>
              <strong>InkCube</strong>
              <span class="brand-sub">{{ t('app.tagline') }}</span>
            </div>
          </div>

          <div class="titlebar-project">
            <span class="ink-muted">{{ projectStore.activeProject?.title ?? '未打开项目' }}</span>
            <n-tag v-if="projectStore.activeProject" size="small" :bordered="false" type="warning">
              {{ projectStore.activeProject.genre }} · {{ projectStore.activeProject.platform }}
            </n-tag>
          </div>

          <div class="titlebar-actions">
            <n-button quaternary size="small" @click="ui.commandOpen = !ui.commandOpen">
              {{ t('app.command') }} <kbd>Ctrl K</kbd>
            </n-button>
            <span class="cost-chip">¥ 0.00 / ¥ 30.00</span>
            <n-tag size="small" :bordered="false" type="success">夜航待机</n-tag>
            <n-button quaternary size="small" @click="ui.toggleTheme()">
              {{ ui.isDark ? '亮色' : '暗色' }}
            </n-button>
            <n-button quaternary size="small" @click="ui.toggleDrawer()">全景</n-button>
          </div>
        </header>

        <aside class="sidebar">
          <div class="sidebar-caption">工作台</div>
          <nav class="nav-list">
            <router-link
              v-for="item in navItems"
              :key="item.key"
              :to="item.to"
              class="nav-item"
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
            <span class="ink-muted">v{{ appVersion }} · rulepack 1.0.0</span>
          </div>
        </aside>

        <main class="main-stage">
          <router-view />
        </main>

        <aside v-if="ui.drawerOpen" class="drawer">
          <div class="drawer-header">
            <strong>全景</strong>
            <span class="ink-muted">随主舞台联动</span>
          </div>
          <section class="drawer-card">
            <div class="drawer-card-title">活跃线索 <span class="badge-warn">2 逾期</span></div>
            <ul class="clue-list">
              <li><span class="clue-dot danger" />FS-004 · 账本最后一页的名字</li>
              <li><span class="clue-dot warn" />FS-007 · 东区断电的真相</li>
              <li><span class="clue-dot ok" />FS-002 · 阿棠的旧船票</li>
            </ul>
          </section>
          <section class="drawer-card">
            <div class="drawer-card-title">本章实体</div>
            <div class="entity-chip-row">
              <span class="ink-chip">沈砚 · 主角</span>
              <span class="ink-chip">阿棠 · 配角</span>
              <span class="ink-chip">老刁 · 管事</span>
              <span class="ink-chip">第七码头 · 地点</span>
            </div>
          </section>
          <section class="drawer-card">
            <div class="drawer-card-title">质量摘要</div>
            <p class="ink-muted">最近 10 章均分 128，A 组 72/90；第 3 章「锚点失效」待复核。</p>
          </section>
        </aside>

        <footer class="dock">
          <stage-rail current="P4" />
          <gate-strip />
          <next-step-card
            title="领取 P3 任务书并生成初稿"
            @action="$router.push(`/p/${projectId}/manuscript/4`)"
          />
        </footer>
        <command-palette />
      </div>
    </n-message-provider>
  </n-config-provider>
</template>
