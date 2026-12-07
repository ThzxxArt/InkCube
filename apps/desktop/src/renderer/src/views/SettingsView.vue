<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import {
  NButton,
  NAutoComplete,
  NInput,
  NInputNumber,
  NSelect,
  NSwitch,
  NTag,
  useMessage,
} from 'naive-ui'
import type {
  AppInfo,
  AppSettings,
  DataMaintenanceResult,
  LlmProviderId,
  ModelCapabilitySnapshot,
  OpenCodeFamily,
  ProjectDetail,
  ThemeMode,
} from '@inkcube/contract'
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
const apiKey = ref('')
const keyConfigured = ref(false)
const keyTail = ref<string | null>(null)
const checkpointEnabled = ref(true)
const checkpointEvery = ref(10)
const llmProvider = ref<LlmProviderId>('deepseek')
const llmBaseUrl = ref('https://api.deepseek.com')
const llmModelsUrl = ref('')
const llmApiVersion = ref('2026-10-21')
const llmOpenaiMode = ref<'chat' | 'responses'>('chat')
const llmOpencodeFamily = ref<OpenCodeFamily>('openai')
const llmDrafter = ref('deepseek-flash')
const llmReviewer = ref('deepseek-v4-pro')
const llmMaxTokensField = ref<'auto' | 'max_tokens' | 'max_completion_tokens'>('auto')
const llmCustomDrafterLimit = ref(false)
const llmCustomReviewerLimit = ref(false)
const llmLimits = ref({
  drafter: { context: 1_048_576, maxOutput: 393_216 },
  reviewer: { context: 1_048_576, maxOutput: 393_216 },
})
const llmStream = ref(false)
const llmThinkingMode = ref<'auto' | 'off' | 'on' | 'adaptive'>('auto')
const llmReasoningEffort = ref<
  'default' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
>('default')
const llmThinkingBudget = ref<number | null>(null)
const llmThinkingDisplay = ref<'summarized' | 'omitted'>('summarized')
const llmTesting = ref(false)
const llmProbing = ref(false)
const llmTestMessage = ref('')
const maintenance = ref<DataMaintenanceResult | null>(null)
const maintaining = ref(false)
const capabilities = ref<ModelCapabilitySnapshot | null>(null)
const projectSettings = ref({
  budgetYuan: 30,
  minScore: 120,
  totalChapters: 120,
  wordsMin: 2600,
  wordsMax: 3400,
})
const settingsSections = [
  {
    id: 'settings-model',
    label: '模型与密钥',
    hint: 'Provider / 模型目录 / Key',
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
  pluginRegistryUrl: 'https://plugins.inkcube.app/index/v1.json',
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

const providerOptions: Array<{ label: string; value: LlmProviderId }> = [
  { label: 'DeepSeek', value: 'deepseek' },
  { label: 'OpenAI 兼容（Chat / Responses）', value: 'openai' },
  { label: 'Anthropic 兼容（Messages）', value: 'anthropic' },
  { label: 'OpenCode Inference', value: 'opencode' },
]
const openaiModeOptions = [
  { label: 'Chat Completions', value: 'chat' },
  { label: 'Responses', value: 'responses' },
]
const opencodeFamilyOptions = [
  { label: 'OpenAI Chat', value: 'openai' },
  { label: 'OpenAI Responses', value: 'openai-responses' },
  { label: 'Anthropic Messages', value: 'anthropic' },
]
const maxTokensFieldOptions = [
  { label: '自动（按接口族默认）', value: 'auto' },
  { label: 'max_tokens', value: 'max_tokens' },
  { label: 'max_completion_tokens', value: 'max_completion_tokens' },
]
const thinkingModeOptions = [
  { label: '自动（不传，使用提供商默认）', value: 'auto' },
  { label: '关闭思考', value: 'off' },
  { label: '开启思考', value: 'on' },
  { label: '自适应思考', value: 'adaptive' },
]
const reasoningEffortOptions = [
  { label: '默认（不传）', value: 'default' },
  { label: 'none', value: 'none' },
  { label: 'minimal', value: 'minimal' },
  { label: 'low', value: 'low' },
  { label: 'medium', value: 'medium' },
  { label: 'high', value: 'high' },
  { label: 'xhigh', value: 'xhigh' },
  { label: 'max', value: 'max' },
]
const thinkingDisplayOptions = [
  { label: '摘要（summarized）', value: 'summarized' },
  { label: '省略（omitted）', value: 'omitted' },
]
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
const providerDefaults: Record<
  LlmProviderId,
  {
    baseUrl: string
    models: { drafter: string; reviewer: string }
    opencodeFamily: OpenCodeFamily
    limits: {
      drafter: { context: number; maxOutput: number }
      reviewer: { context: number; maxOutput: number }
    }
  }
> = {
  deepseek: {
    baseUrl: 'https://api.deepseek.com',
    models: { drafter: 'deepseek-flash', reviewer: 'deepseek-v4-pro' },
    opencodeFamily: 'openai',
    limits: {
      drafter: { context: 1_048_576, maxOutput: 393_216 },
      reviewer: { context: 1_048_576, maxOutput: 393_216 },
    },
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    models: { drafter: 'gpt-6.1-sol', reviewer: 'gpt-6.1-sol' },
    opencodeFamily: 'openai',
    limits: {
      drafter: { context: 1_000_000, maxOutput: 128_000 },
      reviewer: { context: 1_000_000, maxOutput: 128_000 },
    },
  },
  anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    models: { drafter: 'claude-sonnet-5-5', reviewer: 'claude-opus-5-5' },
    opencodeFamily: 'anthropic',
    limits: {
      drafter: { context: 1_000_000, maxOutput: 128_000 },
      reviewer: { context: 1_000_000, maxOutput: 128_000 },
    },
  },
  opencode: {
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    models: { drafter: 'deepseek-v4.1-flash', reviewer: 'mimo-v2.6-pro' },
    opencodeFamily: 'openai',
    limits: {
      drafter: { context: 1_000_000, maxOutput: 128_000 },
      reviewer: { context: 1_000_000, maxOutput: 128_000 },
    },
  },
}

const modelOptions = computed(() => {
  const ids =
    capabilities.value?.models.map((model) => model.id) ?? capabilities.value?.available ?? []
  return [...new Set(ids)].map((id) => ({ label: id, value: id }))
})

/** null 表示能力未知，保留全部档位；数组表示当前两个角色实际可用的档位。 */
const availableEfforts = computed<string[] | null>(() => {
  const snapshot = capabilities.value
  if (!snapshot) return null
  const selected = [llmDrafter.value, llmReviewer.value]
    .map((id) => snapshot.models.find((model) => model.id === id))
    .filter((model): model is NonNullable<typeof model> => model !== undefined)
  if (!selected.length) return null
  const efforts = new Set<string>(['none'])
  for (const model of selected) {
    if (!model.supportsThinking) continue
    if (model.reasoningEfforts === undefined) return null
    for (const effort of model.reasoningEfforts) efforts.add(effort)
  }
  return [...efforts]
})

const effortOptions = computed(() =>
  reasoningEffortOptions.filter(
    (option) =>
      option.value === 'default' ||
      availableEfforts.value === null ||
      availableEfforts.value.includes(option.value),
  ),
)

const capabilityHint = computed(() => {
  const snapshot = capabilities.value
  if (!snapshot) return ''
  const describe = (id: string): string => {
    const model = snapshot.models.find((item) => item.id === id)
    if (!model) return `${id}：能力未知`
    if (!model.supportsThinking) return `${id}：不支持思考`
    if (model.reasoningEfforts === undefined) return `${id}：强度未知`
    if (!model.reasoningEfforts.length) return `${id}：仅开/关`
    return `${id}：${model.reasoningEfforts.join(' / ')}`
  }
  return `${describe(llmDrafter.value)}；${describe(llmReviewer.value)}`
})

watch([llmDrafter, llmReviewer, capabilities], () => {
  if (!effortOptions.value.some((option) => option.value === llmReasoningEffort.value)) {
    llmReasoningEffort.value = 'default'
  }
  fillLimitsFromCapabilities()
})

function capabilityLimits(
  role: 'drafter' | 'reviewer',
): { context: number; maxOutput: number } | null {
  const id = role === 'drafter' ? llmDrafter.value : llmReviewer.value
  const model = capabilities.value?.models.find((item) => item.id === id)
  return model ? { context: model.context, maxOutput: model.maxOutput } : null
}

function fillLimitsFromCapabilities(force = false): void {
  for (const role of ['drafter', 'reviewer'] as const) {
    const custom = role === 'drafter' ? llmCustomDrafterLimit : llmCustomReviewerLimit
    if (!force && custom.value) continue
    const limit = capabilityLimits(role)
    if (limit) llmLimits.value[role] = limit
  }
}

function applyProviderDefaults(provider: LlmProviderId): void {
  const defaults = providerDefaults[provider]
  llmBaseUrl.value = defaults.baseUrl
  llmModelsUrl.value = ''
  llmDrafter.value = defaults.models.drafter
  llmReviewer.value = defaults.models.reviewer
  llmOpencodeFamily.value = defaults.opencodeFamily
  llmMaxTokensField.value = 'auto'
  llmCustomDrafterLimit.value = false
  llmCustomReviewerLimit.value = false
  llmLimits.value = {
    drafter: { ...defaults.limits.drafter },
    reviewer: { ...defaults.limits.reviewer },
  }
  llmTestMessage.value = ''
}

async function loadLlm(): Promise<void> {
  if (!window.ink) return
  const status = await window.ink.llm.status()
  llmProvider.value = status.provider
  llmBaseUrl.value = status.baseUrl
  llmModelsUrl.value = status.modelsUrl ?? ''
  llmApiVersion.value = status.apiVersion
  llmOpenaiMode.value = status.openaiMode
  llmOpencodeFamily.value = status.opencodeFamily
  llmDrafter.value = status.models.drafter
  llmReviewer.value = status.models.reviewer
  llmMaxTokensField.value = status.maxTokensField ?? 'auto'
  llmCustomDrafterLimit.value = Boolean(status.limits?.drafter)
  llmCustomReviewerLimit.value = Boolean(status.limits?.reviewer)
  if (status.limits?.drafter) llmLimits.value.drafter = { ...status.limits.drafter }
  if (status.limits?.reviewer) llmLimits.value.reviewer = { ...status.limits.reviewer }
  llmStream.value = status.stream
  llmThinkingMode.value = status.thinking.mode
  llmReasoningEffort.value = status.thinking.effort
  llmThinkingBudget.value = status.thinking.budgetTokens
  llmThinkingDisplay.value = status.thinking.display
  keyConfigured.value = status.configured
  keyTail.value = status.keyTail
  capabilities.value = await window.ink.llm.capabilities()
  fillLimitsFromCapabilities()
}

async function probeLlm(): Promise<void> {
  if (!window.ink || llmProbing.value) return
  llmProbing.value = true
  try {
    await save()
    capabilities.value = await window.ink.llm.probe()
    fillLimitsFromCapabilities()
    message.success(`已刷新 ${capabilities.value.models.length} 个模型`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    llmProbing.value = false
  }
}

async function testLlm(): Promise<void> {
  if (!window.ink || llmTesting.value) return
  llmTesting.value = true
  try {
    await save()
    const result = await window.ink.llm.test()
    llmTestMessage.value = result.ok
      ? `连接成功 · ${result.models.length} 个模型 · 非流式/流式可用 · ${result.latencyMs ?? 0}ms`
      : `连接失败 · ${result.error ?? '未知错误'}`
    message[result.ok ? 'success' : 'error'](llmTestMessage.value)
  } catch (error) {
    llmTestMessage.value = `连接失败 · ${error instanceof Error ? error.message : String(error)}`
    message.error(llmTestMessage.value)
  } finally {
    llmTesting.value = false
  }
}

async function clearKey(): Promise<void> {
  if (!window.ink) return
  await window.ink.secrets.clear()
  keyConfigured.value = false
  keyTail.value = null
  apiKey.value = ''
  message.success('已清除系统钥匙串中的 API Key')
}

async function loadProject(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const [detail, checkpoint] = await Promise.all([
    window.ink.project.detail(projectId.value),
    window.ink.checkpoint.settings(projectId.value),
  ])
  applyProjectDetail(detail)
  checkpointEnabled.value = checkpoint.enabled
  checkpointEvery.value = checkpoint.every
}

function applyProjectDetail(detail: ProjectDetail): void {
  projectSettings.value.budgetYuan = detail.budgetCents / 100
  projectSettings.value.minScore = detail.minScore
  projectSettings.value.totalChapters = detail.totalChapters
  projectSettings.value.wordsMin = detail.wordsMin
  projectSettings.value.wordsMax = detail.wordsMax
}

async function loadSettings(): Promise<void> {
  await settingsStore.load()
  Object.assign(appSettings.value, settingsStore.appSettings)
  ui.applySettings(settingsStore.appSettings)
}

async function save(): Promise<void> {
  if (!window.ink || saving.value) return
  const limits = {
    drafter: llmCustomDrafterLimit.value
      ? {
          context: Number(llmLimits.value.drafter.context),
          maxOutput: Number(llmLimits.value.drafter.maxOutput),
        }
      : null,
    reviewer: llmCustomReviewerLimit.value
      ? {
          context: Number(llmLimits.value.reviewer.context),
          maxOutput: Number(llmLimits.value.reviewer.maxOutput),
        }
      : null,
  }
  for (const [role, limit] of Object.entries(limits)) {
    if (!limit) continue
    if (
      !Number.isInteger(limit.context) ||
      !Number.isInteger(limit.maxOutput) ||
      limit.context < 1 ||
      limit.maxOutput < 1 ||
      limit.maxOutput > limit.context
    ) {
      message.error(`${role === 'drafter' ? '执笔' : '评审'}模型：最大输出必须 ≤ 上下文`)
      return
    }
  }
  saving.value = true
  try {
    const status = await window.ink.llm.save({
      provider: llmProvider.value,
      baseUrl: llmBaseUrl.value.trim(),
      modelsUrl: llmModelsUrl.value.trim() || undefined,
      apiVersion: llmApiVersion.value.trim() || '2026-10-21',
      openaiMode: llmOpenaiMode.value,
      opencodeFamily: llmOpencodeFamily.value,
      models: { drafter: llmDrafter.value.trim(), reviewer: llmReviewer.value.trim() },
      maxTokensField: llmMaxTokensField.value,
      stream: llmStream.value,
      thinking: {
        mode: llmThinkingMode.value,
        effort: llmReasoningEffort.value,
        budgetTokens: llmThinkingBudget.value,
        display: llmThinkingDisplay.value,
      },
      limits,
      apiKey: apiKey.value.trim() || undefined,
    })
    keyConfigured.value = status.configured
    keyTail.value = status.keyTail
    apiKey.value = ''
    capabilities.value = await window.ink.llm.capabilities()
    fillLimitsFromCapabilities()
    if (projectId.value) {
      await window.ink.checkpoint.saveSettings(projectId.value, {
        enabled: checkpointEnabled.value,
        every: checkpointEvery.value,
      })
      await window.ink.project.update(projectId.value, {
        budgetCents: Math.round(projectSettings.value.budgetYuan * 100),
        minScore: projectSettings.value.minScore,
        totalChapters: projectSettings.value.totalChapters,
        wordsMin: projectSettings.value.wordsMin,
        wordsMax: projectSettings.value.wordsMax,
      })
      await projectStore.load()
    }
    const saved = await settingsStore.save({ ...appSettings.value })
    Object.assign(appSettings.value, saved)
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

onMounted(async () => {
  appInfo.value = (await window.ink?.app.info()) ?? null
  await Promise.all([loadLlm(), loadProject(), loadSettings()])
})

watch(projectId, () => {
  void loadProject()
})

watch(llmOpencodeFamily, (family) => {
  if (llmProvider.value !== 'opencode') return
  if (!llmBaseUrl.value.startsWith('https://opencode.ai/inference/')) return
  llmBaseUrl.value =
    family === 'anthropic'
      ? 'https://opencode.ai/inference/go/anthropic/v1'
      : 'https://opencode.ai/inference/go/openai/v1'
})

watch(
  appSettings,
  (value) => {
    ui.applySettings(value)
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
        <n-button type="primary" :loading="saving" @click="save">保存全部设置</n-button>
      </div>
    </header>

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
          <span class="ink-muted">{{ llmProvider }} · {{ llmDrafter }}</span>
        </div>
      </aside>

      <div class="settings-content">
        <section id="settings-model" class="settings-section">
          <header class="settings-section-head">
            <div>
              <p class="eyebrow">01 · Model</p>
              <h2>模型与密钥</h2>
              <p>连接 Provider、选择模型、限制上下文/输出，并安全管理 API Key。</p>
            </div>
            <span class="ink-chip">修改后点右上角保存</span>
          </header>
          <div class="settings-grid">
            <section class="panel settings-model-panel">
              <div class="panel-head">
                <h2>模型接入</h2>
                <span class="ink-muted">OpenAI / Anthropic / OpenCode 兼容</span>
              </div>
              <label class="field">
                <span>Provider</span>
                <n-select
                  :value="llmProvider"
                  :options="providerOptions"
                  @update:value="
                    (provider: LlmProviderId) => {
                      llmProvider = provider
                      applyProviderDefaults(provider)
                    }
                  "
                />
              </label>
              <label class="field">
                <span>Base URL</span>
                <n-input v-model:value="llmBaseUrl" placeholder="https://api.example.com/v1" />
              </label>
              <label class="field">
                <span>模型目录 URL（可选）</span>
                <n-input
                  v-model:value="llmModelsUrl"
                  placeholder="留空自动：Base URL/models，失败再回退根目录"
                />
              </label>
              <label v-if="llmProvider === 'openai' || llmProvider === 'deepseek'" class="field">
                <span>{{ llmProvider === 'deepseek' ? 'DeepSeek 接口族' : 'OpenAI 模式' }}</span>
                <n-select v-model:value="llmOpenaiMode" :options="openaiModeOptions" />
              </label>
              <label v-if="llmProvider === 'opencode'" class="field">
                <span>OpenCode 接口族</span>
                <n-select v-model:value="llmOpencodeFamily" :options="opencodeFamilyOptions" />
              </label>
              <label v-if="llmProvider === 'anthropic' || llmProvider === 'opencode'" class="field">
                <span>Anthropic-Version</span>
                <n-input v-model:value="llmApiVersion" placeholder="2026-10-21" />
              </label>
              <label class="field">
                <span>执笔模型</span>
                <n-auto-complete
                  v-model:value="llmDrafter"
                  :options="modelOptions"
                  placeholder="模型 ID（可输入或从目录选择）"
                />
              </label>
              <label class="field">
                <span>评审模型</span>
                <n-auto-complete
                  v-model:value="llmReviewer"
                  :options="modelOptions"
                  placeholder="模型 ID（可输入或从目录选择）"
                />
              </label>
              <label v-if="llmProvider === 'openai' && llmOpenaiMode === 'chat'" class="field">
                <span>OpenAI Chat 输出上限字段</span>
                <n-select v-model:value="llmMaxTokensField" :options="maxTokensFieldOptions" />
              </label>
              <div class="panel-head limit-head">
                <h2>上下文与输出上限</h2>
                <n-button size="small" secondary @click="fillLimitsFromCapabilities(true)"
                  >按目录填充</n-button
                >
              </div>
              <p class="panel-note">
                这里覆盖实时目录与本地模型表；关闭“自定义”时跟随目录。上下文用于任务书装配，
                最大输出同时限制每次请求的 `max_tokens` / `max_output_tokens`。
              </p>
              <div class="limit-block">
                <div class="switch-row">
                  <span
                    >执笔 · <span class="mono">{{ llmDrafter }}</span> · 自定义</span
                  >
                  <n-switch v-model:value="llmCustomDrafterLimit" />
                </div>
                <div class="limit-grid">
                  <label class="field">
                    <span>上下文</span>
                    <n-input-number
                      v-model:value="llmLimits.drafter.context"
                      :min="1"
                      :max="10000000"
                      :step="1024"
                      :disabled="!llmCustomDrafterLimit"
                    />
                  </label>
                  <label class="field">
                    <span>最大输出</span>
                    <n-input-number
                      v-model:value="llmLimits.drafter.maxOutput"
                      :min="1"
                      :max="10000000"
                      :step="256"
                      :disabled="!llmCustomDrafterLimit"
                    />
                  </label>
                </div>
              </div>
              <div class="limit-block">
                <div class="switch-row">
                  <span
                    >评审 · <span class="mono">{{ llmReviewer }}</span> · 自定义</span
                  >
                  <n-switch v-model:value="llmCustomReviewerLimit" />
                </div>
                <div class="limit-grid">
                  <label class="field">
                    <span>上下文</span>
                    <n-input-number
                      v-model:value="llmLimits.reviewer.context"
                      :min="1"
                      :max="10000000"
                      :step="1024"
                      :disabled="!llmCustomReviewerLimit"
                    />
                  </label>
                  <label class="field">
                    <span>最大输出</span>
                    <n-input-number
                      v-model:value="llmLimits.reviewer.maxOutput"
                      :min="1"
                      :max="10000000"
                      :step="256"
                      :disabled="!llmCustomReviewerLimit"
                    />
                  </label>
                </div>
              </div>
              <div class="switch-row">
                <span>流式响应（SSE，最终仍聚合为完整文本）</span>
                <n-switch v-model:value="llmStream" />
              </div>
              <label class="field">
                <span>思考模式</span>
                <n-select v-model:value="llmThinkingMode" :options="thinkingModeOptions" />
              </label>
              <label class="field">
                <span>推理强度 / reasoning effort</span>
                <n-select v-model:value="llmReasoningEffort" :options="effortOptions" />
              </label>
              <p v-if="capabilityHint" class="panel-note">{{ capabilityHint }}</p>
              <label v-if="llmThinkingMode === 'on'" class="field">
                <span>Anthropic 手动思考预算（token，留空则 adaptive）</span>
                <n-input-number
                  v-model:value="llmThinkingBudget"
                  :min="1024"
                  :step="1024"
                  clearable
                />
              </label>
              <label
                v-if="llmThinkingMode === 'on' || llmThinkingMode === 'adaptive'"
                class="field"
              >
                <span>Anthropic 思考展示</span>
                <n-select v-model:value="llmThinkingDisplay" :options="thinkingDisplayOptions" />
              </label>
              <p class="panel-note">
                自动 = 不发送思考字段。DeepSeek 默认开启思考；关闭时发送 thinking.disabled。OpenAI
                使用 reasoning_effort；Anthropic 使用 thinking +
                output_config.effort。不同模型支持的 effort 值不同，none/minimal
                可能被部分模型拒绝，部分 Claude 5.5 / Opus 5.5 也不接受 thinking.disabled。effort =
                default 时开启思考会发送 high（仅对支持 effort 的模型）；
                无推理分级的模型只发送开启/关闭。
              </p>
              <p class="panel-note">
                兼容接口只依赖 Base URL 与模型 ID；Anthropic 新模型默认不发送 temperature。 OpenAI
                Chat 若网关忽略 `max_completion_tokens`，请把输出上限字段改为 `max_tokens`。
                模型目录留空时先试 Base URL/models，404 后再回退父路径与根目录。
              </p>
              <div class="panel-head">
                <h2>模型能力表</h2>
                <n-button size="small" secondary :loading="llmProbing" @click="probeLlm"
                  >刷新模型目录</n-button
                >
              </div>
              <p class="ink-muted">
                来源 {{ capabilities?.source ?? '—' }} · 可用
                {{ capabilities?.models.length ?? 0 }} 个
                <span v-if="capabilities?.probedAt">
                  · {{ capabilities.probedAt.replace('T', ' ').slice(0, 19) }}</span
                >
              </p>
              <p class="panel-note">
                模型清单来自各 Provider 的实时
                `/models`；推理强度等能力只在接口返回元数据时实时更新，
                否则回退本地模型表。上下文与输出上限取“实时目录”和“本地模型表”的较小值。
                价格统一为人民币元 / 百万 tokens：DeepSeek
                使用官方高峰价（闲时减半），实时目录的美元价格按 1 USD = 7.2 CNY
                折算；没有价格元数据时回退本地表。
              </p>
              <div v-if="capabilities" class="entity-chip-row">
                <span v-for="(model, role) in capabilities.defaults" :key="role" class="ink-chip"
                  >{{ role }} → {{ model }}</span
                >
              </div>
              <div v-if="capabilities" class="model-table-wrap">
                <div class="model-table model-card-list">
                  <article v-for="model in capabilities.models" :key="model.id" class="model-card">
                    <div class="model-card-head">
                      <strong class="mono">{{ model.id }}</strong>
                      <span class="ink-muted"
                        >{{ model.context.toLocaleString() }} ctx ·
                        {{ model.maxOutput.toLocaleString() }} out</span
                      >
                    </div>
                    <p class="ink-muted">
                      tools {{ model.supportsTools ? '✓' : '×' }} · json
                      {{ model.supportsJson ? '✓' : '×' }} · thinking
                      {{ model.supportsThinking ? '✓' : '×' }}
                    </p>
                    <p class="mono ink-muted">
                      价格（元 / 百万 tok）入 {{ model.price.inputPerMTok }} / 出
                      {{ model.price.outputPerMTok }} / 命中 {{ model.price.cacheHitPerMTok }}
                    </p>
                    <p class="ink-muted">
                      推理强度：
                      {{
                        !model.supportsThinking
                          ? '不支持思考'
                          : model.reasoningEfforts === undefined
                            ? '未知（按提供商默认）'
                            : model.reasoningEfforts.length
                              ? model.reasoningEfforts.join(' / ')
                              : '仅开/关（无强度分级）'
                      }}
                    </p>
                  </article>
                </div>
              </div>
            </section>

            <section class="panel">
              <div class="panel-head">
                <h2>API Key</h2>
                <span class="ink-muted">只显示尾号</span>
              </div>
              <label class="field"
                ><span>Provider API Key</span
                ><n-input
                  v-model:value="apiKey"
                  type="password"
                  show-password-on="click"
                  :placeholder="keyConfigured ? `已配置 · 尾号 ${keyTail}` : 'sk-...'"
              /></label>
              <div class="page-actions wrap">
                <n-button secondary :loading="llmTesting" @click="testLlm">测试连接</n-button>
                <n-button v-if="keyConfigured" secondary type="error" @click="clearKey"
                  >清除 Key</n-button
                >
                <span v-if="llmTestMessage" class="ink-muted">{{ llmTestMessage }}</span>
              </div>
              <p class="panel-note">
                存系统钥匙串；不落明文到项目目录、日志或轨迹。测试连接会读取
                /models，并各发送一次最小非流式/流式补全（会计费）。
              </p>
            </section>
          </div>
        </section>

        <section id="settings-project" class="settings-section">
          <header class="settings-section-head">
            <div>
              <p class="eyebrow">02 · Project</p>
              <h2>项目与预算</h2>
              <p>当前项目的字数区间、质量门槛、成本守卫与 G-C 归档抽查。</p>
            </div>
          </header>
          <div class="settings-grid">
            <section class="panel">
              <div class="panel-head">
                <h2>项目预算与质量门槛</h2>
                <span class="ink-muted">当前项目</span>
              </div>
              <label class="field"
                ><span>单本预算（元）</span
                ><n-input-number v-model:value="projectSettings.budgetYuan" :min="1" :step="5"
              /></label>
              <label class="field"
                ><span>评分门槛</span
                ><n-input-number v-model:value="projectSettings.minScore" :min="90" :max="140"
              /></label>
              <label class="field"
                ><span>目标章数</span
                ><n-input-number v-model:value="projectSettings.totalChapters" :min="1" :max="2000"
              /></label>
              <label class="field">
                <span>单章字数区间</span>
                <div style="display: flex; gap: 8px">
                  <n-input-number v-model:value="projectSettings.wordsMin" :min="1" />
                  <n-input-number v-model:value="projectSettings.wordsMax" :min="2" />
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
                自动修订轮数 0–5，总尝试次数 = 轮数 + 1；人工 P5 修订仍保留 3
                轮硬上限。无人值守会跳过蓝图确认与归档抽查，仅建议在受控自动化环境使用。
              </p>
              <p class="panel-note">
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
                <n-switch v-model:value="checkpointEnabled" />
              </div>
              <label class="field">
                <span>抽查间隔（章）</span>
                <n-input-number v-model:value="checkpointEvery" :min="1" :max="100" />
              </label>
              <p class="panel-note">归档后暂停；通过 G-C 后才能继续下一章，夜航同样在此暂停。</p>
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
                <span>市场索引 URL</span>
                <n-input v-model:value="appSettings.pluginRegistryUrl" />
              </label>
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
              <p>备份、数据库维护、全量导出、诊断包与运行环境信息。</p>
            </div>
          </header>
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
                <n-tag :bordered="false" type="warning">rulepack 1.0.0</n-tag>
                <n-tag :bordered="false">schema v{{ appInfo?.migrationVersion ?? '—' }}</n-tag>
                <n-tag :bordered="false">log {{ appInfo?.logLevel ?? '—' }}</n-tag>
              </div>
              <p class="panel-note">
                诊断包脱敏：去掉密钥与绝对路径，保留 hash 与最近事件元数据，不含正文。
              </p>
            </section>
          </div>
        </section>
      </div>
    </div>
  </section>
</template>
