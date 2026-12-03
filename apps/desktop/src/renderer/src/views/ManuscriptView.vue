<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { NButton, NInput, NTag } from 'naive-ui'
import { countChars } from '@inkcube/domain'

const route = useRoute()
const chapterNo = computed(() => Number(route.params.chapterNo ?? 4))
const text = ref(`# 第4章 雾里的第七码头

雾把码头吃掉了，连灯都只剩一团黄。

沈砚把鱼筐往上提了提，筐底压着的那本账册硌着肋骨。他数着自己的脚步，一、二、三，数到第十七步时，管事老刁的影子从雾里浮出来。

“宵禁了。”老刁说。

沈砚没有停。他听见阿棠在身后轻轻吹了一声口哨，那是约定好的信号——东区的灯会灭三息。

“我来找一个人。”沈砚说。

老刁笑了。他的笑像一把钝刀，慢慢地割开雾。`)
const chars = computed(() => countChars(text.value))
const beats = [
  { id: 'B1', goal: '混入码头', turn: '用鱼筐掩护' },
  { id: 'B2', goal: '找到账本', turn: '阿棠引开' },
  { id: 'B3', goal: '与管事对峙', turn: '东区断电' },
  { id: 'B4', goal: '拿到账本', turn: '最后一页的名字' },
]
const issues = [
  { code: 'R-P-01', severity: 'blocking', text: '章末钩子力度不足：末段缺少新目标或悬念。' },
  { code: 'R-L-09', severity: 'advisory', text: '第 2 段偏长，建议拆成两个呼吸点。' },
  { code: 'R-C-01', severity: 'advisory', text: '“老刁”与账本“刁管事”未登记别称。' },
]
</script>

<template>
  <section class="page manuscript-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Manuscript · 第 {{ chapterNo }} 章</p>
        <h1>雾里的第七码头</h1>
        <p class="ink-muted">状态 P4 评审 · 版本 7 · 与上次归档对比 12 处</p>
      </div>
      <div class="page-actions">
        <n-tag :bordered="false" type="warning">{{ chars }} 字 / 2600–3400</n-tag>
        <n-button secondary>与上次归档对比</n-button>
        <n-button type="primary">提交 P4 评审</n-button>
      </div>
    </header>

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
        <n-input
          v-model:value="text"
          type="textarea"
          :autosize="{ minRows: 18, maxRows: 30 }"
          placeholder="在此输入正文…"
        />
        <div class="editor-footer">
          <span>引擎口径 {{ chars }} 字</span>
          <span class="ink-muted">自动保存 800ms · 已保存</span>
        </div>
      </div>

      <aside class="panel manuscript-right">
        <div class="panel-head">
          <h2>批注 / 问题</h2>
          <n-tag size="small" :bordered="false" type="error">1 阻断</n-tag>
        </div>
        <div v-for="issue in issues" :key="issue.code" class="issue-card" :class="issue.severity">
          <div class="issue-code">{{ issue.code }}</div>
          <p>{{ issue.text }}</p>
          <n-button size="tiny" text>定位 / 重新定位</n-button>
        </div>
        <div class="panel-note">正文改动后锚点失配会显示“锚点失效”，不静默移动。</div>
      </aside>
    </div>
  </section>
</template>
