<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NInput, NModal, NTag, useMessage } from 'naive-ui'
import type { CheckpointSample } from '@inkcube/contract'
import { formatInlineValue, formatJson, isStructuredValue } from '@/utils/json-display'

const props = withDefaults(
  defineProps<{
    show: boolean
    sample: CheckpointSample | null
    loading?: boolean
    disabled?: boolean
    title?: string
    confirmLabel?: string
  }>(),
  {
    loading: false,
    disabled: false,
    title: 'G-C 归档抽查',
    confirmLabel: '通过并继续',
  },
)

const emit = defineEmits<{
  'update:show': [value: boolean]
  pass: [note?: string]
}>()

const message = useMessage()
const note = ref('')
const visible = computed({
  get: () => props.show,
  set: (value: boolean) => emit('update:show', value),
})
const summaryEntries = computed(() => Object.entries(props.sample?.summary ?? {}))
const handoffEntries = computed(() => Object.entries(props.sample?.handoff ?? {}))
const handoffJson = computed(() =>
  props.sample?.handoff && handoffEntries.value.length > 0 ? formatJson(props.sample.handoff) : '',
)

watch(
  () => props.show,
  (open) => {
    if (!open) note.value = ''
  },
)

function pretty(value: unknown): string {
  return formatJson(value)
}

function inline(value: unknown): string {
  return formatInlineValue(value)
}

function submitPass(): void {
  emit('pass', note.value.trim() || undefined)
}

async function copyHandoffJson(): Promise<void> {
  if (!handoffJson.value) return
  try {
    await navigator.clipboard.writeText(handoffJson.value)
    message.success('交接 JSON 已复制')
  } catch {
    message.warning('复制失败，请手动选择 JSON 文本')
  }
}
</script>

<template>
  <n-modal
    v-model:show="visible"
    preset="card"
    :title="title"
    class="checkpoint-modal"
    :bordered="false"
    :mask-closable="false"
  >
    <template v-if="sample">
      <div class="checkpoint-modal-body">
        <div class="checkpoint-summary">
          <span>第 {{ sample.chapterNo }} 章 · {{ sample.title }}</span>
          <n-tag size="small" :bordered="false" type="info">{{ sample.status }}</n-tag>
          <n-tag v-if="sample.score !== null" size="small" :bordered="false" type="success"
            >{{ sample.score }} 分</n-tag
          >
          <span>{{ sample.wordCount }} 字</span>
        </div>
        <p class="ink-muted">
          账本：实体 {{ sample.entities }} · 伏笔 {{ sample.foreshadows }} · 时间线
          {{ sample.timeline }} · 物品 {{ sample.items }}
        </p>
        <p v-if="sample.gate" class="ink-muted">
          最近门控：{{ sample.gate.pass ? '通过' : `阻断 ${sample.gate.blocking} 项` }} · 建议
          {{ sample.gate.advisory }} 项
        </p>

        <section class="checkpoint-section">
          <div class="checkpoint-section-head">
            <strong>摘要卡</strong>
            <span class="ink-muted">{{ summaryEntries.length }} 个字段</span>
          </div>
          <div v-if="summaryEntries.length" class="checkpoint-card">
            <div v-for="[key, value] in summaryEntries" :key="key" class="checkpoint-row">
              <strong>{{ key }}</strong>
              <div class="checkpoint-value">
                <ul
                  v-if="
                    Array.isArray(value) &&
                    value.every((item) => item === null || typeof item !== 'object')
                  "
                  class="checkpoint-list"
                >
                  <li v-for="(item, index) in value" :key="index">{{ inline(item) }}</li>
                </ul>
                <pre v-else-if="isStructuredValue(value)" class="json-block">{{
                  pretty(value)
                }}</pre>
                <span v-else>{{ inline(value) }}</span>
              </div>
            </div>
          </div>
          <p v-else class="panel-note">该章没有摘要卡，可抽查正文与账本后再通过。</p>
        </section>

        <section class="checkpoint-section">
          <div class="checkpoint-section-head">
            <div>
              <strong>交接卡</strong>
              <span v-if="handoffEntries.length" class="ink-muted">
                · {{ handoffEntries.length }} 个字段
              </span>
            </div>
            <n-button
              v-if="handoffJson"
              size="tiny"
              secondary
              class="checkpoint-copy"
              @click="copyHandoffJson"
              >复制 JSON</n-button
            >
          </div>
          <template v-if="handoffEntries.length">
            <div class="checkpoint-card checkpoint-handoff">
              <div v-for="[key, value] in handoffEntries" :key="key" class="checkpoint-row">
                <strong>{{ key }}</strong>
                <div class="checkpoint-value">
                  <ul v-if="Array.isArray(value)" class="checkpoint-list">
                    <li v-for="(item, index) in value" :key="index">
                      <pre v-if="item !== null && typeof item === 'object'" class="json-block">{{
                        pretty(item)
                      }}</pre>
                      <span v-else>{{ inline(item) }}</span>
                    </li>
                  </ul>
                  <pre v-else-if="isStructuredValue(value)" class="json-block">{{
                    pretty(value)
                  }}</pre>
                  <span v-else>{{ inline(value) }}</span>
                </div>
              </div>
            </div>
            <div class="checkpoint-json-panel">
              <div class="checkpoint-json-head">
                <span class="ink-muted">交接 JSON（格式化）</span>
                <span class="ink-muted">2 空格缩进</span>
              </div>
              <pre class="json-block checkpoint-json" data-testid="handoff-json">{{
                handoffJson
              }}</pre>
            </div>
          </template>
          <p v-else class="panel-note">该章没有交接卡，可抽查正文与账本后再通过。</p>
        </section>

        <n-input
          v-model:value="note"
          type="textarea"
          :autosize="{ minRows: 2, maxRows: 4 }"
          placeholder="抽查备注（可选，写入 checkpoint 记录）"
        />
      </div>
    </template>
    <p v-else class="panel-note">正在读取抽查内容…</p>
    <div class="page-actions wrap">
      <n-button @click="visible = false">取消</n-button>
      <n-button
        type="primary"
        :loading="loading"
        :disabled="disabled || !sample"
        @click="submitPass"
        >{{ confirmLabel }}</n-button
      >
    </div>
  </n-modal>
</template>
