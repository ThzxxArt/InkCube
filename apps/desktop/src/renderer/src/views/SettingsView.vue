<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import { NButton, NInput, NInputNumber, NSelect, NSwitch, NTag, useMessage } from 'naive-ui'
import {
  DEFAULT_PLUGIN_REGISTRY_SOURCE,
  type AppInfo,
  type AppSettings,
  type DataMaintenanceResult,
  type ProjectDetail,
  type ProjectMeta,
  type ThemeMode,
} from '@inkcube/contract'
import AppUpdatePanel from '@/components/AppUpdatePanel.vue'
import ModelSettingsPanel from '@/components/ModelSettingsPanel.vue'
import PluginSlot from '@/components/PluginSlot.vue'
import { useProjectStore } from '@/stores/project'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'

const message = useMessage()
const ui = useUiStore()
const settingsStore = useSettingsStore()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id)
const appInfo = ref<AppInfo | null>(null)
const saving = ref(false)
const loading = ref(true)
const loaded = ref(false)
const loadError = ref('')
const loadedProjectId = ref<string | null>(null)
const projectLoading = ref(false)
const projectLoadError = ref('')
const projectReady = computed(() => !projectId.value || loadedProjectId.value === projectId.value)
const checkpointEnabled = ref(true)
const checkpointEvery = ref(10)
const maintenance = ref<DataMaintenanceResult | null>(null)
const maintaining = ref(false)
const modelPanel = ref<{ load: () => Promise<boolean>; save: () => Promise<boolean> } | null>(null)
const modelSummary = ref({ provider: 'deepseek', drafter: 'deepseek-flash' })
const projectMeta = ref<ProjectMeta | null>(null)
const hasProjectMeta = computed(() => {
  const meta = projectMeta.value
  if (!meta) return false
  return Boolean(
    meta.author ||
    meta.premise ||
    meta.sellingPoint ||
    meta.targetAudience ||
    meta.pov ||
    meta.mainline ||
    meta.rhythm ||
    meta.updateCadence ||
    meta.notes ||
    meta.tags.length ||
    meta.referenceWorks.length ||
    meta.forbidden.length,
  )
})
const DEFAULT_PROJECT_SETTINGS = {
  budgetYuan: 30,
  minScore: 120,
  totalChapters: 120,
  wordsMin: 2600,
  wordsMax: 3400,
}
const projectSettings = ref({ ...DEFAULT_PROJECT_SETTINGS })
const settingsSections = [
  {
    id: 'settings-model',
    label: '模型与密钥',
    hint: 'Provider / 认证 / 容错 / 目录',
  },
  {
    id: 'settings-project',
    label: '项目与预算',
    hint: '字数 / 门槛 / 成本 / G-C',
  },
  {
    id: 'settings-appearance',
    label: '外观与扩展',
    hint: '主题 / 字号 / 插件 / 快捷键',
  },
  {
    id: 'settings-data',
    label: '数据与诊断',
    hint: '备份 / 导出 / 诊断包',
  },
] as const
const activeSection = ref<(typeof settingsSections)[number]['id']>('settings-model')

function scrollToSection(id: (typeof settingsSections)[number]['id']): void {
  activeSection.value = id
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
const appSettings = ref<AppSettings>({
  theme: 'dark',
  fontScale: 100,
  reducedMotion: false,
  language: 'zh-CN',
  autoSave: true,
  pluginRegistryUrl: DEFAULT_PLUGIN_REGISTRY_SOURCE,
  autoCheckUpdates: true,
  devMode: false,
  backupRetention: 5,
  chapterBudgetCents: 1500,
  dayBudgetCents: 8000,
  nightBudgetCents: 800,
  budgetAction: 'pause',
  backupDirectory: '',
  logLevel: 'warn',
  autoReviseRounds: 2,
  unattendedMode: false,
})

const themeOptions = [
  { label: '暗色', value: 'dark' },
  { label: '亮色', value: 'light' },
  { label: '跟随系统', value: 'system' },
]
const languageOptions = [
  { label: '简体中文', value: 'zh-CN' },
  { label: 'English（骨架）', value: 'en-US' },
]
const budgetActionOptions = [
  { label: '挂起（硬停）', value: 'pause' },
  { label: '提醒（允许 10% 缓冲后硬停）', value: 'warn' },
]
const logLevelOptions = [
  { label: 'debug', value: 'debug' },
  { label: 'info', value: 'info' },
  { label: 'warn', value: 'warn' },
  { label: 'error', value: 'error' },
]
let projectLoadToken = 0
async function loadProject(): Promise<boolean> {
  const id = projectId.value
  const token = ++projectLoadToken
  loadedProjectId.value = null
  projectLoadError.value = ''
  if (!window.ink || !id) {
    projectLoading.value = false
    return true
  }
  projectLoading.value = true
  try {
    const [detail, checkpoint] = await Promise.all([
      window.ink.project.detail(id),
      window.ink.checkpoint.settings(id),
    ])
    if (token !== projectLoadToken || projectId.value !== id) return true
    applyProjectDetail(detail)
    checkpointEnabled.value = checkpoint.enabled
    checkpointEvery.value = checkpoint.every
    loadedProjectId.value = id
    return true
  } catch (error) {
    if (token === projectLoadToken && projectId.value === id) {
      const text = error instanceof Error ? error.message : String(error)
      projectLoadError.value = `项目设置加载失败：${text}`
      message.error(text)
      return false
    }
    return true
  } finally {
    if (token === projectLoadToken && projectId.value === id) projectLoading.value = false
  }
}

function resetProjectForm(): void {
  projectMeta.value = null
  projectSettings.value = { ...DEFAULT_PROJECT_SETTINGS }
  checkpointEnabled.value = true
  checkpointEvery.value = 10
}

function applyProjectDetail(detail: ProjectDetail): void {
  projectMeta.value = detail.meta ?? null
  projectSettings.value.budgetYuan = detail.budgetCents / 100
  projectSettings.value.minScore = detail.minScore
  projectSettings.value.totalChapters = detail.totalChapters
  projectSettings.value.wordsMin = detail.wordsMin
  projectSettings.value.wordsMax = detail.wordsMax
}

let lastStoreSettings: AppSettings = { ...settingsStore.appSettings }
let syncingStore = false

async function loadSettings(): Promise<boolean> {
  try {
    await settingsStore.load()
    Object.assign(appSettings.value, settingsStore.appSettings)
    lastStoreSettings = { ...settingsStore.appSettings }
    ui.applySettings(settingsStore.appSettings)
    return true
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
    return false
  }
}

async function save(): Promise<void> {
  if (!window.ink || saving.value) return
  if (!loaded.value) {
    message.warning(loadError.value || '设置仍在加载，请稍候再保存')
    return
  }
  const targetProject = projectId.value
  if (targetProject && (projectLoading.value || loadedProjectId.value !== targetProject)) {
    message.warning(projectLoadError.value || '项目设置仍在加载，请稍候再保存')
    return
  }
  // 快照当前表单：保存期间切项目/继续编辑时，旧项目写入的仍是用户当时看到的值。
  const targetProjectSettings = { ...projectSettings.value }
  const targetCheckpoint = {
    enabled: checkpointEnabled.value,
    every: checkpointEvery.value,
  }
  const targetAppSettings = { ...appSettings.value }
  saving.value = true
  try {
    const modelSaved = await modelPanel.value?.save()
    if (modelSaved === false) return
    if (targetProject) {
      await window.ink.checkpoint.saveSettings(targetProject, targetCheckpoint)
      await window.ink.project.update(targetProject, {
        budgetCents: Math.round(targetProjectSettings.budgetYuan * 100),
        minScore: targetProjectSettings.minScore,
        totalChapters: targetProjectSettings.totalChapters,
        wordsMin: targetProjectSettings.wordsMin,
        wordsMax: targetProjectSettings.wordsMax,
      })
      if (projectId.value === targetProject) await projectStore.refresh()
    }
    const saved = await settingsStore.save(targetAppSettings)
    Object.assign(appSettings.value, saved)
    lastStoreSettings = { ...saved }
    ui.applySettings(saved)
    window.dispatchEvent(new CustomEvent('inkcube:plugins-changed'))
    message.success('设置已保存')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}

async function backup(): Promise<void> {
  if (!window.ink || !projectId.value) {
    message.warning('请先打开一个项目')
    return
  }
  try {
    const path = await window.ink.data.backup(projectId.value)
    message.success(`已备份：${path}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function maintainDatabase(): Promise<void> {
  if (!window.ink || !projectId.value || maintaining.value) return
  maintaining.value = true
  try {
    maintenance.value = await window.ink.data.maintain(projectId.value)
    message[maintenance.value.integrity === 'ok' ? 'success' : 'warning'](
      maintenance.value.integrity === 'ok'
        ? `数据库完整，已压缩至 ${(maintenance.value.sizeBytes / 1024).toFixed(0)} KB`
        : `完整性检查返回 ${maintenance.value.integrity}`,
    )
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    maintaining.value = false
  }
}

async function pickBackupDirectory(): Promise<void> {
  const selected = await window.ink?.fs.pickDirectory()
  if (selected) appSettings.value.backupDirectory = selected
}

async function openDataDirectory(): Promise<void> {
  try {
    await window.ink?.data.openDirectory()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function exportAll(): Promise<void> {
  try {
    const path = await window.ink?.data.exportAll()
    if (path) message.success(`全部数据：${path}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function diagnostic(): Promise<void> {
  try {
    const path = await window.ink?.data.diagnostic(projectId.value)
    if (path) message.success(`诊断包：${path}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function loadAll(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    appInfo.value = (await window.ink?.app.info()) ?? null
    const [modelOk, projectOk, settingsOk] = await Promise.all([
      modelPanel.value ? modelPanel.value.load() : Promise.resolve(true),
      loadProject(),
      loadSettings(),
    ])
    if (modelOk && projectOk && settingsOk) {
      loaded.value = true
    } else {
      loaded.value = false
      loadError.value = '部分设置加载失败；请检查模型配置或项目状态后重试'
    }
  } catch (error) {
    loaded.value = false
    loadError.value = error instanceof Error ? error.message : String(error)
    message.error(loadError.value)
  } finally {
    loading.value = false
  }
}

onMounted(loadAll)

function onModelSummary(summary: { provider: string; drafter: string }): void {
  modelSummary.value = { provider: summary.provider, drafter: summary.drafter }
}

watch(projectId, () => {
  resetProjectForm()
  void loadProject()
})

watch(
  appSettings,
  (value) => {
    ui.applySettings(value)
    if (syncingStore) return
    // 设置页的即时预览同步到全局 store，稿件台等页面立即读取到 autoSave 等开关；
    // store 内部保留独立持久化基线，标题栏主题切换不会把未保存预览一起落盘。
    syncingStore = true
    Object.assign(settingsStore.appSettings, value)
    lastStoreSettings = { ...settingsStore.appSettings }
    syncingStore = false
  },
  { deep: true },
)

watch(
  () => settingsStore.appSettings,
  (next) => {
    if (syncingStore) return
    // 标题栏主题切换/保存成功等外部更新只覆盖真正变化的字段，不冲掉设置页其他未保存编辑。
    const patch: Partial<AppSettings> = {}
    for (const key of Object.keys(next) as Array<keyof AppSettings>) {
      if (next[key] !== lastStoreSettings[key]) {
        ;(patch as Record<string, unknown>)[key] = next[key]
      }
    }
    lastStoreSettings = { ...next }
    if (Object.keys(patch).length > 0) {
      Object.assign(appSettings.value, patch)
      ui.applySettings(appSettings.value)
    }
  },
  { deep: true },
)
</script>

<template>
  <section class="page settings-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Settings</p>
        <h1>设置</h1>
        <p class="ink-muted">模型、密钥、预算、外观、插件源、数据与诊断。</p>
      </div>
      <div class="page-actions">
        <n-button
          type="primary"
          :loading="saving || loading || projectLoading"
          :disabled="!loaded || loading || !projectReady"
          :title="
            !loaded
              ? loadError || '设置正在加载，请稍候'
              : !projectReady
                ? projectLoadError || '项目设置正在加载，请稍候'
                : ''
          "
          @click="save"
          >保存全部设置</n-button
        >
      </div>
    </header>
    <p v-if="loadError" class="panel-note settings-load-error">
      {{ loadError }}
      <n-button size="tiny" :loading="loading" @click="loadAll">重试</n-button>
    </p>

    <div class="settings-shell">
      <aside class="settings-nav panel">
        <div class="panel-head">
          <h2>设置分区</h2>
          <span class="ink-muted">{{ settingsSections.length }} 组</span>
        </div>
        <nav class="settings-nav-list" aria-label="设置分区">
          <button
            v-for="(section, index) in settingsSections"
            :key="section.id"
            type="button"
            class="settings-nav-item"
            :class="{ active: activeSection === section.id }"
            @click="scrollToSection(section.id)"
          >
            <span class="settings-nav-index">{{ String(index + 1).padStart(2, '0') }}</span>
            <span class="settings-nav-copy">
              <strong>{{ section.label }}</strong>
              <small>{{ section.hint }}</small>
            </span>
          </button>
        </nav>
        <div class="settings-nav-foot">
          <span class="ink-muted">当前项目</span>
          <strong>{{ projectStore.activeProject?.title ?? '未打开项目' }}</strong>
          <span class="ink-muted">{{ modelSummary.provider }} · {{ modelSummary.drafter }}</span>
        </div>
      </aside>

      <div class="settings-content">
        <section id="settings-model" class="settings-section">
          <header class="settings-section-head">
            <div>
              <p class="eyebrow">01 · Model</p>
              <h2>模型与密钥</h2>
              <p>连接、认证、角色、容错与能力目录分区管理；测试连接不会保存配置。</p>
            </div>
            <span class="ink-chip">修改后点右上角保存</span>
          </header>
          <ModelSettingsPanel ref="modelPanel" @summary="onModelSummary" />
        </section>

        <section id="settings-project" class="settings-section">
          <header class="settings-section-head">
            <div>
              <p class="eyebrow">02 · Project</p>
              <h2>项目与预算</h2>
              <p>当前项目的字数区间、质量门槛、成本守卫与 G-C 归档抽查。</p>
            </div>
          </header>
          <p v-if="projectLoadError" class="panel-note settings-load-error">
            {{ projectLoadError }}
            <n-button size="tiny" :loading="projectLoading" @click="loadProject">重试</n-button>
          </p>
          <p v-else-if="projectId && projectLoading" class="panel-note">正在加载当前项目设置…</p>
          <div class="settings-grid">
            <section class="panel">
              <div class="panel-head">
                <h2>项目预算与质量门槛</h2>
                <span class="ink-muted">当前项目</span>
              </div>
              <label class="field"
                ><span>单本预算（元）</span
                ><n-input-number
                  v-model:value="projectSettings.budgetYuan"
                  :min="1"
                  :step="5"
                  :disabled="!projectId || !projectReady"
              /></label>
              <label class="field"
                ><span>评分门槛</span
                ><n-input-number
                  v-model:value="projectSettings.minScore"
                  :min="90"
                  :max="140"
                  :disabled="!projectId || !projectReady"
              /></label>
              <label class="field"
                ><span>目标章数</span
                ><n-input-number
                  v-model:value="projectSettings.totalChapters"
                  :min="1"
                  :max="2000"
                  :disabled="!projectId || !projectReady"
              /></label>
              <label class="field">
                <span>单章字数区间</span>
                <div style="display: flex; gap: 8px">
                  <n-input-number
                    v-model:value="projectSettings.wordsMin"
                    :min="1"
                    :disabled="!projectId || !projectReady"
                  />
                  <n-input-number
                    v-model:value="projectSettings.wordsMax"
                    :min="2"
                    :disabled="!projectId || !projectReady"
                  />
                </div>
              </label>
              <p class="panel-note">预算耗尽立即挂起并保留断点，不降级质量继续生成。</p>
            </section>

            <section class="panel">
              <div class="panel-head">
                <h2>成本守卫</h2>
                <span class="ink-muted">项目 / 单章 / 日 / 夜航</span>
              </div>
              <label class="field">
                <span>单章预算（元）</span>
                <n-input-number
                  :value="appSettings.chapterBudgetCents / 100"
                  :min="0.01"
                  :step="1"
                  @update:value="
                    (value: number | null) =>
                      (appSettings.chapterBudgetCents = Math.max(1, Math.round((value ?? 0) * 100)))
                  "
                />
              </label>
              <label class="field">
                <span>每日预算（元）</span>
                <n-input-number
                  :value="appSettings.dayBudgetCents / 100"
                  :min="0.01"
                  :step="5"
                  @update:value="
                    (value: number | null) =>
                      (appSettings.dayBudgetCents = Math.max(1, Math.round((value ?? 0) * 100)))
                  "
                />
              </label>
              <label class="field">
                <span>夜航单夜上限（元）</span>
                <n-input-number
                  :value="appSettings.nightBudgetCents / 100"
                  :min="0.01"
                  :step="1"
                  @update:value="
                    (value: number | null) =>
                      (appSettings.nightBudgetCents = Math.max(1, Math.round((value ?? 0) * 100)))
                  "
                />
              </label>
              <label class="field">
                <span>超限策略</span>
                <n-select v-model:value="appSettings.budgetAction" :options="budgetActionOptions" />
              </label>
              <label class="field">
                <span>自动修订轮数</span>
                <n-input-number v-model:value="appSettings.autoReviseRounds" :min="0" :max="5" />
              </label>
              <div class="switch-row">
                <span>无人值守：自动通过 G-B / G-C 人工闸门</span>
                <n-switch v-model:value="appSettings.unattendedMode" />
              </div>
              <p class="panel-note">
                自动修订轮数 0–5，总尝试次数 = 轮数 + 1；人工 P5
                修订不设硬上限，轮数只用于显示与审计。
                无人值守会跳过蓝图确认与归档抽查，仅建议在受控自动化环境使用。
              </p>
              <p class="panel-note">
                每日预算按<strong>全部项目合计</strong>计算；多项目并行时会按当日实际花费复核。
                每次模型调用前按 prompt + 输出上限预估；项目预算永远硬停，单章/日/夜航按策略在 10%
                缓冲后硬停。
              </p>
            </section>

            <section class="panel">
              <div class="panel-head">
                <h2>归档闸门</h2>
                <span class="ink-muted">G-C</span>
              </div>
              <div class="switch-row">
                <span>每 N 章暂停抽查</span>
                <n-switch
                  v-model:value="checkpointEnabled"
                  :disabled="!projectId || !projectReady"
                />
              </div>
              <label class="field">
                <span>抽查间隔（章）</span>
                <n-input-number
                  v-model:value="checkpointEvery"
                  :min="1"
                  :max="100"
                  :disabled="!projectId || !projectReady"
                />
              </label>
              <p class="panel-note">归档后暂停；通过 G-C 后才能继续下一章，夜航同样在此暂停。</p>
            </section>

            <section v-if="projectMeta && hasProjectMeta" class="panel project-meta-panel">
              <div class="panel-head">
                <h2>创作档案</h2>
                <span class="ink-muted">{{ projectMeta.author || '未填写作者' }}</span>
              </div>
              <p v-if="projectMeta.premise" class="project-meta-premise">
                {{ projectMeta.premise }}
              </p>
              <div class="entity-chip-row">
                <span class="ink-chip">{{ projectMeta.targetAudience || '未定受众' }}</span>
                <span class="ink-chip">{{ projectMeta.pov || '未定视角' }}</span>
                <span class="ink-chip">{{ projectMeta.updateCadence || '未定节奏' }}</span>
                <span v-for="tag in projectMeta.tags" :key="tag" class="ink-chip">{{ tag }}</span>
              </div>
              <dl class="project-meta-list">
                <div v-if="projectMeta.mainline">
                  <dt>主线</dt>
                  <dd>{{ projectMeta.mainline }}</dd>
                </div>
                <div v-if="projectMeta.referenceWorks.length">
                  <dt>对标</dt>
                  <dd>{{ projectMeta.referenceWorks.join('、') }}</dd>
                </div>
                <div v-if="projectMeta.forbidden.length">
                  <dt>禁忌</dt>
                  <dd>{{ projectMeta.forbidden.join('、') }}</dd>
                </div>
                <div v-if="projectMeta.notes">
                  <dt>补充</dt>
                  <dd>{{ projectMeta.notes }}</dd>
                </div>
              </dl>
            </section>
          </div>
        </section>

        <section id="settings-appearance" class="settings-section">
          <header class="settings-section-head">
            <div>
              <p class="eyebrow">03 · Workspace</p>
              <h2>外观与扩展</h2>
              <p>主题、字号、插件源、开发模式与全局快捷键。</p>
            </div>
          </header>
          <div class="settings-grid">
            <section class="panel">
              <div class="panel-head"><h2>外观与语言</h2></div>
              <label class="field">
                <span>主题</span>
                <n-select
                  :value="appSettings.theme"
                  :options="themeOptions"
                  @update:value="(value: ThemeMode) => (appSettings.theme = value)"
                />
              </label>
              <label class="field"
                ><span>界面字号（{{ appSettings.fontScale }}%）</span
                ><n-input-number
                  v-model:value="appSettings.fontScale"
                  :min="90"
                  :max="140"
                  :step="5"
              /></label>
              <div class="switch-row">
                <span>减少动效</span>
                <n-switch v-model:value="appSettings.reducedMotion" />
              </div>
              <div class="switch-row">
                <span>正文自动保存</span>
                <n-switch v-model:value="appSettings.autoSave" />
              </div>
              <label class="field">
                <span>语言</span>
                <n-select v-model:value="appSettings.language" :options="languageOptions" />
              </label>
              <p class="panel-note">尊重 prefers-reduced-motion；错误码与规则码不翻译。</p>
            </section>

            <section class="panel">
              <div class="panel-head">
                <h2>插件源与开发模式</h2>
                <span class="ink-muted">可换镜像 / 本地开发目录</span>
              </div>
              <label class="field">
                <span>插件市场源</span>
                <n-input
                  v-model:value="appSettings.pluginRegistryUrl"
                  placeholder="github-topic:inkcube-plugin"
                />
              </label>
              <p class="panel-note">
                默认通过 GitHub topic
                <span class="mono">inkcube-plugin</span>
                发现 Release 资产；也可填 <span class="mono">off</span> 关闭在线市场，或填 https
                JSON 索引地址使用自建市场。
              </p>
              <div class="switch-row">
                <span>开发者模式（--unsafe-dev 等价）</span>
                <n-switch v-model:value="appSettings.devMode" />
              </div>
              <label class="field">
                <span>备份保留份数</span>
                <n-input-number v-model:value="appSettings.backupRetention" :min="1" :max="50" />
              </label>
              <label class="field">
                <span>自定义备份目录（留空使用项目 backups/）</span>
                <div style="display: flex; gap: 8px">
                  <n-input
                    v-model:value="appSettings.backupDirectory"
                    placeholder="留空则写入项目 backups/"
                  />
                  <n-button secondary @click="pickBackupDirectory">选择</n-button>
                  <n-button
                    v-if="appSettings.backupDirectory"
                    secondary
                    @click="appSettings.backupDirectory = ''"
                    >清除</n-button
                  >
                </div>
              </label>
              <label class="field">
                <span>日志级别</span>
                <n-select v-model:value="appSettings.logLevel" :options="logLevelOptions" />
              </label>
              <p class="panel-note">切换开发模式会重启插件运行时；示例插件仅开发模式装载。</p>
            </section>
          </div>
        </section>

        <section id="settings-data" class="settings-section">
          <header class="settings-section-head">
            <div>
              <p class="eyebrow">04 · Data</p>
              <h2>数据与诊断</h2>
              <p>备份、数据库维护、全量导出、应用更新、诊断包与运行环境信息。</p>
            </div>
          </header>
          <app-update-panel v-model:auto-check="appSettings.autoCheckUpdates" />
          <div class="settings-grid">
            <section class="panel">
              <div class="panel-head"><h2>数据</h2></div>
              <div class="page-actions wrap">
                <n-button secondary :disabled="!projectId" @click="backup">立即备份</n-button>
                <n-button
                  secondary
                  :disabled="!projectId"
                  :loading="maintaining"
                  @click="maintainDatabase"
                  >校验并压缩数据库</n-button
                >
                <n-button secondary @click="openDataDirectory">打开数据目录</n-button>
                <n-button secondary @click="exportAll">导出全部数据</n-button>
                <n-button secondary @click="diagnostic">生成诊断包</n-button>
              </div>
              <p v-if="maintenance" class="panel-note">
                integrity {{ maintenance.integrity }} · 外键 {{ maintenance.foreignKeys }} ·
                {{ maintenance.tables }} 表 · {{ (maintenance.sizeBytes / 1024).toFixed(0) }} KB ·
                {{ maintenance.durationMs }}ms
              </p>
              <p class="panel-note">项目即目录；删除进入 backups/deleted-*/，不直接销毁。</p>
              <p class="panel-note">
                关闭主窗口会隐藏到系统托盘，应用继续在后台运行；需要完全退出请使用托盘菜单“退出
                InkCube”。
              </p>
            </section>

            <section class="panel">
              <div class="panel-head">
                <h2>全局快捷键</h2>
                <span class="ink-muted">只读</span>
              </div>
              <table class="data-table">
                <tbody>
                  <tr>
                    <th>Ctrl / Cmd + K</th>
                    <td>命令面板与统一检索</td>
                  </tr>
                  <tr>
                    <th>Ctrl / Cmd + Enter</th>
                    <td>提交当前阶段</td>
                  </tr>
                  <tr>
                    <th>Ctrl / Cmd + Shift + R</th>
                    <td>打开当前章并运行 P4 评审</td>
                  </tr>
                  <tr>
                    <th>Ctrl / Cmd + .</th>
                    <td>开合全景抽屉</td>
                  </tr>
                  <tr>
                    <th>Ctrl / Cmd + Shift + T</th>
                    <td>打开轨迹台</td>
                  </tr>
                  <tr>
                    <th>Ctrl / Cmd + Alt + N</th>
                    <td>打开夜航控制台</td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section class="panel">
              <div class="panel-head">
                <h2>插件设置</h2>
                <span class="ink-muted">settings.section · 声明式只读</span>
              </div>
              <plugin-slot slot="settings.section" variant="cards" />
              <p class="panel-note">
                插件若声明配置 schema，可在插件台查看权限与配置默认值；本版不执行第三方表单代码。
              </p>
            </section>

            <section class="panel">
              <div class="panel-head"><h2>诊断</h2></div>
              <div class="entity-chip-row">
                <n-tag :bordered="false">InkCube {{ appInfo?.version ?? '—' }}</n-tag>
                <n-tag :bordered="false">Electron {{ appInfo?.electron ?? '—' }}</n-tag>
                <n-tag :bordered="false">Node {{ appInfo?.node ?? '—' }}</n-tag>
                <n-tag :bordered="false">rulepack {{ appInfo?.rulepackVersion ?? '—' }}</n-tag>
                <n-tag :bordered="false">schema v{{ appInfo?.migrationVersion ?? '—' }}</n-tag>
                <n-tag :bordered="false">log {{ appInfo?.logLevel ?? '—' }}</n-tag>
              </div>
              <p class="panel-note">
                诊断包脱敏：去掉密钥与绝对路径，保留 hash 与最近事件元数据，不含正文；附带最近 500
                行运行日志。
              </p>
              <p class="panel-note">
                运行日志写入数据目录 logs/inkcube.log（JSON Lines，2MB × 3
                轮转），设置保存后日志级别立即生效。
              </p>
            </section>
          </div>
        </section>
      </div>
    </div>
  </section>
</template>
