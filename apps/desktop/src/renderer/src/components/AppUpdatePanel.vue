<script setup lang="ts">
import { computed } from 'vue'
import { NButton, NSwitch, useMessage } from 'naive-ui'
import { useUpdateStore } from '@/stores/update'
import { releaseNotesExcerpt } from '@/utils/release-notes'
import { formatUpdateDate, updatePhaseLabel, updatePlatformLabel } from '@/utils/update-format'

const autoCheck = defineModel<boolean>('autoCheck', { default: true })
const store = useUpdateStore()
const message = useMessage()

const state = computed(() => store.state)
const phase = computed(() => store.phase)
const release = computed(() => store.release)
const phaseLabel = computed(() => updatePhaseLabel(phase.value))
const currentVersion = computed(() => store.currentVersion)
const platformLabel = computed(() => updatePlatformLabel(state.value?.platform))
const canAutoUpdate = computed(() => store.canAutoUpdate)
const excerpt = computed(() => releaseNotesExcerpt(release.value?.notes ?? '', 150))
const progressPercent = computed(() => {
  const value = store.progress?.percent ?? (phase.value === 'downloaded' ? 100 : 0)
  return Math.max(0, Math.min(100, Math.round(value)))
})

async function check(): Promise<void> {
  try {
    await store.check()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function openDetails(): Promise<void> {
  if (!store.state) {
    await check()
    return
  }
  store.open()
}

async function openReleasePage(): Promise<void> {
  try {
    await window.ink?.app.openReleasePage()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}
</script>

<template>
  <section class="panel app-update-panel" :data-phase="phase">
    <div class="app-update-main">
      <div class="app-update-heading">
        <div class="app-update-orb" :data-phase="phase" aria-hidden="true">
          <span>墨</span>
          <i />
        </div>
        <div class="app-update-heading-copy">
          <p class="eyebrow">Application Update</p>
          <h2>应用更新</h2>
          <p class="ink-muted">
            检查 GitHub Release、阅读带样式的完整发布说明，并管理下载与安装时机。
          </p>
        </div>
        <span class="update-phase-pill" :data-phase="phase">{{ phaseLabel }}</span>
      </div>

      <div class="app-update-versions">
        <div class="app-update-version">
          <span>当前版本</span>
          <strong class="mono">v{{ currentVersion || '—' }}</strong>
          <small>{{ platformLabel }}</small>
        </div>
        <div class="app-update-version is-latest">
          <span>最新版本</span>
          <strong class="mono">{{ release ? `v${release.version}` : '—' }}</strong>
          <small>{{ release ? formatUpdateDate(release.publishedAt) : '等待检查' }}</small>
        </div>
        <div class="app-update-version">
          <span>更新方式</span>
          <strong>{{ canAutoUpdate ? '应用内更新' : '手动下载' }}</strong>
          <small>{{ canAutoUpdate ? '下载后确认安装' : 'GitHub Release' }}</small>
        </div>
      </div>

      <p v-if="state?.message" class="app-update-message">{{ state.message }}</p>

      <div v-if="release" class="app-update-release-card">
        <div class="app-update-release-head">
          <strong>{{ release.name }}</strong>
          <span class="mono ink-muted">{{ release.tag }}</span>
        </div>
        <p class="ink-muted">{{ excerpt || '查看完整 Release 说明与发布资产。' }}</p>
        <div class="app-update-release-meta">
          <span>{{ release.assets.length }} 个发布资产</span>
          <span v-if="state?.checkedAt">检查于 {{ formatUpdateDate(state.checkedAt) }}</span>
        </div>
      </div>

      <div v-if="phase === 'downloading' || phase === 'downloaded'" class="app-update-progress">
        <div class="app-update-progress-head">
          <span>{{ phase === 'downloaded' ? '更新包已下载完成' : '正在下载更新' }}</span>
          <strong class="mono">{{ progressPercent }}%</strong>
        </div>
        <div class="app-update-progress-track">
          <div :style="{ width: `${progressPercent}%` }" />
        </div>
      </div>

      <div class="app-update-actions">
        <n-button
          secondary
          :loading="store.checking"
          :disabled="phase === 'downloading' || phase === 'downloaded' || phase === 'scheduled'"
          @click="check"
          >检查更新</n-button
        >
        <n-button secondary @click="openDetails">查看更新详情</n-button>
        <n-button quaternary @click="openReleasePage">打开发布页</n-button>
      </div>
    </div>

    <div class="app-update-side">
      <div class="switch-row app-update-switch">
        <span>
          <strong>启动后自动检查更新</strong>
          <small>启动 15 秒后检查；手动检查不受影响</small>
        </span>
        <n-switch v-model:value="autoCheck" />
      </div>
      <div class="app-update-platform-note">
        <span class="eyebrow">Support Matrix</span>
        <p>
          Windows NSIS 与 Linux AppImage 支持应用内更新；macOS、deb 与源码环境可查看完整 Release
          说明后手动下载安装包。
        </p>
      </div>
    </div>
  </section>
</template>
