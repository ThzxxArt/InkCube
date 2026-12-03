<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { NButton, NSwitch, NTag, useMessage } from 'naive-ui'
import type { PluginSummary } from '@inkcube/contract'

const message = useMessage()

const fallback: PluginSummary[] = [
  {
    id: 'ink-plugin-gatepack-webnovel',
    name: '网文门控包',
    version: '0.1.0',
    kinds: ['gate', 'rulepack'],
    enabled: true,
    status: 'active',
    permissions: { fs: { read: [], write: [] }, net: [] },
  },
  {
    id: 'ink-plugin-agent-continuity',
    name: '连续性审计',
    version: '0.1.0',
    kinds: ['agent'],
    enabled: true,
    status: 'active',
    permissions: { llm: { budget: { maxCallsPerChapter: 1 } } },
  },
  {
    id: 'ink-plugin-style-cold-suspense',
    name: '冷硬悬疑风格包',
    version: '0.1.0',
    kinds: ['rulepack', 'theme'],
    enabled: true,
    status: 'active',
    permissions: {},
  },
]

const plugins = ref<PluginSummary[]>([])

async function load(): Promise<void> {
  if (typeof window !== 'undefined' && window.ink) {
    plugins.value = await window.ink.plugins.list()
  } else {
    plugins.value = fallback
  }
}

async function toggle(plugin: PluginSummary): Promise<void> {
  if (typeof window !== 'undefined' && window.ink) {
    await window.ink.plugins.toggle(plugin.id)
    await load()
  } else {
    plugin.enabled = !plugin.enabled
  }
}

async function install(): Promise<void> {
  if (!window.ink) return
  try {
    plugins.value = await window.ink.plugins.install()
    message.success('插件已安装')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

function permissionsText(plugin: PluginSummary): string {
  const text = JSON.stringify(plugin.permissions)
  return text === '{}' ? '无额外权限' : text
}

onMounted(() => {
  void load()
})
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Plugins</p>
        <h1>插件台</h1>
        <p class="ink-muted">8 类贡献点 / 10 个 kind；禁用即移除 UI 贡献点，不刷新整页。</p>
      </div>
      <div class="page-actions"><n-button type="primary" @click="install">安装插件</n-button></div>
    </header>

    <div class="plugin-grid">
      <article v-for="plugin in plugins" :key="plugin.id" class="panel plugin-card">
        <div class="panel-head">
          <div>
            <h2>{{ plugin.name }}</h2>
            <p class="mono ink-muted">{{ plugin.id }} · v{{ plugin.version }}</p>
          </div>
          <n-tag
            size="small"
            :bordered="false"
            :type="
              plugin.status === 'active'
                ? 'success'
                : plugin.status === 'failed'
                  ? 'error'
                  : 'default'
            "
          >
            {{ plugin.status }}
          </n-tag>
        </div>
        <div class="entity-chip-row">
          <span v-for="kind in plugin.kinds" :key="kind" class="ink-chip">{{ kind }}</span>
          <span v-if="plugin.source" class="ink-chip">{{ plugin.source }}</span>
        </div>
        <p class="mono permission-line">{{ permissionsText(plugin) }}</p>
        <div class="plugin-actions">
          <n-switch :value="plugin.enabled" @update:value="() => void toggle(plugin)" />
          <n-button size="tiny" secondary>查看日志</n-button>
          <n-button size="tiny" secondary>权限详情</n-button>
        </div>
      </article>
    </div>
  </section>
</template>
