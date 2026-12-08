<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { NInput, NTag } from 'naive-ui'
import type { InputInst } from 'naive-ui'
import type { ProjectSummary } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'
import { useSyncStore } from '@/stores/sync'
import { useUiStore } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const store = useProjectStore()
const sync = useSyncStore()
const ui = useUiStore()
const query = ref('')
const root = ref<HTMLElement | null>(null)
const inputRef = ref<InputInst | null>(null)

const open = computed({
  get: () => ui.projectSwitcherOpen,
  set: (value: boolean) => {
    ui.projectSwitcherOpen = value
  },
})
const active = computed(() => store.activeProject)
const runningCount = computed(() => store.projects.filter((item) => sync.isBusy(item.id)).length)

const projects = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return [...store.projects]
    .filter(
      (project) =>
        !keyword ||
        project.title.toLowerCase().includes(keyword) ||
        project.genre.toLowerCase().includes(keyword) ||
        project.platform.toLowerCase().includes(keyword) ||
        project.author?.toLowerCase().includes(keyword) ||
        project.tags?.some((tag) => tag.toLowerCase().includes(keyword)),
    )
    .sort((left, right) => {
      const pinned = Number(store.isPinned(right.id)) - Number(store.isPinned(left.id))
      if (pinned !== 0) return pinned
      const leftRecent = store.recentIds.indexOf(left.id)
      const rightRecent = store.recentIds.indexOf(right.id)
      if (leftRecent !== -1 || rightRecent !== -1) {
        if (leftRecent === -1) return 1
        if (rightRecent === -1) return -1
        return leftRecent - rightRecent
      }
      return right.updatedAt.localeCompare(left.updatedAt)
    })
})

function nextChapter(project: ProjectSummary): number {
  return Math.max(1, Math.min(project.totalChapters, project.archivedChapters + 1))
}

function targetFor(project: ProjectSummary): string | null {
  const name = String(route.name ?? '')
  const id = project.id
  if (name === 'manuscript') return `/p/${id}/manuscript/${nextChapter(project)}`
  if (name === 'command') return `/p/${id}/command`
  if (name === 'outline') return `/p/${id}/outline`
  if (name === 'world') return `/p/${id}/world`
  if (name === 'quality') return `/p/${id}/quality`
  if (name === 'trace') return `/p/${id}/trace`
  if (name.startsWith('plugin')) return `/p/${id}/plugin`
  // 设置页跟随当前项目；插件台、开书向导是全局页面，不强行跳走。
  if (name === 'settings' || name === 'plugins' || name === 'onboarding') return null
  return `/p/${id}/command`
}

function choose(project: ProjectSummary): void {
  if (!store.select(project.id)) return
  const target = targetFor(project)
  close()
  if (target) void router.push(target)
}

function chooseFirst(): void {
  const first = projects.value[0]
  if (first) choose(first)
}

function toggle(): void {
  open.value = !open.value
  if (open.value) {
    query.value = ''
    void nextTick(() => inputRef.value?.focus())
  }
}

function close(): void {
  open.value = false
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!open.value) return
  const target = event.target
  if (target instanceof Node && root.value?.contains(target)) return
  close()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

watch(open, (value) => {
  if (value) void nextTick(() => inputRef.value?.focus())
})

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <div ref="root" class="project-switcher titlebar-project">
    <button
      type="button"
      class="project-switcher-trigger"
      :class="{ open }"
      aria-haspopup="listbox"
      :aria-expanded="open"
      title="切换项目（Ctrl+Shift+P）"
      @click="toggle"
    >
      <span class="project-switcher-caption">当前项目</span>
      <strong>{{ active?.title ?? '未打开项目' }}</strong>
      <n-tag v-if="active" size="small" :bordered="false" type="warning">
        {{ active.genre }} · {{ active.platform }}
      </n-tag>
      <span v-if="runningCount" class="project-switcher-live" title="后台有项目正在运行">
        {{ runningCount }} 运行中
      </span>
      <span class="project-switcher-caret" aria-hidden="true">▾</span>
    </button>

    <div v-if="open" class="project-switcher-panel" role="listbox" @keydown="onKeydown">
      <div class="project-switcher-head">
        <div>
          <p class="eyebrow">Projects</p>
          <strong>切换项目</strong>
        </div>
        <span class="ink-muted">{{ store.projects.length }} 本</span>
      </div>
      <n-input
        ref="inputRef"
        v-model:value="query"
        size="small"
        clearable
        placeholder="搜索书名 / 题材 / 平台 / 标签"
        @keydown.esc="close"
        @keydown.enter.prevent="chooseFirst"
      />
      <div class="project-switcher-list">
        <button
          v-for="project in projects"
          :key="project.id"
          type="button"
          class="project-switcher-item"
          :class="{
            active: project.id === active?.id,
            running: sync.isBusy(project.id),
          }"
          role="option"
          :aria-selected="project.id === active?.id"
          @click="choose(project)"
        >
          <span class="project-switcher-cover" :data-genre="project.genre">
            {{ project.title.slice(0, 1) }}
          </span>
          <span class="project-switcher-main">
            <span class="project-switcher-title">
              <strong>{{ project.title }}</strong>
              <span v-if="store.isPinned(project.id)" class="project-switcher-badge">置顶</span>
              <span v-if="sync.isBusy(project.id)" class="project-switcher-badge running"
                >运行中</span
              >
            </span>
            <span class="ink-muted">
              {{ project.genre }} · {{ project.platform }} · {{ project.archivedChapters }}/{{
                project.totalChapters
              }}
              章<template v-if="project.author"> · {{ project.author }}</template>
            </span>
          </span>
          <span v-if="project.id === active?.id" class="project-switcher-check">当前</span>
        </button>
        <p v-if="projects.length === 0" class="project-switcher-empty">
          没有匹配的项目；清空搜索或打开书架。
        </p>
      </div>
      <div class="project-switcher-foot">
        <button type="button" class="shelf-action" @click="router.push('/')">打开书架</button>
        <button type="button" class="shelf-action" @click="router.push('/onboarding')">
          新建项目
        </button>
        <span class="ink-muted">Ctrl Shift P</span>
      </div>
    </div>
  </div>
</template>
