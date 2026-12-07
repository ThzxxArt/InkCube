<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { NButton, NModal, NSpin, NSwitch, NTag, useMessage } from 'naive-ui'
import type {
  MarketPlugin,
  PluginLifecycleEntry,
  PluginRegistryEntry,
  PluginRuntimeSnapshot,
  PluginSummary,
  PluginUiContribution,
} from '@inkcube/contract'
import { usePluginStore } from '@/stores/plugins'

const message = useMessage()
const pluginStore = usePluginStore()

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
const market = ref<MarketPlugin[]>([])
const marketLoading = ref(false)
const installing = ref<string | null>(null)
const uninstalling = ref<string | null>(null)
const detailPlugin = ref<PluginSummary | null>(null)
const showDetail = ref(false)
const showLogs = ref(false)
const logsPlugin = ref<PluginSummary | null>(null)
const logs = ref<PluginLifecycleEntry[]>([])
const logsLoading = ref(false)
const runtime = ref<PluginRuntimeSnapshot | null>(null)
const contributions = ref<PluginUiContribution[]>([])

async function load(): Promise<void> {
  if (typeof window !== 'undefined' && window.ink) {
    plugins.value = await window.ink.plugins.list()
    runtime.value = await window.ink.plugins.runtime()
    await pluginStore.refresh(true)
    contributions.value = pluginStore.contributions
  } else {
    plugins.value = fallback
  }
}

function notifyContributionsChanged(): void {
  window.dispatchEvent(new CustomEvent('inkcube:plugins-changed'))
}

function registryRows(): Array<{ label: string; rows: PluginRegistryEntry[] }> {
  const details = runtime.value?.details
  if (!details) return []
  return [
    { label: 'tools', rows: details.tools },
    { label: 'agents', rows: details.agents },
    { label: 'gates', rows: details.gates },
    { label: 'stages', rows: details.stages },
  ].filter((entry) => entry.rows.length > 0)
}

async function loadMarket(): Promise<void> {
  if (!window.ink) return
  marketLoading.value = true
  try {
    market.value = await window.ink.plugins.market()
  } catch {
    market.value = []
  } finally {
    marketLoading.value = false
  }
}

async function installMarket(entry: MarketPlugin): Promise<void> {
  if (!window.ink) return
  installing.value = entry.id
  try {
    plugins.value = await window.ink.plugins.installMarket(entry.id)
    message.success(`已安装 ${entry.name}`)
    await load()
    notifyContributionsChanged()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    installing.value = null
  }
}

function installed(id: string): boolean {
  return plugins.value.some((plugin) => plugin.id === id)
}

async function toggle(plugin: PluginSummary): Promise<void> {
  if (typeof window !== 'undefined' && window.ink) {
    try {
      await window.ink.plugins.toggle(plugin.id)
      await load()
      notifyContributionsChanged()
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } else {
    plugin.enabled = !plugin.enabled
  }
}

function exampleLocked(plugin: PluginSummary): boolean {
  return plugin.source === 'example' && runtime.value?.devMode !== true
}

async function install(): Promise<void> {
  if (!window.ink) return
  try {
    const before = new Set(plugins.value.map((plugin) => plugin.id))
    plugins.value = await window.ink.plugins.install()
    const added = plugins.value.some((plugin) => !before.has(plugin.id))
    message[added ? 'success' : 'info'](added ? '插件已安装' : '已取消安装')
    await load()
    if (added) notifyContributionsChanged()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

function permissionsText(plugin: PluginSummary): string {
  const text = JSON.stringify(plugin.permissions)
  return text === '{}' ? '无额外权限' : text
}

function openDetail(plugin: PluginSummary): void {
  detailPlugin.value = plugin
  showDetail.value = true
}

async function openLogs(plugin: PluginSummary): Promise<void> {
  if (!window.ink) return
  logsPlugin.value = plugin
  showLogs.value = true
  logsLoading.value = true
  try {
    logs.value = await window.ink.plugins.audit(plugin.id)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    logsLoading.value = false
  }
}

async function uninstall(plugin: PluginSummary): Promise<void> {
  if (!window.ink || uninstalling.value) return
  uninstalling.value = plugin.id
  try {
    plugins.value = await window.ink.plugins.uninstall(plugin.id)
    message.success(`已卸载 ${plugin.name}`)
    await load()
    notifyContributionsChanged()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    uninstalling.value = null
  }
}

onMounted(() => {
  void load()
  void loadMarket()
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

    <section v-if="runtime" class="panel plugin-runtime">
      <div class="panel-head">
        <div>
          <h2>插件运行时</h2>
          <span class="ink-muted">沙箱装载 · 贡献点注册表</span>
        </div>
        <n-tag size="small" :bordered="false" :type="runtime.devMode ? 'warning' : 'info'">
          {{ runtime.devMode ? '开发模式 · 热重载' : '生产模式' }}
        </n-tag>
      </div>
      <div class="entity-chip-row">
        <span class="ink-chip">tools {{ runtime.contributions.tools }}</span>
        <span class="ink-chip">agents {{ runtime.contributions.agents }}</span>
        <span class="ink-chip">gates {{ runtime.contributions.gates }}</span>
        <span class="ink-chip">stages {{ runtime.contributions.stages }}</span>
        <span class="ink-chip">ui {{ runtime.contributions.ui }}</span>
      </div>
      <div v-if="contributions.length" class="contribution-list">
        <div
          v-for="entry in contributions"
          :key="`${entry.pluginId}-${entry.id}`"
          class="contribution-row"
        >
          <span class="mono ink-chip">{{ entry.slot }}</span>
          <strong>{{ entry.title }}</strong>
          <span class="ink-muted">{{ entry.pluginId }}</span>
        </div>
      </div>
      <p v-else-if="runtime.contributions.ui > 0" class="panel-note">
        UI 贡献点在插件运行时中已注册，等待渲染侧挂载。
      </p>
      <div v-if="registryRows().length" class="registry-list">
        <div v-for="group in registryRows()" :key="group.label" class="registry-group">
          <span class="ink-chip">{{ group.label }}</span>
          <span
            v-for="entry in group.rows"
            :key="`${group.label}:${entry.id}:${entry.pluginId}`"
            class="ink-chip"
            :class="{ danger: entry.overrides?.length }"
            :title="
              entry.overrides?.length
                ? `${entry.pluginId} 覆盖了 ${entry.overrides.join('、')}`
                : entry.pluginId
            "
          >
            {{ entry.id }}
            <template v-if="entry.overrides?.length">
              · 覆盖 {{ entry.overrides.length }} 个</template
            >
          </span>
        </div>
      </div>
      <div v-if="runtime.plugins.length" class="runtime-list">
        <div v-for="info in runtime.plugins" :key="info.id" class="runtime-row">
          <span class="mono">{{ info.id }}</span>
          <n-tag
            size="small"
            :bordered="false"
            :type="
              info.status === 'active' ? 'success' : info.status === 'failed' ? 'error' : 'default'
            "
            >{{ info.status }}</n-tag
          >
          <span class="ink-muted">{{ info.error ?? '' }}</span>
        </div>
      </div>
      <p v-else class="panel-note">没有已装载的插件运行时；启用插件后会自动装载。</p>
    </section>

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
          <span v-if="plugin.shadowedCopies" class="ink-chip danger"
            >覆盖 {{ plugin.shadowedCopies }} 个同名副本</span
          >
          <span v-if="plugin.lastError" class="ink-chip danger">{{ plugin.lastError }}</span>
        </div>
        <p class="mono permission-line">{{ permissionsText(plugin) }}</p>
        <div class="plugin-actions">
          <n-switch
            :value="plugin.enabled"
            :disabled="exampleLocked(plugin)"
            :title="exampleLocked(plugin) ? '示例插件仅在开发模式装载；可在设置中开启开发模式' : ''"
            @update:value="() => void toggle(plugin)"
          />
          <n-button size="tiny" secondary @click="openLogs(plugin)">查看日志</n-button>
          <n-button size="tiny" secondary @click="openDetail(plugin)">权限详情</n-button>
          <n-button
            v-if="plugin.source === 'installed'"
            size="tiny"
            type="error"
            secondary
            :loading="uninstalling === plugin.id"
            @click="uninstall(plugin)"
            >卸载</n-button
          >
        </div>
      </article>
    </div>

    <section class="panel plugin-market">
      <div class="panel-head">
        <h2>插件市场</h2>
        <span class="ink-muted">远端索引不可达时回退到内置官方目录</span>
      </div>
      <div v-if="marketLoading" class="command-empty"><n-spin size="small" /> 加载市场…</div>
      <div v-else-if="market.length === 0" class="panel-note">
        市场索引暂不可用；可使用“安装插件”导入本地目录或 .inkpkg。
      </div>
      <div v-else class="plugin-grid">
        <article v-for="entry in market" :key="entry.id" class="plugin-card market-card">
          <div class="panel-head">
            <div>
              <h2>{{ entry.name }}</h2>
              <p class="mono ink-muted">{{ entry.id }} · v{{ entry.version }}</p>
            </div>
            <n-tag size="small" :bordered="false" type="info">{{ entry.source }}</n-tag>
          </div>
          <p class="ink-muted market-desc">{{ entry.description }}</p>
          <div class="entity-chip-row">
            <span v-for="kind in entry.kinds" :key="kind" class="ink-chip">{{ kind }}</span>
            <span v-if="entry.author" class="ink-chip">{{ entry.author }}</span>
          </div>
          <div class="plugin-actions">
            <n-button
              size="tiny"
              type="primary"
              :disabled="installed(entry.id)"
              :loading="installing === entry.id"
              @click="installMarket(entry)"
            >
              {{ installed(entry.id) ? '已安装' : '安装' }}
            </n-button>
          </div>
        </article>
      </div>
    </section>

    <n-modal
      v-model:show="showDetail"
      preset="card"
      title="插件详情"
      class="entity-modal"
      :bordered="false"
    >
      <template v-if="detailPlugin">
        <p class="ink-muted">
          {{ detailPlugin.id }} · v{{ detailPlugin.version }} ·
          {{ detailPlugin.source ?? 'unknown' }}
        </p>
        <p class="ink-muted">
          状态 {{ detailPlugin.status }} · {{ detailPlugin.enabled ? '启用' : '禁用' }} · 同名覆盖
          {{ detailPlugin.shadowedCopies ?? 0 }} 个
        </p>
        <p v-if="detailPlugin.lastError" class="panel-note" style="color: var(--ink-danger)">
          最近错误：{{ detailPlugin.lastError }}
        </p>
        <p class="mono ink-muted">{{ detailPlugin.path }}</p>
        <pre class="permission-json">{{ JSON.stringify(detailPlugin.permissions, null, 2) }}</pre>
      </template>
      <div class="page-actions wrap">
        <n-button @click="showDetail = false">关闭</n-button>
      </div>
    </n-modal>

    <n-modal
      v-model:show="showLogs"
      preset="card"
      title="插件生命周期日志"
      class="entity-modal"
      :bordered="false"
    >
      <p class="ink-muted">{{ logsPlugin?.name }} · 最近 200 条</p>
      <div v-if="logsLoading" class="command-empty"><n-spin size="small" /> 读取日志…</div>
      <div v-else-if="logs.length" class="audit-list">
        <div v-for="(entry, index) in logs" :key="`${entry.at}-${index}`" class="audit-row">
          <span class="mono">{{ entry.at.slice(0, 19).replace('T', ' ') }}</span>
          <strong>{{ entry.action }}</strong>
          <span class="ink-muted">{{ entry.detail ?? '' }}</span>
        </div>
      </div>
      <p v-else class="panel-note">暂无生命周期日志。</p>
      <div class="page-actions wrap">
        <n-button @click="showLogs = false">关闭</n-button>
      </div>
    </n-modal>
  </section>
</template>
