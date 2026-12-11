<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NCheckbox, NInput, NInputNumber, NSelect, NSwitch, useMessage } from 'naive-ui'
import type { Genre, Platform, StylePackId } from '@inkcube/contract'
import type { ModelActivity } from '@inkcube/contract'
import ModelActivityPanel from '@/components/ModelActivity.vue'
import { useProjectStore } from '@/stores/project'
import { useSyncStore } from '@/stores/sync'
import { friendlyError } from '@/utils/errors'
import { expandStageStatuses } from '@/utils/stage-progress'

const message = useMessage()
const router = useRouter()
const projectStore = useProjectStore()
const sync = useSyncStore()
const step = ref(0)
const title = ref('雾港档案')
const author = ref('')
const tags = ref<string[]>([])
const tagLimit = 12
const genre = ref<Genre>('悬疑')
const platform = ref<Platform>('fanqie')
const targetAudience = ref('男频读者')
const updateCadence = ref('日更 4000 字')
const stylePack = ref<StylePackId>('cold-suspense')
const premise = ref('')
const sellingPoint = ref('')
const referenceWorks = ref<string[]>([])
const forbidden = ref<string[]>([])
const mainline = ref('')
const rhythm = ref('稳健推进，每章至少一次状态变化')
const notes = ref('')
const pov = ref('第三人称限制视角')
const chapters = ref<number | null>(120)
const chapterCards = ref<number | null>(10)
const volumeCount = ref<number | null>(3)
const wordsMin = ref<number | null>(2600)
const wordsMax = ref<number | null>(3400)
const minScore = ref<number | null>(120)
const budget = ref<number | null>(30)
const rootPath = ref('')
const creating = ref(false)
const error = ref<string | null>(null)
const styleConfirmed = ref(false)
const strictStyle = ref(false)
const progress = ref('')
const generated = ref(false)
const createdProjectId = ref('')
const modelActivity = ref<ModelActivity | null>(null)
const blueprintStages = computed(() =>
  expandStageStatuses(createdProjectId.value ? sync.progressFor(createdProjectId.value, 1) : null),
)
let unsubscribeActivity: (() => void) | null = null

const steps = ['基础信息', '故事定位', '文风层（G-A）', '蓝图偏好', '预算与确认']
const inspirations = [
  {
    label: '雾港账本',
    premise: '一个替人跑码头的巡夜人，在账本最后一页看见自己的名字。',
    sellingPoint: '连续反转的港口悬疑 + 账本规则带来的压迫感。',
  },
  {
    label: '末班地铁',
    premise: '每天凌晨一点，末班地铁都会多出一节没有编号的车厢。',
    sellingPoint: '都市怪谈 + 每个乘客都藏着同一桩旧案。',
  },
  {
    label: '第九次面试',
    premise: '她第九次走进同一间面试室，面试官却记得前八次的死法。',
    sellingPoint: '时间循环 + 职场悬疑，爽点密集。',
  },
  {
    label: '山神借命',
    premise: '山村每年要向山神借一条命，今年抽签抽中了守林人的女儿。',
    sellingPoint: '民俗惊悚 + 父女救赎 + 硬规则解谜。',
  },
  {
    label: '废土邮差',
    premise: '废土上最后一个邮差，要把一封三十年前的信送到已经不存在的城。',
    sellingPoint: '公路冒险 + 废土世界观 + 每站一个道德选择。',
  },
  {
    label: '剑冢认主',
    premise: '天下第一剑冢每十年开一次，这次所有剑都指向了不会武功的账房先生。',
    sellingPoint: '反套路武侠 + 身份谜团 + 轻喜群像。',
  },
  {
    label: 'AI 遗嘱',
    premise: '富豪死后，他的 AI 分身开始替活人修改遗嘱。',
    sellingPoint: '近未来伦理悬疑 + 家族博弈。',
  },
  {
    label: '第七码头',
    premise: '地图上没有第七码头，但每一张失踪船票都写着它。',
    sellingPoint: '航海悬疑 + 失踪名单 + 双时间线。',
  },
]

function useInspiration(index: number): void {
  const item = inspirations[index]
  if (!item) return
  premise.value = item.premise
  sellingPoint.value = item.sellingPoint
}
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
const audienceOptions = [
  '男频读者',
  '女频读者',
  '男频悬疑读者',
  '女频言情读者',
  '全年龄',
  '青少年',
  '成人向',
].map((value) => ({ label: value, value }))
const cadenceOptions = ['日更 2000 字', '日更 4000 字', '日更 6000 字', '周更', '不定期'].map(
  (value) => ({ label: value, value }),
)
const povOptions = [
  '第三人称限制视角',
  '第一人称',
  '第三人称全知',
  '双线交替视角',
  '多人群像视角',
].map((value) => ({ label: value, value }))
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
const platformLabel = computed(
  () => platformOptions.find((item) => item.value === platform.value)?.label ?? platform.value,
)
const styleLabel = computed(
  () => styleOptions.find((item) => item.value === stylePack.value)?.label ?? stylePack.value,
)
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
  const cleanedTags = [...new Set(tags.value.map((tag) => tag.trim()).filter(Boolean))]
  if (cleanedTags.length > tagLimit) {
    error.value = `作品标签最多 ${tagLimit} 个，当前 ${cleanedTags.length} 个`
    step.value = 0
    return
  }
  const tooLongTag = cleanedTags.find((tag) => [...tag].length > 32)
  if (tooLongTag) {
    error.value = `单个作品标签不能超过 32 字：${tooLongTag.slice(0, 20)}…`
    step.value = 0
    return
  }
  const minWords = Math.max(1, Math.round(wordsMin.value ?? 2600))
  const maxWords = Math.max(2, Math.round(wordsMax.value ?? 3400))
  if (minWords >= maxWords) {
    error.value = '单章最少字数必须小于最多字数'
    step.value = 4
    return
  }
  const scoreThreshold = Math.round(minScore.value ?? 120)
  if (scoreThreshold < 90 || scoreThreshold > 140) {
    error.value = '评分门槛必须在 90–140 之间'
    step.value = 4
    return
  }
  creating.value = true
  error.value = null
  modelActivity.value = null
  let id = createdProjectId.value
  try {
    if (!id) {
      progress.value = '创建项目目录与 SQLite 索引…'
      id =
        (await projectStore.create({
          title: title.value.trim(),
          genre: genre.value,
          platform: platform.value,
          stylePack: stylePack.value,
          totalChapters: Math.max(1, Math.round(chapters.value ?? 120)),
          wordsMin: minWords,
          wordsMax: maxWords,
          minScore: scoreThreshold,
          budgetCents: Math.round((budget.value ?? 30) * 100),
          rootPath: rootPath.value,
          meta: {
            author: author.value.trim(),
            tags: cleanedTags,
            premise: premise.value.trim(),
            sellingPoint: sellingPoint.value.trim(),
            targetAudience: targetAudience.value,
            pov: pov.value,
            mainline: mainline.value.trim(),
            rhythm: rhythm.value.trim(),
            referenceWorks: [...referenceWorks.value],
            forbidden: [...forbidden.value],
            updateCadence: updateCadence.value,
            notes: notes.value.trim(),
          },
        })) ?? ''
      if (!id) throw new Error('项目创建失败')
      createdProjectId.value = id
    }
    if (window.ink) await window.ink.project.confirmStyle(id, strictStyle.value)
    progress.value = '项目已创建，正在生成蓝图与章卡…'
    if (window.ink) {
      const llm = await window.ink.llm.status()
      if (llm.configured) {
        unsubscribe = window.ink.blueprint.onProgress((text) => {
          progress.value = text
        })
        const report = await window.ink.blueprint.generate(id, {
          chapterCount: Math.max(1, Math.round(chapterCards.value ?? 10)),
          premise: premise.value.trim() || undefined,
          sellingPoint: sellingPoint.value.trim() || undefined,
          volumeCount: Math.max(1, Math.round(volumeCount.value ?? 3)),
          mainline: mainline.value.trim() || undefined,
          rhythm: rhythm.value.trim() || undefined,
          targetAudience: targetAudience.value || undefined,
          pov: pov.value || undefined,
          referenceWorks: referenceWorks.value.length ? [...referenceWorks.value] : undefined,
          forbidden: forbidden.value.length ? [...forbidden.value] : undefined,
          notes: notes.value.trim() || undefined,
          tags: cleanedTags.length ? cleanedTags : undefined,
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
    error.value = friendlyError(cause)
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

onMounted(() => {
  unsubscribeActivity =
    window.ink?.model?.onActivity((activity) => {
      if (!activity) return
      if (activity.scope !== 'blueprint') return
      modelActivity.value = activity
    }) ?? null
})

onBeforeUnmount(() => {
  unsubscribe?.()
  unsubscribeActivity?.()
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
        <n-button secondary :disabled="step === 0 || creating" @click="prev">上一步</n-button>
        <n-button type="primary" :loading="creating" @click="next">{{
          step === steps.length - 1 ? '创建项目并生成蓝图' : '下一步'
        }}</n-button>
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
      <div class="wizard-layout">
        <div class="wizard-form">
          <template v-if="step === 0">
            <h2>基础信息</h2>
            <div class="wizard-grid">
              <label class="field"
                ><span>书名</span><n-input v-model:value="title" placeholder="例如：雾港档案"
              /></label>
              <label class="field"
                ><span>作者笔名</span
                ><n-input v-model:value="author" placeholder="可与平台账号不同"
              /></label>
              <label class="field"
                ><span>题材</span><n-select v-model:value="genre" :options="genreOptions"
              /></label>
              <label class="field"
                ><span>平台</span><n-select v-model:value="platform" :options="platformOptions"
              /></label>
              <label class="field"
                ><span>目标读者</span
                ><n-select v-model:value="targetAudience" :options="audienceOptions" filterable tag
              /></label>
              <label class="field"
                ><span>更新节奏</span
                ><n-select v-model:value="updateCadence" :options="cadenceOptions" filterable tag
              /></label>
              <label class="field wizard-span-2"
                ><span
                  >作品标签 <em class="ink-muted">已添加 {{ tags.length }}/{{ tagLimit }}</em></span
                ><n-select
                  v-model:value="tags"
                  multiple
                  filterable
                  tag
                  :options="[]"
                  placeholder="输入标签后回车，例如：港口、账本、双时间线"
              /></label>
              <label class="field wizard-span-2">
                <span>项目目录</span>
                <div class="wizard-inline">
                  <n-input :value="rootPath" readonly placeholder="选择一个空目录作为项目根" />
                  <n-button secondary @click="pickDirectory">选择</n-button>
                </div>
              </label>
            </div>
            <p class="panel-note">
              平台决定默认规则包与字数区间；创作档案会随项目保存，并作为蓝图、章卡与审计的长期约束。
            </p>
          </template>

          <template v-else-if="step === 1">
            <h2>故事定位</h2>
            <div class="inspiration-row">
              <span class="ink-muted">灵感骰子：</span>
              <n-button
                v-for="(item, index) in inspirations"
                :key="item.label"
                size="tiny"
                secondary
                @click="useInspiration(index)"
                >{{ item.label }}</n-button
              >
            </div>
            <div class="wizard-grid">
              <label class="field wizard-span-2"
                ><span>一句话 premise</span
                ><n-input
                  v-model:value="premise"
                  type="textarea"
                  :rows="3"
                  placeholder="一个替人跑码头的巡夜人，在账本最后一页看见自己的名字。"
              /></label>
              <label class="field wizard-span-2"
                ><span>核心卖点</span
                ><n-input
                  v-model:value="sellingPoint"
                  type="textarea"
                  :rows="2"
                  placeholder="连续反转的港口悬疑 + 账本规则带来的压迫感。"
              /></label>
              <label class="field wizard-span-2"
                ><span>主线目标</span
                ><n-input
                  v-model:value="mainline"
                  type="textarea"
                  :rows="3"
                  placeholder="沈砚追查妹妹失踪，逐步发现账本与整座港口的交易。"
              /></label>
              <label class="field"
                ><span>对标作品</span
                ><n-select
                  v-model:value="referenceWorks"
                  multiple
                  filterable
                  tag
                  :options="[]"
                  placeholder="只参考结构，不复制设定"
              /></label>
              <label class="field"
                ><span>创作禁忌</span
                ><n-select
                  v-model:value="forbidden"
                  multiple
                  filterable
                  tag
                  :options="[]"
                  placeholder="例如：不写系统流、不使用万能解"
              /></label>
            </div>
            <p class="panel-note">可跳过；有 Key 时会作为蓝图生成的作者前提、卖点与边界条件。</p>
          </template>

          <template v-else-if="step === 2">
            <h2>文风层</h2>
            <div class="wizard-grid">
              <label class="field"
                ><span>风格包（一次性选择）</span
                ><n-select
                  v-model:value="stylePack"
                  :options="styleOptions"
                  @update:value="styleConfirmed = false"
              /></label>
              <label class="field"
                ><span>默认叙事视角</span
                ><n-select v-model:value="pov" :options="povOptions" filterable
              /></label>
              <label class="switch-row wizard-span-2">
                <span>G-A：我确认并锁定该风格包，开书后不再更改</span>
                <n-checkbox v-model:checked="styleConfirmed" />
              </label>
              <label class="switch-row wizard-span-2">
                <span>严格模式：句长/对话/短句/段长 ≥3 项或句长极端时升为 blocking</span>
                <n-switch v-model:value="strictStyle" :disabled="stylePack === 'none'" />
              </label>
            </div>
            <p class="panel-note">
              不提供“稍后再选”。`none` 时 PG-14
              恒通过；选错需重建项目。叙事视角会写入蓝图与章卡偏好。
            </p>
          </template>

          <template v-else-if="step === 3">
            <h2>蓝图偏好</h2>
            <div class="wizard-grid">
              <label class="field"
                ><span>计划生成章卡数</span
                ><n-input-number v-model:value="chapterCards" :min="1" :max="50"
              /></label>
              <label class="field"
                ><span>预计卷数</span
                ><n-input-number v-model:value="volumeCount" :min="1" :max="20"
              /></label>
              <label class="field wizard-span-2"
                ><span>节奏</span
                ><n-input v-model:value="rhythm" placeholder="稳健推进，每章至少一次状态变化"
              /></label>
              <label class="field wizard-span-2"
                ><span>给总编的补充说明</span
                ><n-input
                  v-model:value="notes"
                  type="textarea"
                  :rows="3"
                  placeholder="例如：所有反转必须有前文物证；不要提前揭示账本作者。"
              /></label>
            </div>
            <p class="panel-note">
              蓝图生成后停在 G-B；可在指挥台就地编辑人物、规则、卷结构，再接受或保留修改重生成。
            </p>
          </template>

          <template v-else>
            <h2>预算与确认</h2>
            <div class="wizard-grid">
              <label class="field"
                ><span>目标章数</span><n-input-number v-model:value="chapters" :min="1" :max="2000"
              /></label>
              <label class="field"
                ><span>单本预算（元）</span
                ><n-input-number v-model:value="budget" :min="1" :step="5"
              /></label>
              <label class="field"
                ><span>评分门槛</span><n-input-number v-model:value="minScore" :min="90" :max="140"
              /></label>
              <label class="field wizard-span-2">
                <span>单章字数区间</span>
                <div class="wizard-inline">
                  <n-input-number v-model:value="wordsMin" :min="1" />
                  <n-input-number v-model:value="wordsMax" :min="2" />
                </div>
              </label>
            </div>
            <div class="blueprint-preview">
              <span class="ink-chip">《{{ title || '未命名' }}》</span>
              <span class="ink-chip">{{ genre }} · {{ platformLabel }}</span>
              <span class="ink-chip">{{ targetAudience || '未定受众' }}</span>
              <span class="ink-chip">风格 {{ styleLabel }}</span>
              <span class="ink-chip">约 {{ volumeCount }} 卷</span>
              <span class="ink-chip">前 {{ chapterCards }} 章章卡</span>
            </div>
            <p class="ink-muted">
              将生成全书蓝图 + 卷结构 + 前 {{ chapterCards }} 张章卡；生成后停在 G-B
              人工闸门。评分门槛 {{ minScore }} 分会在 P4 评审时生效，90–140 之间可调。
            </p>
            <p v-if="progress && !modelActivity" class="panel-note">{{ progress }}</p>
            <ModelActivityPanel
              v-if="creating && (modelActivity || progress)"
              :activity="modelActivity"
              title="AI 正在搭建这本书"
              :fallback="progress || '正在连接模型…'"
              :active="creating"
              :stages="blueprintStages"
            />
            <p v-if="generated" class="panel-note">
              已停在 G-B：请在指挥台编辑蓝图、接受或保留修改重生成。
            </p>
          </template>

          <p v-if="error" class="panel-note ink-danger">{{ error }}</p>
        </div>

        <aside class="wizard-preview" aria-label="项目预览">
          <div class="wizard-preview-cover" aria-hidden="true">
            <span>{{ (title || '墨').slice(0, 1) }}</span>
          </div>
          <p class="eyebrow">Project Preview</p>
          <h2>《{{ title || '未命名' }}》</h2>
          <p class="wizard-preview-author">{{ author || '未填写作者' }}</p>
          <p class="wizard-preview-premise">
            {{ premise || '一句话前提会显示在这里；它也会成为蓝图的总编输入。' }}
          </p>
          <div class="entity-chip-row">
            <span class="ink-chip">{{ genre }}</span>
            <span class="ink-chip">{{ platformLabel }}</span>
            <span class="ink-chip">{{ targetAudience || '未定受众' }}</span>
            <span class="ink-chip">{{ styleLabel }}</span>
            <span v-for="tag in tags" :key="tag" class="ink-chip">{{ tag }}</span>
          </div>
          <dl class="wizard-preview-stats">
            <div>
              <dt>目标</dt>
              <dd>{{ chapters }} 章</dd>
            </div>
            <div>
              <dt>单章</dt>
              <dd>{{ wordsMin }}–{{ wordsMax }} 字</dd>
            </div>
            <div>
              <dt>预算</dt>
              <dd>¥{{ budget }}</dd>
            </div>
            <div>
              <dt>门槛</dt>
              <dd>{{ minScore }} / 150</dd>
            </div>
            <div>
              <dt>蓝图</dt>
              <dd>{{ volumeCount }} 卷 / {{ chapterCards }} 卡</dd>
            </div>
          </dl>
          <div class="wizard-preview-list">
            <span>视角 · {{ pov }}</span>
            <span>更新 · {{ updateCadence || '未定' }}</span>
            <span v-if="referenceWorks.length">对标 · {{ referenceWorks.join('、') }}</span>
            <span v-if="forbidden.length">禁忌 · {{ forbidden.join('、') }}</span>
          </div>
          <p class="panel-note">创建后停在 G-B，可在指挥台编辑蓝图后接受；创作档案会随项目保存。</p>
        </aside>
      </div>
    </section>
  </section>
</template>
