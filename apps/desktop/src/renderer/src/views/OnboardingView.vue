<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NCheckbox, NInput, NInputNumber, NSelect, useMessage } from 'naive-ui'
import type { Genre, Platform, StylePackId } from '@inkcube/contract'
import { useProjectStore } from '@/stores/project'

const message = useMessage()
const router = useRouter()
const projectStore = useProjectStore()
const step = ref(0)
const title = ref('雾港档案')
const genre = ref<Genre>('悬疑')
const platform = ref<Platform>('fanqie')
const stylePack = ref<StylePackId>('cold-suspense')
const premise = ref('')
const chapters = ref<number | null>(120)
const wordsMin = ref<number | null>(2600)
const wordsMax = ref<number | null>(3400)
const budget = ref<number | null>(30)
const rootPath = ref('')
const creating = ref(false)
const error = ref<string | null>(null)
const styleConfirmed = ref(false)
const progress = ref('')
const generated = ref(false)

const steps = ['题材与平台', '一句话种子', '文风层', '运营参数', '蓝图生成']
const genreOptions = [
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
].map((value) => ({ label: value, value }))
const platformOptions = [
  { label: '番茄', value: 'fanqie' },
  { label: '起点', value: 'qidian' },
  { label: '七猫', value: 'qimao' },
  { label: '晋江', value: 'jinjiang' },
  { label: '不限', value: 'none' },
]
const styleOptions = [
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
let unsubscribe: (() => void) | null = null

function next(): void {
  if (step.value === 0 && !rootPath.value) {
    error.value = '请先选择项目目录'
    return
  }
  if (step.value === 2 && !styleConfirmed.value) {
    error.value = '请先确认并锁定风格包（G-A）'
    return
  }
  error.value = null
  if (step.value < steps.length - 1) step.value += 1
  else void finish()
}

async function finish(): Promise<void> {
  if (!rootPath.value) {
    error.value = '请先选择项目目录'
    step.value = 0
    return
  }
  if (!title.value.trim()) {
    error.value = '书名不能为空'
    step.value = 0
    return
  }
  creating.value = true
  error.value = null
  progress.value = '创建项目目录与 SQLite 索引…'
  try {
    const id = await projectStore.create({
      title: title.value.trim(),
      genre: genre.value,
      platform: platform.value,
      stylePack: stylePack.value,
      totalChapters: Math.max(1, Math.round(chapters.value ?? 120)),
      wordsMin: Math.max(1, Math.round(wordsMin.value ?? 2600)),
      wordsMax: Math.max(2, Math.round(wordsMax.value ?? 3400)),
      budgetCents: Math.round((budget.value ?? 30) * 100),
      rootPath: rootPath.value,
    })
    if (!id) throw new Error('项目创建失败')
    if (window.ink) await window.ink.project.confirmStyle(id)
    progress.value = '项目已创建，正在生成蓝图与章卡…'
    if (window.ink) {
      const llm = await window.ink.llm.status()
      if (llm.configured) {
        unsubscribe = window.ink.blueprint.onProgress((text) => {
          progress.value = text
        })
        const report = await window.ink.blueprint.generate(id, {
          chapterCount: 10,
          premise: premise.value.trim() || undefined,
        })
        generated.value = true
        progress.value = `蓝图完成：${report.volumes} 卷 / ${report.chapters} 张章卡 / ${report.entities} 个实体`
        await projectStore.load()
        message.success('蓝图已生成，已停在 G-B 人工确认')
      } else {
        progress.value = '项目已创建。尚未配置 API Key，可稍后在指挥台生成蓝图。'
        message.warning('项目已创建；配置模型 Key 后可生成蓝图')
      }
    }
    void router.push(`/p/${id}/command`)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
    progress.value = ''
  } finally {
    unsubscribe?.()
    unsubscribe = null
    creating.value = false
  }
}

async function pickDirectory(): Promise<void> {
  if (!window.ink) return
  const selected = await window.ink.fs.pickDirectory()
  if (selected) rootPath.value = selected
}

function prev(): void {
  if (step.value > 0) step.value -= 1
}

function goImport(): void {
  void router.push({ path: '/', query: { import: '1' } })
}

onBeforeUnmount(() => {
  unsubscribe?.()
})
</script>

<template>
  <section class="page onboarding-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Onboarding</p>
        <h1>5 步开书</h1>
        <p class="ink-muted">目标 6 分钟；第 3 步风格包必须显式选择，之后一次性锁定。</p>
      </div>
      <div class="page-actions">
        <n-button quaternary @click="goImport">从既有稿导入</n-button>
        <n-button quaternary @click="router.push('/')">退出向导</n-button>
      </div>
    </header>

    <div class="wizard-steps">
      <div
        v-for="(label, index) in steps"
        :key="label"
        class="wizard-step"
        :class="{ active: index === step, done: index < step }"
      >
        <span class="wizard-index">{{ index + 1 }}</span>
        <span>{{ label }}</span>
      </div>
    </div>

    <section class="panel wizard-panel">
      <template v-if="step === 0">
        <h2>题材与平台</h2>
        <label class="field"
          ><span>书名</span><n-input v-model:value="title" placeholder="例如：雾港档案"
        /></label>
        <label class="field"
          ><span>题材</span><n-select v-model:value="genre" :options="genreOptions"
        /></label>
        <label class="field"
          ><span>平台</span><n-select v-model:value="platform" :options="platformOptions"
        /></label>
        <label class="field">
          <span>项目目录</span>
          <div style="display: flex; gap: 8px">
            <n-input :value="rootPath" readonly placeholder="选择一个空目录作为项目根" />
            <n-button secondary @click="pickDirectory">选择</n-button>
          </div>
        </label>
        <p class="panel-note">平台决定默认规则包与字数区间；项目目录将写入 8 个根条目。</p>
      </template>

      <template v-else-if="step === 1">
        <h2>一句话种子</h2>
        <label class="field"
          ><span>一句话 premise</span
          ><n-input
            v-model:value="premise"
            type="textarea"
            :rows="4"
            placeholder="一个替人跑码头的巡夜人，在账本最后一页看见自己的名字。"
        /></label>
        <p class="panel-note">可跳过；有 Key 时会作为蓝图生成的作者前提。</p>
      </template>

      <template v-else-if="step === 2">
        <h2>文风层</h2>
        <label class="field"
          ><span>风格包（一次性选择）</span
          ><n-select
            v-model:value="stylePack"
            :options="styleOptions"
            @update:value="styleConfirmed = false"
        /></label>
        <label class="switch-row">
          <span>G-A：我确认并锁定该风格包，开书后不再更改</span>
          <n-checkbox v-model:checked="styleConfirmed" />
        </label>
        <p class="panel-note">不提供“稍后再选”。`none` 时 PG-14 恒通过；选错需重建项目。</p>
      </template>

      <template v-else-if="step === 3">
        <h2>运营参数</h2>
        <label class="field"
          ><span>目标章数</span><n-input-number v-model:value="chapters" :min="1" :max="2000"
        /></label>
        <label class="field">
          <span>单章字数区间</span>
          <div style="display: flex; gap: 8px">
            <n-input-number v-model:value="wordsMin" :min="1" />
            <n-input-number v-model:value="wordsMax" :min="2" />
          </div>
        </label>
        <label class="field"
          ><span>单本预算（元）</span><n-input-number v-model:value="budget" :min="1" :step="5"
        /></label>
        <p class="panel-note">默认 30 元/本；夜航默认 8 元/夜，预算耗尽立即挂起。</p>
      </template>

      <template v-else>
        <h2>蓝图生成</h2>
        <p class="ink-muted">
          将生成全书蓝图 + 第一卷卷纲 + 前 10 张章卡；生成后停在 G-B 人工闸门。
        </p>
        <div class="blueprint-preview">
          <span class="ink-chip">卷结构</span>
          <span class="ink-chip">主线</span>
          <span class="ink-chip">主要人物 ≤ 12</span>
          <span class="ink-chip">核心设定 ≤ 20</span>
          <span class="ink-chip">前 10 章章卡</span>
        </div>
        <p v-if="progress" class="panel-note">{{ progress }}</p>
        <p v-if="generated" class="panel-note">已停在 G-B：请在指挥台接受或重新生成。</p>
      </template>

      <p v-if="error" class="panel-note" style="color: var(--ink-danger)">{{ error }}</p>

      <div class="wizard-actions">
        <n-button secondary :disabled="step === 0 || creating" @click="prev">上一步</n-button>
        <n-button type="primary" :loading="creating" @click="next">{{
          step === steps.length - 1 ? '创建项目并生成蓝图' : '下一步'
        }}</n-button>
      </div>
    </section>
  </section>
</template>
