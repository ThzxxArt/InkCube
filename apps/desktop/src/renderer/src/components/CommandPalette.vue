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
const chapters = ref<Array<{ chapterNo: number; title: string; status: string }>>([])
const entities = ref<Array<{ id: string; name: string; kind: string }>>([])
const loading = ref(false)
const inputRef = ref<InputInst | null>(null)
const projectId = computed(() => projectStore.activeProject?.id)
let timer: ReturnType<typeof setTimeout> | undefined
let searchToken = 0

interface PaletteCommand {
  key: string
  title: string
  subtitle: string
  to: string
  kindLabel?: string
  projectId?: string
}

const projectCommands = computed<PaletteCommand[]>(() =>
  [...projectStore.projects]
    .sort((left, right) => {
      const pinned =
        Number(projectStore.isPinned(right.id)) - Number(projectStore.isPinned(left.id))
      if (pinned !== 0) return pinned
      const leftRecent = projectStore.recentIds.indexOf(left.id)
      const rightRecent = projectStore.recentIds.indexOf(right.id)
      if (leftRecent !== -1 || rightRecent !== -1) {
        if (leftRecent === -1) return 1
        if (rightRecent === -1) return -1
        return leftRecent - rightRecent
      }
      return right.updatedAt.localeCompare(left.updatedAt)
    })
    .map((project) => ({
      key: `project:${project.id}`,
      title: `切换到《${project.title}》`,
      subtitle: `${project.genre} · ${project.platform} · ${project.archivedChapters}/${project.totalChapters} 章${
        project.id === projectId.value ? ' · 当前项目' : ''
      }`,
      to: `/p/${project.id}/command`,
      kindLabel: '项目',
      projectId: project.id,
    })),
)

const baseCommands = computed<PaletteCommand[]>(() => {
  const id = projectId.value
  return [
    { key: 'shelf', title: '打开书架', subtitle: '项目列表与导入导出', to: '/' },
    { key: 'onboarding', title: '新建项目', subtitle: '5 步开书向导', to: '/onboarding' },
    {
      key: 'command',
      title: '打开指挥台',
      subtitle: '进度、阶段轨与门控',
      to: id ? `/p/${id}/command` : '/',
    },
    {
      key: 'manuscript',
      title: '打开稿件台',
      subtitle: '正文编辑与批注',
      to: id
        ? `/p/${id}/manuscript/${Math.max(1, (projectStore.activeProject?.archivedChapters ?? 0) + 1)}`
        : '/',
    },
    {
      key: 'outline',
      title: '打开章卡表',
      subtitle: '章卡与节拍',
      to: id ? `/p/${id}/outline` : '/',
    },
    {
      key: 'world',
      title: '打开设定集',
      subtitle: '八类账本与对账',
      to: id ? `/p/${id}/world` : '/',
    },
    {
      key: 'quality',
      title: '打开质量台',
      subtitle: '15 维评分与趋势',
      to: id ? `/p/${id}/quality` : '/',
    },
    {
      key: 'trace',
      title: '打开轨迹台',
      subtitle: 'run 与事件回放',
      to: id ? `/p/${id}/trace` : '/',
    },
    {
      key: 'plugin-views',
      title: '打开插件视图',
      subtitle: '插件页面与风格视图',
      to: id ? `/p/${id}/plugin` : '/',
    },
    { key: 'plugins', title: '打开插件台', subtitle: '安装、权限与运行时', to: '/plugins' },
    { key: 'settings', title: '打开设置', subtitle: '模型、密钥、预算与数据', to: '/settings' },
    ...projectCommands.value,
  ]
})

const commandResults = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return baseCommands.value
  return baseCommands.value.filter(
    (command) =>
      command.title.toLowerCase().includes(keyword) ||
      command.subtitle.toLowerCase().includes(keyword),
  )
})

const chapterResults = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return []
  return chapters.value
    .filter(
      (chapter) =>
        String(chapter.chapterNo).includes(keyword) ||
        chapter.title.toLowerCase().includes(keyword),
    )
    .slice(0, 8)
})

const entityResults = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return []
  return entities.value
    .filter(
      (entity) =>
        entity.name.toLowerCase().includes(keyword) || entity.kind.toLowerCase().includes(keyword),
    )
    .slice(0, 8)
})

let jumpToken = 0
async function loadJumpTargets(): Promise<void> {
  const targetProject = projectId.value
  if (!window.ink || !targetProject) return
  const token = ++jumpToken
  try {
    const [nextChapters, nextEntities] = await Promise.all([
      window.ink.outline.list(targetProject),
      window.ink.worldbook.entities(targetProject),
    ])
    if (token !== jumpToken || projectId.value !== targetProject) return
    chapters.value = nextChapters.map((chapter) => ({
      chapterNo: chapter.chapterNo,
      title: chapter.title,
      status: chapter.status,
    }))
    entities.value = nextEntities.map((entity) => ({
      id: entity.id,
      name: entity.name,
      kind: entity.kind,
    }))
  } catch {
    if (token === jumpToken) {
      chapters.value = []
      entities.value = []
    }
  }
}

watch(
  () => ui.commandOpen,
  (open) => {
    if (!open) return
    query.value = ''
    hits.value = []
    loading.value = false
    void loadJumpTargets()
    void nextTick(() => inputRef.value?.focus())
  },
)

watch(query, (value) => {
  if (timer) clearTimeout(timer)
  const trimmed = value.trim()
  if (!trimmed || !projectId.value) {
    // 清空/切项目后，正在飞的旧检索必须失效，不能把旧结果写回空面板。
    searchToken += 1
    hits.value = []
    loading.value = false
    return
  }
  loading.value = true
  timer = setTimeout(() => void search(trimmed), 160)
})

async function search(value: string): Promise<void> {
  const targetProject = projectId.value
  if (!window.ink || !targetProject) {
    loading.value = false
    return
  }
  const token = ++searchToken
  try {
    const next = await window.ink.search.query(targetProject, value, 20)
    if (token !== searchToken || projectId.value !== targetProject) return
    hits.value = next
  } catch {
    if (token === searchToken) hits.value = []
  } finally {
    if (token === searchToken) loading.value = false
  }
}

function close(): void {
  ui.commandOpen = false
}

function onPaletteKeydown(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return
  const results = [
    ...document.querySelectorAll<HTMLButtonElement>('.command-panel .command-result'),
  ]
  if (results.length === 0) return
  const active = document.activeElement
  const index = results.findIndex((button) => button === active)
  if (event.key === 'Enter') {
    if (index >= 0) return
    event.preventDefault()
    results[0]?.click()
    return
  }
  event.preventDefault()
  const next =
    event.key === 'ArrowDown'
      ? index < 0
        ? 0
        : Math.min(results.length - 1, index + 1)
      : index < 0
        ? results.length - 1
        : Math.max(0, index - 1)
  results[next]?.focus()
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
  } else if (
    hit.source === 'reviews' ||
    hit.source === 'summary' ||
    hit.source === 'checks' ||
    hit.source === 'handoff'
  ) {
    const chapterNo = /ch(\d{3,})\./u.exec(hit.path)?.[1]
    void router.push(
      chapterNo
        ? `/p/${projectId.value}/manuscript/${Number(chapterNo)}`
        : `/p/${projectId.value}/quality`,
    )
  } else {
    void router.push(`/p/${projectId.value}/command`)
  }
  close()
}

function runCommand(command: PaletteCommand): void {
  if (command.projectId) projectStore.select(command.projectId)
  void router.push(command.to)
  close()
}

function openChapter(chapterNo: number): void {
  if (!projectId.value) return
  void router.push(`/p/${projectId.value}/manuscript/${chapterNo}`)
  close()
}

function openEntity(): void {
  if (!projectId.value) return
  void router.push(`/p/${projectId.value}/world`)
  close()
}
</script>

<template>
  <div v-if="ui.commandOpen" class="command-overlay" @click.self="close">
    <div class="command-panel" @keydown="onPaletteKeydown">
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
        <button
          v-for="command in commandResults"
          :key="`cmd-${command.key}`"
          type="button"
          class="command-result"
          @click="runCommand(command)"
        >
          <div class="command-result-head">
            <strong>{{ command.title }}</strong>
            <span class="ink-chip">{{ command.kindLabel ?? '命令' }}</span>
          </div>
          <p>{{ command.subtitle }}</p>
        </button>
        <button
          v-for="chapter in chapterResults"
          :key="`chapter-${chapter.chapterNo}`"
          type="button"
          class="command-result"
          @click="openChapter(chapter.chapterNo)"
        >
          <div class="command-result-head">
            <strong>第{{ chapter.chapterNo }}章 · {{ chapter.title }}</strong>
            <span class="ink-chip">{{ chapter.status }}</span>
          </div>
          <p>跳转到稿件台</p>
        </button>
        <button
          v-for="entity in entityResults"
          :key="`entity-${entity.id}`"
          type="button"
          class="command-result"
          @click="openEntity()"
        >
          <div class="command-result-head">
            <strong>{{ entity.name }}</strong>
            <span class="ink-chip">{{ entity.kind }}</span>
          </div>
          <p>在设定集查看</p>
        </button>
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
        <div
          v-if="
            !loading &&
            query.trim() &&
            hits.length === 0 &&
            chapterResults.length === 0 &&
            entityResults.length === 0 &&
            commandResults.length === 0
          "
          class="command-empty"
        >
          没有匹配结果；试试更短的关键词。
        </div>
        <div v-if="!query.trim() && commandResults.length === 0" class="command-empty">
          输入关键词开始检索；结果来自当前项目目录。
        </div>
      </div>
    </div>
  </div>
</template>
