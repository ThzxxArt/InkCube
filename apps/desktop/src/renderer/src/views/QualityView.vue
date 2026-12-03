<script setup lang="ts">
import { NTag } from 'naive-ui'
import { SCORE_DIMENSIONS, computeScore } from '@inkcube/domain'

const values: Record<string, number> = {
  'R-W-01': 13,
  'R-W-02': 12,
  'R-W-03': 12,
  'R-W-04': 13,
  'R-W-05': 12,
  'R-W-06': 11,
  'R-W-07': 8,
  'R-W-08': 6,
  'R-W-09': 7,
  'R-W-10': 5,
  'R-W-11': 5,
  'R-W-12': 4,
  'R-W-13': 5,
  'R-W-14': 4,
  'R-W-15': 3,
}

const score = computeScore(4, values)

function groupTag(group: 'A' | 'B' | 'C'): 'info' | 'warning' | 'default' {
  if (group === 'A') return 'info'
  if (group === 'B') return 'warning'
  return 'default'
}
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Quality</p>
        <h1>质量台</h1>
        <p class="ink-muted">15 维 / 150 分；A 组 90、B 组 45、C 组 15，机检 29 分。</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" :type="score.total >= 120 ? 'success' : 'warning'">
          第 4 章 {{ score.total }} / 150
        </n-tag>
        <n-tag :bordered="false" type="info">A 组 {{ score.groupA }} / 90</n-tag>
      </div>
    </header>

    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-label">总分</span><strong>{{ score.total }}</strong
        ><span class="ink-muted">门槛 120</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">A 核心叙事</span><strong>{{ score.groupA }}</strong
        ><span class="ink-muted">/ 90</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">B 商业指标</span><strong>{{ score.groupB }}</strong
        ><span class="ink-muted">/ 45</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">机检覆盖</span><strong>{{ score.machineTotal }}</strong
        ><span class="ink-muted">/ 29</span>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <h2>15 维得分</h2>
        <span class="ink-muted">机检 5 维不可被模型覆盖</span>
      </div>
      <div class="dimension-list">
        <div v-for="dimension in SCORE_DIMENSIONS" :key="dimension.id" class="dimension-row">
          <span class="mono dim-id">{{ dimension.id }}</span>
          <span class="dim-name">{{ dimension.name }}</span>
          <n-tag size="tiny" :bordered="false" :type="groupTag(dimension.group)">{{
            dimension.group
          }}</n-tag>
          <span class="mono dim-score">{{ values[dimension.id] ?? 0 }} / {{ dimension.max }}</span>
          <div class="dim-bar">
            <span :style="{ width: `${((values[dimension.id] ?? 0) / dimension.max) * 100}%` }" />
          </div>
          <span class="ink-muted dim-source">{{ dimension.source }}</span>
        </div>
      </div>
    </section>
  </section>
</template>
