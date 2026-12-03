<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NTag } from 'naive-ui'
import type { WorldEntity } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const entities = ref<WorldEntity[]>([])

async function load(): Promise<void> {
  if (window.ink && projectId.value) {
    entities.value = await window.ink.worldbook.entities(projectId.value)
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
      </article>
      <div v-if="entities.length === 0" class="panel panel-note">
        暂无实体；导入既有稿或夜航归档后会生成待复核账本。
      </div>
    </div>
  </section>
</template>
