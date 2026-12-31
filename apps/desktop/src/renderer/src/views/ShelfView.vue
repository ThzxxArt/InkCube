<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  NButton,
  NInput,
  NInputNumber,
  NModal,
  NProgress,
  NSelect,
  NSwitch,
  NTag,
  useMessage,
} from 'naive-ui'
import type {
  ExportFormat,
  Genre,
  ImportPreviewResult,
  Platform,
  ProjectSummary,
  StylePackId,
} from '@inkcube/contract'
import PluginSlot from '@/components/PluginSlot.vue'
import { useProjectStore } from '@/stores/project'
import { useSyncStore } from '@/stores/sync'
import { formatLocalDate } from '@/utils/time-format'

const message = useMessage()
const store = useProjectStore()
const sync = useSyncStore()
const router = useRouter()
const route = useRoute()
const query = ref('')
const genreFilter = ref<string>('all')
const statusFilter = ref<'all' | 'writing' | 'completed'>('all')
const sortBy = ref<'activity' | 'recent' | 'score' | 'progress' | 'created'>('activity')
const busy = ref('')

const genreOptions = [
  { label: '全部题材', value: 'all' },
  ...[
    '玄幻',
    '仙侠',
    '奇幻',
    '武侠',
    '都市',
    '历史',
    '军事',
    '言情',
    '悬疑',
    '科幻',
    '游戏竞技',
    '现实题材',
  ].map((value) => ({ label: value, value })),
]
const sortOptions = [
  { label: '最近活动', value: 'activity' },
  { label: '最近打开', value: 'recent' },
  { label: '质量', value: 'score' },
  { label: '进度', value: 'progress' },
  { label: '创建时间', value: 'created' },
]
const statusOptions = [
  { label: '全部状态', value: 'all' },
  { label: '在写', value: 'writing' },
  { label: '已完结', value: 'completed' },
]

const projects = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return store.projects
    .filter((project) => genreFilter.value === 'all' || project.genre === genreFilter.value)
    .filter((project) => statusFilter.value === 'all' || project.status === statusFilter.value)
    .filter(
      (project) =>
        !keyword ||
        project.title.toLowerCase().includes(keyword) ||
        project.genre.toLowerCase().includes(keyword) ||
        project.platform.toLowerCase().includes(keyword) ||
        project.stylePack.toLowerCase().includes(keyword) ||
        project.author?.toLowerCase().includes(keyword) ||
        project.tags?.some((tag) => tag.toLowerCase().includes(keyword)),
    )
    .sort((a, b) => {
      // 置顶项目永远优先，其余按当前排序规则。
      const pinned = Number(store.isPinned(b.id)) - Number(store.isPinned(a.id))
      if (pinned !== 0) return pinned
      if (sortBy.value === 'recent') {
        const left = store.recentIds.indexOf(a.id)
        const right = store.recentIds.indexOf(b.id)
        if (left !== -1 || right !== -1) {
          if (left === -1) return 1
          if (right === -1) return -1
          return left - right
        }
      }
      if (sortBy.value === 'score') return (b.averageScore ?? 0) - (a.averageScore ?? 0)
      if (sortBy.value === 'progress') {
        return b.archivedChapters / b.totalChapters - a.archivedChapters / a.totalChapters
      }
      if (sortBy.value === 'created') {
        return (b.createdAt ?? b.updatedAt).localeCompare(a.createdAt ?? a.updatedAt)
      }
      return b.updatedAt.localeCompare(a.updatedAt)
    })
})

const hasFilters = computed(
  () => Boolean(query.value.trim()) || genreFilter.value !== 'all' || statusFilter.value !== 'all',
)
const recentProjectId = computed(() => store.recentIds[0] ?? '')

function clearFilters(): void {
  query.value = ''
  genreFilter.value = 'all'
  statusFilter.value = 'all'
}

function togglePin(project: ProjectSummary): void {
  const pinned = store.togglePin(project.id)
  message.success(pinned ? `已置顶《${project.title}》` : `已取消置顶《${project.title}》`)
}

function runningOf(project: ProjectSummary): boolean {
  return sync.isBusy(project.id)
}

function healthOf(project: ProjectSummary): 'ok' | 'warn' | 'danger' {
  if (project.health) {
    return project.health === 'green' ? 'ok' : project.health === 'yellow' ? 'warn' : 'danger'
  }
  if (store.detail?.id === project.id) {
    return store.detail.health === 'green'
      ? 'ok'
      : store.detail.health === 'yellow'
        ? 'warn'
        : 'danger'
  }
  if (project.averageScore === null) return 'ok'
  if (project.averageScore >= 120) return 'ok'
  return project.averageScore >= 105 ? 'warn' : 'danger'
}

function healthTitle(project: ProjectSummary): string {
  return healthOf(project) === 'ok' ? '健康' : healthOf(project) === 'warn' ? '需要注意' : '风险'
}

/** 内置示例项目用独立路径标记，避免和作者自己的《雾港档案》混淆。 */
function isSampleProject(project: ProjectSummary): boolean {
  return /(?:^|[\\/])samples[\\/]wugang-archive$/u.test(project.rootPath)
}

function openProject(id: string): void {
  store.select(id)
  void router.push(`/p/${id}/command`)
}

async function createSample(): Promise<void> {
  if (busy.value) return
  busy.value = 'sample'
  try {
    const id = await store.createSample()
    if (id) {
      message.success('示例项目《雾港档案》已创建')
      void router.push(`/p/${id}/command`)
    }
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = ''
  }
}

/* ---------------------------- 复制项目 ---------------------------- */
const showCopy = ref(false)
const copyForm = reactive({ title: '', rootPath: '' })
const copySource = ref<ProjectSummary | null>(null)
const copyBusy = ref(false)

function openCopy(project: ProjectSummary): void {
  copySource.value = project
  copyForm.title = `${project.title}·副本`
  copyForm.rootPath = ''
  showCopy.value = true
}

async function pickCopyDirectory(): Promise<void> {
  const selected = await window.ink?.fs.pickDirectory()
  if (selected) copyForm.rootPath = selected
}

async function confirmCopy(): Promise<void> {
  if (!copySource.value || !window.ink || copyBusy.value) return
  copyBusy.value = true
  try {
    await window.ink.project.copy({
      projectId: copySource.value.id,
      title: copyForm.title.trim(),
      rootPath: copyForm.rootPath.trim(),
    })
    await store.refresh()
    showCopy.value = false
    message.success('项目已复制（仅复制大纲 / 账本，不含正文）')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    copyBusy.value = false
  }
}

/* ---------------------------- 删除项目 ---------------------------- */
const showDelete = ref(false)
const deleteTarget = ref<ProjectSummary | null>(null)
const deleteConfirm = ref('')
const deleteBusy = ref(false)

function openDelete(project: ProjectSummary): void {
  deleteTarget.value = project
  deleteConfirm.value = ''
  showDelete.value = true
}

async function confirmDelete(): Promise<void> {
  if (!deleteTarget.value || !window.ink || deleteBusy.value) return
  if (deleteConfirm.value.trim() !== deleteTarget.value.title) {
    message.warning('请输入完整书名以确认删除')
    return
  }
  deleteBusy.value = true
  try {
    const result = await window.ink.project.delete({
      projectId: deleteTarget.value.id,
      confirmTitle: deleteConfirm.value.trim(),
    })
    await store.refresh()
    showDelete.value = false
    message.success(`已移入回收区：${result.movedTo}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    deleteBusy.value = false
  }
}

/* ---------------------------- 导出项目 ---------------------------- */
const showExport = ref(false)
const exportTarget = ref<ProjectSummary | null>(null)
const exportFormat = ref<ExportFormat>('md')
const exportIncludeToc = ref(true)
const exportBusy = ref(false)
const exportResult = ref<string>('')
const exportFormats: Array<{
  label: string
  value: ExportFormat
  extension: string
  description: string
  wide?: boolean
}> = [
  {
    label: 'Markdown',
    value: 'md',
    extension: '.md',
    description: '保留标题与分章，适合继续编辑或导入其它写作工具。',
  },
  {
    label: '纯文本',
    value: 'txt',
    extension: '.txt',
    description: '仅正文与章节标题，兼容所有阅读器与投稿系统。',
  },
  {
    label: 'DOCX',
    value: 'docx',
    extension: '.docx',
    description: 'Word 文档，适合打印、批注与编辑协作。',
  },
  {
    label: 'EPUB 3',
    value: 'epub',
    extension: '.epub',
    description: '电子书格式，带目录与章节导航，适合试读分发。',
  },
  {
    label: '.inkproject 整包',
    value: 'bundle',
    extension: '.inkproject',
    description: '正文、大纲、素材、账本、SQLite 快照与用户快照的完整备份，可恢复整本书。',
    wide: true,
  },
]
const exportSupportsToc = computed(
  () => exportFormat.value === 'md' || exportFormat.value === 'docx',
)
const selectedExportFormat = computed(
  () => exportFormats.find((item) => item.value === exportFormat.value) ?? exportFormats[0]!,
)

function selectExportFormat(format: ExportFormat): void {
  exportFormat.value = format
  exportResult.value = ''
}

function openExport(project: ProjectSummary): void {
  exportTarget.value = project
  exportFormat.value = 'md'
  exportIncludeToc.value = true
  exportResult.value = ''
  showExport.value = true
}

async function confirmExport(): Promise<void> {
  if (!exportTarget.value || !window.ink || exportBusy.value) return
  exportBusy.value = true
  try {
    const result = await window.ink.export.project(exportTarget.value.id, {
      format: exportFormat.value,
      includeToc: exportIncludeToc.value,
    })
    exportResult.value = result.path
    message.success(`已导出 ${Math.round(result.bytes / 1024)} KB`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    exportBusy.value = false
  }
}

async function reveal(path: string): Promise<void> {
  await window.ink?.fs.reveal(path)
}

/* ---------------------------- 恢复 .inkproject ---------------------------- */
const showRestore = ref(false)
const restoreBusy = ref(false)
const restoreForm = reactive({ bundlePath: '', targetPath: '' })

function openRestore(): void {
  restoreForm.bundlePath = ''
  restoreForm.targetPath = ''
  showRestore.value = true
}

async function pickRestoreBundle(): Promise<void> {
  const selected = await window.ink?.fs.pickFile([
    { name: 'InkCube 项目包', extensions: ['inkproject', 'zip'] },
  ])
  if (selected) restoreForm.bundlePath = selected
}

async function pickRestoreDirectory(): Promise<void> {
  const selected = await window.ink?.fs.pickDirectory()
  if (selected) restoreForm.targetPath = selected
}

async function confirmRestore(): Promise<void> {
  if (!window.ink || restoreBusy.value) return
  if (!restoreForm.bundlePath.trim() || !restoreForm.targetPath.trim()) {
    message.warning('请选择 .inkproject 包和目标空目录')
    return
  }
  restoreBusy.value = true
  try {
    const project = await window.ink.project.restore({
      bundlePath: restoreForm.bundlePath.trim(),
      targetPath: restoreForm.targetPath.trim(),
    })
    await store.refresh()
    store.select(project.id)
    showRestore.value = false
    message.success(`已恢复《${project.title}》`)
    void router.push(`/p/${project.id}/command`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    restoreBusy.value = false
  }
}

/* ---------------------------- 导入既有稿 ---------------------------- */
const showImport = ref(false)
const importModel = ref<'new' | 'active'>('new')
const importForm = reactive({
  filePath: '',
  chapterRegex: '',
  includePreamble: true,
  title: '',
  genre: '悬疑' as Genre,
  platform: 'fanqie' as Platform,
  stylePack: 'cold-suspense' as StylePackId,
  rootPath: '',
  wordsMin: 2600,
  wordsMax: 3400,
  budget: 30,
  projectId: '',
})
const preview = ref<ImportPreviewResult | null>(null)
const previewParams = ref<{
  filePath: string
  chapterRegex: string
  includePreamble: boolean
} | null>(null)
let previewToken = 0
let pendingImportProjectId = ''
const previewStale = computed(() => {
  if (!preview.value || !previewParams.value) return false
  return (
    previewParams.value.filePath !== importForm.filePath ||
    previewParams.value.chapterRegex !== importForm.chapterRegex.trim() ||
    previewParams.value.includePreamble !== importForm.includePreamble
  )
})
const importBusy = ref(false)
const importPreviewBusy = ref(false)
const importPlatformOptions = [
  { label: '番茄', value: 'fanqie' },
  { label: '起点', value: 'qidian' },
  { label: '七猫', value: 'qimao' },
  { label: '晋江', value: 'jinjiang' },
  { label: '不限', value: 'none' },
]
const importStyleOptions = [
  { label: '冷硬悬疑', value: 'cold-suspense' },
  { label: '热血玄幻', value: 'hot-xuanhuan' },
  { label: '甜宠言情', value: 'sweet-romance' },
  { label: '古风雅致', value: 'ancient-elegant' },
  { label: '都市现实', value: 'urban-realist' },
  { label: '硬科幻', value: 'sci-fi-hard' },
  { label: '武侠古典', value: 'wuxia-classic' },
  { label: '轻喜日常', value: 'light-comedy' },
  { label: 'none（不指定）', value: 'none' },
]

function openImport(): void {
  Object.assign(importForm, {
    filePath: '',
    chapterRegex: '',
    includePreamble: true,
    title: '',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    rootPath: '',
    wordsMin: 2600,
    wordsMax: 3400,
    budget: 30,
    projectId: store.activeProject?.id ?? '',
  })
  preview.value = null
  previewToken += 1
  pendingImportProjectId = ''
  importModel.value = store.projects.length > 0 ? 'active' : 'new'
  showImport.value = true
}

async function pickImportFile(): Promise<void> {
  const selected = await window.ink?.fs.pickFile([
    { name: '文本 / Markdown', extensions: ['txt', 'md', 'markdown'] },
  ])
  if (!selected) return
  importForm.filePath = selected
  const base = selected.split(/[\\/]/u).at(-1) ?? ''
  if (!importForm.title) importForm.title = base.replace(/\.(txt|md|markdown)$/iu, '')
  // 等参数变更 watcher 先清掉旧预览，再为新文件发起预览（避免自己刚发的请求被失效）。
  await nextTick()
  await previewImport()
}

async function previewImport(): Promise<void> {
  if (!window.ink || !importForm.filePath) return
  const targetParams = {
    filePath: importForm.filePath,
    chapterRegex: importForm.chapterRegex.trim(),
    includePreamble: importForm.includePreamble,
  }
  const token = ++previewToken
  importPreviewBusy.value = true
  try {
    const result = await window.ink.import.preview(
      targetParams.filePath,
      targetParams.chapterRegex || undefined,
      targetParams.includePreamble,
    )
    if (token !== previewToken) return
    preview.value = result
    previewParams.value = targetParams
    message.success(`识别到 ${result.chapters.length} 段章节边界`)
  } catch (error) {
    if (token === previewToken) {
      preview.value = null
      previewParams.value = null
      message.error(error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (token === previewToken) importPreviewBusy.value = false
  }
}

// 文件或切分选项变化后旧预览立即失效；旧请求响应也不能覆盖新状态。
watch(
  () => [importForm.filePath, importForm.chapterRegex, importForm.includePreamble] as const,
  () => {
    previewToken += 1
    preview.value = null
    previewParams.value = null
    importPreviewBusy.value = false
  },
)

async function pickImportDirectory(): Promise<void> {
  const selected = await window.ink?.fs.pickDirectory()
  if (selected) importForm.rootPath = selected
}

async function confirmImport(): Promise<void> {
  if (!window.ink || !preview.value || importBusy.value) return
  if (previewStale.value) {
    message.warning('切分选项或文件已变化，请重新预览后再确认导入')
    return
  }
  // 快照点击确认时的预览与表单：之后用户改文件/正则或切预览不能影响已开始的导入。
  const targetModel = importModel.value
  const targetPreview = preview.value.chapters.map((chapter) => ({
    title: chapter.title,
    content: chapter.content,
    startLine: chapter.startLine,
    chars: chapter.chars,
  }))
  const targetSource = importForm.filePath
  const targetForm = {
    projectId: importForm.projectId,
    title: importForm.title.trim(),
    genre: importForm.genre,
    platform: importForm.platform,
    stylePack: importForm.stylePack,
    rootPath: importForm.rootPath.trim(),
    wordsMin: importForm.wordsMin,
    wordsMax: importForm.wordsMax,
    budget: importForm.budget,
  }
  importBusy.value = true
  try {
    let projectId = targetModel === 'new' ? pendingImportProjectId : targetForm.projectId
    if (targetModel === 'new') {
      if (!targetForm.title || !targetForm.rootPath) {
        throw new Error('请填写书名并选择项目目录')
      }
      if (!projectId) {
        projectId =
          (await store.create({
            title: targetForm.title,
            genre: targetForm.genre,
            platform: targetForm.platform,
            stylePack: targetForm.stylePack,
            totalChapters: targetPreview.length,
            wordsMin: targetForm.wordsMin,
            wordsMax: targetForm.wordsMax,
            budgetCents: Math.round(targetForm.budget * 100),
            rootPath: targetForm.rootPath,
          })) ?? ''
        if (projectId) pendingImportProjectId = projectId
      }
      if (projectId) await window.ink.project.confirmStyle(projectId)
    }
    if (!projectId) throw new Error('请选择目标项目')
    // 预览结果是 Vue reactive 数组，IPC 结构化克隆前必须转成纯对象。
    const imported = await window.ink.import.commit(projectId, {
      chapters: targetPreview,
      source: targetSource,
    })
    pendingImportProjectId = ''
    await store.refresh()
    store.select(projectId)
    showImport.value = false
    message.success(`已导入 ${imported.length} 章，状态为 P3（草稿）`)
    void router.push(`/p/${projectId}/command`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    importBusy.value = false
  }
}

onMounted(() => {
  void store.load()
  if (route.query.import === '1') {
    openImport()
    consumeImportQuery()
  }
})

function consumeImportQuery(): void {
  if (route.query.import !== '1') return
  const query = { ...route.query }
  delete query.import
  void router.replace({ path: route.path, query })
}
</script>

<template>
  <section class="page shelf-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Shelf</p>
        <h1>书架</h1>
        <p class="ink-muted">
          一本书一个本地目录；可 git、可手改、可整包带走。当前共
          {{ store.projects.length }} 个项目。
        </p>
      </div>
      <div class="page-actions">
        <n-button secondary @click="openImport">导入既有稿件</n-button>
        <n-button secondary @click="openRestore">恢复项目包</n-button>
        <n-button secondary :loading="busy === 'sample'" @click="createSample"
          >打开示例项目</n-button
        >
        <n-button type="primary" @click="router.push('/onboarding')">新建项目</n-button>
      </div>
    </header>

    <div class="panel shelf-toolbar">
      <n-input v-model:value="query" clearable placeholder="搜索书名 / 平台" />
      <n-select v-model:value="genreFilter" :options="genreOptions" />
      <n-select v-model:value="statusFilter" :options="statusOptions" />
      <n-select v-model:value="sortBy" :options="sortOptions" />
    </div>

    <div v-if="store.loading" class="empty-panel">正在读取书架…</div>

    <div v-else-if="store.projects.length === 0" class="empty-panel">
      <h2>书架还是空的</h2>
      <p class="ink-muted">从 5 步开书向导开始，或打开示例项目《雾港档案》。</p>
      <div class="page-actions">
        <n-button type="primary" @click="router.push('/onboarding')">新建项目</n-button>
        <n-button secondary :loading="busy === 'sample'" @click="createSample"
          >打开示例项目</n-button
        >
        <n-button secondary @click="openImport">导入既有稿件</n-button>
      </div>
    </div>

    <div v-else class="shelf-results">
      <div class="shelf-summary">
        <span class="ink-muted">
          显示 {{ projects.length }} / 共 {{ store.projects.length }} 个项目
          <template v-if="store.pinnedIds.length"> · {{ store.pinnedIds.length }} 个置顶 </template>
        </span>
        <button v-if="hasFilters" type="button" class="shelf-action" @click="clearFilters">
          清除筛选
        </button>
      </div>

      <div v-if="projects.length === 0" class="empty-panel shelf-filter-empty">
        <h2>没有匹配的项目</h2>
        <p class="ink-muted">当前筛选条件下没有项目；可以清除筛选或换个关键词。</p>
        <n-button secondary @click="clearFilters">清除筛选</n-button>
      </div>

      <div v-else class="shelf-grid">
        <article
          v-for="project in projects"
          :key="project.id"
          class="project-card"
          tabindex="0"
          :aria-label="`打开《${project.title}》`"
          @click="openProject(project.id)"
          @keydown.enter.self.prevent="openProject(project.id)"
          @keydown.space.self.prevent="openProject(project.id)"
        >
          <div class="project-cover" :data-genre="project.genre">
            <span>{{ project.title.slice(0, 1) }}</span>
          </div>
          <div class="project-body">
            <div class="project-title-row">
              <h2>{{ project.title }}</h2>
              <div class="project-title-tags">
                <n-tag v-if="isSampleProject(project)" size="small" :bordered="false" type="info"
                  >示例</n-tag
                >
                <n-tag size="small" :bordered="false" type="warning">{{ project.genre }}</n-tag>
                <button
                  type="button"
                  class="project-pin"
                  :class="{ pinned: store.isPinned(project.id) }"
                  :title="store.isPinned(project.id) ? '取消置顶' : '置顶项目'"
                  :aria-label="store.isPinned(project.id) ? '取消置顶' : '置顶项目'"
                  @click.stop="togglePin(project)"
                >
                  {{ store.isPinned(project.id) ? '★' : '☆' }}
                </button>
              </div>
            </div>
            <div v-if="runningOf(project) || project.id === recentProjectId" class="project-badges">
              <span v-if="runningOf(project)" class="project-badge running">
                <i aria-hidden="true" />运行中
              </span>
              <span v-if="project.id === recentProjectId" class="project-badge">最近打开</span>
            </div>
            <p class="ink-muted">
              {{ project.platform }} · {{ project.stylePack }} · {{ project.archivedChapters }}/{{
                project.totalChapters
              }}
              章<template v-if="project.author"> · {{ project.author }}</template>
            </p>
            <p v-if="project.tags?.length" class="project-tag-row">
              <span v-for="tag in project.tags" :key="tag" class="ink-chip">{{ tag }}</span>
            </p>
            <n-progress
              type="line"
              :percentage="
                Math.round((project.archivedChapters / Math.max(1, project.totalChapters)) * 100)
              "
              :show-indicator="false"
              color="var(--ink-accent)"
            />
            <div class="project-meta">
              <span
                >均分 <strong>{{ project.averageScore ?? '—' }}</strong></span
              >
              <span>最近活动 {{ formatLocalDate(project.updatedAt) }}</span>
              <span class="health-dot" :class="healthOf(project)" :title="healthTitle(project)" />
            </div>
            <div @click.stop>
              <plugin-slot slot="shelf.card.badge" variant="chips" compact />
            </div>
            <div class="shelf-actions" @click.stop>
              <button type="button" class="shelf-action" @click="openCopy(project)">复制</button>
              <button type="button" class="shelf-action" @click="openExport(project)">导出</button>
              <button type="button" class="shelf-action danger" @click="openDelete(project)">
                删除
              </button>
            </div>
          </div>
        </article>
      </div>
    </div>

    <n-modal
      v-model:show="showDelete"
      preset="card"
      title="删除项目"
      class="entity-modal"
      :bordered="false"
    >
      <p class="ink-muted">
        项目不会直接销毁，将移动到应用数据目录的
        <code>backups/deleted-*/</code> 回收区。请输入书名确认：
      </p>
      <p class="panel-note">
        <strong>{{ deleteTarget?.title }}</strong>
      </p>
      <n-input v-model:value="deleteConfirm" :placeholder="deleteTarget?.title" />
      <div class="page-actions wrap" style="margin-top: 16px">
        <n-button @click="showDelete = false">取消</n-button>
        <n-button
          type="error"
          :loading="deleteBusy"
          :disabled="deleteConfirm.trim() !== deleteTarget?.title"
          @click="confirmDelete"
          >移入回收区</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showCopy"
      preset="card"
      title="复制项目"
      class="entity-modal"
      :bordered="false"
    >
      <p class="ink-muted">复制大纲与账本作为新书起点，不复制正文。风格包与平台保持不变。</p>
      <label class="field"><span>新书名</span><n-input v-model:value="copyForm.title" /></label>
      <label class="field">
        <span>新项目目录</span>
        <div style="display: flex; gap: 8px">
          <n-input v-model:value="copyForm.rootPath" readonly placeholder="选择空目录" />
          <n-button secondary @click="pickCopyDirectory">选择</n-button>
        </div>
      </label>
      <div class="page-actions wrap">
        <n-button @click="showCopy = false">取消</n-button>
        <n-button
          type="primary"
          :loading="copyBusy"
          :disabled="!copyForm.title.trim() || !copyForm.rootPath.trim()"
          @click="confirmCopy"
          >复制</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showExport"
      preset="card"
      title="导出项目"
      class="entity-modal export-modal"
      :bordered="false"
    >
      <div class="export-target">
        <span class="export-target-label">当前项目</span>
        <strong>{{ exportTarget?.title ?? '—' }}</strong>
        <span class="ink-muted">
          已归档 {{ exportTarget?.archivedChapters ?? 0 }} / {{ exportTarget?.totalChapters ?? 0 }}
          章 · 写入项目目录 exports/
        </span>
      </div>

      <div class="export-format-label" id="export-format-label">选择导出格式</div>
      <div class="export-format-grid" role="radiogroup" aria-labelledby="export-format-label">
        <button
          v-for="format in exportFormats"
          :key="format.value"
          type="button"
          role="radio"
          class="export-format-card"
          :class="{ active: exportFormat === format.value, wide: format.wide }"
          :aria-checked="exportFormat === format.value"
          @click="selectExportFormat(format.value)"
        >
          <span class="export-format-head">
            <strong>{{ format.label }}</strong>
            <code>{{ format.extension }}</code>
          </span>
          <small>{{ format.description }}</small>
        </button>
      </div>

      <div v-if="exportSupportsToc" class="switch-row export-toc-row">
        <span>生成目录</span>
        <n-switch v-model:value="exportIncludeToc" />
      </div>
      <p class="panel-note export-format-note">
        将导出为 {{ selectedExportFormat.label }}（{{ selectedExportFormat.extension }}）。
        <template v-if="exportFormat === 'bundle'">
          整包会排除导出目录与恢复状态，不包含 API Key，可在书架“恢复项目包”还原。
        </template>
        <template v-else-if="exportFormat === 'epub'"> EPUB 3 自带目录与章节导航。 </template>
      </p>
      <div v-if="exportResult" class="export-result" role="status">
        <span class="export-result-label">已写入</span>
        <code>{{ exportResult }}</code>
      </div>
      <div class="page-actions wrap">
        <n-button @click="showExport = false">关闭</n-button>
        <n-button v-if="exportResult" secondary @click="reveal(exportResult)"
          >打开所在文件夹</n-button
        >
        <n-button type="primary" :loading="exportBusy" @click="confirmExport"
          >导出 {{ selectedExportFormat.extension }}</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showRestore"
      preset="card"
      title="恢复 .inkproject 项目包"
      class="entity-modal"
      :bordered="false"
    >
      <p class="ink-muted">
        从整包备份还原一本书；目标目录必须为空。包内包含正文、账本、SQLite 快照与 manifest，不含 API
        Key。
      </p>
      <label class="field">
        <span>项目包</span>
        <div style="display: flex; gap: 8px">
          <n-input
            v-model:value="restoreForm.bundlePath"
            readonly
            placeholder="选择 .inkproject / .zip"
          />
          <n-button secondary @click="pickRestoreBundle">选择</n-button>
        </div>
      </label>
      <label class="field">
        <span>还原到空目录</span>
        <div style="display: flex; gap: 8px">
          <n-input v-model:value="restoreForm.targetPath" readonly placeholder="选择目标目录" />
          <n-button secondary @click="pickRestoreDirectory">选择</n-button>
        </div>
      </label>
      <div class="page-actions wrap">
        <n-button @click="showRestore = false">取消</n-button>
        <n-button
          type="primary"
          :loading="restoreBusy"
          :disabled="!restoreForm.bundlePath.trim() || !restoreForm.targetPath.trim()"
          @click="confirmRestore"
          >恢复项目</n-button
        >
      </div>
    </n-modal>

    <n-modal
      v-model:show="showImport"
      preset="card"
      title="导入既有稿件"
      class="import-modal"
      :bordered="false"
    >
      <div class="nightrun-form">
        <label class="field">
          <span>稿件文件</span>
          <div style="display: flex; gap: 8px">
            <n-input v-model:value="importForm.filePath" readonly placeholder="选择 .txt / .md" />
            <n-button secondary @click="pickImportFile">选择</n-button>
          </div>
        </label>
        <label class="field">
          <span>章节标题正则（可选）</span>
          <n-input v-model:value="importForm.chapterRegex" placeholder="第[0-9]+章" />
        </label>
        <div class="switch-row">
          <span>把卷首内容识别为前言</span>
          <n-switch v-model:value="importForm.includePreamble" />
        </div>
        <div class="page-actions wrap">
          <n-button secondary :loading="importPreviewBusy" @click="previewImport"
            >重新切分预览</n-button
          >
          <span v-if="preview" class="ink-muted"
            >{{ preview.chapters.length }} 章 / 共
            {{ preview.chapters.reduce((sum, chapter) => sum + chapter.chars, 0) }} 字</span
          >
        </div>
      </div>

      <div v-if="preview" class="import-preview">
        <table class="data-table">
          <thead>
            <tr>
              <th>起始行</th>
              <th>标题</th>
              <th>字数</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(chapter, index) in preview.chapters" :key="index">
              <td class="mono">{{ chapter.startLine }}</td>
              <td>{{ chapter.title }}</td>
              <td class="mono">{{ chapter.chars }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="nightrun-form" style="margin-top: 16px">
        <label class="field">
          <span>导入到</span>
          <n-select
            v-model:value="importModel"
            :options="[
              { label: '新建项目', value: 'new' },
              { label: '现有项目', value: 'active' },
            ]"
          />
        </label>
        <template v-if="importModel === 'new'">
          <label class="field"><span>书名</span><n-input v-model:value="importForm.title" /></label>
          <label class="field">
            <span>题材</span>
            <n-select v-model:value="importForm.genre" :options="genreOptions.slice(1)" />
          </label>
          <label class="field">
            <span>平台</span>
            <n-select v-model:value="importForm.platform" :options="importPlatformOptions" />
          </label>
          <label class="field">
            <span>风格包（G-A 一次性锁定）</span>
            <n-select v-model:value="importForm.stylePack" :options="importStyleOptions" />
          </label>
          <label class="field">
            <span>项目目录</span>
            <div style="display: flex; gap: 8px">
              <n-input v-model:value="importForm.rootPath" readonly placeholder="选择空目录" />
              <n-button secondary @click="pickImportDirectory">选择</n-button>
            </div>
          </label>
          <label class="field">
            <span>单章字数区间</span>
            <div style="display: flex; gap: 8px">
              <n-input-number v-model:value="importForm.wordsMin" :min="1" />
              <n-input-number v-model:value="importForm.wordsMax" :min="2" />
            </div>
          </label>
        </template>
        <label v-else class="field">
          <span>现有项目</span>
          <n-select
            v-model:value="importForm.projectId"
            :options="
              store.projects.map((project) => ({ label: project.title, value: project.id }))
            "
          />
        </label>
      </div>

      <p class="panel-note">
        导入后每章状态为 P3 草稿，actor 记为 human:import；落盘前可返回修正边界。
      </p>
      <div class="page-actions wrap">
        <n-button @click="showImport = false">取消</n-button>
        <n-button
          type="primary"
          :loading="importBusy"
          :disabled="!preview || previewStale || preview.chapters.length === 0"
          @click="confirmImport"
          >确认导入 {{ preview?.chapters.length ?? 0 }} 章</n-button
        >
      </div>
    </n-modal>
  </section>
</template>
