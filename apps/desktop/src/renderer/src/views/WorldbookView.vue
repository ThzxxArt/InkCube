<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { NButton, NInput, NInputNumber, NModal, NSelect, NTag, useMessage } from 'naive-ui'
import type { WorldEntity } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

const message = useMessage()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const entities = ref<WorldEntity[]>([])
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

async function load(): Promise<void> {
  if (window.ink && projectId.value) {
    entities.value = await window.ink.worldbook.entities(projectId.value)
  }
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

    <div class="entity-grid">
      <article v-for="entity in entities" :key="entity.id" class="panel entity-card">
        <div class="panel-head">
          <h2>{{ entity.name }}</h2>
          <n-tag size="small" :bordered="false" :type="kindType(entity.kind)">
            {{ entity.kind }}
          </n-tag>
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
