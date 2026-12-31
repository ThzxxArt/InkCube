<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NButton, NInput, NProgress, NSelect, NTag, useMessage } from 'naive-ui'
import type { OutlineRow, PluginToolResponse, PluginUiContribution } from '@inkcube/contract'
import { pickInitialChapter } from '@/utils/chapter-selection'
import { useProjectStore } from '@/stores/project'

interface RadarWarning {
  code: string
  severity: 'info' | 'warn' | 'risk'
  title: string
  message: string
  evidence?: string
}

interface RadarResult {
  inputChars: number
  truncated: boolean
  chars: number
  paragraphs: number
  sentences: number
  dialogueRatio: number
  readingSeconds: number
  sentence: {
    avg: number
    median: number
    p90: number
    max: number
    shortRatio: number
    longRatio: number
  }
  paragraph: {
    avg: number
    median: number
    max: number
    longRatio: number
    oneSentenceRatio: number
  }
  repeats: Array<{ phrase: string; count: number; example: string }>
  tics: Array<{ word: string; count: number; threshold: number; perK: number }>
  warnings: RadarWarning[]
  score: number
  label: string
  summary: string
}

const props = defineProps<{ view: PluginUiContribution }>()
const message = useMessage()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const tool = computed(() => String(props.view.data?.tool ?? 'prose.radar'))
const sensitivity = computed(() => String(props.view.data?.sensitivity ?? 'standard'))
const maxChars = computed(() => Number(props.view.data?.maxChars ?? 50_000))

const chapters = ref<OutlineRow[]>([])
const chapterNo = ref(1)
const text = ref('')
const loadedChapter = ref<number | null>(null)
const loadingChapter = ref(false)
const analyzing = ref(false)
const error = ref('')
const result = ref<RadarResult | null>(null)
const analyzedText = ref<string | null>(null)
let chapterRequest = 0
let analysisRequest = 0

const chapterOptions = computed(() => {
  const rows = chapters.value.length
    ? chapters.value
    : [{ chapterNo: 1, title: '第 1 章', status: 'idle', wordCount: 0, score: null, beats: 0 }]
  return rows.map((row) => ({
    label: `第 ${row.chapterNo} 章 · ${row.title || '未命名'}${
      row.wordCount ? `（${row.wordCount} 字）` : ''
    }`,
    value: row.chapterNo,
  }))
})

const warningRows = computed(() => result.value?.warnings ?? [])
const riskCount = computed(
  () => warningRows.value.filter((warning) => warning.severity !== 'info').length,
)
const dialoguePercent = computed(() =>
  result.value ? Math.round(result.value.dialogueRatio * 100) : 0,
)
const repeatLabel = computed(() => result.value?.repeats.length ?? 0)
const readingLabel = computed(() => {
  const seconds = result.value?.readingSeconds ?? 0
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`
})

function severityType(value: RadarWarning['severity']): 'error' | 'warning' | 'info' {
  if (value === 'risk') return 'error'
  if (value === 'warn') return 'warning'
  return 'info'
}

function severityLabel(value: RadarWarning['severity']): string {
  if (value === 'risk') return '风险'
  if (value === 'warn') return '注意'
  return '提示'
}

async function loadChapters(): Promise<void> {
  if (!window.ink || !projectId.value) return
  const project = projectId.value
  try {
    const rows = await window.ink.outline.list(project)
    if (project !== projectId.value) return
    chapters.value = rows
  } catch {
    if (project !== projectId.value) return
    chapters.value = []
  }
  const archived = projectStore.activeProject?.archivedChapters ?? 0
  chapterNo.value = pickInitialChapter(chapters.value, archived)
}

async function loadChapter(): Promise<void> {
  if (!window.ink || !projectId.value) return
  // 读取新章会使正在进行的雷达分析结果失去文本依据，旧请求必须失效。
  analysisRequest += 1
  analyzing.value = false
  const request = ++chapterRequest
  const project = projectId.value
  const chapter = chapterNo.value
  loadingChapter.value = true
  error.value = ''
  text.value = ''
  loadedChapter.value = null
  result.value = null
  analyzedText.value = null
  try {
    const snapshot = await window.ink.chapter.read(project, chapter)
    if (request !== chapterRequest || project !== projectId.value) return
    text.value = snapshot.text
    loadedChapter.value = snapshot.chapterNo
    result.value = null
    if (!snapshot.text.trim()) {
      message.info(`第 ${chapter} 章还没有正文；可以在下方粘贴文本试跑。`)
    }
  } catch (cause) {
    if (request !== chapterRequest || project !== projectId.value) return
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (request === chapterRequest) loadingChapter.value = false
  }
}

async function analyze(): Promise<void> {
  if (!projectId.value) {
    error.value = '请先打开一个项目'
    return
  }
  if (!text.value.trim()) {
    error.value = '请先读取本章或粘贴一段正文'
    return
  }
  if (text.value.length > maxChars.value) {
    error.value = `文本超过 ${maxChars.value} 字符上限；请分章分析。`
    return
  }
  const bridge = window.ink?.plugins
  if (typeof bridge?.invokeTool !== 'function') {
    error.value = '当前版本不支持插件工具调用；请升级应用后重试。'
    return
  }
  const request = ++analysisRequest
  const project = projectId.value
  const chapter = chapterNo.value
  const input = text.value
  analyzing.value = true
  error.value = ''
  try {
    const response: PluginToolResponse = await bridge.invokeTool({
      name: tool.value,
      args: { text: input },
      projectId: project,
      chapterNo: chapter,
    })
    if (
      request !== analysisRequest ||
      project !== projectId.value ||
      chapter !== chapterNo.value ||
      text.value !== input
    ) {
      return
    }
    if (!response.ok) {
      throw new Error(response.error?.message ?? '工具返回失败')
    }
    const value = response.value as RadarResult | undefined
    if (!value || typeof value.score !== 'number' || !Array.isArray(value.warnings)) {
      throw new Error('工具返回结构不符合预期')
    }
    analyzedText.value = input
    result.value = value
    message.success(`文风雷达完成：${value.score} 分 · ${value.label}`)
  } catch (cause) {
    if (request !== analysisRequest || project !== projectId.value) return
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (request === analysisRequest) analyzing.value = false
  }
}

onMounted(async () => {
  await loadChapters()
  await loadChapter()
})

watch(chapterNo, () => {
  if (loadedChapter.value === chapterNo.value) return
  analysisRequest += 1
  analyzing.value = false
  result.value = null
  analyzedText.value = null
  text.value = ''
  loadedChapter.value = null
  error.value = ''
})

watch(text, (next) => {
  if (result.value && analyzedText.value !== next) {
    result.value = null
    analyzedText.value = null
  }
})

watch(projectId, async () => {
  chapterRequest += 1
  analysisRequest += 1
  loadingChapter.value = false
  analyzing.value = false
  result.value = null
  analyzedText.value = null
  text.value = ''
  loadedChapter.value = null
  error.value = ''
  await loadChapters()
  await loadChapter()
})
</script>

<template>
  <div class="compliance-view prose-radar-view">
    <section class="panel">
      <div class="panel-head">
        <h2>检查哪一章</h2>
        <span class="ink-muted">{{ sensitivity }} · 不调用模型</span>
      </div>
      <div class="prose-radar-toolbar">
        <n-select
          v-model:value="chapterNo"
          :options="chapterOptions"
          :disabled="loadingChapter || analyzing"
          placeholder="选择章节"
        />
        <n-button secondary :loading="loadingChapter" :disabled="analyzing" @click="loadChapter"
          >读取本章</n-button
        >
        <n-button type="primary" :loading="analyzing" @click="analyze">分析文本</n-button>
      </div>
      <p class="panel-note">
        也可以直接把草稿粘贴到下面；文本只在本地分析，不写入项目、不进入轨迹、不发送给模型。
      </p>
      <n-input
        v-model:value="text"
        type="textarea"
        :autosize="{ minRows: 8, maxRows: 20 }"
        :disabled="analyzing"
        placeholder="读取章节后会自动填入；也可以粘贴一段正文做试跑。"
      />
      <div class="prose-radar-meta">
        <span class="ink-muted"
          >{{ text.length }} 字符 · 上限 {{ maxChars }} ·
          {{ loadedChapter ? `读取自第 ${loadedChapter} 章` : '尚未读取章节' }}</span
        >
        <span v-if="text.length > maxChars" class="ink-danger">已超过上限，请分章分析</span>
      </div>
      <p v-if="error" class="panel-note ink-danger">{{ error }}</p>
    </section>

    <template v-if="result">
      <section class="panel prose-radar-score-panel">
        <div class="prose-radar-score">
          <n-progress
            type="circle"
            :percentage="result.score"
            :stroke-width="10"
            :status="result.score >= 70 ? 'success' : result.score >= 55 ? 'warning' : 'error'"
          />
          <div>
            <p class="eyebrow">Prose Radar</p>
            <h2>{{ result.label }}</h2>
            <p class="ink-muted">{{ result.summary }}</p>
            <p class="ink-muted">
              {{ riskCount }} 条需要优先处理 · {{ result.warnings.length }} 条提示 ·
              {{ repeatLabel }} 组重复
            </p>
            <p v-if="result.truncated" class="ink-danger">
              输入 {{ result.inputChars }} 字符，超过插件上限，仅分析了前 {{ result.chars }} 字。
            </p>
          </div>
        </div>
        <div class="compliance-stats">
          <article class="compliance-stat">
            <span>正文字数</span>
            <strong>{{ result.chars }}</strong>
            <em>{{ result.paragraphs }} 段 / {{ result.sentences }} 句</em>
          </article>
          <article class="compliance-stat">
            <span>平均句长</span>
            <strong>{{ result.sentence.avg }}</strong>
            <em>中位 {{ result.sentence.median }} · P90 {{ result.sentence.p90 }}</em>
          </article>
          <article class="compliance-stat">
            <span>对话占比</span>
            <strong>{{ dialoguePercent }}%</strong>
            <em>引号内字数 / 正文</em>
          </article>
          <article class="compliance-stat">
            <span>预计阅读</span>
            <strong class="mono">{{ readingLabel }}</strong>
            <em>按 400 字 / 分钟估算</em>
          </article>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>提示与风险</h2>
          <span class="ink-muted">{{ result.warnings.length }} 条</span>
        </div>
        <p v-if="result.warnings.length === 0" class="panel-note">
          句长、段落、对话与重复度都在舒适区；可以继续按章节节奏推进。
        </p>
        <ul v-else class="prose-radar-warnings">
          <li v-for="warning in result.warnings" :key="`${warning.code}:${warning.title}`">
            <div class="prose-radar-warning-head">
              <n-tag size="small" :type="severityType(warning.severity)" :bordered="false">
                {{ severityLabel(warning.severity) }}
              </n-tag>
              <strong>{{ warning.title }}</strong>
              <span class="mono ink-muted">{{ warning.code }}</span>
            </div>
            <p>{{ warning.message }}</p>
            <blockquote v-if="warning.evidence" class="prose-radar-evidence">
              {{ warning.evidence }}
            </blockquote>
          </li>
        </ul>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>重复短语</h2>
          <span class="ink-muted">4–6 字窗口 · 3 次以上</span>
        </div>
        <p v-if="result.repeats.length === 0" class="panel-note">
          没有检测到反复出现的短语；动作与意象的区分度良好。
        </p>
        <div v-else class="compliance-table-wrap">
          <table class="data-table compliance-table">
            <thead>
              <tr>
                <th>短语</th>
                <th>次数</th>
                <th>首次出现</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in result.repeats" :key="item.phrase">
                <td class="mono">{{ item.phrase }}</td>
                <td>{{ item.count }}</td>
                <td class="ink-muted">{{ item.example }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>口水词</h2>
          <span class="ink-muted">按字数缩放 + 绝对下限</span>
        </div>
        <p v-if="result.tics.length === 0" class="panel-note">
          没有超过阈值的习惯词；当前阈值来自插件清单 {{ sensitivity }} 档，并按本章字数缩放。
        </p>
        <div v-else class="compliance-table-wrap">
          <table class="data-table compliance-table">
            <thead>
              <tr>
                <th>词</th>
                <th>次数</th>
                <th>阈值</th>
                <th>每千字</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in result.tics" :key="item.word">
                <td>{{ item.word }}</td>
                <td>{{ item.count }}</td>
                <td>{{ item.threshold }}</td>
                <td class="mono">{{ item.perK }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>

    <section class="panel compliance-explain">
      <div class="panel-head">
        <h2>这个页面做什么</h2>
        <span class="ink-muted">deterministic · local only</span>
      </div>
      <div class="compliance-explain-grid">
        <article>
          <h3>它是什么</h3>
          <p>
            内置插件「文风雷达」通过 <code>prose.radar</code>
            工具做本地文本测量；句长、段落、对话占比、重复短语与口水词都由代码计算，
            不调用模型，也不写回正文。
          </p>
        </article>
        <article>
          <h3>怎么读数</h3>
          <p>
            节奏分 {{ result?.score ?? '—' }} 分不是质量分：它只描述“读起来是否顺”。
            最终是否归档仍由 P3/P4/P6 门控与质量台决定；本页不会替作者拍板。
          </p>
        </article>
        <article>
          <h3>门控联动</h3>
          <p>
            <code>XG-prose-radar</code> 在 P3/P5 追加 advisory 检查，命中会进入本章 issue
            列表；它不会单独阻断归档，避免把风格偏好当成硬错误。
          </p>
        </article>
        <article>
          <h3>隐私边界</h3>
          <p>
            分析只发生在插件沙箱内，输入文本经 IPC 传入，结果只保存在当前页面内存。
            不写项目目录、不写轨迹、不进入模型上下文；关闭页面即丢弃。
          </p>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.prose-radar-view {
  display: grid;
  gap: 12px;
}

.prose-radar-toolbar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.prose-radar-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
  font-size: 11px;
}

.prose-radar-score-panel {
  display: grid;
  gap: 12px;
}

.prose-radar-score {
  display: flex;
  align-items: center;
  gap: 20px;
}

.prose-radar-score :deep(.n-progress) {
  width: 96px;
}

.prose-radar-score h2 {
  margin: 2px 0 4px;
}

.prose-radar-warnings {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.prose-radar-warnings > li {
  padding: 10px 12px;
  border: 1px solid var(--ink-line);
  border-radius: 8px;
  background: var(--ink-bg-1);
}

.prose-radar-warning-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.prose-radar-warnings p {
  margin: 6px 0 0;
  color: var(--ink-text-2);
  font-size: 12px;
  line-height: 1.65;
}

.prose-radar-evidence {
  margin: 8px 0 0;
  padding: 6px 10px;
  border-left: 2px solid var(--ink-line);
  color: var(--ink-muted);
  font-size: 12px;
}

@media (max-width: 720px) {
  .prose-radar-toolbar,
  .prose-radar-score {
    grid-template-columns: minmax(0, 1fr);
    display: grid;
  }
}
</style>
