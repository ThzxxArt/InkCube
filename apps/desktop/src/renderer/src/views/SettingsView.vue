<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NButton, NInput, NInputNumber, NSelect, NSwitch, useMessage } from 'naive-ui'
import { useProjectStore } from '@/stores/project'
import { useUiStore } from '@/stores/ui'
import { useSettingsStore } from '@/stores/settings'

const message = useMessage()
const ui = useUiStore()
const settings = useSettingsStore()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id)
const apiKey = ref('')
const keyConfigured = ref(false)
const keyTail = ref<string | null>(null)
const checkpointEnabled = ref(true)
const checkpointEvery = ref(10)

const modelOptions = [
  { label: 'deepseek-v4-flash（低延迟）', value: 'deepseek-v4-flash' },
  { label: 'deepseek-v4-pro（高质量）', value: 'deepseek-v4-pro' },
]

async function refreshKey(): Promise<void> {
  if (!window.ink) return
  const status = await window.ink.secrets.status()
  keyConfigured.value = status.configured
  keyTail.value = status.tail
}

async function loadCheckpoint(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const settings = await window.ink.checkpoint.settings(projectId.value)
  checkpointEnabled.value = settings.enabled
  checkpointEvery.value = settings.every
}

async function save(): Promise<void> {
  if (window.ink && apiKey.value.trim()) {
    try {
      const status = await window.ink.secrets.save(apiKey.value)
      keyConfigured.value = status.configured
      keyTail.value = status.tail
      apiKey.value = ''
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
      return
    }
  }
  if (window.ink && projectId.value) {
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
  void refreshKey()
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
          <h2>模型</h2>
          <span class="ink-muted">能力以探测结果为准</span>
        </div>
        <label class="field"
          ><span>执笔模型</span
          ><n-select v-model:value="settings.drafterModel" :options="modelOptions"
        /></label>
        <label class="field"
          ><span>评审模型</span
          ><n-select v-model:value="settings.reviewerModel" :options="modelOptions"
        /></label>
        <p class="panel-note">模型 ID 不硬编码；首次启动探测上下文、输出上限与价格。</p>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>密钥</h2>
          <span class="ink-muted">只显示尾号</span>
        </div>
        <label class="field"
          ><span>DeepSeek API Key</span
          ><n-input
            v-model:value="apiKey"
            type="password"
            show-password-on="click"
            :placeholder="keyConfigured ? `已配置 · 尾号 ${keyTail}` : 'sk-...'"
        /></label>
        <p class="panel-note">存系统钥匙串；不落明文到项目目录、日志或轨迹。</p>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>预算</h2></div>
        <label class="field"
          ><span>单本预算（元）</span
          ><n-input-number v-model:value="settings.budget" :min="0" :step="5"
        /></label>
        <div class="switch-row">
          <span>夜航自动挂起</span><n-switch v-model:value="settings.nightRun" />
        </div>
        <div class="switch-row">
          <span>正文自动保存</span><n-switch v-model:value="settings.autoSave" />
        </div>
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
        <div class="switch-row">
          <span>暗色主题</span><n-switch :value="ui.isDark" @update:value="ui.toggleTheme()" />
        </div>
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
