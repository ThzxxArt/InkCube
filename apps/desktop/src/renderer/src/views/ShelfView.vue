<script setup lang="ts">
import { NButton, NProgress, NTag } from 'naive-ui'
import { useRouter } from 'vue-router'
import { useProjectStore } from '@/stores/project'

const store = useProjectStore()
const router = useRouter()

function openProject(id: string): void {
  store.select(id)
  void router.push(`/p/${id}/command`)
}
</script>

<template>
  <section class="page">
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
        <n-button secondary @click="router.push('/onboarding')">导入既有稿件</n-button>
        <n-button type="primary" @click="router.push('/onboarding')">新建项目</n-button>
      </div>
    </header>

    <div v-if="store.loading" class="empty-panel">正在读取书架…</div>

    <div v-else-if="store.projects.length === 0" class="empty-panel">
      <h2>书架还是空的</h2>
      <p class="ink-muted">从 5 步开书向导开始，或打开示例项目《雾港档案》。</p>
      <div class="page-actions">
        <n-button type="primary" @click="router.push('/onboarding')">新建项目</n-button>
        <n-button secondary @click="router.push('/onboarding')">打开示例项目</n-button>
      </div>
    </div>

    <div v-else class="shelf-grid">
      <article
        v-for="project in store.projects"
        :key="project.id"
        class="project-card"
        @click="openProject(project.id)"
      >
        <div class="project-cover" :data-genre="project.genre">
          <span>{{ project.title.slice(0, 1) }}</span>
        </div>
        <div class="project-body">
          <div class="project-title-row">
            <h2>{{ project.title }}</h2>
            <n-tag size="small" :bordered="false" type="warning">{{ project.genre }}</n-tag>
          </div>
          <p class="ink-muted">
            {{ project.platform }} · {{ project.stylePack }} · {{ project.archivedChapters }}/{{
              project.totalChapters
            }}
            章
          </p>
          <n-progress
            type="line"
            :percentage="Math.round((project.archivedChapters / project.totalChapters) * 100)"
            :show-indicator="false"
            color="#C8A15A"
          />
          <div class="project-meta">
            <span
              >均分 <strong>{{ project.averageScore ?? '—' }}</strong></span
            >
            <span>最近活动 {{ project.updatedAt.slice(0, 10) }}</span>
            <span class="health-dot ok" />
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
