<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { NButton, NInput, NInputNumber, NModal, NSelect, NTag, useMessage } from 'naive-ui'
import type { LedgerConflict, WorldEntity, WorldLedgerOverview } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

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
})

const kindOptions = ['人物', '地点', '势力', '设定规则'].map((kind) => ({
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

async function load(): Promise<void> {
  if (window.ink && projectId.value) {
    const [nextEntities, nextLedger] = await Promise.all([
      window.ink.worldbook.entities(projectId.value),
      window.ink.worldbook.ledger(projectId.value),
    ])
    entities.value = nextEntities
    ledger.value = nextLedger
  }
}

async function reconcile(): Promise<void> {
  if (!window.ink || !projectId.value || reconciling.value) return
  reconciling.value = true
  try {
    conflicts.value = await window.ink.worldbook.reconcile(projectId.value, chapterNo.value)
    reconciled.value = true
    message[conflicts.value.length > 0 ? 'warning' : 'success'](
      conflicts.value.length > 0
        ? `第 ${chapterNo.value} 章发现 ${conflicts.value.length} 处连续性冲突`
        : `第 ${chapterNo.value} 章未发现连续性冲突`,
    )
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    reconciling.value = false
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
  })
  show.value = true
}

async function save(): Promise<void> {
  if (!window.ink || !projectId.value || !form.name.trim()) {
    message.warning('实体名称不能为空')
    return
  }
  saving.value = true
  try {
    await window.ink.worldbook.save(projectId.value, {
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
    })
    show.value = false
    await load()
    message.success('实体已保存')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}

function kindType(kind: string): 'info' | 'success' | 'warning' | 'default' {
  if (kind === '人物') return 'info'
  if (kind === '地点') return 'success'
  if (kind === '设定规则' || kind === '设定') return 'warning'
  return 'default'
}

onMounted(() => {
  chapterNo.value = Math.max(1, projectStore.activeProject?.archivedChapters ?? 1)
  void load()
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
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in ledger?.foreshadows ?? []" :key="item.code">
            <td class="mono">{{ item.code }}</td>
            <td>{{ item.title }}</td>
            <td>{{ item.state }}</td>
            <td class="mono">{{ item.plantedChapter }}</td>
            <td class="mono">{{ item.plannedPayoff ?? '—' }}</td>
            <td class="mono">{{ item.paidChapter ?? '—' }}</td>
            <td class="mono">{{ item.weight }}</td>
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
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in ledger?.timeline ?? []" :key="index">
            <td class="mono">#{{ item.chapterNo }}</td>
            <td class="mono">{{ item.storyTime }}</td>
            <td>{{ item.summary }}</td>
            <td>{{ item.location || '—' }}</td>
            <td>{{ item.cast.join('、') || '—' }}</td>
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
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in ledger?.factions ?? []" :key="index">
            <td>{{ item.a }}</td>
            <td>{{ item.b }}</td>
            <td>{{ item.relation }}</td>
            <td class="mono">{{ item.since }}</td>
            <td class="ink-muted">{{ item.evidence || '—' }}</td>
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
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in ledger?.powers ?? []" :key="index">
            <td>{{ item.owner }}</td>
            <td>{{ item.name }}</td>
            <td>{{ item.level || '—' }}</td>
            <td>{{ item.cost || '—' }}</td>
            <td>{{ item.limits || '—' }}</td>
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
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in ledger?.items ?? []" :key="index">
            <td>{{ item.name }}</td>
            <td>{{ item.owner || '—' }}</td>
            <td>{{ item.state }}</td>
            <td class="mono">{{ item.chapterNo }}</td>
            <td class="ink-muted">{{ item.evidence || '—' }}</td>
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
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in ledger?.addresses ?? []" :key="index">
            <td>{{ item.from }}</td>
            <td>{{ item.to }}</td>
            <td>{{ item.term }}</td>
            <td>{{ item.context || '—' }}</td>
            <td class="ink-muted">{{ item.evidence || '—' }}</td>
          </tr>
        </tbody>
      </table>

      <table v-else class="data-table">
        <thead>
          <tr>
            <th>范围</th>
            <th>禁忌</th>
            <th>惩罚</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in ledger?.taboos ?? []" :key="index">
            <td>{{ item.scope }}</td>
            <td>{{ item.rule }}</td>
            <td>{{ item.penalty || '—' }}</td>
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
          <div class="issue-code">{{ conflict.code }}</div>
          <p>{{ conflict.message }}</p>
          <p v-if="conflict.quote" class="ink-muted">“{{ conflict.quote }}”</p>
        </article>
      </div>
      <p v-else-if="reconciled" class="panel-note">第 {{ chapterNo }} 章未发现连续性冲突。</p>
      <p v-else class="panel-note">
        选择章节后扫描：人物状态、锁定字段、时间线、物品、能力、势力、称谓与禁忌。
      </p>
    </section>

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
