<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  NButton,
  NInput,
  NModal,
  NSpin,
  NSwitch,
  NTabPane,
  NTabs,
  NTag,
  useMessage,
} from 'naive-ui'
import {
  compareVersions,
  sameRepository,
  type MarketPlugin,
  type PluginLifecycleEntry,
  type PluginRegistryEntry,
  type PluginRuntimeSnapshot,
  type PluginSummary,
  type PluginUiContribution,
} from '@inkcube/contract'
import { useDataRefresh } from '@/composables/useDataRefresh'
import { usePluginStore } from '@/stores/plugins'
import { formatLocalDateTime } from '@/utils/time-format'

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
    description: '网文平台禁词提示、质量台合规列与逐章合规视图。',
    source: 'builtin',
    trust: { status: 'placeholder', checksum: 'sha256:dev-placeholder' },
  },
  {
    id: 'ink-plugin-agent-continuity',
    name: '连续性审计',
    version: '0.1.0',
    kinds: ['agent'],
    enabled: true,
    status: 'active',
    permissions: { llm: { budget: { maxCallsPerChapter: 1 } } },
    description: 'P6 连续性审计角色与稿件台审计入口。',
    source: 'builtin',
    trust: { status: 'placeholder', checksum: 'sha256:dev-placeholder' },
  },
  {
    id: 'ink-plugin-style-cold-suspense',
    name: '冷硬悬疑风格包',
    version: '0.1.0',
    kinds: ['rulepack', 'theme'],
    enabled: true,
    status: 'active',
    permissions: {},
    description: '冷硬悬疑题材的风格指标与“雾灯”主题令牌。',
    source: 'builtin',
    trust: { status: 'placeholder', checksum: 'sha256:dev-placeholder' },
  },
]

const plugins = ref<PluginSummary[]>([])
const market = ref<MarketPlugin[]>([])
const loadLoading = ref(false)
const loadError = ref('')
const marketLoading = ref(false)
const marketLoaded = ref(false)
const marketError = ref('')
const installing = ref<string | null>(null)
const uninstalling = ref<string | null>(null)
const reloading = ref<string | null>(null)
const detailPlugin = ref<PluginSummary | null>(null)
const showDetail = ref(false)
const showLogs = ref(false)
const logsPlugin = ref<PluginSummary | null>(null)
const logs = ref<PluginLifecycleEntry[]>([])
const logsLoading = ref(false)
const runtime = ref<PluginRuntimeSnapshot | null>(null)
const contributions = ref<PluginUiContribution[]>([])
const activeTab = ref<'installed' | 'market'>('installed')
const search = ref('')
const marketSearch = ref('')
const sourceFilter = ref<'all' | 'builtin' | 'installed' | 'example'>('all')
const marketCategory = ref('全部')
const marketOnlyAvailable = ref(false)
const appVersion = ref('')
const updatingAll = ref(false)

const sourceFilters = [
  { value: 'all', label: '全部' },
  { value: 'installed', label: '已安装' },
  { value: 'builtin', label: '内置' },
  { value: 'example', label: '示例' },
] as const

const activeCount = computed(
  () => plugins.value.filter((plugin) => plugin.status === 'active').length,
)
const failedCount = computed(
  () => plugins.value.filter((plugin) => plugin.status === 'failed').length,
)
const disabledCount = computed(
  () => plugins.value.filter((plugin) => plugin.status === 'disabled').length,
)
const shadowCount = computed(() =>
  plugins.value.reduce((sum, plugin) => sum + (plugin.shadowedCopies ?? 0), 0),
)
const updateCount = computed(
  () => market.value.filter((entry) => updateAvailable(entry) && !marketInstallIssue(entry)).length,
)
const installedPlugins = computed(() =>
  plugins.value.filter((plugin) => {
    if (sourceFilter.value !== 'all' && plugin.source !== sourceFilter.value) return false
    const query = search.value.trim().toLowerCase()
    if (!query) return true
    return [plugin.name, plugin.id, plugin.description ?? '', ...(plugin.tags ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(query)
  }),
)
const marketCategories = computed(() => {
  const categories = new Set<string>()
  for (const entry of market.value) {
    if (entry.category) categories.add(entry.category)
  }
  return ['全部', ...categories]
})
const filteredMarket = computed(() =>
  market.value.filter((entry) => {
    if (marketCategory.value !== '全部' && entry.category !== marketCategory.value) return false
    if (marketOnlyAvailable.value) {
      if (marketInstallIssue(entry)) return false
      if (installed(entry.id) && !updateAvailable(entry)) return false
    }
    const query = marketSearch.value.trim().toLowerCase()
    if (!query) return true
    return [entry.name, entry.id, entry.description, entry.author ?? '', ...(entry.tags ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(query)
  }),
)

let loadToken = 0
let logsToken = 0
let marketToken = 0

async function load(): Promise<void> {
  const token = ++loadToken
  if (typeof window !== 'undefined' && window.ink) {
    loadLoading.value = true
    loadError.value = ''
    try {
      const nextVersion = (await window.ink.app.info()).version
      const nextPlugins = await window.ink.plugins.list()
      const nextRuntime = await window.ink.plugins.runtime()
      await pluginStore.refresh(true)
      if (token !== loadToken) return
      appVersion.value = nextVersion
      plugins.value = nextPlugins
      runtime.value = nextRuntime
      // 插件并发装载时注册顺序可能变化；按 slot/plugin/id 固定排序，
      // 页面与视觉基线才不会因加载时序抖动。
      contributions.value = [...pluginStore.contributions].sort(
        (left, right) =>
          left.slot.localeCompare(right.slot) ||
          left.pluginId.localeCompare(right.pluginId) ||
          left.id.localeCompare(right.id),
      )
    } catch (error) {
      if (token === loadToken) {
        loadError.value = error instanceof Error ? error.message : String(error)
      }
    } finally {
      if (token === loadToken) loadLoading.value = false
    }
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
  const stable = (rows: PluginRegistryEntry[]): PluginRegistryEntry[] =>
    [...rows].sort(
      (left, right) =>
        left.pluginId.localeCompare(right.pluginId) ||
        left.id.localeCompare(right.id) ||
        left.title.localeCompare(right.title),
    )
  return [
    { label: 'tools', rows: stable(details.tools) },
    { label: 'agents', rows: stable(details.agents) },
    { label: 'gates', rows: stable(details.gates) },
    { label: 'stages', rows: stable(details.stages) },
  ].filter((entry) => entry.rows.length > 0)
}

async function loadMarket(force = false): Promise<void> {
  if (!window.ink) {
    marketLoaded.value = true
    return
  }
  const token = ++marketToken
  marketLoading.value = true
  marketError.value = ''
  try {
    const entries = await window.ink.plugins.market(force)
    if (token !== marketToken) return
    market.value = entries
  } catch (error) {
    if (token !== marketToken) return
    market.value = []
    marketError.value = error instanceof Error ? error.message : String(error)
  } finally {
    if (token === marketToken) {
      marketLoading.value = false
      marketLoaded.value = true
    }
  }
}

async function installMarket(entry: MarketPlugin): Promise<void> {
  try {
    await installMarketEntry(entry)
    await load()
    notifyContributionsChanged()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

function installedVersion(id: string): string | undefined {
  return plugins.value.find((plugin) => plugin.id === id)?.version
}

function installed(id: string): boolean {
  return installedVersion(id) !== undefined
}

function updateAvailable(entry: MarketPlugin): boolean {
  const current = installedVersion(entry.id)
  if (!current) return false
  try {
    return compareVersions(entry.version, current) > 0
  } catch {
    return false
  }
}

function pluginHasUpdate(plugin: PluginSummary): boolean {
  const entry = marketEntry(plugin.id)
  return entry ? updateAvailable(entry) : false
}

function marketEntry(id: string): MarketPlugin | undefined {
  const plugin = plugins.value.find((item) => item.id === id)
  return market.value.find(
    (item) =>
      item.id === id &&
      (!plugin?.repository ||
        !item.repository ||
        sameRepository(item.repository, plugin.repository)),
  )
}

function pluginUpdateLabel(plugin: PluginSummary): string {
  const entry = marketEntry(plugin.id)
  return entry && updateAvailable(entry) ? `更新到 v${entry.version}` : ''
}

function marketEntryVerified(entry: MarketPlugin): boolean {
  return entry.verified === true
}

function marketSourceLabel(entry: MarketPlugin): string {
  if (entry.source === 'github') return 'GitHub 社区'
  if (entry.source === 'remote') return '自定义索引'
  return '内置目录'
}

function marketSourceType(entry: MarketPlugin): 'success' | 'info' | 'default' {
  if (entry.source === 'github') return 'success'
  if (entry.source === 'remote') return 'info'
  return 'default'
}

function marketEntryIntegrity(entry: MarketPlugin): string {
  if (entry.localPath) return '随包内置'
  if (!entry.checksum || entry.checksum === 'sha256:dev-placeholder') return '缺少校验'
  return 'SHA256 已声明'
}

function isSecureDownload(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:') return true
    return (
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname)
    )
  } catch {
    return false
  }
}

function marketRepositoryConflict(entry: MarketPlugin): boolean {
  if (!entry.repository) return false
  const current = plugins.value.find((plugin) => plugin.id === entry.id)
  if (!current) return false
  return !current.repository || !sameRepository(current.repository, entry.repository)
}

function marketInstallIssue(entry: MarketPlugin): string {
  if (!entry.localPath && !entry.downloadUrl) return '缺少安装来源'
  if (marketRepositoryConflict(entry)) return '已安装版本来自另一个仓库，请先卸载'
  if (entry.source !== 'bundled' && !entry.localPath) {
    if (!entry.downloadUrl || !isSecureDownload(entry.downloadUrl)) {
      return '远端插件必须使用 HTTPS 下载'
    }
    if (!entry.checksum || entry.checksum === 'sha256:dev-placeholder') {
      return '远端插件缺少 SHA256 校验，已禁止安装'
    }
  }
  return ''
}

function marketActionLabel(entry: MarketPlugin): string {
  if (marketInstallIssue(entry)) return '不可安装'
  if (!installed(entry.id)) return '安装'
  if (updateAvailable(entry)) return `更新到 v${entry.version}`
  return '已安装'
}

function marketActionDisabled(entry: MarketPlugin): boolean {
  if (marketInstallIssue(entry)) return true
  return installed(entry.id) && !updateAvailable(entry)
}

async function installMarketEntry(entry: MarketPlugin): Promise<void> {
  if (!window.ink) return
  const updating = installed(entry.id) && updateAvailable(entry)
  installing.value = entry.id
  try {
    plugins.value = await window.ink.plugins.installMarket(entry.id)
    message.success(updating ? `已更新 ${entry.name}` : `已安装 ${entry.name}`)
  } finally {
    installing.value = null
  }
}

async function installUpdate(plugin: PluginSummary): Promise<void> {
  const entry = marketEntry(plugin.id)
  if (!entry || !updateAvailable(entry) || marketInstallIssue(entry)) return
  try {
    await installMarketEntry(entry)
    await load()
    notifyContributionsChanged()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function updateAll(): Promise<void> {
  if (!window.ink || updatingAll.value) return
  const targets = market.value.filter(
    (entry) => updateAvailable(entry) && !marketInstallIssue(entry),
  )
  if (targets.length === 0) return
  updatingAll.value = true
  let updated = 0
  const failures: string[] = []
  try {
    for (const entry of targets) {
      try {
        await installMarketEntry(entry)
        updated += 1
      } catch (error) {
        failures.push(`${entry.name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    await load()
    notifyContributionsChanged()
    if (failures.length === 0) message.success(`已更新 ${updated} 个插件`)
    else message.warning(`更新 ${updated} 个；失败 ${failures.length} 个：${failures.join('；')}`)
  } finally {
    updatingAll.value = false
  }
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

async function reload(plugin: PluginSummary): Promise<void> {
  if (!window.ink || reloading.value) return
  reloading.value = plugin.id
  try {
    plugins.value = await window.ink.plugins.reload(plugin.id)
    message.success(`已重载 ${plugin.name}`)
    await load()
    notifyContributionsChanged()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    reloading.value = null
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

function sourceLabel(source?: PluginSummary['source']): string {
  if (source === 'installed') return '用户安装'
  if (source === 'example') return '开发示例'
  return '随包内置'
}

function statusLabel(status: PluginSummary['status']): string {
  if (status === 'active') return '运行中'
  if (status === 'failed') return '装载失败'
  return '已禁用'
}

function statusType(status: PluginSummary['status']): 'success' | 'error' | 'default' {
  if (status === 'active') return 'success'
  if (status === 'failed') return 'error'
  return 'default'
}

function trustLabel(plugin: PluginSummary): string {
  const status = plugin.trust?.status
  if (status === 'verified') return '校验通过'
  if (status === 'placeholder') return '开发校验'
  if (status === 'invalid') return '校验失败'
  return '未校验'
}

function trustType(plugin: PluginSummary): 'success' | 'warning' | 'error' | 'default' {
  const status = plugin.trust?.status
  if (status === 'verified') return 'success'
  if (status === 'placeholder') return 'warning'
  if (status === 'invalid') return 'error'
  return 'default'
}

interface PermissionRow {
  key: string
  label: string
  risk: '读取' | '写入' | '网络' | '模型' | '界面' | '密钥'
}

function permissionRows(input: { permissions: Record<string, unknown> }): PermissionRow[] {
  const permissions = input.permissions as {
    fs?: { read?: unknown[]; write?: unknown[] }
    net?: unknown[]
    db?: { read?: unknown[]; write?: unknown[] }
    llm?: { budget?: { maxCallsPerChapter?: number } }
    ui?: { slots?: unknown[] }
    secrets?: unknown[]
  }
  const rows: PermissionRow[] = []
  for (const path of permissions.fs?.read ?? []) {
    rows.push({ key: `fs.read:${String(path)}`, label: `读取 ${String(path)}`, risk: '读取' })
  }
  for (const path of permissions.fs?.write ?? []) {
    rows.push({ key: `fs.write:${String(path)}`, label: `写入 ${String(path)}`, risk: '写入' })
  }
  for (const host of permissions.net ?? []) {
    rows.push({ key: `net:${String(host)}`, label: `访问 ${String(host)}`, risk: '网络' })
  }
  for (const table of permissions.db?.read ?? []) {
    rows.push({ key: `db.read:${String(table)}`, label: `读取表 ${String(table)}`, risk: '读取' })
  }
  for (const table of permissions.db?.write ?? []) {
    rows.push({ key: `db.write:${String(table)}`, label: `写入表 ${String(table)}`, risk: '写入' })
  }
  if (permissions.llm) {
    const budget = permissions.llm.budget?.maxCallsPerChapter
    rows.push({
      key: 'llm',
      label: budget ? `调用模型（每章 ≤ ${budget} 次）` : '调用模型',
      risk: '模型',
    })
  }
  for (const slot of permissions.ui?.slots ?? []) {
    rows.push({ key: `ui:${String(slot)}`, label: `界面插槽 ${String(slot)}`, risk: '界面' })
  }
  for (const ref of permissions.secrets ?? []) {
    rows.push({ key: `secrets:${String(ref)}`, label: `密钥 ${String(ref)}`, risk: '密钥' })
  }
  return rows
}

function permissionSummary(input: { permissions: Record<string, unknown> }): string {
  const rows = permissionRows(input)
  if (rows.length === 0) return '无额外权限'
  return [...new Set(rows.map((row) => row.risk))].join(' / ')
}

function pluginContributions(plugin: PluginSummary): string[] {
  const details = runtime.value?.details
  const rows: string[] = []
  const groups: Array<[string, PluginRegistryEntry[]]> = [
    ['tool', details?.tools ?? []],
    ['agent', details?.agents ?? []],
    ['gate', details?.gates ?? []],
    ['stage', details?.stages ?? []],
  ]
  for (const [kind, entries] of groups) {
    for (const entry of entries) {
      if (entry.pluginId === plugin.id) rows.push(`${kind} · ${entry.id}`)
    }
  }
  for (const entry of contributions.value) {
    if (entry.pluginId === plugin.id) rows.push(`ui · ${entry.slot} · ${entry.id}`)
  }
  return rows
}

function openDetail(plugin: PluginSummary): void {
  detailPlugin.value = plugin
  showDetail.value = true
}

async function openLogs(plugin: PluginSummary): Promise<void> {
  if (!window.ink) return
  const targetId = plugin.id
  const token = ++logsToken
  logsPlugin.value = plugin
  showLogs.value = true
  logsLoading.value = true
  logs.value = []
  try {
    const entries = await window.ink.plugins.audit(targetId)
    if (token !== logsToken || logsPlugin.value?.id !== targetId) return
    logs.value = entries
  } catch (error) {
    if (token === logsToken && logsPlugin.value?.id === targetId) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === logsToken) logsLoading.value = false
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

// 插件崩溃、启停或热重载由主进程广播；插件台不能停留在旧状态。
useDataRefresh(['plugins'], load, 120)
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Plugins</p>
        <h1>插件台</h1>
        <p class="ink-muted">
          8 类贡献点 / 10 个 kind；禁用即移除 UI 贡献点。升级、重载与权限变更都在这里完成。
        </p>
      </div>
      <div class="page-actions"><n-button type="primary" @click="install">安装插件</n-button></div>
    </header>

    <section class="plugin-summary" aria-label="插件健康摘要">
      <article class="plugin-summary-item">
        <span>运行中</span>
        <strong>{{ activeCount }}</strong>
        <em>共 {{ plugins.length }} 个</em>
      </article>
      <article class="plugin-summary-item" :class="{ warn: failedCount > 0 }">
        <span>装载失败</span>
        <strong>{{ failedCount }}</strong>
        <em>{{ failedCount ? '可在卡片中重载' : '无异常' }}</em>
      </article>
      <article class="plugin-summary-item">
        <span>已禁用</span>
        <strong>{{ disabledCount }}</strong>
        <em>入口与贡献点下线</em>
      </article>
      <article class="plugin-summary-item" :class="{ warn: shadowCount > 0 }">
        <span>同名副本</span>
        <strong>{{ shadowCount }}</strong>
        <em>{{ shadowCount ? '同名覆盖或旧版本残留' : '无阴影副本' }}</em>
      </article>
      <article class="plugin-summary-item">
        <span>市场更新</span>
        <strong>{{ updateCount }}</strong>
        <em>{{ updateCount ? '有可用更新' : '已是最新' }}</em>
      </article>
    </section>

    <section v-if="runtime" class="panel plugin-runtime">
      <div class="panel-head">
        <div>
          <h2>插件运行时</h2>
          <span class="ink-muted">沙箱装载 · 贡献点注册表 · 覆盖回退</span>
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
          <span class="ink-muted">{{ info.version }} · {{ info.error ?? '运行正常' }}</span>
        </div>
      </div>
      <p v-else class="panel-note">没有已装载的插件运行时；启用插件后会自动装载。</p>
    </section>

    <n-tabs v-model:value="activeTab" type="line" animated class="plugin-tabs">
      <n-tab-pane name="installed" tab="已安装">
        <p v-if="loadError" class="panel-note settings-load-error" role="alert">
          插件列表加载失败：{{ loadError }}
          <n-button size="tiny" :loading="loadLoading" @click="load">重试</n-button>
        </p>
        <div class="plugin-toolbar">
          <n-input
            v-model:value="search"
            size="small"
            clearable
            placeholder="搜索名称、id、标签或说明"
            class="plugin-search"
          />
          <div class="plugin-filter-row">
            <button
              v-for="item in sourceFilters"
              :key="item.value"
              type="button"
              class="plugin-filter-chip"
              :class="{ active: sourceFilter === item.value }"
              @click="sourceFilter = item.value"
            >
              {{ item.label }}
            </button>
          </div>
          <span class="ink-muted"
            >{{ installedPlugins.length }} / {{ plugins.length
            }}<template v-if="appVersion"> · InkCube v{{ appVersion }}</template></span
          >
        </div>

        <div v-if="loadLoading && plugins.length === 0" class="command-empty">
          <n-spin size="small" /> 加载已安装插件…
        </div>
        <div v-else-if="loadError && plugins.length === 0" class="panel-note">
          插件列表加载失败，请点击上方“重试”。
        </div>
        <div v-else-if="installedPlugins.length" class="plugin-grid">
          <article
            v-for="plugin in installedPlugins"
            :key="plugin.id"
            class="panel plugin-card"
            :class="{ failed: plugin.status === 'failed' }"
          >
            <div class="panel-head">
              <div>
                <h2>{{ plugin.name }}</h2>
                <p class="mono ink-muted">{{ plugin.id }} · v{{ plugin.version }}</p>
              </div>
              <n-tag size="small" :bordered="false" :type="statusType(plugin.status)">
                {{ statusLabel(plugin.status) }}
              </n-tag>
            </div>
            <p v-if="plugin.description" class="plugin-description">{{ plugin.description }}</p>
            <div class="entity-chip-row">
              <span v-for="kind in plugin.kinds" :key="kind" class="ink-chip">{{ kind }}</span>
              <span class="ink-chip">{{ sourceLabel(plugin.source) }}</span>
              <span v-if="plugin.category" class="ink-chip">{{ plugin.category }}</span>
              <span v-if="plugin.shadowedCopies" class="ink-chip danger"
                >覆盖 {{ plugin.shadowedCopies }} 个同名副本</span
              >
              <span v-if="pluginHasUpdate(plugin)" class="ink-chip warn">市场有更新</span>
            </div>
            <div class="plugin-trust-row">
              <n-tag size="tiny" :bordered="false" :type="trustType(plugin)">
                {{ trustLabel(plugin) }}
              </n-tag>
              <span v-if="plugin.author" class="ink-muted">{{ plugin.author }}</span>
              <span v-if="plugin.lastError" class="ink-danger">{{ plugin.lastError }}</span>
            </div>
            <p class="mono permission-line">{{ permissionsText(plugin) }}</p>
            <div class="plugin-actions">
              <n-switch
                :value="plugin.enabled"
                :disabled="exampleLocked(plugin)"
                :title="
                  exampleLocked(plugin) ? '示例插件仅在开发模式装载；可在设置中开启开发模式' : ''
                "
                @update:value="() => void toggle(plugin)"
              />
              <n-button
                size="tiny"
                secondary
                :loading="reloading === plugin.id"
                :disabled="!plugin.enabled"
                @click="reload(plugin)"
                >重载</n-button
              >
              <n-button size="tiny" secondary @click="openLogs(plugin)">查看日志</n-button>
              <n-button size="tiny" secondary @click="openDetail(plugin)">权限详情</n-button>
              <n-button
                v-if="pluginHasUpdate(plugin)"
                size="tiny"
                type="warning"
                secondary
                :loading="installing === plugin.id"
                @click="installUpdate(plugin)"
                >{{ pluginUpdateLabel(plugin) }}</n-button
              >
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
        <p v-else class="panel-note">没有匹配的插件；清空搜索或切换来源筛选。</p>
      </n-tab-pane>

      <n-tab-pane name="market" tab="插件市场">
        <div class="plugin-toolbar">
          <n-input
            v-model:value="marketSearch"
            size="small"
            clearable
            placeholder="搜索市场插件、作者或标签"
            class="plugin-search"
          />
          <div class="plugin-filter-row">
            <button
              v-for="category in marketCategories"
              :key="category"
              type="button"
              class="plugin-filter-chip"
              :class="{ active: marketCategory === category }"
              @click="marketCategory = category"
            >
              {{ category }}
            </button>
          </div>
          <label class="plugin-toggle-label">
            <n-switch v-model:value="marketOnlyAvailable" size="small" />
            仅看可安装 / 可更新
          </label>
          <n-button size="tiny" secondary :loading="marketLoading" @click="loadMarket(true)"
            >刷新市场</n-button
          >
          <n-button
            v-if="updateCount > 0"
            size="tiny"
            type="warning"
            secondary
            :loading="updatingAll"
            @click="updateAll"
            >更新全部（{{ updateCount }}）</n-button
          >
        </div>

        <div v-if="marketError" class="panel-note settings-load-error" role="alert">
          插件市场加载失败：{{ marketError }}
          <n-button size="tiny" :loading="marketLoading" @click="loadMarket(true)">重试</n-button>
        </div>
        <div v-else-if="marketLoading && !marketLoaded" class="command-empty">
          <n-spin size="small" /> 加载市场…
        </div>
        <div v-else-if="filteredMarket.length === 0" class="panel-note">
          没有匹配的市场条目。默认通过 GitHub topic
          <span class="mono">inkcube-plugin</span>
          发现插件；也可清空搜索，或使用“安装插件”导入本地目录 / .inkpkg。
        </div>
        <div v-else class="plugin-grid">
          <article
            v-for="entry in filteredMarket"
            :key="entry.id"
            class="plugin-card market-card"
            :class="{ featured: entry.featured }"
          >
            <div class="panel-head">
              <div>
                <h2>
                  {{ entry.name }}
                  <span v-if="entry.featured" class="featured-mark">精选</span>
                </h2>
                <p class="mono ink-muted">{{ entry.id }} · v{{ entry.version }}</p>
              </div>
              <n-tag size="small" :bordered="false" :type="marketSourceType(entry)">
                {{ marketSourceLabel(entry) }}
              </n-tag>
            </div>
            <p class="ink-muted market-desc">{{ entry.description }}</p>
            <div class="entity-chip-row">
              <span v-for="kind in entry.kinds" :key="kind" class="ink-chip">{{ kind }}</span>
              <span v-if="entry.category" class="ink-chip">{{ entry.category }}</span>
              <span v-for="tag in entry.tags ?? []" :key="tag" class="ink-chip">{{ tag }}</span>
              <span v-if="entry.author" class="ink-chip">{{ entry.author }}</span>
              <span v-if="entry.downloads !== undefined" class="ink-chip"
                >{{ entry.downloads }} 次安装</span
              >
              <span v-if="entry.license" class="ink-chip">{{ entry.license }}</span>
            </div>
            <div class="plugin-trust-row">
              <n-tag
                size="tiny"
                :bordered="false"
                :type="marketEntryVerified(entry) ? 'success' : 'default'"
              >
                {{ marketEntryVerified(entry) ? '官方验证' : '社区插件' }}
              </n-tag>
              <n-tag
                size="tiny"
                :bordered="false"
                :type="marketInstallIssue(entry) ? 'error' : 'info'"
              >
                {{ marketEntryIntegrity(entry) }}
              </n-tag>
              <span v-if="entry.author" class="ink-muted">{{ entry.author }}</span>
              <span v-if="entry.engines" class="ink-muted"
                >需 InkCube {{ entry.engines.inkcube }} · Node {{ entry.engines.node }}</span
              >
            </div>
            <p class="mono permission-line">权限：{{ permissionSummary(entry) }}</p>
            <p v-if="marketInstallIssue(entry)" class="ink-danger">
              {{ marketInstallIssue(entry) }}
            </p>
            <p v-if="entry.changelog" class="plugin-changelog">{{ entry.changelog }}</p>
            <div class="plugin-actions">
              <n-button
                size="tiny"
                :type="updateAvailable(entry) ? 'warning' : 'primary'"
                :secondary="marketActionDisabled(entry)"
                :disabled="marketActionDisabled(entry)"
                :title="marketInstallIssue(entry)"
                :loading="installing === entry.id"
                @click="installMarket(entry)"
              >
                {{ marketActionLabel(entry) }}
              </n-button>
              <span v-if="updateAvailable(entry)" class="ink-muted"
                >当前 v{{ installedVersion(entry.id) }}</span
              >
            </div>
          </article>
        </div>
      </n-tab-pane>
    </n-tabs>

    <n-modal
      v-model:show="showDetail"
      preset="card"
      title="插件详情"
      class="entity-modal plugin-detail-modal"
      :bordered="false"
    >
      <template v-if="detailPlugin">
        <div class="plugin-detail-head">
          <div>
            <h2>{{ detailPlugin.name }}</h2>
            <p class="mono ink-muted">
              {{ detailPlugin.id }} · v{{ detailPlugin.version }} ·
              {{ sourceLabel(detailPlugin.source) }}
            </p>
          </div>
          <n-tag size="small" :bordered="false" :type="statusType(detailPlugin.status)">
            {{ statusLabel(detailPlugin.status) }}
          </n-tag>
        </div>
        <p v-if="detailPlugin.description" class="plugin-description">
          {{ detailPlugin.description }}
        </p>
        <p class="ink-muted">
          状态 {{ detailPlugin.status }} · {{ detailPlugin.enabled ? '启用' : '禁用' }} · 同名覆盖
          {{ detailPlugin.shadowedCopies ?? 0 }} 个
        </p>
        <div class="plugin-meta-grid">
          <span>作者</span><strong>{{ detailPlugin.author ?? '未声明' }}</strong> <span>许可证</span
          ><strong>{{ detailPlugin.license ?? '未声明' }}</strong> <span>分类</span
          ><strong>{{ detailPlugin.category ?? '未分类' }}</strong> <span>宿主版本</span
          ><strong class="mono"
            >inkcube {{ detailPlugin.engines?.inkcube ?? '—' }} · node
            {{ detailPlugin.engines?.node ?? '—' }}</strong
          >
        </div>
        <div class="plugin-detail-section">
          <div class="plugin-detail-title">
            <h3>校验与权限</h3>
            <n-tag size="small" :bordered="false" :type="trustType(detailPlugin)">
              {{ trustLabel(detailPlugin) }}
            </n-tag>
          </div>
          <p v-if="detailPlugin.trust?.checksum" class="mono ink-muted">
            {{ detailPlugin.trust.checksum }}
          </p>
          <p v-if="detailPlugin.trust?.signature" class="mono ink-muted">
            {{ detailPlugin.trust.signature }}
          </p>
          <p v-if="detailPlugin.trust?.packageChecksum" class="mono ink-muted">
            包摘要 {{ detailPlugin.trust.packageChecksum }} ·
            {{ detailPlugin.trust.packageVerified ? '包校验通过' : '包校验失败/未校验' }}
          </p>
          <div v-if="permissionRows(detailPlugin).length" class="permission-list">
            <div v-for="row in permissionRows(detailPlugin)" :key="row.key" class="permission-row">
              <span class="permission-risk">{{ row.risk }}</span>
              <span class="mono">{{ row.label }}</span>
            </div>
          </div>
          <p v-else class="panel-note">无额外权限；只通过宿主提供的声明式接口工作。</p>
        </div>
        <div class="plugin-detail-section">
          <h3>贡献点</h3>
          <div v-if="pluginContributions(detailPlugin).length" class="entity-chip-row">
            <span
              v-for="entry in pluginContributions(detailPlugin)"
              :key="entry"
              class="ink-chip"
              >{{ entry }}</span
            >
          </div>
          <p v-else class="panel-note">当前没有已注册的贡献点；可能未装载或只提供资源。</p>
        </div>
        <p class="mono ink-muted plugin-path">{{ detailPlugin.path }}</p>
        <details class="plugin-raw-permissions">
          <summary>原始权限 JSON</summary>
          <pre class="permission-json">{{ JSON.stringify(detailPlugin.permissions, null, 2) }}</pre>
        </details>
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
          <span class="mono">{{ formatLocalDateTime(entry.at) }}</span>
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
