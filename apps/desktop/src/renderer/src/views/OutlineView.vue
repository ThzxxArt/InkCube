<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useDataRefresh } from '@/composables/useDataRefresh'
import { NButton, NInput, NInputNumber, NModal, NTag, useMessage } from 'naive-ui'
import type { ChapterPlanInput, OutlineRow } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

const message = useMessage()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const rows = ref<OutlineRow[]>([])
const projectWordTarget = () => ({
  min: projectStore.detail?.wordsMin ?? 2600,
  max: projectStore.detail?.wordsMax ?? 3400,
})
const query = ref('')
const show = ref(false)
const saving = ref(false)
const chapterNo = ref(1)
const filteredRows = computed(() => {
  const keyword = query.value.trim()
  return rows.value.filter(
    (row) =>
      !keyword ||
      row.title.includes(keyword) ||
      String(row.chapterNo).includes(keyword) ||
      row.status.includes(keyword),
  )
})
const form = reactive<ChapterPlanInput>({
  title: '',
  pov: '',
  goal: '',
  obstacle: '',
  hook: '',
  beats: [],
  wordTarget: projectWordTarget(),
})

function tagType(status: string): 'success' | 'warning' | 'info' | 'default' {
  if (status === 'done') return 'success'
  if (status.startsWith('P')) return 'warning'
  return 'default'
}

let loadToken = 0
async function load(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const token = ++loadToken
  const targetProject = projectId.value
  try {
    const next = await window.ink.outline.list(targetProject)
    if (token === loadToken && projectId.value === targetProject) rows.value = next
  } catch (error) {
    if (token === loadToken && projectId.value === targetProject) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }
}

function emptyPlan(title: string): ChapterPlanInput {
  return {
    title,
    pov: '',
    goal: '',
    obstacle: '',
    hook: '',
    beats: Array.from({ length: 6 }, () => ({ goal: '', obstacle: '', turn: '' })),
    wordTarget: projectWordTarget(),
    wordTargetSource: 'manual',
  }
}

function openNew(): void {
  const next = rows.value.reduce((max, row) => Math.max(max, row.chapterNo), 0) + 1
  const total = projectStore.activeProject?.totalChapters ?? next
  if (next > total) {
    message.warning(`目标章数为 ${total} 章；如需继续请先在设置中提高目标章数`)
    return
  }
  chapterNo.value = next
  Object.assign(form, emptyPlan(`第${next}章`))
  show.value = true
}

let editToken = 0
async function openEdit(row: OutlineRow): Promise<void> {
  const targetProject = projectId.value
  const targetChapter = row.chapterNo
  const token = ++editToken
  const plan =
    (window.ink && targetProject
      ? await window.ink.outline.plan(targetProject, targetChapter)
      : null) ?? emptyPlan(row.title)
  // 快速连续点击不同章卡时，旧响应不能覆盖新目标章的表单。
  if (token !== editToken || projectId.value !== targetProject) return
  chapterNo.value = targetChapter
  Object.assign(form, {
    title: plan.title || row.title,
    pov: plan.pov ?? '',
    goal: plan.goal ?? '',
    obstacle: plan.obstacle ?? '',
    hook: plan.hook ?? '',
    beats: plan.beats.length ? plan.beats.map((beat) => ({ ...beat })) : emptyPlan(row.title).beats,
    // 自动卡/旧卡没有 manual 标记时显示项目设置；只有作者显式设置过的
    // 本章合同才显示并保留章卡自己的区间。
    wordTarget: plan.wordTargetSource === 'manual' ? plan.wordTarget : projectWordTarget(),
    wordTargetSource: plan.wordTargetSource === 'manual' ? 'manual' : 'project',
  })
  show.value = true
}

function addBeat(): void {
  if (form.beats.length >= 8) return
  form.beats.push({ goal: '', obstacle: '', turn: '' })
}

function removeBeat(index: number): void {
  if (form.beats.length <= 5) return
  form.beats.splice(index, 1)
}

async function save(): Promise<void> {
  if (!window.ink || !projectId.value) return
  saving.value = true
  try {
    // Electron IPC 使用结构化克隆，不能直接传 Vue reactive Proxy。
    // 显式构造纯对象，避免“An object could not be cloned”。
    const payload: ChapterPlanInput = {
      title: form.title,
      pov: form.pov,
      goal: form.goal,
      obstacle: form.obstacle,
      hook: form.hook,
      beats: form.beats.map((beat) => ({
        goal: beat.goal,
        obstacle: beat.obstacle,
        turn: beat.turn,
      })),
      wordTarget: form.wordTarget
        ? { min: form.wordTarget.min, max: form.wordTarget.max }
        : projectWordTarget(),
      // 章卡表保存是作者显式操作：保存后本章区间作为 manual 合同。
      wordTargetSource: 'manual',
    }
    await window.ink.outline.savePlan(projectId.value, chapterNo.value, payload)
    show.value = false
    await load()
    message.success(`第 ${chapterNo.value} 章章卡已保存`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  void load()
})

watch(projectId, async (next, previous) => {
  if (!next || next === previous) return
  editToken += 1
  rows.value = []
  query.value = ''
  show.value = false
  await load()
})

useDataRefresh(
  ['outline'],
  () => load(),
  180,
  () => projectId.value,
)
</script>

<template>
  <section class="page outline-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Outline</p>
        <h1>章卡表</h1>
        <p class="ink-muted">
          章号、状态与节拍来自项目真实数据；当前共 {{ rows.length }} 章，点“编辑章卡”写入 plans/。
        </p>
      </div>
      <div class="page-actions">
        <n-input
          v-model:value="query"
          class="outline-search"
          clearable
          placeholder="按标题 / 章号 / 状态筛选"
        />
        <n-button type="primary" @click="openNew">新建章卡</n-button>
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
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="chapter in filteredRows" :key="chapter.chapterNo">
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
            <td><n-button size="tiny" text @click="openEdit(chapter)">编辑章卡</n-button></td>
          </tr>
          <tr v-if="filteredRows.length === 0">
            <td colspan="7" class="ink-muted">没有符合条件的章卡；可点击“新建章卡”。</td>
          </tr>
        </tbody>
      </table>
    </section>

    <n-modal
      v-model:show="show"
      preset="card"
      title="章卡编辑"
      class="entity-modal"
      :bordered="false"
    >
      <div class="nightrun-form">
        <label class="field"><span>标题</span><n-input v-model:value="form.title" /></label>
        <label class="field"><span>视角人物</span><n-input v-model:value="form.pov" /></label>
        <label class="field"><span>目标</span><n-input v-model:value="form.goal" /></label>
        <label class="field"><span>核心阻力</span><n-input v-model:value="form.obstacle" /></label>
        <label class="field"><span>章末钩子</span><n-input v-model:value="form.hook" /></label>
        <label class="field">
          <span>目标字数区间</span>
          <div style="display: flex; gap: 8px">
            <n-input-number
              :value="form.wordTarget?.min"
              :min="1"
              @update:value="
                (value) =>
                  (form.wordTarget = {
                    min: value ?? projectWordTarget().min,
                    max: form.wordTarget?.max ?? projectWordTarget().max,
                  })
              "
            />
            <n-input-number
              :value="form.wordTarget?.max"
              :min="2"
              @update:value="
                (value) =>
                  (form.wordTarget = {
                    min: form.wordTarget?.min ?? projectWordTarget().min,
                    max: value ?? projectWordTarget().max,
                  })
              "
            />
          </div>
        </label>
      </div>

      <div class="panel-head">
        <h2>节拍（5–8）</h2>
        <n-button size="tiny" secondary :disabled="form.beats.length >= 8" @click="addBeat"
          >加一拍</n-button
        >
      </div>
      <div v-for="(beat, index) in form.beats" :key="index" class="beat-row">
        <span class="mono">#{{ index + 1 }}</span>
        <n-input v-model:value="beat.goal" placeholder="目标" />
        <n-input v-model:value="beat.obstacle" placeholder="阻力" />
        <n-input v-model:value="beat.turn" placeholder="转折" />
        <n-button size="tiny" text :disabled="form.beats.length <= 5" @click="removeBeat(index)"
          >删</n-button
        >
      </div>

      <div class="page-actions wrap">
        <n-button @click="show = false">取消</n-button>
        <n-button type="primary" :loading="saving" @click="save">保存章卡</n-button>
      </div>
    </n-modal>
  </section>
</template>
