<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { NInput, NSpin } from 'naive-ui'
import type { InputInst } from 'naive-ui'
import type { SearchHit } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const projectStore = useProjectStore()
const router = useRouter()
const query = ref('')
const hits = ref<SearchHit[]>([])
const loading = ref(false)
const inputRef = ref<InputInst | null>(null)
const projectId = computed(() => projectStore.activeProject?.id)
let timer: ReturnType<typeof setTimeout> | undefined

watch(
  () => ui.commandOpen,
  (open) => {
    if (!open) return
    query.value = ''
    hits.value = []
    void nextTick(() => inputRef.value?.focus())
  },
)

watch(query, (value) => {
  if (timer) clearTimeout(timer)
  const trimmed = value.trim()
  if (!trimmed || !projectId.value) {
    hits.value = []
    loading.value = false
    return
  }
  loading.value = true
  timer = setTimeout(() => void search(trimmed), 160)
})

async function search(value: string): Promise<void> {
  if (!window.ink || !projectId.value) {
    loading.value = false
    return
  }
  try {
    hits.value = await window.ink.search.query(projectId.value, value, 20)
  } catch {
    hits.value = []
  } finally {
    loading.value = false
  }
}

function close(): void {
  ui.commandOpen = false
}

function open(hit: SearchHit): void {
  if (!projectId.value) return
  const chapter = /chapter-(\d+)\.md$/u.exec(hit.path)
  if (chapter?.[1]) {
    void router.push(`/p/${projectId.value}/manuscript/${Number(chapter[1])}`)
  } else if (hit.source === 'outline' || hit.source === 'plans') {
    void router.push(`/p/${projectId.value}/outline`)
  } else if (hit.source === 'ledger' || hit.source === 'state') {
    void router.push(`/p/${projectId.value}/world`)
  } else if (hit.source === 'reviews' || hit.source === 'summary') {
    void router.push(`/p/${projectId.value}/quality`)
  }
  close()
}
</script>

<template>
  <div v-if="ui.commandOpen" class="command-overlay" @click.self="close">
    <div class="command-panel">
      <div class="command-input">
        <n-input
          ref="inputRef"
          v-model:value="query"
          size="large"
          placeholder="搜索正文 / 设定 / 账本 / 摘要…"
          @keydown.esc="close"
        />
        <span class="mono ink-muted">Esc</span>
      </div>
      <div class="command-results">
        <div v-if="loading" class="command-empty"><n-spin size="small" /> 检索中…</div>
        <button
          v-for="hit in hits"
          :key="hit.path"
          type="button"
          class="command-result"
          @click="open(hit)"
        >
          <div class="command-result-head">
            <strong>{{ hit.title }}</strong>
            <span class="ink-chip">{{ hit.source }}</span>
          </div>
          <p>{{ hit.snippet }}</p>
          <span class="mono command-path">{{ hit.path }}</span>
        </button>
        <div v-if="!loading && query.trim() && hits.length === 0" class="command-empty">
          没有匹配结果；试试更短的关键词。
        </div>
        <div v-if="!query.trim()" class="command-empty">
          输入关键词开始检索；结果来自当前项目目录。
        </div>
      </div>
    </div>
  </div>
</template>
