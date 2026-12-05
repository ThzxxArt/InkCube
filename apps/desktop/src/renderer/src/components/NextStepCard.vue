<script setup lang="ts">
import { NButton } from 'naive-ui'

withDefaults(
  defineProps<{
    title?: string
    description?: string
    actionLabel?: string
  }>(),
  {
    title: '领取 P3 任务书并生成初稿',
    description: '补齐章卡后，执笔智能体将按风格包生成 2600–3400 字初稿。',
    actionLabel: '开始',
  },
)

defineEmits<{ action: [] }>()
</script>

<template>
  <div class="next-step">
    <div class="next-step-copy">
      <span class="next-step-label">下一步</span>
      <strong>{{ title }}</strong>
      <p>{{ description }}</p>
      <slot name="panels" />
    </div>
    <n-button type="primary" size="small" @click="$emit('action')">
      {{ actionLabel }}
    </n-button>
  </div>
</template>
