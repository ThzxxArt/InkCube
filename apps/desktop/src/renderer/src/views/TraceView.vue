<script setup lang="ts">
import { NTag } from 'naive-ui'

const runs = [
  {
    id: 'run_01HX7',
    agent: 'drafter',
    stage: 'P3',
    model: 'deepseek-v4-flash',
    tokens: '18.2k',
    cost: '¥0.012',
    status: 'ok',
  },
  {
    id: 'run_01HX6',
    agent: 'reviewer',
    stage: 'P4',
    model: 'deepseek-v4-pro',
    tokens: '9.4k',
    cost: '¥0.031',
    status: 'ok',
  },
  {
    id: 'run_01HX5',
    agent: 'continuity',
    stage: 'P6',
    model: 'deepseek-v4-flash',
    tokens: '6.1k',
    cost: '¥0.004',
    status: 'failed',
  },
]

const events = [
  { kind: 'system', at: '10:02:11', text: '进入 P4 评审 · rulepack 1.0.0' },
  { kind: 'inject', at: '10:02:12', text: '注入 chapter_plan (820 tok) / summary_card (410 tok)' },
  { kind: 'assistant', at: '10:02:19', text: '15 维评分完成：total 118，A 组 66/90' },
  { kind: 'gate', at: '10:02:19', text: 'PG-07 blocking：总分低于 120' },
  { kind: 'error', at: '10:02:20', text: 'INK_SCORE_BELOW_THRESHOLD · 定向修订' },
]
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Trace</p>
        <h1>轨迹台</h1>
        <p class="ink-muted">append-only run_event；可回放、可分叉，模型到底看到了什么可查。</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="info">最近 24h · 37 runs</n-tag>
      </div>
    </header>

    <div class="trace-grid">
      <section class="panel">
        <div class="panel-head"><h2>Run 列表</h2></div>
        <div v-for="run in runs" :key="run.id" class="run-row">
          <div>
            <strong class="mono">{{ run.id }}</strong>
            <p class="ink-muted">{{ run.agent }} · {{ run.stage }} · {{ run.model }}</p>
          </div>
          <div class="run-meta">
            <span class="mono">{{ run.tokens }}</span>
            <span class="mono">{{ run.cost }}</span>
            <span class="health-dot" :class="run.status === 'ok' ? 'ok' : 'danger'" />
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>事件流</h2>
          <n-tag size="small" :bordered="false">run_01HX6</n-tag>
        </div>
        <ol class="event-list">
          <li
            v-for="event in events"
            :key="event.at + event.text"
            class="event-row"
            :class="event.kind"
          >
            <span class="mono event-at">{{ event.at }}</span>
            <span class="event-kind">{{ event.kind }}</span>
            <span>{{ event.text }}</span>
          </li>
        </ol>
      </section>
    </div>

    <section class="panel">
      <div class="panel-head"><h2>不变量</h2></div>
      <div class="invariant-row">
        <span class="ink-chip ok">INV-TRACE</span>
        <span class="ink-muted">rebuild(request) == request</span>
        <span class="ink-chip ok">INV-SEQ</span>
        <span class="ink-muted">seq 连续无洞</span>
        <span class="ink-chip ok">INV-TX</span>
        <span class="ink-muted">committed manifest 与磁盘一致</span>
      </div>
    </section>
  </section>
</template>
