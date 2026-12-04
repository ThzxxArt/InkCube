<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NButton, NInput, NInputNumber, NSelect, NSwitch, useMessage } from 'naive-ui'
import type { LlmProviderId, OpenCodeFamily } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'
import { useUiStore } from '@/stores/ui'
import { useSettingsStore } from '@/stores/settings'

const message = useMessage()
const ui = useUiStore()
const settingsStore = useSettingsStore()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id)
const apiKey = ref('')
const keyConfigured = ref(false)
const keyTail = ref<string | null>(null)
const checkpointEnabled = ref(true)
const checkpointEvery = ref(10)
const llmProvider = ref<LlmProviderId>('deepseek')
const llmBaseUrl = ref('https://api.deepseek.com')
const llmApiVersion = ref('2026-10-21')
const llmOpenaiMode = ref<'chat' | 'responses'>('chat')
const llmOpencodeFamily = ref<OpenCodeFamily>('openai')
const llmDrafter = ref('deepseek-v4-flash')
const llmReviewer = ref('deepseek-v4-pro')
const llmTesting = ref(false)
const llmTestMessage = ref('')
const budget = computed({
  get: () => settingsStore.budget,
  set: (value: number | null) => (settingsStore.budget = value ?? 0),
})
const nightRun = computed({
  get: () => settingsStore.nightRun,
  set: (value: boolean) => (settingsStore.nightRun = value),
})
const autoSave = computed({
  get: () => settingsStore.autoSave,
  set: (value: boolean) => (settingsStore.autoSave = value),
})
const isDark = computed({
  get: () => ui.isDark,
  set: () => ui.toggleTheme(),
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
const providerDefaults: Record<
  LlmProviderId,
  { baseUrl: string; models: { drafter: string; reviewer: string }; opencodeFamily: OpenCodeFamily }
> = {
  deepseek: {
    baseUrl: 'https://api.deepseek.com',
    models: { drafter: 'deepseek-v4-flash', reviewer: 'deepseek-v4-pro' },
    opencodeFamily: 'openai',
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    models: { drafter: 'gpt-6.1-sol', reviewer: 'gpt-6.1-sol' },
    opencodeFamily: 'openai',
  },
  anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    models: { drafter: 'claude-sonnet-5-5', reviewer: 'claude-opus-5-5' },
    opencodeFamily: 'anthropic',
  },
  opencode: {
    baseUrl: 'https://opencode.ai/inference/openai/v1',
    models: { drafter: 'kimi-k3', reviewer: 'claude-sonnet-5-5' },
    opencodeFamily: 'openai',
  },
}

function applyProviderDefaults(provider: LlmProviderId): void {
  const defaults = providerDefaults[provider]
  llmBaseUrl.value = defaults.baseUrl
  llmDrafter.value = defaults.models.drafter
  llmReviewer.value = defaults.models.reviewer
  llmOpencodeFamily.value = defaults.opencodeFamily
  llmTestMessage.value = ''
}

async function loadLlm(): Promise<void> {
  if (!window.ink) return
  const status = await window.ink.llm.status()
  llmProvider.value = status.provider
  llmBaseUrl.value = status.baseUrl
  llmApiVersion.value = status.apiVersion
  llmOpenaiMode.value = status.openaiMode
  llmOpencodeFamily.value = status.opencodeFamily
  llmDrafter.value = status.models.drafter
  llmReviewer.value = status.models.reviewer
  keyConfigured.value = status.configured
  keyTail.value = status.keyTail
}

async function testLlm(): Promise<void> {
  if (!window.ink || llmTesting.value) return
  llmTesting.value = true
  try {
    const result = await window.ink.llm.test()
    llmTestMessage.value = result.ok
      ? `连接成功 · ${result.models.length} 个模型`
      : `连接失败 · ${result.error ?? '未知错误'}`
    message[result.ok ? 'success' : 'error'](llmTestMessage.value)
  } finally {
    llmTesting.value = false
  }
}

async function loadCheckpoint(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const checkpointSettings = await window.ink.checkpoint.settings(projectId.value)
  checkpointEnabled.value = checkpointSettings.enabled
  checkpointEvery.value = checkpointSettings.every
}

async function save(): Promise<void> {
  if (!window.ink) return
  try {
    const status = await window.ink.llm.save({
      provider: llmProvider.value,
      baseUrl: llmBaseUrl.value.trim(),
      apiVersion: llmApiVersion.value.trim() || '2026-10-21',
      openaiMode: llmOpenaiMode.value,
      opencodeFamily: llmOpencodeFamily.value,
      models: { drafter: llmDrafter.value.trim(), reviewer: llmReviewer.value.trim() },
      apiKey: apiKey.value.trim() || undefined,
    })
    keyConfigured.value = status.configured
    keyTail.value = status.keyTail
    apiKey.value = ''
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
    return
  }
  if (projectId.value) {
    try {
      await window.ink.checkpoint.saveSettings(projectId.value, {
        enabled: checkpointEnabled.value,
        every: checkpointEvery.value,
      })
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
      return
    }
  }
  message.success('设置已保存')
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

async function openDataDirectory(): Promise<void> {
  if (!window.ink) return
  try {
    await window.ink.data.openDirectory()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function exportAll(): Promise<void> {
  if (!window.ink) return
  try {
    const path = await window.ink.data.exportAll()
    message.success(`全部数据：${path}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function diagnostic(): Promise<void> {
  if (!window.ink) return
  try {
    const path = await window.ink.data.diagnostic(projectId.value)
    message.success(`诊断包：${path}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

onMounted(() => {
  void loadLlm()
  void loadCheckpoint()
})

watch(projectId, () => {
  void loadCheckpoint()
})
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Settings</p>
        <h1>设置</h1>
        <p class="ink-muted">模型、密钥、预算、外观、数据与诊断。</p>
      </div>
      <div class="page-actions"><n-button type="primary" @click="save">保存</n-button></div>
    </header>

    <div class="settings-grid">
      <section class="panel">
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
        <label v-if="llmProvider === 'openai'" class="field">
          <span>OpenAI 模式</span>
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
          <n-input v-model:value="llmDrafter" placeholder="模型 ID" />
        </label>
        <label class="field">
          <span>评审模型</span>
          <n-input v-model:value="llmReviewer" placeholder="模型 ID" />
        </label>
        <p class="panel-note">
          兼容接口只依赖 Base URL 与模型 ID；Anthropic 新模型默认不发送 temperature。
        </p>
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
          <span v-if="llmTestMessage" class="ink-muted">{{ llmTestMessage }}</span>
        </div>
        <p class="panel-note">存系统钥匙串；不落明文到项目目录、日志或轨迹。</p>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>预算</h2></div>
        <label class="field"
          ><span>单本预算（元）</span><n-input-number v-model:value="budget" :min="0" :step="5"
        /></label>
        <div class="switch-row"><span>夜航自动挂起</span><n-switch v-model:value="nightRun" /></div>
        <div class="switch-row"><span>正文自动保存</span><n-switch v-model:value="autoSave" /></div>
        <p class="panel-note">预算耗尽立即挂起并保留断点，不降级质量继续生成。</p>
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

      <section class="panel">
        <div class="panel-head"><h2>外观</h2></div>
        <div class="switch-row"><span>暗色主题</span><n-switch v-model:value="isDark" /></div>
        <p class="panel-note">正文对比度 ≥ 7:1；尊重 prefers-reduced-motion。</p>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>数据</h2></div>
        <div class="page-actions wrap">
          <n-button secondary @click="backup">立即备份</n-button>
          <n-button secondary @click="openDataDirectory">打开数据目录</n-button>
          <n-button secondary @click="exportAll">导出全部数据</n-button>
          <n-button secondary @click="diagnostic">生成诊断包</n-button>
        </div>
        <p class="panel-note">项目即目录；删除进入 backups/deleted-&lt;ts&gt;/，不直接销毁。</p>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>诊断</h2></div>
        <p class="ink-muted">版本 0.1.0 · Electron 45.5.0 · Node 24.9+ · rulepack 1.0.0</p>
        <p class="panel-note">诊断包脱敏：去掉密钥与绝对路径，保留 hash。</p>
      </section>
    </div>
  </section>
</template>
