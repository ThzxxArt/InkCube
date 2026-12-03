<script setup lang="ts">
import { NTag } from 'naive-ui'

const entities = [
  {
    name: '沈砚',
    kind: '人物',
    locked: '左眼有疤',
    conflict: 0,
    summary: '主角。前巡夜人，现替人跑码头。动机：查清妹妹失踪。',
  },
  {
    name: '阿棠',
    kind: '人物',
    locked: '旧船票编号 0713',
    conflict: 1,
    summary: '配角。码头引路人，说话总留半句。与东区断电有关。',
  },
  {
    name: '老刁',
    kind: '人物',
    locked: '—',
    conflict: 2,
    summary: '第七码头管事。别名“刁管事”尚未登记，R-C-01 待处理。',
  },
  {
    name: '第七码头',
    kind: '地点',
    locked: '分东西两区',
    conflict: 0,
    summary: '常年浓雾，东区入夜断电；账本交易在此发生。',
  },
  {
    name: '雾港潮汐规则',
    kind: '设定规则',
    locked: '雾中视觉半径 < 5 米',
    conflict: 0,
    summary: '本章生效的世界硬规则；违背触发 R-C-10。',
  },
]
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
        <n-tag :bordered="false" type="warning">2 处冲突</n-tag>
      </div>
    </header>

    <div class="entity-grid">
      <article v-for="entity in entities" :key="entity.name" class="panel entity-card">
        <div class="panel-head">
          <h2>{{ entity.name }}</h2>
          <n-tag size="small" :bordered="false" type="info">{{ entity.kind }}</n-tag>
        </div>
        <p class="ink-muted">{{ entity.summary }}</p>
        <div class="entity-flags">
          <span class="ink-chip">锁定：{{ entity.locked }}</span>
          <span v-if="entity.conflict > 0" class="ink-chip danger"
            >冲突 ×{{ entity.conflict }}</span
          >
          <span v-else class="ink-chip ok">一致</span>
        </div>
      </article>
    </div>
  </section>
</template>
