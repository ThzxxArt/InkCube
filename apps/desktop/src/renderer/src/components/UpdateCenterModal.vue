<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NModal, useMessage } from 'naive-ui'
import type { UpdateInstallMode } from '@inkcube/contract'
import { useUpdateStore } from '@/stores/update'
import { renderReleaseNotes } from '@/utils/release-notes'
import {
  formatUpdateBytes,
  formatUpdateDate,
  formatUpdateSpeed,
  updateAssetKindLabel,
  updatePhaseLabel,
  updatePlatformLabel,
} from '@/utils/update-format'

const store = useUpdateStore()
const message = useMessage()
const actionError = ref('')

const state = computed(() => store.state)
const phase = computed(() => store.phase)
const release = computed(() => store.release)
const progress = computed(() => store.progress)
const phaseLabel = computed(() => updatePhaseLabel(phase.value))
const notesHtml = computed(() => renderReleaseNotes(release.value?.notes ?? ''))
const canAutoUpdate = computed(() => store.canAutoUpdate)
const busy = computed(() => store.busy)
const closeLabel = computed(() => (phase.value === 'scheduled' ? '完成' : '稍后'))
const progressPercent = computed(() => {
  const value = progress.value?.percent ?? (phase.value === 'downloaded' ? 100 : 0)
  return Math.max(0, Math.min(100, Math.round(value)))
})
const summaryText = computed(() => {
  if (state.value?.message) return state.value.message
  switch (phase.value) {
    case 'idle':
      return '点击「重新检查」读取 GitHub Release 的最新版本与发布说明。'
    case 'checking':
      return '正在连接更新源并读取最新 Release 信息…'
    case 'available':
      return `发现 InkCube v${release.value?.version ?? ''}，查看下方版本说明后选择更新方式。`
    case 'not-available':
      return '当前安装的已是最新版本。'
    case 'unsupported':
      return '当前平台/环境不支持应用内自动更新，可打开发布页手动下载安装包。'
    case 'downloading':
      return '正在下载更新安装包，进度会实时同步到更新中心。'
    case 'downloaded':
      return '更新已下载完成，选择安装时机后即可应用更新。'
    case 'scheduled':
      return '更新已安排安装。'
    case 'error':
      return '无法读取更新信息，请检查网络后重试。'
  }
})
const supportNotice = computed(() => {
  if (!state.value || phase.value === 'idle' || phase.value === 'checking') return ''
  if (phase.value === 'unsupported') {
    return state.value.supportMessage ?? state.value.message ?? '当前环境不支持自动更新'
  }
  if (phase.value === 'error') return ''
  if (state.value.supportMessage && !canAutoUpdate.value) return state.value.supportMessage
  return ''
})
const releaseNotice = computed(() => {
  if (phase.value === 'error') return ''
  if (phase.value === 'downloaded' && busy.value) {
    return '当前仍有生成/夜航任务在运行；为避免中断写作事务，建议选择「退出时安装」。'
  }
  if (phase.value === 'available' && canAutoUpdate.value) {
    return '将从官方 Release 下载对应平台安装包；下载完成后仍需确认安装时机，不会在后台静默重启。'
  }
  return ''
})

watch(
  () => [store.modalOpen, phase.value] as const,
  ([open]) => {
    if (open) {
      actionError.value = ''
      void store.refresh()
    }
  },
)

async function openReleasePage(): Promise<void> {
  try {
    await window.ink?.app.openReleasePage()
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : String(error)
  }
}

function onNotesClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  const link = target?.closest<HTMLElement>('a[data-release-link]')
  if (!link) return
  event.preventDefault()
  void openReleasePage()
}

async function recheck(): Promise<void> {
  actionError.value = ''
  try {
    await store.check()
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : String(error)
  }
}

async function download(): Promise<void> {
  actionError.value = ''
  try {
    await store.download()
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : String(error)
  }
}

async function install(mode: UpdateInstallMode): Promise<void> {
  actionError.value = ''
  try {
    await store.install(mode)
    if (mode === 'quit') message.info('将在退出 InkCube 时安装更新')
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : String(error)
  }
}
</script>

<template>
  <n-modal
    :show="store.modalOpen"
    preset="card"
    class="update-center-modal"
    :bordered="false"
    :segmented="false"
    @update:show="(value: boolean) => !value && store.close()"
  >
    <template #header>
      <div class="update-modal-head">
        <div class="update-modal-mark" aria-hidden="true"><span>墨</span></div>
        <div class="update-modal-title">
          <p class="eyebrow">InkCube · Application Update</p>
          <h2>更新中心</h2>
        </div>
        <span class="update-modal-version mono"> 当前 v{{ state?.currentVersion || '—' }} </span>
      </div>
    </template>

    <div class="update-center-body">
      <div class="update-hero" :data-phase="phase">
        <div class="update-version-track">
          <div class="update-version-node">
            <span class="update-node-label">当前版本</span>
            <strong class="mono">v{{ state?.currentVersion || '—' }}</strong>
            <small>{{ updatePlatformLabel(state?.platform) }}</small>
          </div>
          <div class="update-version-bridge" aria-hidden="true">
            <i />
            <span>→</span>
            <i />
          </div>
          <div
            class="update-version-node is-latest"
            :class="{
              'is-available':
                phase === 'available' ||
                phase === 'downloading' ||
                phase === 'downloaded' ||
                phase === 'scheduled',
            }"
          >
            <span class="update-node-label">最新版本</span>
            <strong class="mono">
              {{ release ? `v${release.version}` : phase === 'checking' ? '检查中…' : '—' }}
            </strong>
            <small>{{
              release?.publishedAt ? formatUpdateDate(release.publishedAt) : '等待检查'
            }}</small>
          </div>
        </div>
        <div class="update-hero-copy">
          <div class="update-hero-title-row">
            <div>
              <p class="eyebrow">Release Channel · Stable</p>
              <h3>{{ release?.name || 'InkCube 应用更新' }}</h3>
            </div>
            <span class="update-phase-pill" :data-phase="phase">{{ phaseLabel }}</span>
          </div>
          <p class="update-summary">{{ summaryText }}</p>
          <div v-if="release" class="update-meta-row">
            <span class="update-meta-chip mono">{{ release.tag }}</span>
            <span class="update-meta-chip">{{ formatUpdateDate(release.publishedAt) }}</span>
            <span class="update-meta-chip">{{ release.assets.length }} 个发布资产</span>
            <span v-if="canAutoUpdate" class="update-meta-chip is-ok">支持应用内更新</span>
            <span v-else class="update-meta-chip is-warn">手动下载安装包</span>
          </div>
        </div>
      </div>

      <div v-if="supportNotice" class="update-banner is-info">
        <strong>平台说明</strong>
        <span>{{ supportNotice }}</span>
      </div>
      <div v-if="phase === 'error' && state?.message" class="update-banner is-danger">
        <strong>检查失败</strong>
        <span>{{ state.message }}</span>
      </div>
      <div v-if="releaseNotice" class="update-banner" :class="busy ? 'is-warning' : 'is-info'">
        <strong>{{ busy && phase === 'downloaded' ? '任务运行中' : '更新提示' }}</strong>
        <span>{{ releaseNotice }}</span>
      </div>

      <div
        v-if="phase === 'downloading' || phase === 'downloaded'"
        class="update-progress-panel"
        :class="{ 'is-complete': phase === 'downloaded' }"
      >
        <div class="update-progress-head">
          <div>
            <p class="eyebrow">Download</p>
            <strong>{{
              phase === 'downloaded' ? '更新包已下载完成' : '正在下载更新安装包'
            }}</strong>
          </div>
          <span class="update-progress-percent mono">{{ progressPercent }}%</span>
        </div>
        <div
          class="update-progress-track"
          role="progressbar"
          :aria-valuenow="progressPercent"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div class="update-progress-fill" :style="{ width: `${progressPercent}%` }" />
        </div>
        <div class="update-progress-meta">
          <span
            >{{ formatUpdateBytes(progress?.transferredBytes) }} /
            {{ formatUpdateBytes(progress?.totalBytes) }}</span
          >
          <span>{{ formatUpdateSpeed(progress?.bytesPerSecond) }}</span>
        </div>
      </div>

      <div class="update-content-grid">
        <article class="update-release-pane">
          <div class="update-pane-head">
            <div>
              <p class="eyebrow">Release Notes</p>
              <h4>版本说明</h4>
            </div>
            <span class="ink-muted">Markdown / HTML · 安全渲染</span>
          </div>
          <div
            v-if="notesHtml"
            class="release-notes"
            data-testid="release-notes"
            @click="onNotesClick"
            v-html="notesHtml"
          />
          <div v-else class="update-notes-empty">
            <strong>暂无发布说明</strong>
            <span>此 Release 未附带可渲染的发布说明，可打开发布页查看完整发布信息。</span>
          </div>
        </article>

        <aside class="update-info-pane">
          <div class="update-info-card">
            <p class="eyebrow">Release</p>
            <h4>发布信息</h4>
            <dl class="update-fact-list">
              <div>
                <dt>目标版本</dt>
                <dd class="mono">{{ release ? `v${release.version}` : '—' }}</dd>
              </div>
              <div>
                <dt>标签</dt>
                <dd class="mono">{{ release?.tag || '—' }}</dd>
              </div>
              <div>
                <dt>发布时间</dt>
                <dd>{{ formatUpdateDate(release?.publishedAt) }}</dd>
              </div>
              <div>
                <dt>当前版本</dt>
                <dd class="mono">v{{ state?.currentVersion || '—' }}</dd>
              </div>
              <div>
                <dt>更新方式</dt>
                <dd>{{ canAutoUpdate ? '应用内下载安装' : '打开发布页下载' }}</dd>
              </div>
              <div>
                <dt>检查时间</dt>
                <dd>{{ formatUpdateDate(state?.checkedAt) }}</dd>
              </div>
            </dl>
          </div>

          <div v-if="release?.assets.length" class="update-info-card update-assets-card">
            <div class="update-pane-head">
              <h4>发布资产</h4>
              <span class="ink-muted">{{ release.assets.length }}</span>
            </div>
            <ul class="update-asset-list">
              <li v-for="asset in release.assets" :key="asset.name">
                <span class="update-asset-kind" :data-kind="asset.kind">{{
                  updateAssetKindLabel(asset.kind)
                }}</span>
                <span class="update-asset-name mono">{{ asset.name }}</span>
                <em>{{ formatUpdateBytes(asset.sizeBytes) }}</em>
              </li>
            </ul>
          </div>

          <div class="update-info-card update-about-card">
            <p class="eyebrow">About</p>
            <h4>关于更新</h4>
            <p class="ink-muted">
              只请求官方 GitHub Release 元数据；自动安装包来自官方 Release
              资产与更新元数据。下载前不会改动当前版本，仍在运行的写作任务也不会被静默中断。
            </p>
          </div>
        </aside>
      </div>
    </div>

    <template #footer>
      <div class="update-modal-footer">
        <div class="update-footer-left">
          <n-button
            secondary
            size="small"
            :loading="store.checking"
            :disabled="phase === 'downloading' || phase === 'downloaded' || phase === 'scheduled'"
            @click="recheck"
          >
            重新检查
          </n-button>
          <n-button quaternary size="small" @click="openReleasePage">打开发布页</n-button>
        </div>
        <div class="update-footer-right">
          <span v-if="actionError" class="update-action-error" role="alert">{{ actionError }}</span>
          <n-button @click="store.close()">{{ closeLabel }}</n-button>
          <n-button v-if="phase === 'available' && canAutoUpdate" type="primary" @click="download">
            下载更新
          </n-button>
          <template v-else-if="phase === 'downloaded'">
            <n-button secondary @click="install('quit')">退出时安装</n-button>
            <n-button type="primary" :disabled="busy" @click="install('now')">
              立即重启安装
            </n-button>
          </template>
          <n-button
            v-else-if="phase === 'available' && !canAutoUpdate"
            type="primary"
            @click="openReleasePage"
          >
            打开发布页下载
          </n-button>
        </div>
      </div>
    </template>
  </n-modal>
</template>
