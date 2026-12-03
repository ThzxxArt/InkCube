<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NTag } from 'naive-ui'
import type { OutlineRow } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const rows = ref<OutlineRow[]>([])

function tagType(status: string): 'success' | 'warning' | 'info' | 'default' {
  if (status === 'done') return 'success'
  if (status.startsWith('P')) return 'warning'
  return 'default'
}

async function load(): Promise<void> {
  if (window.ink && projectId.value) {
    rows.value = await window.ink.outline.list(projectId.value)
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Outline</p>
        <h1>章卡表</h1>
        <p class="ink-muted">章号、状态与节拍来自项目真实数据；章卡文件位于 plans/。</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="info">{{ rows.length }} 章</n-tag>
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
          <tr v-for="chapter in rows" :key="chapter.chapterNo">
            <td class="mono">#{{ String(chapter.chapterNo).padStart(3, '0') }}</td>
            <td>{{ chapter.title }}</td>
            <td>
              <n-tag size="small" :bordered="false" :type="tagType(chapter.status)">
                {{ chapter.status }}
              </n-tag>
            </td>
            <td class="mono">{{ chapter.wordCount.toLocaleString() }}</td>
            <td class="mono">{{ chapter.score ?? '—' }}</td>
            <td class="mono">{{ chapter.beats || '—' }}</td>
          </tr>
          <tr v-if="rows.length === 0">
            <td colspan="6" class="ink-muted">暂无章节；保存草稿或生成章卡后出现。</td>
          </tr>
        </tbody>
      </table>
    </section>
  </section>
</template>
