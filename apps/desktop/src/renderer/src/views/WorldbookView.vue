<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import { NButton, NInput, NInputNumber, NModal, NSelect, NTag, useMessage } from 'naive-ui'
import type {
  ForeshadowLedgerRow,
  LedgerConflict,
  LedgerTable,
  WorldEntity,
  WorldLedgerOverview,
} from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'
import { entityKindTagType } from '@/utils/entity-kind'

const message = useMessage()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const entities = ref<WorldEntity[]>([])
const ledger = ref<WorldLedgerOverview | null>(null)
const query = ref('')
const kindFilter = ref('all')
const ledgerTab = ref<
  'foreshadow' | 'timeline' | 'faction' | 'power' | 'item' | 'address' | 'taboo'
>('foreshadow')
const conflicts = ref<LedgerConflict[]>([])
const chapterNo = ref(1)
const reconciling = ref(false)
const reconciled = ref(false)
const reconciledChapter = ref<number | null>(null)
const show = ref(false)
const saving = ref(false)
const form = reactive({
  id: '',
  kind: '人物',
  name: '',
  aliases: '',
  summary: '',
  locked: '',
  firstChapter: null as number | null,
  status: 'alive',
  reason: '',
})

const kindOptions = ['人物', '地点', '势力', '道具', '设定规则'].map((kind) => ({
  label: kind,
  value: kind,
}))
const statusOptions = ['alive', 'active', 'dead', 'disabled', 'needsReview'].map((status) => ({
  label: status,
  value: status,
}))
const kindFilters = [{ label: '全部类型', value: 'all' }, ...kindOptions]
const filteredEntities = computed(() => {
  const keyword = query.value.trim()
  return entities.value.filter(
    (entity) =>
      (kindFilter.value === 'all' || entity.kind === kindFilter.value) &&
      (!keyword ||
        entity.name.includes(keyword) ||
        entity.aliases.some((alias) => alias.includes(keyword)) ||
        entity.summary.includes(keyword)),
  )
})
const ledgerTabs = [
  { id: 'foreshadow', label: '伏笔', count: () => ledger.value?.foreshadows.length ?? 0 },
  { id: 'timeline', label: '时间线', count: () => ledger.value?.timeline.length ?? 0 },
  { id: 'faction', label: '势力', count: () => ledger.value?.factions.length ?? 0 },
  { id: 'power', label: '能力', count: () => ledger.value?.powers.length ?? 0 },
  { id: 'item', label: '物品', count: () => ledger.value?.items.length ?? 0 },
  { id: 'address', label: '称谓', count: () => ledger.value?.addresses.length ?? 0 },
  { id: 'taboo', label: '禁忌', count: () => ledger.value?.taboos.length ?? 0 },
] as const

let loadToken = 0
async function load(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const token = ++loadToken
  const targetProject = projectId.value
  try {
    const [nextEntities, nextLedger] = await Promise.all([
      window.ink.worldbook.entities(targetProject),
      window.ink.worldbook.ledger(targetProject),
    ])
    if (token !== loadToken || projectId.value !== targetProject) return
    entities.value = nextEntities
    ledger.value = nextLedger
  } catch (error) {
    if (token === loadToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }
}

let reconcileToken = 0
async function reconcile(): Promise<void> {
  const targetProject = projectId.value
  if (!window.ink || !targetProject || reconciling.value) return
  const targetChapter = chapterNo.value
  const token = ++reconcileToken
  reconciling.value = true
  conflicts.value = []
  reconciled.value = false
  reconciledChapter.value = null
  try {
    const nextConflicts = await window.ink.worldbook.reconcile(targetProject, targetChapter)
    if (
      token !== reconcileToken ||
      projectId.value !== targetProject ||
      chapterNo.value !== targetChapter
    ) {
      return
    }
    conflicts.value = nextConflicts
    reconciled.value = true
    reconciledChapter.value = targetChapter
    message[nextConflicts.length > 0 ? 'warning' : 'success'](
      nextConflicts.length > 0
        ? `第 ${targetChapter} 章发现 ${nextConflicts.length} 处连续性冲突`
        : `第 ${targetChapter} 章未发现连续性冲突`,
    )
  } catch (error) {
    if (token === reconcileToken && projectId.value === targetProject) {
      conflicts.value = []
      reconciled.value = false
      reconciledChapter.value = null
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === reconcileToken) reconciling.value = false
  }
}

function conflictCount(entity: WorldEntity): number {
  return conflicts.value.filter(
    (conflict) =>
      conflict.message.includes(entity.name) ||
      entity.aliases.some((alias) => alias && conflict.message.includes(alias)),
  ).length
}

function openNew(): void {
  Object.assign(form, {
    id: '',
    kind: '人物',
    name: '',
    aliases: '',
    summary: '',
    locked: '',
    firstChapter: null,
    status: 'alive',
    reason: '',
  })
  show.value = true
}

function openEdit(entity: WorldEntity): void {
  Object.assign(form, {
    id: entity.id,
    kind: entity.kind,
    name: entity.name,
    aliases: entity.aliases.join('、'),
    summary: entity.summary,
    locked: entity.locked ?? '',
    firstChapter: entity.firstChapter,
    status: entity.status,
    reason: '',
  })
  show.value = true
}

let saveToken = 0
async function save(): Promise<void> {
  if (!window.ink || !projectId.value || saving.value) return
  if (!form.name.trim()) {
    message.warning('实体名称不能为空')
    return
  }
  const targetProject = projectId.value
  const token = ++saveToken
  saving.value = true
  try {
    await window.ink.worldbook.save(targetProject, {
      id: form.id || undefined,
      kind: form.kind,
      name: form.name.trim(),
      aliases: form.aliases
        .split(/[、,，]/u)
        .map((alias) => alias.trim())
        .filter(Boolean),
      summary: form.summary.trim(),
      locked: form.locked.trim() || null,
      firstChapter: form.firstChapter,
      status: form.status,
      reason: form.reason.trim() || undefined,
    })
    if (token !== saveToken || projectId.value !== targetProject) return
    show.value = false
    await load()
    if (token !== saveToken || projectId.value !== targetProject) return
    message.success('实体已保存')
  } catch (error) {
    if (token === saveToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === saveToken) saving.value = false
  }
}

/* ---------------------------- 伏笔状态机 ---------------------------- */
const showForeshadow = ref(false)
const foreshadowSaving = ref(false)
const foreshadowForm = reactive({
  code: '',
  title: '',
  state: 'planted' as 'planted' | 'advanced' | 'paid' | 'abandoned',
  plantedChapter: 1,
  plannedPayoff: null as number | null,
  paidChapter: null as number | null,
  weight: 1,
  reason: '',
})
const foreshadowStateOptions = [
  { label: 'planted 已埋设', value: 'planted' },
  { label: 'advanced 已推进', value: 'advanced' },
  { label: 'paid 已回收', value: 'paid' },
  { label: 'abandoned 已放弃', value: 'abandoned' },
]

function openForeshadow(item?: ForeshadowLedgerRow): void {
  Object.assign(foreshadowForm, {
    code: item?.code ?? '',
    title: item?.title ?? '',
    state: (item?.state as typeof foreshadowForm.state) ?? 'planted',
    plantedChapter:
      item?.plantedChapter ?? Math.max(1, projectStore.activeProject?.archivedChapters ?? 1),
    plannedPayoff: item?.plannedPayoff ?? null,
    paidChapter: item?.paidChapter ?? null,
    weight: item?.weight ?? 1,
    reason: '',
  })
  showForeshadow.value = true
}

let foreshadowToken = 0
async function saveForeshadow(): Promise<void> {
  if (!window.ink || !projectId.value || foreshadowSaving.value) return
  if (!foreshadowForm.code.trim() || !foreshadowForm.title.trim()) {
    message.warning('伏笔代码与标题不能为空')
    return
  }
  if (foreshadowForm.state === 'abandoned' && foreshadowForm.reason.trim().length < 10) {
    message.warning('放弃伏笔必须填写至少 10 个字的理由')
    return
  }
  const targetProject = projectId.value
  const token = ++foreshadowToken
  foreshadowSaving.value = true
  try {
    await window.ink.worldbook.saveForeshadow(targetProject, {
      code: foreshadowForm.code.trim(),
      title: foreshadowForm.title.trim(),
      state: foreshadowForm.state,
      plantedChapter: foreshadowForm.plantedChapter,
      plannedPayoff: foreshadowForm.plannedPayoff,
      paidChapter: foreshadowForm.paidChapter,
      weight: foreshadowForm.weight,
      reason: foreshadowForm.reason.trim() || undefined,
    })
    if (token !== foreshadowToken || projectId.value !== targetProject) return
    showForeshadow.value = false
    await load()
    if (token !== foreshadowToken || projectId.value !== targetProject) return
    message.success('伏笔状态已更新并写入审计')
  } catch (error) {
    if (token === foreshadowToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === foreshadowToken) foreshadowSaving.value = false
  }
}

/* ---------------------------- 其他账本纠错 ---------------------------- */
const showLedgerEdit = ref(false)
const ledgerSaving = ref(false)
const ledgerError = ref('')
const ledgerEdit = reactive({
  table: 'timeline' as LedgerTable,
  id: '',
  json: '',
  reason: '',
})

function ledgerTemplate(table: LedgerTable): Record<string, unknown> {
  if (table === 'timeline') {
    return { chapterNo: 1, storyTime: '', summary: '', location: '', cast: [] }
  }
  if (table === 'faction') return { a: '', b: '', relation: '', since: 1, evidence: '' }
  if (table === 'power') {
    return { owner: '', name: '', level: '', cost: '', limits: '', evidence: '' }
  }
  if (table === 'item') {
    return { name: '', owner: '', state: 'holding', chapterNo: 1, evidence: '' }
  }
  if (table === 'address') {
    return { from: '', to: '', term: '', context: '', evidence: '' }
  }
  return { scope: '', rule: '', penalty: '' }
}

function openLedgerEdit(table: LedgerTable, row?: Record<string, unknown>): void {
  ledgerEdit.table = table
  ledgerEdit.id = typeof row?.id === 'string' ? row.id : ''
  ledgerEdit.json = JSON.stringify(row ?? ledgerTemplate(table), null, 2)
  ledgerEdit.reason = ''
  ledgerError.value = ''
  showLedgerEdit.value = true
}

let ledgerToken = 0
async function saveLedgerEdit(): Promise<void> {
  if (!window.ink || !projectId.value || ledgerSaving.value) return
  const targetProject = projectId.value
  const token = ++ledgerToken
  ledgerSaving.value = true
  ledgerError.value = ''
  try {
    const data = JSON.parse(ledgerEdit.json) as Record<string, unknown>
    await window.ink.worldbook.saveLedger(targetProject, {
      table: ledgerEdit.table,
      id: ledgerEdit.id || undefined,
      data,
      reason: ledgerEdit.reason.trim() || undefined,
    })
    if (token !== ledgerToken || projectId.value !== targetProject) return
    showLedgerEdit.value = false
    await load()
    if (token !== ledgerToken || projectId.value !== targetProject) return
    message.success('账本条目已纠正并写入审计')
  } catch (error) {
    if (token === ledgerToken && projectId.value === targetProject) {
      ledgerError.value = error instanceof Error ? error.message : String(error)
    }
  } finally {
    if (token === ledgerToken) ledgerSaving.value = false
  }
}

function currentLedgerTable(): LedgerTable | null {
  return ledgerTab.value === 'foreshadow' ? null : ledgerTab.value
}

function openCurrentLedgerNew(): void {
  const table = currentLedgerTable()
  if (table) openLedgerEdit(table)
  else openForeshadow()
}

function openCurrentLedgerRow(row: object): void {
  const table = currentLedgerTable()
  if (table) openLedgerEdit(table, row as Record<string, unknown>)
}

function kindType(kind: string): 'info' | 'success' | 'warning' | 'error' | 'default' {
  return entityKindTagType(kind)
}

useDataRefresh(
  ['worldbook'],
  () => load(),
  180,
  () => projectId.value,
)

onMounted(() => {
  chapterNo.value = Math.max(1, projectStore.activeProject?.archivedChapters ?? 1)
  void load()
})

watch(projectId, async (next, previous) => {
  if (!next || next === previous) return
  reconcileToken += 1
  saveToken += 1
  foreshadowToken += 1
  ledgerToken += 1
  reconciling.value = false
  saving.value = false
  foreshadowSaving.value = false
  ledgerSaving.value = false
  entities.value = []
  ledger.value = null
  conflicts.value = []
  reconciledChapter.value = null
  query.value = ''
  kindFilter.value = 'all'
  show.value = false
  showForeshadow.value = false
  showLedgerEdit.value = false
  ledgerError.value = ''
  reconciled.value = false
  chapterNo.value = Math.max(1, projectStore.activeProject?.archivedChapters ?? 1)
  await load()
})

watch(chapterNo, () => {
  reconcileToken += 1
  reconciling.value = false
  conflicts.value = []
  reconciled.value = false
  reconciledChapter.value = null
})
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Worldbook</p>
        <h1>设定集</h1>
        <p class="ink-muted">8 类账本：实体 / 伏笔 / 时间线 / 势力 / 能力 / 物品 / 称谓 / 禁忌。</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="info">{{ entities.length }} 个实体</n-tag>
        <n-button type="primary" @click="openNew">新增实体</n-button>
      </div>
    </header>

    <div class="panel shelf-toolbar">
      <n-input v-model:value="query" clearable placeholder="按名称 / 别称 / 摘要检索" />
      <n-select v-model:value="kindFilter" :options="kindFilters" />
      <span class="ink-muted">{{ filteredEntities.length }} / {{ entities.length }}</span>
    </div>

    <div class="entity-grid">
      <article v-for="entity in filteredEntities" :key="entity.id" class="panel entity-card">
        <div class="panel-head">
          <h2>{{ entity.name }}</h2>
          <div class="entity-tags">
            <n-tag size="small" :bordered="false" :type="kindType(entity.kind)">
              {{ entity.kind }}
            </n-tag>
            <n-tag v-if="conflictCount(entity)" size="small" :bordered="false" type="error">
              冲突 ×{{ conflictCount(entity) }}
            </n-tag>
          </div>
        </div>
        <p class="ink-muted">{{ entity.summary || '尚无摘要；等待账本抽取或人工补录。' }}</p>
        <div class="entity-flags">
          <span class="ink-chip">锁定：{{ entity.locked ?? '—' }}</span>
          <span v-if="entity.aliases.length" class="ink-chip">
            别名：{{ entity.aliases.join('、') }}
          </span>
          <span class="ink-chip" :class="entity.status === 'alive' ? 'ok' : ''">
            {{ entity.status }}
          </span>
        </div>
        <div class="plugin-actions">
          <n-button size="tiny" secondary @click="openEdit(entity)">编辑</n-button>
        </div>
      </article>
      <div v-if="entities.length === 0" class="panel panel-note">
        暂无实体；导入既有稿或夜航归档后会生成待复核账本。
      </div>
    </div>

    <section class="panel ledger-panel">
      <div class="panel-head">
        <div>
          <h2>八类账本</h2>
          <span class="ink-muted">实体与伏笔只增不删；退场改状态</span>
        </div>
        <div class="page-actions">
          <div class="ledger-tabs">
            <button
              v-for="tab in ledgerTabs"
              :key="tab.id"
              type="button"
              class="ledger-tab"
              :class="{ active: ledgerTab === tab.id }"
              @click="ledgerTab = tab.id"
            >
              {{ tab.label }} <span>{{ tab.count() }}</span>
            </button>
          </div>
          <n-button size="small" secondary @click="openCurrentLedgerNew">
            {{ ledgerTab === 'foreshadow' ? '新增伏笔' : '补录当前账本' }}
          </n-button>
        </div>
      </div>

      <table v-if="ledgerTab === 'foreshadow'" class="data-table">
        <thead>
          <tr>
            <th>代码</th>
            <th>伏笔</th>
            <th>状态</th>
            <th>埋设章</th>
            <th>计划回收</th>
            <th>实际回收</th>
            <th>权重</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in ledger?.foreshadows ?? []" :key="item.id">
            <td class="mono">{{ item.code }}</td>
            <td>{{ item.title }}</td>
            <td>{{ item.state }}</td>
            <td class="mono">{{ item.plantedChapter }}</td>
            <td class="mono">{{ item.plannedPayoff ?? '—' }}</td>
            <td class="mono">{{ item.paidChapter ?? '—' }}</td>
            <td class="mono">{{ item.weight }}</td>
            <td>
              <n-button size="tiny" text @click="openForeshadow(item)">改状态</n-button>
            </td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="ledgerTab === 'timeline'" class="data-table">
        <thead>
          <tr>
            <th>章</th>
            <th>故事时间</th>
            <th>摘要</th>
            <th>地点</th>
            <th>人物</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in ledger?.timeline ?? []" :key="item.id">
            <td class="mono">#{{ item.chapterNo }}</td>
            <td class="mono">{{ item.storyTime }}</td>
            <td>{{ item.summary }}</td>
            <td>{{ item.location || '—' }}</td>
            <td>{{ item.cast.join('、') || '—' }}</td>
            <td>
              <n-button size="tiny" text @click="openCurrentLedgerRow(item)">纠正</n-button>
            </td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="ledgerTab === 'faction'" class="data-table">
        <thead>
          <tr>
            <th>A</th>
            <th>B</th>
            <th>关系</th>
            <th>起始章</th>
            <th>证据</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in ledger?.factions ?? []" :key="item.id">
            <td>{{ item.a }}</td>
            <td>{{ item.b }}</td>
            <td>{{ item.relation }}</td>
            <td class="mono">{{ item.since }}</td>
            <td class="ink-muted">{{ item.evidence || '—' }}</td>
            <td>
              <n-button size="tiny" text @click="openCurrentLedgerRow(item)">纠正</n-button>
            </td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="ledgerTab === 'power'" class="data-table">
        <thead>
          <tr>
            <th>拥有者</th>
            <th>能力</th>
            <th>等级</th>
            <th>代价</th>
            <th>限制</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in ledger?.powers ?? []" :key="item.id">
            <td>{{ item.owner }}</td>
            <td>{{ item.name }}</td>
            <td>{{ item.level || '—' }}</td>
            <td>{{ item.cost || '—' }}</td>
            <td>{{ item.limits || '—' }}</td>
            <td>
              <n-button size="tiny" text @click="openCurrentLedgerRow(item)">纠正</n-button>
            </td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="ledgerTab === 'item'" class="data-table">
        <thead>
          <tr>
            <th>物品</th>
            <th>持有者</th>
            <th>状态</th>
            <th>章节</th>
            <th>证据</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in ledger?.items ?? []" :key="item.id">
            <td>{{ item.name }}</td>
            <td>{{ item.owner || '—' }}</td>
            <td>{{ item.state }}</td>
            <td class="mono">{{ item.chapterNo }}</td>
            <td class="ink-muted">{{ item.evidence || '—' }}</td>
            <td>
              <n-button size="tiny" text @click="openCurrentLedgerRow(item)">纠正</n-button>
            </td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="ledgerTab === 'address'" class="data-table">
        <thead>
          <tr>
            <th>称呼者</th>
            <th>被称呼者</th>
            <th>称谓</th>
            <th>语境</th>
            <th>证据</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in ledger?.addresses ?? []" :key="item.id">
            <td>{{ item.from }}</td>
            <td>{{ item.to }}</td>
            <td>{{ item.term }}</td>
            <td>{{ item.context || '—' }}</td>
            <td class="ink-muted">{{ item.evidence || '—' }}</td>
            <td>
              <n-button size="tiny" text @click="openCurrentLedgerRow(item)">纠正</n-button>
            </td>
          </tr>
        </tbody>
      </table>

      <table v-else class="data-table">
        <thead>
          <tr>
            <th>范围</th>
            <th>禁忌</th>
            <th>惩罚</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in ledger?.taboos ?? []" :key="item.id">
            <td>{{ item.scope }}</td>
            <td>{{ item.rule }}</td>
            <td>{{ item.penalty || '—' }}</td>
            <td>
              <n-button size="tiny" text @click="openCurrentLedgerRow(item)">纠正</n-button>
            </td>
          </tr>
        </tbody>
      </table>

      <p
        v-if="
          ledger &&
          ((ledgerTab === 'foreshadow' && ledger.foreshadows.length === 0) ||
            (ledgerTab === 'timeline' && ledger.timeline.length === 0) ||
            (ledgerTab === 'faction' && ledger.factions.length === 0) ||
            (ledgerTab === 'power' && ledger.powers.length === 0) ||
            (ledgerTab === 'item' && ledger.items.length === 0) ||
            (ledgerTab === 'address' && ledger.addresses.length === 0) ||
            (ledgerTab === 'taboo' && ledger.taboos.length === 0))
        "
        class="panel-note"
      >
        该类账本还没有条目；P7 同步或人工补录后出现。
      </p>
    </section>

    <section class="panel reconcile-panel">
      <div class="panel-head">
        <div>
          <h2>账本对账</h2>
          <span class="ink-muted">扫描正文与八类账本的连续性冲突，不自动改稿</span>
        </div>
        <div class="page-actions">
          <n-input-number v-model:value="chapterNo" :min="1" size="small" />
          <n-button size="small" :loading="reconciling" @click="reconcile">扫描冲突</n-button>
        </div>
      </div>
      <div v-if="conflicts.length" class="reconcile-list">
        <article
          v-for="conflict in conflicts"
          :key="`${conflict.chapterNo}-${conflict.code}-${conflict.message}`"
          class="issue-card"
          :class="conflict.severity"
        >
          <div class="issue-code">
            {{ conflict.code
            }}<span v-if="conflict.diff" class="ink-muted"> · {{ conflict.diff.type }}</span>
          </div>
          <p>{{ conflict.message }}</p>
          <p v-if="conflict.quote" class="ink-muted">“{{ conflict.quote }}”</p>
          <p v-else-if="conflict.diff?.expected" class="ink-muted">
            账本：{{ conflict.diff.expected }}
          </p>
        </article>
      </div>
      <p v-else-if="reconciled && reconciledChapter === chapterNo" class="panel-note">
        第 {{ reconciledChapter }} 章未发现连续性冲突。
      </p>
      <p v-else class="panel-note">
        选择章节后扫描：人物状态、锁定字段、时间线、物品、能力、势力、称谓与禁忌。
      </p>
    </section>

    <n-modal
      v-model:show="showForeshadow"
      preset="card"
      title="伏笔状态机"
      class="entity-modal"
      :bordered="false"
    >
      <div class="nightrun-form">
        <label class="field"
          ><span>代码</span><n-input v-model:value="foreshadowForm.code" placeholder="FS-001"
        /></label>
        <label class="field"
          ><span>标题</span><n-input v-model:value="foreshadowForm.title"
        /></label>
        <label class="field"
          ><span>状态</span
          ><n-select v-model:value="foreshadowForm.state" :options="foreshadowStateOptions"
        /></label>
        <label class="field"
          ><span>埋设章</span
          ><n-input-number v-model:value="foreshadowForm.plantedChapter" :min="1"
        /></label>
        <label class="field"
          ><span>计划回收章</span
          ><n-input-number v-model:value="foreshadowForm.plannedPayoff" :min="1" clearable
        /></label>
        <label class="field"
          ><span>实际回收章（paid 必填）</span
          ><n-input-number v-model:value="foreshadowForm.paidChapter" :min="1" clearable
        /></label>
      </div>
      <label class="field"
        ><span>变更原因（写入 ledger-audit；放弃伏笔必填 ≥10 字）</span
        ><n-input v-model:value="foreshadowForm.reason" type="textarea" :rows="2"
      /></label>
      <p class="panel-note">
        合法路径：planted → advanced → paid；任意未回收状态可 abandoned。paid/abandoned
        为终态，防止误改历史。
      </p>
      <div class="page-actions wrap">
        <n-button @click="showForeshadow = false">取消</n-button>
        <n-button type="primary" :loading="foreshadowSaving" @click="saveForeshadow"
          >保存伏笔状态</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showLedgerEdit"
      preset="card"
      title="账本条目纠正"
      class="entity-modal"
      :bordered="false"
    >
      <p class="ink-muted">
        当前账本：{{ ledgerEdit.table }}。保存会写 revision(kind=patch) 与
        state/ledger-audit.jsonl。
      </p>
      <n-input
        v-model:value="ledgerEdit.json"
        type="textarea"
        :autosize="{ minRows: 12, maxRows: 24 }"
        class="mono"
      />
      <label class="field"
        ><span>变更原因（写入审计）</span
        ><n-input v-model:value="ledgerEdit.reason" type="textarea" :rows="2"
      /></label>
      <p v-if="ledgerError" class="panel-note" style="color: var(--ink-danger)">
        {{ ledgerError }}
      </p>
      <div class="page-actions wrap">
        <n-button @click="showLedgerEdit = false">取消</n-button>
        <n-button type="primary" :loading="ledgerSaving" @click="saveLedgerEdit"
          >保存账本纠正</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="show"
      preset="card"
      title="实体卡"
      class="entity-modal"
      :bordered="false"
    >
      <div class="nightrun-form">
        <label class="field">
          <span>类型</span>
          <n-select v-model:value="form.kind" :options="kindOptions" />
        </label>
        <label class="field">
          <span>名称</span>
          <n-input v-model:value="form.name" placeholder="沈砚" />
        </label>
        <label class="field">
          <span>别名（、分隔）</span>
          <n-input v-model:value="form.aliases" placeholder="阿砚、小沈" />
        </label>
        <label class="field">
          <span>首次出场章</span>
          <n-input-number v-model:value="form.firstChapter" :min="1" clearable />
        </label>
        <label class="field">
          <span>状态</span>
          <n-select v-model:value="form.status" :options="statusOptions" />
        </label>
        <label class="field">
          <span>锁定细节（不可漂移）</span>
          <n-input v-model:value="form.locked" placeholder="左眼有疤" />
        </label>
        <label class="field">
          <span>锁定字段变更原因（改动锁定时必填，走 G-D）</span>
          <n-input v-model:value="form.reason" placeholder="例如：作者确认左眼伤疤改为右眼" />
        </label>
      </div>
      <label class="field">
        <span>摘要 / 动机</span>
        <n-input
          v-model:value="form.summary"
          type="textarea"
          :autosize="{ minRows: 3, maxRows: 6 }"
          placeholder="主角。前巡夜人，现替人跑码头。动机：查清妹妹失踪。"
        />
      </label>
      <div class="page-actions wrap">
        <n-button @click="show = false">取消</n-button>
        <n-button type="primary" :loading="saving" @click="save">保存实体</n-button>
      </div>
    </n-modal>
  </section>
</template>
