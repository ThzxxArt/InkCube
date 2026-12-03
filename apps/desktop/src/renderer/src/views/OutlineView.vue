<script setup lang="ts">
import { NTag } from 'naive-ui'

const chapters = [
  { no: 1, title: '雾港来信', status: 'done', words: 3120, score: 131 },
  { no: 2, title: '西区的空船', status: 'done', words: 2980, score: 126 },
  { no: 3, title: '阿棠的旧船票', status: 'done', words: 3410, score: 127 },
  { no: 4, title: '雾里的第七码头', status: 'P4', words: 2680, score: 118 },
  { no: 5, title: '账本最后一页', status: 'P2', words: 0, score: null },
  { no: 6, title: '东区断电', status: 'idle', words: 0, score: null },
]

function tagType(status: string): 'success' | 'warning' | 'info' | 'default' {
  if (status === 'done') return 'success'
  if (status.startsWith('P')) return 'warning'
  return 'default'
}
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Outline</p>
        <h1>章卡表</h1>
        <p class="ink-muted">卷 / 章结构、节拍与目标字数；拖拽排序在 M2 接入。</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="info">第 1 卷 · 雾港</n-tag>
      </div>
    </header>

    <section class="panel">
      <table class="data-table">
        <thead>
          <tr>
            <th>章号</th>
            <th>标题</th>
            <th>状态</th>
            <th>字数</th>
            <th>评分</th>
            <th>节拍</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="chapter in chapters" :key="chapter.no">
            <td class="mono">#{{ String(chapter.no).padStart(3, '0') }}</td>
            <td>{{ chapter.title }}</td>
            <td>
              <n-tag size="small" :bordered="false" :type="tagType(chapter.status)">
                {{ chapter.status }}
              </n-tag>
            </td>
            <td class="mono">{{ chapter.words.toLocaleString() }}</td>
            <td class="mono">{{ chapter.score ?? '—' }}</td>
            <td class="ink-muted">5–8</td>
          </tr>
        </tbody>
      </table>
    </section>
  </section>
</template>
