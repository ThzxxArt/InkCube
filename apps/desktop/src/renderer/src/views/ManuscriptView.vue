<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { NButton, NCheckbox, NInput, NModal, NSelect, NTag, useMessage } from 'naive-ui'
import type { ChapterRevisionSummary, WorldEntity } from '@inkcube/contract'
import {
  applyParagraphHunks,
  countChars,
  createAnchor,
  diffParagraphs,
  diffText,
  resolveAnchor,
  type ParagraphDiffHunk,
} from '@inkcube/domain'
import ManuscriptEditor from '@/components/ManuscriptEditor.vue'
import { useChapterStore } from '@/stores/chapter'
import { useGateStore } from '@/stores/gates'
import { useProjectStore } from '@/stores/project'

const message = useMessage()
const route = useRoute()
const projectStore = useProjectStore()
const chapterStore = useChapterStore()
const gateStore = useGateStore()
const projectId = computed(() => projectStore.activeProject?.id ?? '')
const chapterNo = computed(() => Number(route.params.chapterNo ?? 4))
const text = ref(`# 第4章 雾里的第七码头

雾把码头吃掉了，连灯都只剩一团黄。

沈砚把鱼筐往上提了提，筐底压着的那本账册硌着肋骨。他数着自己的脚步，一、二、三，数到第十七步时，管事老刁的影子从雾里浮出来。`)
const chars = computed(() => countChars(text.value))
const status = computed(() => chapterStore.current?.status ?? 'P4')
const isDone = computed(() => status.value === 'done')
const ready = ref(false)
const showDiff = ref(false)
const generating = ref(false)
const generationProgress = ref('')
const stageBusy = ref<'review' | 'revise' | 'check' | 'semantic' | 'ledger' | 'finalize' | ''>('')
const stageMessage = ref('')
const suggestionHunks = ref<ParagraphDiffHunk[]>([])
const suggestionAccepted = ref<boolean[]>([])
const showSuggestion = ref(false)
const suggestionApplying = ref(false)
const involved = ref<WorldEntity[]>([])
const revisions = ref<ChapterRevisionSummary[]>([])
const selectedRevision = ref<string | null>(null)
const showSnapshot = ref(false)
const snapshotName = ref('')
const snapshotBusy = ref(false)
const revisionOptions = computed(() =>
  revisions.value.map((revision) => ({
    label: `${revision.kind} · ${revision.actor} · ${revision.createdAt.slice(5, 16).replace('T', ' ')}`,
    value: revision.id,
  })),
)
const acceptedChanges = computed(
  () =>
    suggestionHunks.value.filter((hunk, index) => hunk.changed && suggestionAccepted.value[index])
      .length,
)
const changedHunks = computed(() =>
  suggestionHunks.value.map((hunk, index) => ({ hunk, index })).filter((item) => item.hunk.changed),
)
const diffOps = computed(() => diffText(chapterStore.current?.text ?? '', text.value))
let autosave: ReturnType<typeof setTimeout> | undefined
let autosaveDeadline: ReturnType<typeof setTimeout> | undefined
let firstDirtyAt = 0
const beats = [
  { id: 'B1', goal: '混入码头', turn: '用鱼筐掩护' },
  { id: 'B2', goal: '找到账本', turn: '阿棠引开' },
  { id: 'B3', goal: '与管事对峙', turn: '东区断电' },
  { id: 'B4', goal: '拿到账本', turn: '最后一页的名字' },
]
const issues = [
  {
    code: 'R-P-01',
    severity: 'blocking',
    text: '章末钩子力度不足：末段缺少新目标或悬念。',
    quote: '账本最后一页',
  },
  {
    code: 'R-L-09',
    severity: 'advisory',
    text: '第 2 段偏长，建议拆成两个呼吸点。',
    quote: '雾把码头吃掉了',
  },
  {
    code: 'R-C-01',
    severity: 'advisory',
    text: '“老刁”与账本“刁管事”未登记别称。',
    quote: '管事老刁',
  },
]
const issueRows = computed(() =>
  issues.map((issue) => {
    const anchor = createAnchor(text.value, issue.quote)
    return {
      ...issue,
      resolved: anchor ? resolveAnchor(text.value, anchor) : null,
    }
  }),
)

async function save(): Promise<void> {
  if (!projectId.value) return
  if (autosave) clearTimeout(autosave)
  if (autosaveDeadline) clearTimeout(autosaveDeadline)
  firstDirtyAt = 0
  await chapterStore.save(projectId.value, chapterNo.value, text.value)
  await loadRevisions()
}

function flushAutosave(): void {
  if (!projectId.value) return
  if (autosave) clearTimeout(autosave)
  if (autosaveDeadline) clearTimeout(autosaveDeadline)
  autosave = undefined
  autosaveDeadline = undefined
  firstDirtyAt = 0
  void chapterStore.save(projectId.value, chapterNo.value, text.value)
}

async function submit(): Promise<void> {
  if (!projectId.value || !window.ink) return
  const brief = await window.ink.pipeline.brief(projectId.value, 'P4')
  const report = await window.ink.pipeline.submit(
    projectId.value,
    'P4',
    { text: text.value, chapterNo: chapterNo.value, briefDigest: brief.digest },
    crypto.randomUUID(),
  )
  gateStore.applyReport(report)
}

async function review(): Promise<void> {
  if (!projectId.value || !window.ink || stageBusy.value) return
  stageBusy.value = 'review'
  stageMessage.value = 'P4 评审中…'
  try {
    const result = await window.ink.chapter.review(projectId.value, chapterNo.value, {})
    gateStore.applyReport(result.report)
    stageMessage.value = `P4 评审 ${result.total} 分 · ${result.issues} 条 issue · ${result.report.pass ? '门控通过' : `阻断 ${result.report.blocking.length} 项`}`
    message[result.report.pass ? 'success' : 'warning'](stageMessage.value)
    await chapterStore.load(projectId.value, chapterNo.value)
    await loadRevisions()
  } catch (error) {
    stageMessage.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    stageBusy.value = ''
  }
}

async function revise(): Promise<void> {
  if (!projectId.value || !window.ink || stageBusy.value) return
  stageBusy.value = 'revise'
  stageMessage.value = 'P5 生成修订建议中…'
  try {
    await save()
    const original = text.value
    const result = await window.ink.chapter.suggest(projectId.value, chapterNo.value, {})
    suggestionHunks.value = diffParagraphs(original, result.text)
    suggestionAccepted.value = suggestionHunks.value.map(() => true)
    showSuggestion.value = true
    stageMessage.value = `P5 建议已生成 · 处理 ${result.issues} 条 issue · 待逐段确认`
  } catch (error) {
    stageMessage.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    stageBusy.value = ''
  }
}

async function loadInvolved(): Promise<void> {
  if (!window.ink || !projectId.value) return
  involved.value = await window.ink.worldbook.involved(projectId.value, chapterNo.value)
}

async function loadRevisions(): Promise<void> {
  if (!window.ink || !projectId.value) return
  revisions.value = await window.ink.chapter.revisions(projectId.value, chapterNo.value)
  if (!selectedRevision.value && revisions.value[0]) {
    selectedRevision.value = revisions.value[0].id
  }
}

function openSnapshot(): void {
  if (!selectedRevision.value) {
    message.warning('当前章节还没有可快照的版本')
    return
  }
  snapshotName.value = `第${chapterNo.value}章快照`
  showSnapshot.value = true
}

async function saveSnapshot(): Promise<void> {
  if (!window.ink || !projectId.value || !selectedRevision.value || snapshotBusy.value) return
  snapshotBusy.value = true
  try {
    const file = await window.ink.chapter.snapshot(
      projectId.value,
      chapterNo.value,
      selectedRevision.value,
      snapshotName.value,
    )
    showSnapshot.value = false
    message.success(`快照已保存：${file.name}`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    snapshotBusy.value = false
  }
}

async function acceptSuggestion(): Promise<void> {
  if (!projectId.value || !window.ink || suggestionApplying.value) return
  if (acceptedChanges.value === 0) {
    message.warning('至少接受一个修改段落，或全部拒绝')
    return
  }
  suggestionApplying.value = true
  try {
    const textValue = applyParagraphHunks(suggestionHunks.value, suggestionAccepted.value)
    const snapshot = await window.ink.chapter.applyRevision(
      projectId.value,
      chapterNo.value,
      textValue,
    )
    text.value = snapshot.text
    await chapterStore.load(projectId.value, chapterNo.value)
    await loadInvolved()
    await loadRevisions()
    showSuggestion.value = false
    stageMessage.value = `P5 已接受 ${acceptedChanges.value} 段修订`
    message.success('修订建议已写入草稿')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    suggestionApplying.value = false
  }
}

function rejectSuggestion(): void {
  showSuggestion.value = false
  stageMessage.value = 'P5 修订建议已全部拒绝，正文未改动'
  message.info('已保留原文')
}

async function check(): Promise<void> {
  if (!projectId.value || !window.ink || stageBusy.value) return
  stageBusy.value = 'check'
  stageMessage.value = 'P6 一致性校验中…'
  try {
    const report = await window.ink.chapter.check(projectId.value, chapterNo.value)
    gateStore.applyReport(report)
    stageMessage.value = report.pass ? 'P6 通过' : `P6 阻断 ${report.blocking.length} 项`
    message[report.pass ? 'success' : 'warning'](stageMessage.value)
  } catch (error) {
    stageMessage.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    stageBusy.value = ''
  }
}

async function semanticCheck(): Promise<void> {
  if (!projectId.value || !window.ink || stageBusy.value) return
  stageBusy.value = 'semantic'
  stageMessage.value = 'P6 语义校验中…'
  try {
    const result = await window.ink.chapter.semanticCheck(projectId.value, chapterNo.value, {})
    gateStore.applyReport(result.report)
    stageMessage.value =
      result.issues === 0
        ? 'P6 语义 5 项通过'
        : `P6 语义 ${result.issues} 项失败 · ${result.report.pass ? '已修复阻断' : `阻断 ${result.report.blocking.length} 项`}`
    message[result.issues === 0 ? 'success' : 'warning'](stageMessage.value)
  } catch (error) {
    stageMessage.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    stageBusy.value = ''
  }
}

async function syncLedger(): Promise<void> {
  if (!projectId.value || !window.ink || stageBusy.value) return
  stageBusy.value = 'ledger'
  stageMessage.value = 'P7 账本同步中…'
  try {
    const result = await window.ink.chapter.syncLedger(projectId.value, chapterNo.value, {})
    gateStore.applyReport(result.report)
    stageMessage.value = `P7 同步：实体 ${result.entities} / 物品 ${result.items} / 伏笔 ${result.foreshadows} / 时间线 ${result.timeline} / 势力 ${result.factions} / 能力 ${result.powers} / 称谓 ${result.addresses}`
    message.success('账本已同步')
  } catch (error) {
    stageMessage.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    stageBusy.value = ''
  }
}

async function finalize(): Promise<void> {
  if (!projectId.value || !window.ink || stageBusy.value) return
  stageBusy.value = 'finalize'
  stageMessage.value = 'P8 摘要与定稿中…'
  try {
    const result = await window.ink.chapter.finalize(projectId.value, chapterNo.value, {})
    gateStore.applyReport(result.report)
    await chapterStore.load(projectId.value, chapterNo.value)
    if (chapterStore.current?.text) text.value = chapterStore.current.text
    stageMessage.value = `P8 定稿完成 · 归档于 ${result.receipt.committedAt}`
    message.success('本章已定稿归档')
  } catch (error) {
    stageMessage.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    stageBusy.value = ''
  }
}

async function generate(): Promise<void> {
  if (!projectId.value || !window.ink || generating.value) return
  generating.value = true
  generationProgress.value = '准备生成…'
  const unsubscribe = window.ink.chapter.onGenerateProgress((progress) => {
    generationProgress.value = progress
  })
  try {
    const report = await window.ink.chapter.generate(projectId.value, chapterNo.value, {
      minScore: 120,
      autoRevise: true,
    })
    await chapterStore.load(projectId.value, chapterNo.value)
    if (chapterStore.current?.text) text.value = chapterStore.current.text
    generationProgress.value = report.archived
      ? `已归档 · ${report.score} 分`
      : `未归档 · ${report.score} 分 / ${report.blocking} 个阻断项`
    message.success(report.archived ? '本章生成并归档' : '本章已生成，仍有阻断项')
  } catch (error) {
    generationProgress.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    unsubscribe()
    generating.value = false
  }
}

onMounted(async () => {
  if (!projectId.value) return
  await chapterStore.load(projectId.value, chapterNo.value)
  if (chapterStore.current?.text) text.value = chapterStore.current.text
  await loadInvolved()
  await loadRevisions()
  ready.value = true
})

watch(
  () => chapterStore.current,
  (chapter) => {
    if (chapter?.text) text.value = chapter.text
  },
)

watch(text, () => {
  if (!projectId.value || !ready.value || isDone.value) return
  const now = Date.now()
  if (!firstDirtyAt) {
    firstDirtyAt = now
    autosaveDeadline = setTimeout(flushAutosave, 2000)
  }
  if (autosave) clearTimeout(autosave)
  autosave = setTimeout(flushAutosave, 800)
})

onBeforeUnmount(() => {
  if (autosave) clearTimeout(autosave)
  if (autosaveDeadline) clearTimeout(autosaveDeadline)
})
</script>

<template>
  <section class="page manuscript-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Manuscript · 第 {{ chapterNo }} 章</p>
        <h1>雾里的第七码头</h1>
        <p class="ink-muted">状态 {{ status }} · 章节 {{ chapterNo }} · 与上次归档对比 12 处</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="warning">{{ chars }} 字 / 2600–3400</n-tag>
        <n-select
          v-model:value="selectedRevision"
          :options="revisionOptions"
          size="small"
          class="revision-select"
          placeholder="版本"
        />
        <n-button secondary @click="openSnapshot">另存快照</n-button>
        <n-button secondary @click="showDiff = !showDiff">{{
          showDiff ? '隐藏 diff' : '查看 diff'
        }}</n-button>
        <n-button :loading="chapterStore.saving" @click="save">保存草稿</n-button>
        <n-button :loading="generating" secondary @click="generate">生成这一章</n-button>
        <n-button type="primary" @click="submit">提交 P4 评审</n-button>
      </div>
    </header>
    <p v-if="generationProgress" class="panel-note generation-progress">{{ generationProgress }}</p>
    <div class="stage-toolbar panel">
      <n-button size="small" :loading="stageBusy === 'review'" @click="review">评审 P4</n-button>
      <n-button size="small" :loading="stageBusy === 'revise'" @click="revise">修订 P5</n-button>
      <n-button size="small" :loading="stageBusy === 'check'" @click="check">一致性 P6</n-button>
      <n-button size="small" :loading="stageBusy === 'semantic'" @click="semanticCheck"
        >语义 P6</n-button
      >
      <n-button size="small" :loading="stageBusy === 'ledger'" @click="syncLedger"
        >同步账本 P7</n-button
      >
      <n-button size="small" :loading="stageBusy === 'finalize'" @click="finalize"
        >定稿 P8</n-button
      >
      <n-button v-if="changedHunks.length" size="small" @click="showSuggestion = true"
        >查看修订建议</n-button
      >
      <span v-if="stageMessage" class="ink-muted">{{ stageMessage }}</span>
    </div>

    <div class="manuscript-grid">
      <aside class="panel manuscript-left">
        <div class="panel-head">
          <h2>本章章卡</h2>
          <span class="ink-muted">6 节拍</span>
        </div>
        <div v-for="beat in beats" :key="beat.id" class="beat-card">
          <div class="beat-id">{{ beat.id }}</div>
          <div>
            <strong>{{ beat.goal }}</strong>
            <p class="ink-muted">{{ beat.turn }}</p>
          </div>
        </div>
        <div class="panel-note">章末钩子：账本最后一页写着他自己的名字。</div>
      </aside>

      <div class="panel manuscript-center">
        <ManuscriptEditor v-model="text" :readonly="isDone" @blur="flushAutosave" />
        <div class="editor-footer">
          <span>引擎口径 {{ chars }} 字</span>
          <span class="ink-muted">{{
            chapterStore.saving ? '保存中…' : isDone ? '已归档 · 只读' : '草稿已载入'
          }}</span>
        </div>
      </div>

      <aside class="panel manuscript-right">
        <div class="panel-head">
          <h2>本章涉及实体</h2>
          <n-tag size="small" :bordered="false" type="info">{{ involved.length }}</n-tag>
        </div>
        <div v-if="involved.length" class="entity-chip-row involved-row">
          <span v-for="entity in involved" :key="entity.id" class="ink-chip">
            {{ entity.name }} · {{ entity.kind }}
          </span>
        </div>
        <p v-else class="panel-note">账本中尚未匹配到本章实体；可在设定集补录。</p>

        <div class="panel-head">
          <h2>批注 / 问题</h2>
          <n-tag size="small" :bordered="false" type="error">1 阻断</n-tag>
        </div>
        <div
          v-for="issue in issueRows"
          :key="issue.code"
          class="issue-card"
          :class="issue.severity"
        >
          <div class="issue-code">{{ issue.code }}</div>
          <p>{{ issue.text }}</p>
          <div class="entity-chip-row">
            <span class="ink-chip" :class="issue.resolved?.valid ? 'ok' : 'danger'">
              {{ issue.resolved?.valid ? '锚点有效' : '锚点失效' }}
            </span>
            <n-button size="tiny" text>定位 / 重新定位</n-button>
          </div>
        </div>
        <div class="panel-note">正文改动后锚点失配会显示“锚点失效”，不静默移动。</div>
        <div v-if="showDiff" class="diff-box">
          <div class="panel-head"><h2>与已保存版本的 diff</h2></div>
          <p class="diff-content">
            <span
              v-for="(operation, index) in diffOps"
              :key="index"
              :class="`diff-${operation.type}`"
              >{{ operation.value }}</span
            >
          </p>
        </div>
      </aside>
    </div>

    <n-modal
      v-model:show="showSnapshot"
      preset="card"
      title="另存修订快照"
      class="snapshot-modal"
      :bordered="false"
    >
      <label class="field">
        <span>快照名称</span>
        <n-input v-model:value="snapshotName" placeholder="例如：第三轮精修前" />
      </label>
      <p class="panel-note">快照写入 `snapshots/`，不参与门控，也不会覆盖当前草稿。</p>
      <div class="page-actions wrap">
        <n-button @click="showSnapshot = false">取消</n-button>
        <n-button type="primary" :loading="snapshotBusy" @click="saveSnapshot">保存快照</n-button>
      </div>
    </n-modal>

    <n-modal
      v-model:show="showSuggestion"
      preset="card"
      title="P5 修订建议 · 逐段接受"
      class="suggestion-modal"
      :bordered="false"
      :mask-closable="false"
    >
      <p class="ink-muted">
        共 {{ changedHunks.length }} 段修改。取消勾选即保留该段原文；未修改段落不会写入建议列表。
      </p>
      <div class="suggestion-list">
        <article v-for="{ hunk, index } in changedHunks" :key="index" class="suggestion-hunk">
          <n-checkbox
            :checked="suggestionAccepted[index]"
            @update:checked="(value: boolean) => (suggestionAccepted[index] = value)"
            >采用本段</n-checkbox
          >
          <div class="suggestion-diff">
            <p v-for="(paragraph, i) in hunk.before" :key="`b-${i}`" class="diff-delete">
              {{ paragraph }}
            </p>
            <p v-for="(paragraph, i) in hunk.after" :key="`a-${i}`" class="diff-insert">
              {{ paragraph }}
            </p>
          </div>
        </article>
      </div>
      <div class="page-actions wrap">
        <n-button @click="rejectSuggestion">全部拒绝</n-button>
        <n-button
          type="primary"
          :loading="suggestionApplying"
          :disabled="acceptedChanges === 0"
          @click="acceptSuggestion"
          >接受所选（{{ acceptedChanges }} 段）</n-button
        >
      </div>
    </n-modal>
  </section>
</template>
