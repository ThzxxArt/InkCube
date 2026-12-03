<script setup lang="ts">
import { NButton, NTag, useMessage } from 'naive-ui'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import GateStrip from '@/components/GateStrip.vue'
import NightRunPanel from '@/components/NightRunPanel.vue'
import StageRail from '@/components/StageRail.vue'
import { useProjectStore } from '@/stores/project'

const message = useMessage()
const store = useProjectStore()
const router = useRouter()
const nightOpen = ref(false)
const blueprintLoading = ref(false)
const blueprintProgress = ref('')
const blueprintResult = ref('')
const projectId = computed(() => store.activeProject?.id ?? 'demo-wugang')
const bars = [118, 124, 121, 130, 127, 132, 129, 135, 131, 128]
const maxBar = Math.max(...bars)

async function generateBlueprint(): Promise<void> {
  if (!window.ink || !projectId.value || blueprintLoading.value) return
  blueprintLoading.value = true
  blueprintProgress.value = '准备生成蓝图…'
  const unsubscribe = window.ink.blueprint.onProgress((text) => {
    blueprintProgress.value = text
  })
  try {
    const report = await window.ink.blueprint.generate(projectId.value, {
      chapterCount: 10,
    })
    blueprintResult.value = `${report.volumes} 卷 · ${report.chapters} 张章卡 · ${report.entities} 个实体 · ${report.logline}`
    blueprintProgress.value = '蓝图与章卡已生成'
    message.success('蓝图与章卡已生成，可在章卡表查看')
    await store.load()
  } catch (error) {
    blueprintProgress.value = ''
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    unsubscribe()
    blueprintLoading.value = false
  }
}
</script>

<template>
  <section class="page">
    <header class="page-header">
      <div>
        <p class="eyebrow">Command</p>
        <h1>指挥台</h1>
        <p class="ink-muted">{{ store.activeProject?.title ?? '未打开项目' }} · 全书进度与下一步</p>
      </div>
      <div class="page-actions">
        <n-button secondary @click="router.push(`/p/${projectId}/trace`)">查看轨迹</n-button>
        <n-button secondary :loading="blueprintLoading" @click="generateBlueprint"
          >生成蓝图</n-button
        >
        <n-button type="primary" @click="nightOpen = true">开始夜航</n-button>
      </div>
    </header>

    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-label">已归档章数</span>
        <strong>{{ store.activeProject?.archivedChapters ?? 0 }}</strong>
        <span class="ink-muted">/ {{ store.activeProject?.totalChapters ?? 0 }} 章</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">总字数</span>
        <strong>18.6 万</strong>
        <span class="ink-muted">目标 60 万</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">平均分</span>
        <strong>{{ store.activeProject?.averageScore ?? '—' }}</strong>
        <span class="ink-muted">门槛 120 / 150</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">未回收伏笔</span>
        <strong>2</strong>
        <span class="ink-muted">1 条逾期</span>
      </div>
    </div>

    <div class="panel-grid">
      <section class="panel">
        <div class="panel-head">
          <h2>阶段轨</h2>
          <n-tag size="small" :bordered="false" type="warning">当前 P4 评审</n-tag>
        </div>
        <stage-rail current="P4" />
        <div class="panel-note">P6 结构性问题可直接回 P3；已归档章重开需 G-D 与原因。</div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>最近 10 章评分</h2>
          <span class="ink-muted">均分 128</span>
        </div>
        <div class="bar-chart" role="img" aria-label="最近 10 章评分柱状图">
          <div
            v-for="(value, index) in bars"
            :key="index"
            class="bar"
            :style="{ height: `${(value / maxBar) * 100}%` }"
            :title="`第 ${index + 1} 章：${value}`"
          />
        </div>
      </section>
    </div>

    <section class="panel">
      <div class="panel-head">
        <h2>门控灯带</h2>
        <span class="ink-muted">一次展示全部阻塞项</span>
      </div>
      <gate-strip />
    </section>

    <section class="panel next-panel">
      <div>
        <span class="eyebrow">Next</span>
        <h2>领取 P3 任务书并生成初稿</h2>
        <p class="ink-muted">
          章卡已就绪：6 个节拍，目标 2600–3400 字。生成后进入 P4 评审，最多 3 轮修订。
        </p>
        <p v-if="blueprintProgress" class="ink-muted">{{ blueprintProgress }}</p>
        <p v-if="blueprintResult" class="ink-muted">{{ blueprintResult }}</p>
      </div>
      <n-button type="primary" @click="router.push(`/p/${projectId}/manuscript/4`)">
        打开稿件台
      </n-button>
    </section>
    <night-run-panel v-model:show="nightOpen" :project-id="projectId" />
  </section>
</template>
